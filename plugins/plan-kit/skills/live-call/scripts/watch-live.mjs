// Follow a live Fireflies call: append each new caption line to a file and print one short line
// per batch, so a Monitor turns each batch into one event and the model reads only what is new.
//
// Usage:
//   node watch-live.mjs <out.md> [--meeting <id or link>] [--title <text>]
//                       [--every <seconds>] [--batch <seconds>] [--once]
//
//   <out.md>     the live transcript, appended to as the call goes. A sidecar <out.md>.state.json
//                remembers the meeting and the last line written, so a re-armed watcher (or a
//                second --once) carries on where the last one stopped and never repeats a line.
//   --meeting    the call to follow. Without it the script looks for the caller's live calls:
//                one → follows it; none → exit 3; several → lists them and exits 4 (pass
//                --title to narrow, or --meeting to pick).
//   --title      keep only live calls whose title contains this text (case ignored).
//   --every      seconds between polls (default 60, at least 20). One request per poll, which fits
//                Fireflies' per-minute limits with room for everything else using the same key.
//   --batch      seconds between batch lines (default 180, at least --every).
//   --once       poll once, write what is new, print one line, exit. For on-demand updates.
//
// Lines it prints (and nothing else on stdout):
//   following <id> "<title>"                         once the call's transcript answers
//   +<n> lines, now line <total>, call at <mm:ss>      a batch
//   no new lines, call at <mm:ss>                      --once only
//   fireflies busy, waiting <s>s                        a rate limit; it waits, then carries on
//   ended, <total> lines in <path>                      the call is over; exit 0
//   meeting <id> "<title>"                              one per live call, before exit 4
//
// Needs FIREFLIES_API_KEY (Fireflies → Settings → Developer settings). The key is never printed.
// Fireflies documents that while a transcript's is_live is true, its sentences are the live
// captions; once false they are the processed transcript. Only lines that start after the last one
// written are appended, so the processed tail fills in the end of the call without repeating it.
// The file is a working copy for the recap, never the transcript of record: meeting-processor
// fetches the final one.
//
// Exit codes: 0 ended (or --once done) · 1 Fireflies refused, or failed 5 times running ·
//             2 bad usage or no key · 3 no live call · 4 more than one live call.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { meetingId, stamp } from '../../meeting-processor/scripts/fetch-transcript.mjs';

const ENDPOINT = 'https://api.fireflies.ai/graphql';
const ACTIVE = `query ActiveMeetings($states: [MeetingState!]) {
  active_meetings(input: { states: $states }) { id title start_time state }
}`;
const TRANSCRIPT = `query Live($id: String!) {
  transcript(id: $id) { title is_live sentences { speaker_name text start_time } }
}`;
const MAX_FAILURES = 5;

export function parseArgs(argv) {
  const opts = { out: null, meeting: null, title: null, every: 60, batch: 180, once: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (a === '--meeting') opts.meeting = val();
    else if (a === '--title') opts.title = val();
    else if (a === '--every') opts.every = Number(val());
    else if (a === '--batch') opts.batch = Number(val());
    else if (a === '--once') opts.once = true;
    else if (!a.startsWith('--') && !opts.out) opts.out = a;
    else return null;
  }
  if (!opts.out || !Number.isFinite(opts.every) || !Number.isFinite(opts.batch)) return null;
  if (opts.meeting !== null) {
    opts.meeting = meetingId(opts.meeting);
    if (!opts.meeting) return null;
  }
  opts.every = Math.max(20, opts.every);
  opts.batch = Math.max(opts.every, opts.batch);
  return opts;
}

/** Sentences that start after `after` (seconds), in order, as transcript lines. */
export function newLines(sentences, after) {
  const fresh = (sentences ?? [])
    .filter((s) => (s?.text ?? '').trim() && Number(s.start_time) > after)
    .sort((a, b) => Number(a.start_time) - Number(b.start_time));
  return {
    lines: fresh.map((s) => {
      const who = (s.speaker_name ?? '').trim();
      return `[${stamp(s.start_time)}] ${who ? `${who}: ` : ''}${s.text.trim()}`;
    }),
    last: fresh.length ? Number(fresh[fresh.length - 1].start_time) : after,
  };
}

class Busy extends Error {
  constructor(wait) {
    super('busy');
    this.wait = wait;
  }
}
class Refused extends Error {}

/** One GraphQL call. Throws Busy on a rate limit, Refused on a bad key, Error otherwise. */
export async function gql(query, variables, apiKey, doFetch) {
  const res = await doFetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 429) {
    const after = Number(res.headers?.get?.('retry-after'));
    throw new Busy(Number.isFinite(after) && after > 0 ? after : 60);
  }
  if (res.status === 401 || res.status === 403)
    throw new Refused(`Fireflies refused the key (HTTP ${res.status})`);
  if (!res.ok) throw new Error(`Fireflies API error ${res.status}`);
  const body = await res.json();
  if (body.errors?.length) {
    const msg = body.errors.map((e) => e.message).join('; ');
    // A spent quota arrives as HTTP 200 with an errors array, not as a 429.
    if (/too many|rate limit|quota/i.test(msg)) throw new Busy(60);
    if (/auth|token|api key|forbidden/i.test(msg)) throw new Refused(`Fireflies: ${msg}`);
    throw new Error(`Fireflies: ${msg}`);
  }
  return body.data;
}

function readState(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((s) => new Promise((r) => setTimeout(r, s * 1000)));
  const now = deps.now ?? (() => Date.now() / 1000);
  const log = deps.log ?? ((m) => console.log(m));
  const err = deps.error ?? ((m) => console.error(m));

  const opts = parseArgs(argv);
  if (!opts) {
    err(
      'usage: node watch-live.mjs <out.md> [--meeting <id or link>] [--title <text>] [--every <s>] [--batch <s>] [--once]',
    );
    return 2;
  }
  const key = env.FIREFLIES_API_KEY;
  if (!key) {
    err('FIREFLIES_API_KEY is not set. Follow the call through the Fireflies connector instead.');
    return 2;
  }

  const out = resolve(opts.out);
  const statePath = `${out}.state.json`;
  let state = readState(statePath);
  if (opts.meeting && state && state.meeting !== opts.meeting) state = null;
  let failures = 0;

  // Calls Fireflies, waiting out rate limits. Returns null after too many failures in a row.
  const call = async (query, variables) => {
    for (;;) {
      try {
        const data = await gql(query, variables, key, doFetch);
        failures = 0;
        return data;
      } catch (e) {
        if (e instanceof Busy) {
          log(`fireflies busy, waiting ${e.wait}s`);
          await sleep(e.wait);
          continue;
        }
        if (e instanceof Refused) throw e;
        failures++;
        err(String(e.message ?? e));
        if (failures >= MAX_FAILURES) return null;
        await sleep(opts.every);
      }
    }
  };

  try {
    let id = opts.meeting ?? state?.meeting ?? null;
    let title = state?.title ?? '';
    if (!id) {
      const data = await call(ACTIVE, { states: ['active'] });
      if (!data) return 1;
      let live = data.active_meetings ?? [];
      if (opts.title) {
        const want = opts.title.toLowerCase();
        live = live.filter((m) => (m.title ?? '').toLowerCase().includes(want));
      }
      if (live.length === 0) {
        err('No live call found. Check that the Fireflies bot is in the call.');
        return 3;
      }
      if (live.length > 1) {
        for (const m of live) log(`meeting ${m.id} "${m.title ?? ''}"`);
        return 4;
      }
      id = live[0].id;
      title = live[0].title ?? '';
    }

    if (!state) {
      state = { meeting: id, title, last: -1, lines: 0 };
      if (!existsSync(out)) writeFileSync(out, '');
    }
    const save = () => writeFileSync(statePath, `${JSON.stringify(state)}\n`);
    let announced = false;
    let pending = 0;
    let lastBatch = now();
    for (;;) {
      const data = await call(TRANSCRIPT, { id });
      if (!data) return 1;
      const t = data.transcript;
      if (!t) {
        err(`Fireflies has no transcript with id ${id}`);
        return 1;
      }
      if (t.title && !state.title) state.title = t.title;
      if (!announced) {
        log(`following ${id} "${state.title}"`);
        announced = true;
      }
      const { lines, last } = newLines(t.sentences, state.last);
      if (lines.length) {
        appendFileSync(out, `${lines.join('\n')}\n`);
        state.last = last;
        state.lines += lines.length;
        pending += lines.length;
        save();
      }
      const at = stamp(Math.max(0, state.last));
      if (t.is_live === false) {
        if (pending) log(`+${pending} lines, now line ${state.lines}, call at ${at}`);
        save();
        log(`ended, ${state.lines} lines in ${out}`);
        return 0;
      }
      if (opts.once) {
        log(
          pending
            ? `+${pending} lines, now line ${state.lines}, call at ${at}`
            : `no new lines, call at ${at}`,
        );
        save();
        return 0;
      }
      if (pending && now() - lastBatch >= opts.batch) {
        log(`+${pending} lines, now line ${state.lines}, call at ${at}`);
        pending = 0;
        lastBatch = now();
      }
      await sleep(opts.every);
    }
  } catch (e) {
    err(String(e.message ?? e));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
