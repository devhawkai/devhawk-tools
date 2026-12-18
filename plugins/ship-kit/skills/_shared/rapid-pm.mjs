#!/usr/bin/env node
/**
 * rapid-pm: bulk-test board cards on the site they are already deployed to.
 *
 *   setup                              install playwright-core in ~/.rapid-pm (uses the installed Chrome or Edge)
 *   logins  --dir=<d> [--list]         a local form where the person saves the site's logins, then signs in with them
 *   signin  --dir=<d> [--site --login] sign in with a saved login, or open a window and let the person do it
 *   signout --dir=<d> [--logins]       delete this project's sessions, and with --logins its saved logins too
 *   map     --dir=<d> [--site --login] the site's own menu links, for writing scenes
 *   check   --dir=<d>                  validate settings.json + deck.json
 *   run     --dir=<d> [--only=id,id] [--workers=6]   play every scene headless, in parallel
 *   serve   --dir=<d> [--port=4650] [--no-open]      the page; exits when the person presses Submit
 *   plan    --dir=<d>                  what the answers mean for the board (moves and comments), changing nothing
 *   posted  --dir=<d> --id=<card>      record that a card's comment and move are done
 *
 * Scenes are read-only, in code: while one plays, every request that is not GET, HEAD or OPTIONS is stopped unless
 * settings.json allows that exact path. The block lifts only when Review hands the window to the person.
 * Saved logins (~/.rapid-pm/logins.json) and sessions (~/.rapid-pm/sessions, 12 h by default) are encrypted with
 * ~/.rapid-pm/key, and all three are readable by this user only. No command prints a password. A password is typed only
 * into the address it was saved for: the address is part of the encryption, so editing it in the file breaks the login.
 * This keeps passwords out of chat, logs and file reads. It does not stop a program run on purpose as the same user.
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir, userInfo } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { acceptance, renderLogins, renderPage } from './rapid-pm-page.mjs';

const HOME = join(homedir(), '.rapid-pm');
const SESSIONS = join(HOME, 'sessions');
const LOGINS = join(HOME, 'logins.json');
const KEY = join(HOME, 'key');
const STEP_MS = 10_000;
const LIMITS = { title: 12, do: 14, see: 18, steps: 5, sees: 5, held: 20, checks: 6 };

const words = (s) =>
  String(s ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
const slug = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const isHttp = (u) => {
  try {
    return /^https?:$/.test(new URL(u).protocol);
  } catch {
    return false;
  }
};

// ── the deck ────────────────────────────────────────────────────────────────

/** The address a card opens, or null when it would leave the site. */
export function cardUrl(card, settings) {
  const site = settings.sites?.[card.site];
  if (!site || !isHttp(site.url)) return null;
  const path = card.path ?? settings.screens?.[card.screen]?.path ?? '';
  try {
    const base = site.url.endsWith('/') ? site.url : `${site.url}/`;
    const u = new URL(String(path).replace(/^\/(?!\/)/, ''), base);
    return u.origin === new URL(site.url).origin ? u.href : null;
  } catch {
    return null;
  }
}

const fromList = (settings) => [].concat(settings.columns?.from ?? []).filter(Boolean);
/** The column a card is in now. */
export const cardColumn = (card, settings) => card.column ?? fromList(settings)[0] ?? null;
/** Where Good moves a card: the next column after the one it is in. */
export function nextColumn(card, settings) {
  const g = settings.columns?.good;
  return typeof g === 'string' ? g : (g?.[cardColumn(card, settings)] ?? null);
}
/** Where Push back moves a card: work in progress. `bad` is the older name. */
export const backColumn = (settings) => settings.columns?.back ?? settings.columns?.bad ?? null;

/** Everything wrong with a deck, in words the writer can act on. Empty = good. */
export function checkDeck(deck, settings) {
  const bad = [];
  const from = fromList(settings);
  const good = settings.columns?.good;
  if (!from.length) bad.push('settings.columns.from is missing: ask the person once');
  if (!backColumn(settings))
    bad.push('settings.columns.back is missing: the work in progress column, ask the person once');
  if (!good || (typeof good !== 'string' && typeof good !== 'object'))
    bad.push(
      'settings.columns.good is missing: the column after the tested one, ask the person once',
    );
  else if (typeof good === 'object')
    for (const f of from)
      if (!good[f]) bad.push(`settings.columns.good has no next column for "${f}"`);
  if (!Object.keys(settings.sites ?? {}).length) bad.push('settings.sites is empty');
  for (const [k, s] of Object.entries(settings.sites ?? {}))
    if (!isHttp(s.url)) bad.push(`settings.sites.${k}.url is not a web address`);
  const cards = deck.cards ?? [];
  const hold = deck.hold ?? [];
  if (!cards.length && !hold.length) bad.push('the deck is empty');
  const seen = new Set();
  for (const c of [...cards, ...hold]) {
    if (!/^[\w-]+$/.test(String(c.id ?? ''))) bad.push(`"${c.title}": id is missing or not plain`);
    if (seen.has(String(c.id))) bad.push(`${c.id} is in the deck twice`);
    seen.add(String(c.id));
    if (!isHttp(c.card)) bad.push(`${c.id}: card needs the link to the board card`);
    if (c.column !== undefined ? !from.includes(c.column) : from.length > 1)
      bad.push(`${c.id}: column must be the one it is in: ${from.join(', ')}`);
    if (!c.title || words(c.title) > LIMITS.title)
      bad.push(`${c.id}: title must be 1 to ${LIMITS.title} words`);
  }
  for (const h of hold) {
    for (const k of ['why', 'problem', 'solution'])
      if (!h[k] || words(h[k]) > LIMITS.held)
        bad.push(`${h.id}: a held card needs a ${k} of 1 to ${LIMITS.held} words`);
    if (h.suggest) {
      if (!['good', 'bad'].includes(h.suggest.verdict))
        bad.push(`${h.id}: suggest.verdict is good or bad; leave suggest out when unsure`);
      if (!h.suggest.why || words(h.suggest.why) > LIMITS.held)
        bad.push(`${h.id}: suggest needs a why of 1 to ${LIMITS.held} words`);
    }
    if (!h.accept?.length || h.accept.length > LIMITS.sees)
      bad.push(`${h.id}: a held card needs 1 to ${LIMITS.sees} "accept" lines`);
    for (const a of h.accept ?? []) {
      if (!a.text || words(a.text) > LIMITS.see)
        bad.push(`${h.id}: "accept" must be 1 to ${LIMITS.see} words: "${a.text ?? ''}"`);
      if (!['proven', 'not', 'look'].includes(a.state))
        bad.push(`${h.id}: "${a.text}" needs a state: proven, not or look`);
      if (words(a.proof) > LIMITS.see || (a.state !== 'look' && !a.proof))
        bad.push(`${h.id}: "${a.text}" needs a proof of 1 to ${LIMITS.see} words`);
    }
  }
  if (!Array.isArray(deck.column))
    bad.push('deck.column must list every card id in the test column');
  for (const id of deck.column ?? [])
    if (!seen.has(String(id))) bad.push(`${id} is in the test column but not in cards or hold`);
  for (const c of cards) {
    const at = `${c.id}`;
    if (!settings.sites?.[c.site]) bad.push(`${at}: site "${c.site}" is not in settings.sites`);
    else if (!cardUrl(c, settings)) bad.push(`${at}: its path leaves the site`);
    if (!c.login || !settings.logins?.[c.login])
      bad.push(`${at}: login "${c.login}" is not in settings.logins`);
    if (c.screen && !settings.screens?.[c.screen])
      bad.push(`${at}: screen "${c.screen}" is not in settings.screens`);
    if (!c.do?.length || c.do.length > LIMITS.steps)
      bad.push(`${at}: needs 1 to ${LIMITS.steps} "do" steps`);
    for (const s of c.do ?? [])
      if (words(s) > LIMITS.do) bad.push(`${at}: step over ${LIMITS.do} words: "${s}"`);
    if (!c.see?.length || c.see.length > LIMITS.sees)
      bad.push(`${at}: needs 1 to ${LIMITS.sees} "see" lines`);
    for (const s of c.see ?? []) {
      if (!s.text || words(s.text) > LIMITS.see)
        bad.push(`${at}: "see" must be 1 to ${LIMITS.see} words: "${s.text ?? ''}"`);
      if (!s.quote) bad.push(`${at}: "${s.text}" has no quote from the card`);
    }
    for (const s of sceneSteps(c, settings)) {
      const p = stepProblem(s);
      if (p) bad.push(`${at}: ${p}`);
    }
    if (c.checks?.length && !hasScene(c)) bad.push(`${at}: checks need a scene to run in`);
    if (c.checks?.length > LIMITS.checks) bad.push(`${at}: more than ${LIMITS.checks} checks`);
    for (const k of c.checks ?? []) {
      const p = checkProblem(k, c.see?.length ?? 0);
      if (p) bad.push(`${at}: check "${k?.text ?? ''}" ${p}`);
    }
  }
  return bad;
}

const VERBS = ['click', 'fill', 'pick', 'press', 'wait'];
function stepProblem(s) {
  const keys = Object.keys(s ?? {});
  if (keys.length !== 1 || !VERBS.includes(keys[0]))
    return `a scene step is one of ${VERBS.join(', ')}: ${JSON.stringify(s)}`;
  const v = s[keys[0]];
  const pair = keys[0] === 'fill' || keys[0] === 'pick';
  if (pair ? !(Array.isArray(v) && v.length === 2) : typeof v !== 'string' || !v)
    return `scene step has the wrong shape: ${JSON.stringify(s)}`;
  return null;
}

const TESTS = ['is', 'min', 'max', 'filled'];
function checkProblem(k, sees) {
  if (!k?.text || words(k.text) > LIMITS.see) return `needs a text of 1 to ${LIMITS.see} words`;
  if (typeof k.call !== 'string' || !k.call.trim()) return 'needs the call it reads';
  if (typeof k.path !== 'string' || !k.path) return 'needs the path to its value';
  const t = TESTS.filter((x) => k[x] !== undefined);
  if (t.length !== 1) return `needs exactly one of ${TESTS.join(', ')}`;
  if ((t[0] === 'min' || t[0] === 'max') && typeof k[t[0]] !== 'number')
    return `needs a number for ${t[0]}`;
  if (k.for !== undefined && !(Number.isInteger(k.for) && k.for >= 1 && k.for <= sees))
    return 'has a "for" that is not the number of a "see" line';
  return null;
}

/** Does this address match a check's `call`? Every word in it must be there: "/day-by-day month=3". */
export function callMatches(call, url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return String(call)
    .trim()
    .split(/\s+/)
    .every((w) =>
      w.includes('=') ? u.search.slice(1).split('&').includes(w) : u.pathname.includes(w),
    );
}

/** The values at a path such as `days[date=2026-03-09].ly.rooms`, `rows[0].id`, `months[*].total`. [] = not there. */
export function valuesAt(body, path) {
  let now = [body];
  for (const [, name, inside] of String(path).matchAll(/([^.[\]]+)|\[([^\]]*)\]/g)) {
    now = now.flatMap((v) => {
      if (v === null || v === undefined) return [];
      if (name !== undefined) return Object.hasOwn(Object(v), name) ? [v[name]] : [];
      if (!Array.isArray(v)) return [];
      if (inside === '*') return v;
      const eq = inside.indexOf('=');
      if (eq < 0) return Number(inside) in v ? [v[Number(inside)]] : [];
      const hit = v.find((x) => String(x?.[inside.slice(0, eq)]) === inside.slice(eq + 1));
      return hit === undefined ? [] : [hit];
    });
  }
  return now;
}

/**
 * What the site itself answered, against what a check expects. `answers` are the calls the page made, oldest first.
 * ok: true, false, or null when the page never made the call, which proves nothing either way.
 */
export function runCheck(k, answers) {
  const asked = answers.filter((a) => callMatches(k.call, a.url));
  const last = asked.at(-1);
  if (last?.failed >= 400) return { ok: false, got: `the call failed (${last.failed})` };
  const calls = asked.filter((a) => a.body !== undefined);
  if (!calls.length) return { ok: null, got: 'the page did not ask for this' };
  const vals = calls.map((a) => valuesAt(a.body, k.path)).findLast((v) => v.length) ?? [];
  if (!vals.length) return { ok: false, got: 'nothing there' };
  const holds = (v) => {
    if (k.is !== undefined) return v === k.is;
    if (k.filled !== undefined)
      return (v !== null && v !== '' && v !== 0 && v !== false) === Boolean(k.filled);
    return typeof v === 'number' && (k.min !== undefined ? v >= k.min : v <= k.max);
  };
  const good = vals.filter(holds).length;
  const show = (v) => (v === null ? 'empty' : typeof v === 'object' ? 'a record' : String(v));
  return {
    ok: good === vals.length,
    got: (vals.length > 1
      ? `${good} of ${vals.length}: ${vals.slice(0, 6).map(show).join(', ')}${vals.length > 6 ? ', …' : ''}`
      : show(vals[0])
    ).slice(0, 120),
  };
}

/** A card's whole scene: its screen's shared steps, then its own. */
export const sceneSteps = (card, settings) => [
  ...(settings.screens?.[card.screen]?.steps ?? []),
  ...(card.scene ?? []),
];
const hasScene = (card) => Array.isArray(card.scene);

export const deckHash = (deck, settings) =>
  createHash('sha256')
    .update(JSON.stringify([deck, settings.sites, settings.columns]))
    .digest('hex')
    .slice(0, 12);

// ── what a run proves ───────────────────────────────────────────────────────

/** May this request leave while a scene plays? `allow` entries read "POST /api/search" (exact path, or a * at the end). */
export function mayPass(method, url, allow = []) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  let path;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  return allow.some((a) => {
    const [m, p = ''] = String(a).trim().split(/\s+/);
    return m === method && (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p);
  });
}

/**
 * Good is suggested only when the scene finished, every "see" line is proven, every check passed, and no call from
 * the site failed or was stopped. It stays a suggestion: the person confirms it.
 */
export function suggest(card, r) {
  if (!hasScene(card)) return { verdict: null, reason: 'by hand' };
  if (!r) return { verdict: null, reason: 'not run yet' };
  if (r.state === 'signin') return { verdict: null, reason: 'signed out' };
  if (r.state === 'stopped') return { verdict: null, reason: "couldn't check: the steps stopped" };
  if (r.api?.failed?.length)
    return {
      verdict: null,
      reason: `${r.api.failed.length} failed call${r.api.failed.length > 1 ? 's' : ''}`,
    };
  if (r.errors?.length) return { verdict: null, reason: 'page error' };
  if (r.api?.blocked?.length) return { verdict: null, reason: 'a save was stopped' };
  if (r.checks?.some((k) => k.ok === false)) return { verdict: null, reason: 'a check failed' };
  const lines = acceptance(card, r);
  if (lines.some((l) => l.state === 'not'))
    return { verdict: null, reason: 'expected text not found' };
  if (lines.some((l) => l.state === 'look') || r.checks?.some((k) => k.ok === null))
    return { verdict: null, reason: 'needs your eye' };
  return { verdict: 'good', reason: 'all proven, calls OK' };
}

/** Turn the page's answers into board actions. Nothing is sent from here. */
export function plan(decisions, deck, settings, posted = []) {
  const byId = new Map([...(deck.cards ?? []), ...(deck.hold ?? [])].map((c) => [String(c.id), c]));
  const out = { good: [], bad: [], back: [], skip: [], posted: [] };
  for (const a of decisions.cards) {
    const c = byId.get(String(a.id));
    if (!c) throw new Error(`answer for ${a.id}, which is not in the deck`);
    if (posted.includes(String(a.id))) {
      out.posted.push(a.id);
      continue;
    }
    if (a.verdict === 'back') {
      // Checked again here: without a reason a card never moves back.
      if (!String(a.note ?? '').trim())
        throw new Error(`"${c.title}" is pushed back with no reason`);
      const where = settings.sites?.[c.site];
      out.back.push({
        id: c.id,
        title: c.title,
        card: c.card,
        moveTo: backColumn(settings),
        comment: [
          `Pushed back: not ready${where ? ` on ${where.name ?? c.site}` : ''}, ${String(decisions.at).slice(0, 10)}${settings.tester ? `, by ${settings.tester}` : ''}.`,
          `Why: ${a.note}`,
          where ? `Page: ${cardUrl(c, settings)}` : '',
          `Source: card test in rapid-pm, ${decisions.at}`,
        ]
          .filter(Boolean)
          .join('\n'),
        shot: a.shot || undefined,
      });
      continue;
    }
    if (a.verdict !== 'good' && a.verdict !== 'bad') {
      out.skip.push({ id: c.id, title: c.title, note: a.note || undefined });
      continue;
    }
    if (!c.see) {
      // Held: answered from the card's record, so the comment must not read like a site test.
      const bad = a.verdict === 'bad';
      if (bad && !String(a.note ?? '').trim())
        throw new Error(`"${c.title}" is Bad with nothing said about why`);
      out[a.verdict].push({
        id: c.id,
        title: c.title,
        card: c.card,
        moveTo: bad ? null : nextColumn(c, settings),
        comment: [
          `${bad ? 'Not right yet' : 'Marked good'}, without a test on the site, ${String(decisions.at).slice(0, 10)}${settings.tester ? `, by ${settings.tester}` : ''}.${bad ? ` Stays in ${cardColumn(c, settings)}.` : ''}`,
          `Not tested because: ${c.why}`,
          a.note ? `${bad ? 'Why' : 'Note'}: ${a.note}` : '',
          `Source: card review in rapid-pm, ${decisions.at}`,
        ]
          .filter(Boolean)
          .join('\n'),
      });
      continue;
    }
    const site = settings.sites[c.site].name ?? c.site;
    const head = `${a.verdict === 'good' ? 'Tested: good' : 'Tested: not right yet'} on ${site}, ${String(decisions.at).slice(0, 10)}${settings.tester ? `, by ${settings.tester}` : ''}.${a.verdict === 'bad' ? ` Stays in ${cardColumn(c, settings)}.` : ''}`;
    const wrong = (a.wrong ?? []).map((i) => c.see[i]?.text).filter(Boolean);
    // Kept apart, so a reader knows which lines a machine proved and which a person looked at.
    const proven = new Set(a.proven ?? []);
    const onSite = c.see.filter((_s, i) => proven.has(i)).map((s) => s.text);
    const byEye = c.see.filter((_s, i) => !proven.has(i)).map((s) => s.text);
    const lines =
      a.verdict === 'good'
        ? [
            head,
            onSite.length ? `Proven on the site: ${onSite.join('; ')}.` : '',
            byEye.length ? `Checked by eye: ${byEye.join('; ')}.` : '',
          ]
        : [
            head,
            wrong.length ? `Not right: ${wrong.join('; ')}.` : '',
            `Steps: ${c.do.join(' > ')}`,
            `Page: ${cardUrl(c, settings)}`,
          ];
    if (a.note) lines.push(`Note: ${a.note}`);
    lines.push(`Source: card test in rapid-pm, ${decisions.at}`);
    out[a.verdict].push({
      id: c.id,
      title: c.title,
      card: c.card,
      // Bad is a comment only: the card stays where it is.
      moveTo: a.verdict === 'good' ? nextColumn(c, settings) : null,
      comment: lines.filter(Boolean).join('\n'),
      shot: a.shot || undefined,
    });
  }
  out.mute = out.good.length >= 6;
  return out;
}

// ── sessions ────────────────────────────────────────────────────────────────

const sessionFile = (project, site, login) =>
  join(SESSIONS, `${slug(project)}--${slug(site)}--${slug(login)}.json`);

/** Only this user may read it: 0600, and on Windows an ACL with inheritance removed. */
function lock(path, dir = false) {
  chmodSync(path, dir ? 0o700 : 0o600);
  if (process.platform === 'win32')
    execFileSync(
      'icacls',
      [path, '/inheritance:r', '/grant:r', `${userInfo().username}:${dir ? '(OI)(CI)' : ''}F`],
      { stdio: 'ignore' },
    );
}
function writePrivate(file, data) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (dir === SESSIONS) lock(dir, true);
  const tmp = `${file}.${randomBytes(4).toString('hex')}`;
  writeFileSync(tmp, '', { mode: 0o600 });
  lock(tmp);
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

/** Encrypt text. `about` is not secret, but the text opens only with the same `about`. */
export function seal(text, about, key) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(about));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `sealed:v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
}
export function unseal(sealed, about, key) {
  const m = /^sealed:v1:([\w+/=]+)$/.exec(String(sealed));
  if (!m) throw new Error('not sealed');
  const b = Buffer.from(m[1], 'base64');
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(about))
    .setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
function sealKey() {
  if (!existsSync(KEY)) writePrivate(KEY, randomBytes(32).toString('base64'));
  return Buffer.from(readFileSync(KEY, 'utf8'), 'base64');
}

function loadSession(project, site, login, keepHours = 12) {
  const f = sessionFile(project, site, login);
  if (!existsSync(f)) return null;
  try {
    if (Date.now() - statSync(f).mtimeMs <= keepHours * 3_600_000)
      return JSON.parse(unseal(readFileSync(f, 'utf8'), basename(f), sealKey()));
  } catch {}
  rmSync(f); // too old, or not one this computer can open
  return null;
}
const dropSession = (project, site, login) =>
  rmSync(sessionFile(project, site, login), { force: true });

// ── saved logins ────────────────────────────────────────────────────────────

const loginId = (settings, site, login) => [settings.project, site, login].map(slug).join('/');
const about = (id, e) => JSON.stringify([id, e.address, e.signin ?? null, e.user]);
const readLogins = () => (existsSync(LOGINS) ? (readJson(LOGINS).logins ?? {}) : {});
const writeLogins = (logins) =>
  writePrivate(LOGINS, `${JSON.stringify({ format: 'rapid-pm logins v1', logins }, null, 2)}\n`);

/** The origin a password may be typed into, or null. Plain http only on this computer. */
export function loginOrigin(url) {
  try {
    const u = new URL(url);
    const here = ['localhost', '127.0.0.1'].includes(u.hostname);
    return u.protocol === 'https:' || (u.protocol === 'http:' && here) ? u.origin : null;
  } catch {
    return null;
  }
}

/** Apply the form's rows to the saved logins. Errors never repeat what was typed. */
export function editLogins(logins, rows, settings, key, today) {
  const out = { ...logins };
  const saved = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!settings.sites?.[r.site] || !settings.logins?.[r.login])
      throw new Error('that site or login is not in settings.json');
    const id = loginId(settings, r.site, r.login);
    const name = `${settings.sites[r.site].name ?? r.site}, ${settings.logins[r.login]}`;
    if (r.forget) {
      delete out[id];
      continue;
    }
    const user = String(r.user ?? '').trim();
    let password = String(r.password ?? '');
    const old = logins[id];
    if (!password && !old) {
      if (user) throw new Error(`${name}: the password is empty`);
      continue;
    }
    if (!user) throw new Error(`${name}: the email or username is empty`);
    const address = loginOrigin(settings.sites[r.site].url);
    if (!address) throw new Error(`${name}: the site must be an https address`);
    const signin = r.signin ? loginOrigin(r.signin) : undefined;
    if (r.signin && !signin) throw new Error(`${name}: the sign-in page must be an https address`);
    const e = { address, signin: signin === address ? undefined : signin, user };
    if (!password) {
      // An old password is never carried over to a new address: it has to be typed again.
      if (about(id, { ...old, user }) !== about(id, e))
        throw new Error(`${name}: the address changed, so type the password again`);
      if (old.user === user) continue;
      password = unseal(old.password, about(id, old), key);
    }
    out[id] = { ...e, password: seal(password, about(id, e), key), saved: today };
    saved.push(name);
  }
  return { logins: out, saved };
}

/** The saved login for a site, opened. `why` says what stops it from being used. */
export function openLogin(logins, settings, site, login, key) {
  const id = loginId(settings, site, login);
  const e = logins[id];
  if (!e) return { why: 'no saved login' };
  if (e.address !== loginOrigin(settings.sites[site].url))
    return { why: `the saved login is for ${e.address}, not this address: run logins` };
  if (e.refused)
    return { why: `the site refused the saved login on ${e.refused}: run logins to update it` };
  try {
    const password = unseal(e.password, about(id, e), key);
    return { user: e.user, password, origins: [e.address, e.signin].filter(Boolean) };
  } catch {
    return { why: 'the saved login was changed or is from another computer: run logins' };
  }
}

// ── the browser ─────────────────────────────────────────────────────────────

async function chromium() {
  // Its debug log prints every value it types.
  delete process.env.DEBUG;
  const tries = [
    process.env.RAPID_PLAYWRIGHT && resolve(process.env.RAPID_PLAYWRIGHT),
    ...[HOME, process.cwd()].map((d) => {
      try {
        return createRequire(join(d, 'x.js')).resolve('playwright-core');
      } catch {
        return null;
      }
    }),
  ].filter(Boolean);
  for (const t of tries) {
    const m = await import(pathToFileURL(t).href);
    const c = m.chromium ?? m.default?.chromium;
    if (c) return c;
  }
  throw new Error('the browser driver is not installed: run `rapid-pm.mjs setup` once');
}

async function launch(headless, args = []) {
  const c = await chromium();
  const tries = process.env.RAPID_PM_BROWSER
    ? [{ executablePath: process.env.RAPID_PM_BROWSER }]
    : [{ channel: 'chrome' }, { channel: 'msedge' }, {}];
  for (const t of tries) {
    try {
      return await c.launch({ ...t, headless, args });
    } catch (e) {
      if (t === tries.at(-1))
        throw new Error(`no Chrome or Edge could start: ${e.message.split('\n')[0]}`);
    }
  }
}

/** A signed-in context whose scenes cannot write. `free` holds the pages handed to the person. */
async function openContext(browser, settings, site, login, opts = {}) {
  const saved = loadSession(settings.project, site, login, settings.keepHours);
  if (!saved)
    throw new Error(
      `not signed in to ${settings.sites[site].name ?? site} as ${settings.logins[login]}: run signin`,
    );
  const ctx = await browser.newContext({
    storageState: saved.state,
    serviceWorkers: 'block',
    ...opts,
  });
  if (saved.tab) {
    const origin = new URL(settings.sites[site].url).origin;
    await ctx.addInitScript(
      ({ o, t }) => {
        if (location.origin === o && !sessionStorage.length)
          for (const [k, v] of Object.entries(t)) sessionStorage.setItem(k, v);
      },
      { o: origin, t: saved.tab },
    );
  }
  const free = new Set();
  const blocked = new Map();
  await ctx.route('**/*', (route) => {
    const q = route.request();
    let page = null;
    try {
      page = q.frame().page();
    } catch {}
    if (free.has(page) || mayPass(q.method(), q.url(), settings.sites[site].allow))
      return route.continue();
    const b = blocked.get(page) ?? [];
    b.push(`${q.method()} ${new URL(q.url()).host}${new URL(q.url()).pathname}`);
    blocked.set(page, b);
    return route.abort();
  });
  return { ctx, free, blocked };
}

/** Count the site's own calls on a page. Paths only: a query string can carry a token. */
function watch(page, site, blocked, checks = []) {
  const hosts = new Set([new URL(site.url).host, ...(site.hosts ?? [])]);
  const log = { total: 0, failed: [], errors: [], answers: [] };
  const ours = (q) => {
    const u = new URL(q.url());
    return (
      hosts.has(u.host) &&
      ['xhr', 'fetch', 'document'].includes(q.resourceType()) &&
      !(site.ignore ?? []).some((p) => u.pathname.startsWith(p))
    );
  };
  const line = (q, status) => `${q.method()} ${new URL(q.url()).pathname} ${status}`;
  page.on('response', (r) => {
    if (!ours(r.request())) return;
    log.total++;
    if (r.status() >= 400) log.failed.push(line(r.request(), r.status()));
    // Only calls a check names are read. The answer stays in memory; a result keeps just the one value it shows.
    if (checks.some((k) => callMatches(k.call, r.url()))) {
      const a = { url: r.url(), body: undefined, failed: r.ok() ? 0 : r.status() };
      log.answers = [...log.answers.slice(-39), a];
      if (a.failed) return;
      r.json().then(
        (b) => {
          a.body = b;
        },
        () => {},
      );
    }
  });
  page.on('requestfailed', (q) => {
    const why = q.failure()?.errorText ?? '';
    const stopped = (blocked.get(page) ?? []).some(
      (b) => b === `${q.method()} ${new URL(q.url()).host}${new URL(q.url()).pathname}`,
    );
    if (ours(q) && !stopped && !/ERR_ABORTED/.test(why)) log.failed.push(line(q, 'no answer'));
  });
  page.on('pageerror', (e) => log.errors.push(String(e.message).split('\n')[0].slice(0, 160)));
  return log;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Candidates for a target, most specific first. `css=…` is taken as written. */
function targets(page, name, kind) {
  if (name.startsWith('css=')) return [page.locator(name)];
  const whole = new RegExp(`^\\s*${esc(name)}\\s*$`, 'i');
  if (kind === 'field')
    return [
      page.getByLabel(whole),
      page.getByPlaceholder(name),
      page.getByLabel(name),
      page.getByRole('textbox', { name }),
    ];
  if (kind === 'text') return [page.getByText(name)];
  const roles = ['button', 'link', 'tab', 'menuitem', 'option', 'checkbox', 'radio', 'combobox'];
  return [
    ...roles.map((r) => page.getByRole(r, { name: whole })),
    page.getByText(whole),
    ...roles.map((r) => page.getByRole(r, { name })),
    page.getByText(name),
  ];
}
async function find(page, name, kind, ms = STEP_MS) {
  const end = Date.now() + ms;
  for (let look = 1; ; look++) {
    for (const t of targets(page, name, kind)) {
      const n = Math.min(await t.count().catch(() => 0), 8);
      for (let i = 0; i < n; i++)
        if (
          await t
            .nth(i)
            .isVisible()
            .catch(() => false)
        )
          return t.nth(i);
    }
    if (Date.now() > end || (look % 10 === 0 && (await signedOut(page)))) return null;
    await page.waitForTimeout(60);
  }
}

const signedOut = async (page) =>
  /\/(log-?in|sign-?in|auth)(\/|$|\?)/i.test(new URL(page.url()).pathname) ||
  (await page
    .locator('input[type=password]')
    .first()
    .isVisible()
    .catch(() => false));

const visibleNames = (page) =>
  page
    .evaluate(() =>
      [
        ...new Set(
          [
            ...document.querySelectorAll(
              'a,button,[role=tab],[role=button],[role=menuitem],select,input',
            ),
          ]
            .filter((e) => e.getClientRects().length)
            .map(
              (e) =>
                (e.innerText || e.getAttribute('aria-label') || e.placeholder || '')
                  .trim()
                  .split('\n')[0],
            )
            .filter((t) => t && t.length < 60),
        ),
      ].slice(0, 40),
    )
    .catch(() => []);

/** A fetch that fails because this tool stopped it is not the page's fault. */
const pageErrors = (log, stopped) =>
  [...new Set(log.errors)].filter(
    (e) => !(stopped?.length && /failed to fetch|load failed|networkerror|network error/i.test(e)),
  );

/** Play one card's scene on a page. Never throws: what went wrong is the result. */
export async function play(page, card, settings, log, blocked) {
  const t0 = Date.now();
  const done = async (state, extra = {}) => ({
    state,
    ...extra,
    ms: Date.now() - t0,
    api: {
      total: log.total,
      failed: [...new Set(log.failed)],
      blocked: [...new Set(blocked.get(page) ?? [])],
    },
    errors: pageErrors(log, blocked.get(page)),
  });
  let at = 'opening the page';
  try {
    await page.goto(cardUrl(card, settings), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    for (const s of sceneSteps(card, settings)) {
      const [verb, v] = Object.entries(s)[0];
      at = `${verb} ${Array.isArray(v) ? v.join(' = ') : v}`;
      if (verb === 'press') {
        await page.keyboard.press(v);
        continue;
      }
      const name = Array.isArray(v) ? v[0] : v;
      const el = await find(
        page,
        name,
        { fill: 'field', pick: 'field', wait: 'text' }[verb] ?? 'click',
      );
      if (!el) {
        if (await signedOut(page)) return done('signin');
        return done('stopped', { at, near: await visibleNames(page) });
      }
      if (verb === 'click') await el.click({ timeout: STEP_MS });
      if (verb === 'fill') await el.fill(v[1], { timeout: STEP_MS });
      if (verb === 'pick')
        await el.selectOption({ label: v[1] }, { timeout: 2000 }).catch(async () => {
          await el.click({ timeout: STEP_MS });
          const o = await find(page, v[1], 'click');
          if (!o) throw new Error(`no option "${v[1]}"`);
          await o.click({ timeout: STEP_MS });
        });
    }
    at = 'reading the page';
    // Found text ends the wait, so a fast page costs nothing; only a missing line waits the full time.
    const see = await Promise.all(
      card.see.map(async (s) => (s.find ? Boolean(await find(page, s.find, 'text', 8000)) : null)),
    );
    if (!see.includes(true))
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    const check = () => (card.checks ?? []).map((k) => runCheck(k, log.answers));
    // A missing answer is worth waiting for. A wrong one gets 2 s, in case the page asks again.
    for (let n = 0; n < 24; n++) {
      const ks = check();
      if (ks.every((k) => k.ok) || (n >= 8 && ks.every((k) => k.ok !== null))) break;
      await page.waitForTimeout(250);
    }
    if (await signedOut(page)) return done('signin');
    // Outline the text each line was checked against, so the person finds it in the window and the screenshot at once.
    // Blue, not green: finding the words does not make the line right.
    for (const [i, s] of card.see.entries())
      if (see[i])
        await (await find(page, s.find, 'text', 500))
          ?.evaluate((e) => {
            e.style.outline = '3px solid #2563eb';
            e.style.outlineOffset = '2px';
          })
          .catch(() => {});
    const first = card.see.find((_s, i) => see[i]);
    if (first)
      await (await find(page, first.find, 'text', 500))?.scrollIntoViewIfNeeded().catch(() => {});
    return done('ok', { see, checks: check() });
  } catch (e) {
    if (await signedOut(page).catch(() => false)) return done('signin');
    return done('stopped', {
      at: `${at} (${String(e.message).split('\n')[0].slice(0, 120)})`,
      near: await visibleNames(page),
    });
  }
}

// ── commands ────────────────────────────────────────────────────────────────

const args = {};
/** Read the flags when run as a command, so importing this file parses nothing. */
function readArgs(argv) {
  for (const a of argv) {
    const m = a.match(/^--([\w-]+)(?:=([\s\S]*))?$/);
    if (!m) throw new Error(`unknown argument: ${a}`);
    args[m[1]] = m[2] ?? true;
  }
}
const load = (needDeck = true) => {
  if (!args.dir || args.dir === true) throw new Error('--dir=<project folder> is required');
  // A shell does not expand the ~ in --dir=~/…
  const dir = resolve(args.dir.replace(/^~(?=[\\/]|$)/, homedir()));
  const settings = readJson(join(dir, 'settings.json'));
  if (!settings.project) throw new Error('settings.project is missing');
  const f = join(dir, 'deck.json');
  const deck = needDeck ? readJson(f) : existsSync(f) ? readJson(f) : { cards: [] };
  for (const c of [...(deck.cards ?? []), ...(deck.hold ?? [])]) c.id = String(c.id ?? '');
  if (needDeck) {
    const bad = checkDeck(deck, settings);
    if (bad.length) throw new Error(`${bad.length} to fix in the deck:\n  ${bad.join('\n  ')}`);
  }
  return { dir, settings, deck };
};
const results = (dir) => {
  const f = join(dir, 'results.json');
  return existsSync(f) ? readJson(f) : {};
};
/** A result counts only for the card it was run from. */
const cardHash = (c, settings) =>
  createHash('sha256')
    .update(JSON.stringify([c, cardUrl(c, settings), sceneSteps(c, settings)]))
    .digest('hex')
    .slice(0, 12);
const fresh = (dir, deck, settings) => {
  const r = results(dir);
  return Object.fromEntries(
    deck.cards.filter((c) => r[c.id]?.card === cardHash(c, settings)).map((c) => [c.id, r[c.id]]),
  );
};
const pairs = (deck, settings) => {
  if (args.site || args.login)
    return [
      [args.site ?? Object.keys(settings.sites)[0], args.login ?? Object.keys(settings.logins)[0]],
    ];
  const p = [...new Set(deck.cards.map((c) => `${c.site}\n${c.login}`))].map((x) => x.split('\n'));
  return p.length ? p : [[Object.keys(settings.sites)[0], Object.keys(settings.logins ?? {})[0]]];
};

function setup() {
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  // Run inside the folder, so a user name with a space in it never reaches the command line.
  execSync('npm install --prefix . --no-audit --no-fund --ignore-scripts playwright-core@1.60.0', {
    cwd: HOME,
    stdio: 'inherit',
  });
  console.log('Ready. It drives the Chrome or Edge already on this computer.');
}

const who = (settings, site, login) =>
  `${settings.sites[site].name ?? site}, ${settings.logins[login]}`;

const USER = ['input[type=email]', 'input[autocomplete~=username]']
  .concat(
    ['name', 'id'].flatMap((a) => ['user', 'email', 'login'].map((v) => `input[${a}*=${v} i]`)),
  )
  .map((x) => `${x}:not([type=hidden]):not([type=password]):not([type=checkbox]):visible`)
  .join(',');
const ENTER = /^\s*(sign|log) ?in\s*$/i;
const SUBMIT = /^\s*((sign|log) ?in|continue|next|submit)\s*$/i;

/**
 * Type a saved login into the site's own sign-in page, once. The address is checked right before each thing typed.
 * Gives back 'sent', or what got in the way. Browser errors can quote what was typed, so none leave here.
 */
async function typeLogin(page, l) {
  const allowed = () => l.origins.includes(new URL(page.url()).origin);
  const pass = page.locator('input[type=password]:visible');
  let saves = 0;
  page.on('request', (q) => {
    if (q.method() !== 'GET') saves++;
  });
  const enter = async (field) => {
    const before = saves;
    const url = page.url();
    await field.press('Enter');
    await page.waitForTimeout(1200);
    // Some pages ignore Enter. Press the button only if nothing happened: no request, no new page, no password box
    // after the username. Otherwise a password could be tried twice, or sent empty.
    const moved =
      saves !== before || page.url() !== url || (field !== pass && (await pass.count()));
    if (!moved && (await field.isVisible().catch(() => false)))
      await page.getByRole('button', { name: SUBMIT }).first().click({ timeout: 2000 });
  };
  try {
    const end = Date.now() + 20_000;
    let userSent = false;
    let opened = false;
    let away = 0;
    while (Date.now() < end) {
      if (!allowed()) {
        if (++away > 20) return `elsewhere ${new URL(page.url()).origin}`;
      } else if ((await pass.count()) === 1) {
        const known = page.locator(USER).first();
        const form = pass.locator('xpath=ancestor::form[1]');
        const plain = form.locator('input:not([type]):visible,input[type=text]:visible').first();
        const user = (await known.count()) ? known : (await plain.count()) ? plain : null;
        if (user && (await user.isEditable())) await user.fill(l.user, { timeout: 3000 });
        // A handle dies if the page changes, so what was checked is what gets typed into.
        const box = await pass.elementHandle({ timeout: 3000 });
        if (!allowed()) continue;
        await box.fill(l.password, { timeout: 3000 });
        await enter(pass);
        return 'sent';
      } else if (!userSent && (await page.locator(USER).count())) {
        userSent = true;
        const user = page.locator(USER).first();
        await user.fill(l.user, { timeout: 3000 });
        await enter(user);
      } else if (!opened && !userSent) {
        for (const role of ['link', 'button']) {
          const b = page.getByRole(role, { name: ENTER }).first();
          if (!opened && (await b.isVisible().catch(() => false))) {
            opened = true;
            await b.click({ timeout: 3000 });
          }
        }
      }
      await page.waitForTimeout(200);
    }
  } catch {}
  return 'no form';
}

/** Signed in = back on the site, no password box, not on a login address, for three looks in a row. */
async function waitSignedIn(page, origin, ms, typed = false) {
  const end = Date.now() + ms;
  let asked = typed;
  let calm = 0;
  while (calm < 3) {
    if (Date.now() > end) return false;
    await page.waitForTimeout(typed ? 250 : 700);
    const out = new URL(page.url()).origin !== origin || (await signedOut(page));
    if (out) asked = true;
    // A site that never asked may just be slow to show its login, so give it longer.
    calm = out ? 0 : calm + (asked ? 1 : 0.25);
  }
  return true;
}

async function keepSession(ctx, page, settings, site, login) {
  const state = await ctx.storageState({ indexedDB: true });
  const tab = await page.evaluate(() => ({ ...sessionStorage }));
  const f = sessionFile(settings.project, site, login);
  writePrivate(f, seal(JSON.stringify({ state, tab }), basename(f), sealKey()));
  console.log(`signed in: ${who(settings, site, login)} (kept ${settings.keepHours ?? 12} h)`);
}

/** Sign in with the saved login and no window. Gives back 'in', 'more' (a code or another step is wanted) or 'no'. */
async function signinSaved(settings, site, login) {
  const l = openLogin(readLogins(), settings, site, login, sealKey());
  const name = who(settings, site, login);
  if (l.why) {
    console.log(`${name}: ${l.why}`);
    return 'no';
  }
  const browser = await launch(true);
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(settings.sites[site].url, { waitUntil: 'domcontentloaded' });
    const typed = await typeLogin(page, l);
    if (typed !== 'sent') {
      console.log(
        typed.startsWith('elsewhere')
          ? `${name}: this site signs people in at ${typed.slice(10)}, which the saved login does not cover. If that is right, the person can add it in logins.`
          : `${name}: no sign-in form the saved login fits`,
      );
      return 'no';
    }
    const origin = new URL(settings.sites[site].url).origin;
    const asks = () => page.locator('input[type=password]:visible').count();
    // Past the password box but not in yet is usually a code, so that gets less time than a slow answer.
    if (
      (await waitSignedIn(page, origin, 8000, true)) ||
      ((await asks()) && (await waitSignedIn(page, origin, 12_000, true)))
    ) {
      await keepSession(ctx, page, settings, site, login);
      return 'in';
    }
    if (await asks()) {
      // Tried once and not again until it is saved anew: repeated tries lock accounts.
      const logins = readLogins();
      logins[loginId(settings, site, login)].refused = new Date().toISOString().slice(0, 10);
      writeLogins(logins);
      console.log(`${name}: the site did not accept the saved login. Run logins to update it.`);
      return 'no';
    }
    console.log(`${name}: the site wants one more step, such as a code`);
    return 'more';
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Before playing: sign in anything that has a saved login and no session. */
async function ensureSignedIn(settings, list) {
  for (const [site, login] of list)
    if (
      settings.sites[site] &&
      settings.logins?.[login] &&
      !loadSession(settings.project, site, login, settings.keepHours) &&
      readLogins()[loginId(settings, site, login)]
    )
      await signinSaved(settings, site, login);
}

async function signin() {
  const { settings, deck } = load(false);
  for (const [site, login] of pairs(deck, settings)) {
    if (!settings.sites[site] || !settings.logins?.[login])
      throw new Error(`no site "${site}" or login "${login}" in settings.json`);
    if (!args.again && loadSession(settings.project, site, login, settings.keepHours)) {
      console.log(`already signed in: ${who(settings, site, login)}`);
      continue;
    }
    const tried = await signinSaved(settings, site, login);
    if (tried === 'in') continue;
    const browser = await launch(false);
    try {
      const ctx = await browser.newContext({ viewport: null });
      const page = await ctx.newPage();
      console.log(
        `Sign in as ${settings.logins[login]} in the window that opened. Nothing typed there is recorded.`,
      );
      await page.goto(settings.sites[site].url);
      if (tried === 'more') {
        const l = openLogin(readLogins(), settings, site, login, sealKey());
        if (!l.why) await typeLogin(page, l);
      }
      const origin = new URL(settings.sites[site].url).origin;
      if (!(await waitSignedIn(page, origin, 10 * 60_000)))
        throw new Error('nobody signed in within 10 minutes');
      await keepSession(ctx, page, settings, site, login);
    } finally {
      await browser.close().catch(() => {});
    }
  }
}

/** The form. What is typed goes from the person's browser to this process to the encrypted file, and nowhere else. */
async function logins() {
  const { settings } = load(false);
  const rows = () => {
    const all = readLogins();
    return Object.keys(settings.sites).flatMap((site) =>
      Object.keys(settings.logins ?? {}).map((login) => {
        const e = all[loginId(settings, site, login)];
        return {
          site,
          login,
          name: who(settings, site, login),
          address: loginOrigin(settings.sites[site].url),
          signin: e?.signin ?? '',
          user: e?.user ?? '',
          saved: e?.saved ?? '',
          refused: e?.refused ?? '',
        };
      }),
    );
  };
  if (args.list) {
    for (const r of rows())
      console.log(
        `${r.name}: ${r.saved ? `saved ${r.saved}${r.refused ? `, refused ${r.refused}` : ''}` : 'not saved'}`,
      );
    return;
  }
  if (!rows().length) throw new Error('settings.json needs at least one site and one login');
  let finish;
  const submitted = new Promise((ok) => {
    finish = ok;
  });
  const { url, server } = await localPage(
    Number(args.port ?? 4651),
    ({ method, path, body, send }) => {
      if (method === 'GET' && path === '/')
        return send(
          200,
          renderLogins({ project: settings.project, rows: rows() }),
          'text/html; charset=utf-8',
        );
      if (method !== 'POST' || path !== '/save')
        return send(404, { ok: false, error: 'not found' });
      const today = new Date().toISOString().slice(0, 10);
      const r = editLogins(readLogins(), body.rows, settings, sealKey(), today);
      writeLogins(r.logins);
      // A session from the old login must not outlive it.
      for (const x of body.rows)
        if (x.forget || x.password) dropSession(settings.project, x.site, x.login);
      send(200, { ok: true });
      finish(r.saved);
    },
  );
  console.log(`Logins form: ${url}`);
  if (!args['no-open']) openInBrowser(url);
  const timer = setTimeout(() => finish(null), 30 * 60_000);
  const saved = await submitted;
  clearTimeout(timer);
  await new Promise((ok) => setTimeout(ok, 300));
  server.close();
  server.closeAllConnections();
  if (!saved) throw new Error('the form was open for 30 minutes and nothing was saved');
  console.log(saved.length ? `SAVED ${saved.join('; ')}` : 'SAVED no new logins');
  await ensureSignedIn(
    settings,
    rows().map((r) => [r.site, r.login]),
  );
}

function signout() {
  const { settings } = load(false);
  const mine = existsSync(SESSIONS)
    ? readdirSync(SESSIONS).filter((f) => f.startsWith(`${slug(settings.project)}--`))
    : [];
  for (const f of mine) rmSync(join(SESSIONS, f));
  console.log(`deleted ${mine.length} saved session(s)`);
  if (!args.logins) return;
  const all = Object.entries(readLogins());
  const rest = all.filter(([id]) => !id.startsWith(`${slug(settings.project)}/`));
  if (rest.length < all.length) writeLogins(Object.fromEntries(rest));
  console.log(`deleted ${all.length - rest.length} saved login(s)`);
}

async function map() {
  const { settings, deck } = load(false);
  const [site, login] = pairs(deck, settings)[0];
  await ensureSignedIn(settings, [[site, login]]);
  const browser = await launch(true);
  try {
    const { ctx } = await openContext(browser, settings, site, login);
    const page = await ctx.newPage();
    await page.goto(settings.sites[site].url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    if (await signedOut(page)) throw new Error('signed out: run signin');
    const links = await page.evaluate(() =>
      [...document.querySelectorAll('a[href]')]
        .filter((a) => a.origin === location.origin)
        .map(
          (a) =>
            `${a.pathname}\t${(a.innerText || a.getAttribute('aria-label') || '').trim().split('\n')[0]}`,
        ),
    );
    console.log([...new Set(links)].join('\n'));
    console.log(`\nAlso on the page: ${(await visibleNames(page)).join(' | ')}`);
  } finally {
    await browser.close();
  }
}

async function run() {
  const { dir, settings, deck } = load();
  const only = args.only ? String(args.only).split(',') : null;
  const todo = deck.cards.filter((c) => hasScene(c) && (!only || only.includes(String(c.id))));
  mkdirSync(join(dir, 'shots'), { recursive: true });
  const all = results(dir);
  const t0 = Date.now();
  const playAll = async (cards) => {
    const browser = await launch(true);
    try {
      const ctxs = new Map();
      for (const c of cards) {
        const k = `${c.site}\n${c.login}`;
        if (!ctxs.has(k))
          ctxs.set(
            k,
            await openContext(browser, settings, c.site, c.login, {
              viewport: { width: 1360, height: 850 },
            }),
          );
      }
      const queue = [...cards];
      const worker = async () => {
        for (let c = queue.shift(); c; c = queue.shift()) {
          const { ctx, blocked } = ctxs.get(`${c.site}\n${c.login}`);
          const page = await ctx.newPage();
          const log = watch(page, settings.sites[c.site], blocked, c.checks);
          const r = await play(page, c, settings, log, blocked);
          if (r.state !== 'signin') {
            r.shot = `shots/${c.id}.jpg`;
            await page
              .screenshot({ path: join(dir, r.shot), type: 'jpeg', quality: 80 })
              .catch(() => delete r.shot);
          }
          r.card = cardHash(c, settings);
          r.when = new Date().toISOString();
          all[c.id] = r;
          await page.close();
          const s = suggest(c, r);
          console.log(
            `${r.state.padEnd(8)} ${c.id} ${c.title} [${(r.ms / 1000).toFixed(1)}s, ${r.api.total} calls] ${s.verdict === 'good' ? 'suggest good' : s.reason}`,
          );
          if (r.at)
            console.log(
              `         stopped at: ${r.at}\n         on the page: ${r.near.join(' | ')}`,
            );
          for (const [k, v] of [
            ['failed', r.api.failed],
            ['stopped, would write', r.api.blocked],
            ['page error', r.errors],
          ])
            if (v.length) console.log(`         ${k}: ${v.slice(0, 5).join(', ')}`);
          const miss = c.see.filter((_, i) => r.see?.[i] === false).map((x) => x.find);
          if (miss.length) console.log(`         not found: ${miss.join(', ')}`);
          for (const [i, k] of (r.checks ?? []).entries())
            console.log(
              `         ${k.ok ? 'pass' : k.ok === false ? 'FAIL' : 'not seen'}: ${c.checks[i].text} [${k.got}]`,
            );
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(Number(args.workers ?? 6), cards.length) }, worker),
      );
    } finally {
      await browser.close();
    }
  };
  if (todo.length) {
    const logins = (cards) =>
      [...new Set(cards.map((c) => `${c.site}\n${c.login}`))].map((x) => x.split('\n'));
    await ensureSignedIn(settings, logins(todo));
    await playAll(todo);
    // The site can end a session early. With a saved login that costs one more sign-in, not the person's time.
    const out = todo.filter(
      (c) =>
        all[c.id].state === 'signin' && readLogins()[loginId(settings, c.site, c.login)]?.password,
    );
    if (out.length) {
      for (const [site, login] of logins(out)) dropSession(settings.project, site, login);
      await ensureSignedIn(settings, logins(out));
      const again = out.filter((c) =>
        loadSession(settings.project, c.site, c.login, settings.keepHours),
      );
      if (again.length) await playAll(again);
    }
    writeFileSync(join(dir, 'results.json'), JSON.stringify(all, null, 1));
  }
  console.log(
    `${todo.length} scene(s) in ${((Date.now() - t0) / 1000).toFixed(1)}s; ${deck.cards.length - deck.cards.filter(hasScene).length} by hand; ${(deck.hold ?? []).length} held`,
  );
}

function openInBrowser(url) {
  const [cmd, a] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : process.env.WSL_DISTRO_NAME
          ? ['cmd.exe', ['/c', 'start', '', url]]
          : ['xdg-open', [url]];
  spawn(cmd, a, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

/** The visible window Review uses. One per login; the next card is played in a background tab, so it is ready. */
function reviewer(settings, deck) {
  let browser = null;
  let starting = null;
  const ctxs = new Map();
  const tabs = new Map(); // card id -> { page, log, blocked, free, result: Promise }
  const anew = new Map(); // site and login -> the sign-in under way
  const start = (screen) => {
    if (browser?.isConnected()) return browser;
    starting ??= (async () => {
      const w = Math.max(700, Math.round((screen?.w ?? 1600) * 0.58));
      const b = await launch(false, [
        `--window-size=${w},${screen?.h ?? 900}`,
        `--window-position=${(screen?.x ?? 0) + (screen?.w ?? 1600) - w},${screen?.y ?? 0}`,
      ]);
      b.on('disconnected', () => {
        browser = null;
        ctxs.clear();
        tabs.clear();
      });
      browser = b;
      return b;
    })().finally(() => {
      starting = null;
    });
    return starting;
  };
  const context = async (c, screen) => {
    const b = await start(screen);
    const k = `${c.site}\n${c.login}`;
    await anew.get(k)?.catch(() => {}); // a sign-in under way: wait for it, not the old session
    if (!ctxs.has(k)) {
      const made = (async () => {
        // No session, or one too old: sign in with the saved login first, with no window.
        await ensureSignedIn(settings, [[c.site, c.login]]);
        const o = await openContext(b, settings, c.site, c.login, { viewport: null });
        // A blank tab to open the window with. It closes as soon as the first card's tab is there.
        const home = await o.ctx.newPage();
        const cdp = await o.ctx.newCDPSession(home);
        const { targetInfo } = await cdp.send('Target.getTargetInfo');
        return {
          ...o,
          home,
          cdp: await b.newBrowserCDPSession(),
          id: targetInfo.browserContextId,
        };
      })();
      // Not kept when it fails, so Review works once the person is signed in, with no restart.
      made.catch(() => ctxs.get(k) === made && ctxs.delete(k));
      ctxs.set(k, made);
    }
    return ctxs.get(k);
  };
  /** Sign in anew with the saved login: once, however many tabs found the site signed out. */
  const signInAgain = (c) => {
    const k = `${c.site}\n${c.login}`;
    if (!readLogins()[loginId(settings, c.site, c.login)]?.password) return false;
    if (!anew.has(k))
      anew.set(
        k,
        (async () => {
          dropSession(settings.project, c.site, c.login);
          ctxs.delete(k);
          await ensureSignedIn(settings, [[c.site, c.login]]);
          return Boolean(loadSession(settings.project, c.site, c.login, settings.keepHours));
        })().finally(() => anew.delete(k)),
      );
    return anew.get(k);
  };
  /** Put a new window where the person had the old one. */
  const sameWindow = async (from, to, cdp) => {
    try {
      const at = async (p) =>
        cdp.send('Browser.getWindowForTarget', {
          targetId: (await (await p.context().newCDPSession(p)).send('Target.getTargetInfo'))
            .targetInfo.targetId,
        });
      const { bounds } = await at(from);
      if (bounds.windowState === 'minimized') return;
      await cdp.send('Browser.setWindowBounds', {
        windowId: (await at(to)).windowId,
        bounds: bounds.windowState === 'normal' ? bounds : { windowState: bounds.windowState },
      });
    } catch {}
  };
  /** A tab that does not take the focus from what the person is looking at. */
  const tab = async (o) => {
    // Every tab was closed, so there is no window to put a background tab in.
    if (!o.ctx.pages().length) return o.ctx.newPage();
    const opened = o.ctx.waitForEvent('page', { timeout: 10_000 });
    await o.cdp.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId: o.id,
      background: true,
    });
    const page = await opened;
    if (!o.home.isClosed()) await o.home.close().catch(() => {});
    return page;
  };
  // One tab is opened at a time, so "the page that just opened" is always ours.
  let line = Promise.resolve();
  const inLine = (f) => {
    const p = line.then(f);
    line = p.catch(() => {});
    return p;
  };
  /** The card's tab in its site's window, watched. */
  const open = async (c, screen, t) => {
    const o = await context(c, screen);
    const page = await tab(o);
    const log = watch(page, settings.sites[c.site], o.blocked, c.checks);
    return Object.assign(t, { page, log, free: o.free, blocked: o.blocked, cdp: o.cdp });
  };
  const ready = (c, screen) => {
    const have = tabs.get(c.id);
    if (have && !have.page.isClosed()) return Promise.resolve(have);
    return inLine(async () => {
      const again = tabs.get(c.id);
      if (again && !again.page.isClosed()) return again;
      const t = await open(c, screen, {});
      t.result = play(t.page, c, settings, t.log, t.blocked).then(async (r) => {
        // The site ended the session early (a dev site may keep one only an hour). With a saved
        // login that costs one sign-in with no window and a replay, not the person's time.
        if (r.state !== 'signin' || t.page.isClosed() || !(await signInAgain(c))) return r;
        const old = t.page;
        await inLine(() => open(c, screen, t));
        await sameWindow(old, t.page, t.cdp);
        await old
          .context()
          .close()
          .catch(() => {});
        return play(t.page, c, settings, t.log, t.blocked);
      });
      tabs.set(c.id, t);
      return t;
    });
  };
  const byId = (id) => deck.cards.find((c) => String(c.id) === String(id) && hasScene(c));
  return {
    async review(id, next, screen) {
      const c = byId(id);
      if (!c) throw new Error('this card has no scene');
      const old = tabs.get(c.id);
      if (old?.shown) tabs.delete(c.id);
      const gone = (e) => {
        throw /has been closed|Target closed/i.test(e.message)
          ? new Error('the window was closed')
          : e;
      };
      const t = await ready(c, screen).catch(gone);
      await t.page.bringToFront().catch(gone);
      // Only now, so the window always has a tab and stays where the person put it.
      if (old && old !== t) await old.page.close().catch(() => {});
      const shown = t.page;
      const r = await t.result;
      if (t.page.isClosed()) throw new Error('the window was closed');
      if (t.page !== shown) await t.page.bringToFront().catch(() => {}); // signed in anew, in a new window
      t.shown = true;
      t.free.add(t.page); // from here the clicks are the person's own
      for (const [k, o] of tabs)
        if (k !== c.id && o.shown) {
          tabs.delete(k);
          o.page.close().catch(() => {});
        }
      const n = byId(next);
      if (n) ready(n, screen).catch(() => {});
      return r;
    },
    live(id) {
      const t = tabs.get(id);
      return t && !t.page.isClosed()
        ? {
            total: t.log.total,
            failed: [...new Set(t.log.failed)],
            errors: pageErrors(t.log, t.blocked.get(t.page)),
            checks: (byId(id)?.checks ?? []).map((k) => runCheck(k, t.log.answers)),
          }
        : null;
    },
    async shot(id, path) {
      const t = tabs.get(id);
      if (!t?.shown || t.page.isClosed()) return false;
      await t.page.screenshot({ path, type: 'jpeg', quality: 80 });
      return true;
    },
    /** Close every live window, also one still opening. Review works again after. */
    async close() {
      const b = browser ?? (await starting?.catch(() => null));
      await b?.close().catch(() => {});
      return Boolean(b);
    },
  };
}

/** Check a submitted body against the deck it was shown for. */
export function readAnswers(body, deck, settings) {
  if (body?.deck !== deckHash(deck, settings))
    throw new Error('the deck changed since this page was opened: reload it');
  const ids = new Map(deck.cards.map((c) => [String(c.id), c]));
  const cards = (Array.isArray(body.cards) ? body.cards : []).map((a) => {
    const c = ids.get(String(a.id));
    if (!c) throw new Error(`unknown card ${a.id}`);
    if (!['good', 'bad', 'back', 'skip'].includes(a.verdict))
      throw new Error(`unknown answer for ${a.id}`);
    const wrong = (Array.isArray(a.wrong) ? a.wrong : []).filter(
      (i) => Number.isInteger(i) && c.see[i],
    );
    const note = String(a.note ?? '')
      .trim()
      .slice(0, 4000);
    if (a.verdict === 'bad' && !note && !wrong.length)
      throw new Error(`"${c.title}" is Bad with nothing said about why`);
    if (a.verdict === 'back' && !note)
      throw new Error(`"${c.title}" needs a reason to be pushed back`);
    // The lines the site proved, as the page saw them. The rest the person judged by eye.
    const proven = (Array.isArray(a.proven) ? a.proven : []).filter(
      (i) => Number.isInteger(i) && c.see[i] && !wrong.includes(i),
    );
    return { id: c.id, title: c.title, verdict: a.verdict, wrong, note, proven };
  });
  if (cards.length !== ids.size || new Set(cards.map((c) => c.id)).size !== ids.size)
    throw new Error('every card needs one answer');
  // A held card needs no answer. Bad and Push back need a reason: there is no test to point at.
  const held = new Map((deck.hold ?? []).map((c) => [String(c.id), c]));
  for (const a of Array.isArray(body.hold) ? body.hold : []) {
    const c = held.get(String(a.id));
    if (!c) throw new Error(`unknown card ${a.id}`);
    held.delete(String(a.id));
    if (!['good', 'bad', 'back'].includes(a.verdict)) throw new Error(`unknown answer for ${a.id}`);
    const note = String(a.note ?? '')
      .trim()
      .slice(0, 4000);
    if (a.verdict === 'bad' && !note)
      throw new Error(`"${c.title}" is Bad with nothing said about why`);
    if (a.verdict === 'back' && !note)
      throw new Error(`"${c.title}" needs a reason to be pushed back`);
    cards.push({ id: c.id, title: c.title, verdict: a.verdict, wrong: [], note });
  }
  return cards;
}

/** A page on this computer only: loopback, a random key in the path, and no other site may call it. */
async function localPage(port, handle) {
  const key = randomBytes(12).toString('hex');
  const server = createServer(async (req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, {
        'content-type': type,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const here = server.address().port;
    const hosts = [`127.0.0.1:${here}`, `localhost:${here}`];
    const { pathname } = new URL(req.url, 'http://x');
    const origin = req.headers.origin;
    if (
      !hosts.includes(req.headers.host) ||
      !pathname.startsWith(`/${key}/`) ||
      (origin && !hosts.some((h) => origin === `http://${h}`))
    )
      return send(404, { ok: false, error: 'not found' });
    const path = pathname.slice(key.length + 1);
    try {
      if (req.method === 'GET') return await handle({ method: 'GET', path, send });
      if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] ?? ''))
        return send(405, { ok: false, error: 'not allowed' });
      let raw = '';
      for await (const d of req) {
        raw += d;
        if (raw.length > 1e6) return send(413, { ok: false, error: 'too large' });
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new Error('not JSON'); // the parser's own message quotes the text
      }
      await handle({ method: 'POST', path, body, send });
    } catch (e) {
      return send(400, { ok: false, error: String(e.message).split('\n')[0] });
    }
  });
  await new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', ok)).catch(
    async (e) => {
      if (e.code !== 'EADDRINUSE') throw e;
      await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    },
  );
  return { url: `http://127.0.0.1:${server.address().port}/${key}/`, server };
}

async function serve() {
  const { dir, settings, deck } = load();
  await ensureSignedIn(settings, pairs(deck, settings));
  const rev = reviewer(settings, deck);
  const hash = deckHash(deck, settings);
  mkdirSync(join(dir, 'shots'), { recursive: true });
  // A Bad screenshot from an earlier round must not be read as this round's.
  for (const f of readdirSync(join(dir, 'shots')))
    if (f.endsWith('-bad.jpg')) rmSync(join(dir, 'shots', f));
  const { url } = await localPage(
    Number(args.port ?? 4650),
    async ({ method, path, body, send }) => {
      if (method === 'GET') {
        if (path === '/') {
          const rs = fresh(dir, deck, settings);
          return send(
            200,
            renderPage({
              settings: {
                project: settings.project,
                sites: settings.sites,
                logins: settings.logins,
                columns: settings.columns,
              },
              cards: deck.cards.map((c) => ({
                ...c,
                url: cardUrl(c, settings),
                scene: hasScene(c),
                result: rs[c.id] ?? null,
                suggestion: suggest(c, rs[c.id]),
                next: nextColumn(c, settings),
                column: cardColumn(c, settings),
              })),
              hold: (deck.hold ?? []).map((c) => ({
                ...c,
                next: nextColumn(c, settings),
                column: cardColumn(c, settings),
              })),
              hash,
            }),
            'text/html; charset=utf-8',
          );
        }
        const s = path.match(/^\/shots\/([\w-]+)\.jpg$/);
        if (s && existsSync(join(dir, 'shots', `${s[1]}.jpg`)))
          return send(200, readFileSync(join(dir, 'shots', `${s[1]}.jpg`)), 'image/jpeg');
        const l = path.match(/^\/live\/([\w-]+)$/);
        if (l) return send(200, { ok: true, live: rev.live(l[1]) });
        return send(404, { ok: false, error: 'not found' });
      }
      if (path === '/review')
        return send(200, {
          ok: true,
          result: await rev.review(String(body.id), String(body.next ?? ''), body.screen),
        });
      if (path === '/close-reviews') return send(200, { ok: true, closed: await rev.close() });
      if (path === '/shot' && deck.cards.some((c) => c.id === body.id))
        return send(200, { ok: await rev.shot(body.id, join(dir, 'shots', `${body.id}-bad.jpg`)) });
      if (path === '/decisions') {
        const cards = readAnswers(body, deck, settings);
        for (const c of cards) {
          const f = `shots/${c.id}-bad.jpg`;
          if (['bad', 'back'].includes(c.verdict) && existsSync(join(dir, f)))
            c.shot = join(dir, f);
        }
        writeFileSync(
          join(dir, 'decisions.json'),
          JSON.stringify({ deck: hash, at: new Date().toISOString(), cards }, null, 1),
        );
        const n = (v) => cards.filter((c) => c.verdict === v).length;
        send(200, { ok: true, good: n('good'), bad: n('bad'), back: n('back'), skip: n('skip') });
        console.log(
          `DECISIONS ${n('good')} good, ${n('bad')} bad, ${n('back')} pushed back, ${n('skip')} skip -> ${join(dir, 'decisions.json')}`,
        );
        await rev.close();
        setTimeout(() => process.exit(0), 300);
        return;
      }
      return send(404, { ok: false, error: 'not found' });
    },
  );
  console.log(`Rapid PM: ${url}`);
  if (!args['no-open']) openInBrowser(url);
}

const postedFile = (dir) => join(dir, 'posted.json');
function answered() {
  const { dir, settings, deck } = load();
  const decisions = readJson(join(dir, 'decisions.json'));
  if (decisions.deck !== deckHash(deck, settings))
    throw new Error('these answers are for an older deck');
  const p = existsSync(postedFile(dir)) ? readJson(postedFile(dir)) : {};
  return { dir, settings, deck, decisions, posted: p.at === decisions.at ? p.ids : [] };
}
function showPlan() {
  const a = answered();
  console.log(JSON.stringify(plan(a.decisions, a.deck, a.settings, a.posted), null, 1));
}
function markPosted() {
  const a = answered();
  if (![...a.deck.cards, ...(a.deck.hold ?? [])].some((c) => String(c.id) === String(args.id)))
    throw new Error('--id must be a card in the deck');
  writeFileSync(
    postedFile(a.dir),
    JSON.stringify({ at: a.decisions.at, ids: [...new Set([...a.posted, String(args.id)])] }),
  );
}

const commands = {
  setup,
  logins,
  signin,
  signout,
  map,
  check: () => {
    const { deck } = load();
    console.log(
      `deck is good: ${deck.cards.length} to test (${deck.cards.filter(hasScene).length} with a scene), ${(deck.hold ?? []).length} held`,
    );
  },
  run,
  serve,
  plan: showPlan,
  posted: markPosted,
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = commands[process.argv[2]];
  if (!cmd) {
    console.error(`usage: rapid-pm.mjs ${Object.keys(commands).join('|')} --dir=<project folder>`);
    process.exit(2);
  }
  try {
    readArgs(process.argv.slice(3));
    await cmd();
  } catch (e) {
    console.error(`rapid-pm: ${e.message}`);
    process.exit(1);
  }
}
