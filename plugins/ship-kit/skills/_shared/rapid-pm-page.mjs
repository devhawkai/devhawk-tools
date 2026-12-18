/**
 * The pages rapid-pm serves: the card test page and the logins form.
 * All card text reaches the page as JSON and is set as text, never as markup.
 */
const CSS = `
:root{--bg:#fff;--fg:#1a1a1a;--muted:#666;--line:#e3e3e3;--soft:#f6f6f6;--pass:#1b7f3b;--fail:#b42318;--manual:#9a6700;--warn:#6941c6}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#eee;--muted:#aaa;--line:#333;--soft:#1d1d1d;--pass:#4ade80;--fail:#f87171;--manual:#fbbf24;--warn:#a78bfa}}
*{box-sizing:border-box}[hidden]{display:none!important}body{background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;margin:0 auto;max-width:960px;padding:0 16px}
button,textarea{font:inherit;color:var(--fg)}button{cursor:pointer;background:transparent;border:1px solid var(--line);border-radius:4px;padding:5px 14px}button:hover:not(:disabled){border-color:var(--muted)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--fg);outline-offset:1px}a{color:inherit}h1,h2,h3,h4,p,ol,ul{margin:0}.muted{color:var(--muted)}.small{font-size:13px}.mono{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all}
.PASS{color:var(--pass)}.FAIL{color:var(--fail)}.MANUAL{color:var(--manual)}.WARN{color:var(--warn)}.v{white-space:nowrap;font-weight:600;font-size:12px;padding:1px 6px;border-radius:4px;border:1px solid currentColor}
.topbar{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 0 8px}.topbar>div{display:flex;align-items:baseline;justify-content:space-between;gap:4px 16px;flex-wrap:wrap}.topbar h1{font-size:22px;line-height:1.2}
.prog{display:flex;gap:3px;margin-top:8px}.prog i{flex:1;height:5px;border-radius:2px;background:var(--line)}.prog i.good{background:var(--pass)}.prog i.bad{background:var(--fail)}.prog i.back{background:var(--manual)}.prog i.skip{background:var(--muted)}
.item{border-bottom:1px solid var(--line);scroll-margin-top:76px}.row{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}.row:focus{outline:0}.row .t{flex:1 1 260px;min-width:0;font-size:inherit}.row .n{color:var(--muted);width:1.6em;flex:none;font-variant-numeric:tabular-nums}.at .row .n{color:var(--fg);font-weight:700}
.item:not(.held)>.row{padding:18px 0 8px}.item:not(.held) .t{font-size:19px;font-weight:650;line-height:1.3}.item:not(.held)>.body{display:grid;gap:14px;padding:0 0 24px}
.held>.row{padding:6px 0}.tog{display:flex;gap:10px;flex:1 1 260px;min-width:0;border:0;border-radius:0;padding:4px 0;text-align:left}.tog::before{content:'\\25B8';color:var(--muted);width:.8em;flex:none}.held.open .tog::before{content:'\\25BE'}.held.open .t{font-weight:650}
.held>.body{display:none;gap:12px;padding:2px 0 18px 22px}.held.open>.body{display:grid}.held.open>.row .opts{display:none}.under .why{padding:0 0 10px 22px}.why{display:grid;gap:4px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid var(--line);padding:6px 10px 6px 0;vertical-align:top;text-align:left}td:first-child{width:1%}td.mono{word-break:normal;overflow-wrap:anywhere}.ev{display:grid;gap:3px}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0}dt{color:var(--muted);font-size:13px;font-weight:600;padding-top:1px}dd{margin:0}.where{display:flex;gap:6px 14px;flex-wrap:wrap;align-items:center}
.review{font-weight:650;font-size:16px;padding:9px 22px;background:var(--fg);color:var(--bg);border-color:var(--fg)}.act{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
h4{font-size:13px;color:var(--muted);font-weight:600;margin-bottom:4px}.do{padding-left:1.4em}.do li{padding:1px 0}.see{list-style:none;padding:0;display:grid;gap:4px}.miss{padding:3px 10px 0}.miss:empty{display:none}kbd{font:11px ui-monospace,monospace;opacity:.55;margin-left:7px;font-weight:400}
.see button{display:flex;gap:10px;width:100%;text-align:left;padding:7px 10px;align-items:baseline}.see button .w{flex:1}.see button .s{font-size:12px;font-weight:600;white-space:nowrap}.see button[aria-pressed=true]{border-color:var(--fail);color:var(--fail)}.see button[aria-pressed=true] .w{text-decoration:line-through}
.more{margin-top:6px}.more .in{display:grid;gap:8px;padding:2px 0 4px}
.decide{display:grid;gap:8px;padding:10px;border:1px solid var(--line);border-radius:6px}.big{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.big [data-v]{min-width:84px;padding:7px 16px;font-weight:600}
.opts{display:flex;gap:4px;flex:none}.opt{display:flex;gap:5px;align-items:center;border:1px solid var(--line);border-radius:4px;padding:3px 9px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}.opt:hover{border-color:var(--muted)}.opt input{margin:0;accent-color:currentColor}.opt:focus-within{outline:2px solid var(--fg);outline-offset:1px}
[data-v=good][data-on=true]{background:var(--pass);border-color:var(--pass);color:var(--bg)}[data-v=bad][data-on=true]{background:var(--fail);border-color:var(--fail);color:var(--bg)}[data-v=back][data-on=true]{background:var(--manual);border-color:var(--manual);color:var(--bg)}[data-v=skip][data-on=true]{background:var(--muted);border-color:var(--muted);color:var(--bg)}
[data-suggested=true]:not([data-on=true]){border:1px dashed var(--pass);color:var(--pass)}.big [data-suggested=true]:not([data-on=true]){border-width:2px}[data-v=bad][data-suggested=true]:not([data-on=true]){border-color:var(--fail);color:var(--fail)}textarea{width:100%;min-height:2.6em;resize:vertical;background:transparent;border:1px solid var(--line);border-radius:4px;padding:6px 8px}
.shot{display:block;width:100%;border:1px solid var(--line);border-radius:4px}details summary{cursor:pointer;color:var(--muted);font-size:13px}details[open] summary{margin-bottom:6px}blockquote{margin:0 0 6px;padding-left:10px;border-left:2px solid var(--line)}
.hold{padding:20px 0}.hold h2{font-size:16px;margin-bottom:6px}
.submitbar{position:sticky;bottom:0;background:var(--bg);border-top:1px solid var(--line);padding:10px 0;display:flex;gap:8px 12px;align-items:center;flex-wrap:wrap}.submitbar #submit{font-weight:650}.submitbar #submit.ready{background:var(--fg);color:var(--bg);border-color:var(--fg)}
`;

/**
 * Each acceptance line of a tested card with what backs it. proven: everything linked to it held. not: something did
 * not. look: nothing linked, the page never showed it, or a call failed, so a person checks. Also sent to the browser as source.
 */
export function acceptance(card, r) {
  // A page with a failed call can still show the right words around a wrong number.
  const clean = !r?.api?.failed?.length && !r?.errors?.length;
  return card.see.map((s, i) => {
    const by = [];
    if (s.find)
      by.push({ ok: r?.see?.[i] ?? null, text: `the page shows "${s.find}"`, find: s.find });
    (card.checks ?? []).forEach((k, n) => {
      if (k.for === i + 1)
        by.push({
          ok: r?.checks?.[n]?.ok ?? null,
          text: k.text,
          check: k,
          got: r?.checks?.[n]?.got,
        });
    });
    const state = by.some((b) => b.ok === false)
      ? 'not'
      : by.length && by.every((b) => b.ok) && clean
        ? 'proven'
        : 'look';
    return { text: s.text, state, by };
  });
}

/** Runs in the browser. Self-contained: it is sent as source. */
function client(D) {
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    return e;
  };
  const S = D.settings;
  const BACK = S.columns.back || S.columns.bad;
  const KEY = `rapid-pm:${S.project}:${D.hash}`;
  let A = {};
  try {
    A = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {}
  const ans = (c) => {
    A[c.id] ??= { v: '', note: '', wrong: [] };
    return A[c.id];
  };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(A));
    } catch {}
  };
  const post = async (path, body) => {
    const r = await fetch(`.${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!j.ok && j.error) throw new Error(j.error);
    return j;
  };
  // Problems first, then what needs an eye, then what is proven. A fault near the end of a long review is the one most
  // often missed, and a rare one among many passes more so. Sorted once: cards never jump while the person works.
  const rank = (c) => {
    const r = c.result;
    const bad =
      r &&
      (r.api?.failed?.length ||
        r.errors?.length ||
        r.checks?.some((k) => k.ok === false) ||
        acceptance(c, r).some((l) => l.state === 'not'));
    return bad ? 0 : c.suggestion.verdict === 'good' ? 2 : 1;
  };
  D.cards.sort((x, y) => rank(x) - rank(y));
  const ALL = [...D.cards, ...D.hold.map((c) => ({ ...c, held: true }))];
  const els = {};
  const whys = {};
  const open = new Set(); // held cards the person opened; cards to test are always open
  let at = Math.max(
    0,
    D.cards.findIndex((c) => !A[c.id]?.v),
  );
  let over = false;
  const live = {};
  let playing = null; // the card in the review window

  const health = (r) => {
    if (!r) return ['MANUAL', 'not run'];
    if (r.state === 'signin') return ['MANUAL', 'signed out: sign in in the review window'];
    // The tool could not get there: not the same as the site being wrong.
    if (r.state === 'stopped') return ['WARN', "couldn't check"];
    if (r.api.failed.length)
      return ['FAIL', `${r.api.failed.length} failed call${r.api.failed.length > 1 ? 's' : ''}`];
    if (r.errors.length) return ['FAIL', 'page error'];
    return ['PASS', `${r.api.total} calls OK`];
  };
  const result = (c) => live[c.id] ?? c.result;

  const STATE = {
    proven: ['PASS', 'proven'],
    not: ['FAIL', 'not proven'],
    look: ['muted', 'look'],
  };
  // A held card is judged from its record, so its words differ from a test on the site.
  const HELD = { proven: STATE.proven, not: ['FAIL', 'not met'], look: ['WARN', 'open'] };
  const ANSWER = {
    good: ['PASS', 'good'],
    bad: ['FAIL', 'bad'],
    back: ['MANUAL', 'push back'],
    skip: ['muted', 'skip'],
  };
  const lines = (c) => (c.held ? c.accept : acceptance(c, result(c)));
  const mark = ([cls, text]) => h('span', { class: `v ${cls}` }, text);
  const table = (rows) =>
    h(
      'table',
      {},
      rows.map((r) =>
        h(
          'tr',
          {},
          r.map((x) => h('td', x[0], x[1])),
        ),
      ),
    );

  /** What backs each "you should see" line, for whoever opens Acceptance and checks. */
  const evidence = (c) =>
    table(
      lines(c).map((l) => [
        [{}, mark(STATE[l.state])],
        [{}, l.text],
        [
          { class: 'small' },
          l.by.length
            ? h(
                'div',
                { class: 'ev' },
                l.by.map((b) =>
                  h(
                    'div',
                    { class: b.ok ? 'PASS' : b.ok === false ? 'FAIL' : 'muted' },
                    `${b.ok ? '✓' : b.ok === false ? '✗' : '?'} ${b.text}`,
                  ),
                ),
              )
            : h('span', { class: 'muted' }, 'nothing to read: look at the page'),
        ],
      ]),
    );
  const expected = (k) =>
    k.is !== undefined
      ? String(k.is)
      : k.min !== undefined
        ? `${k.min} or more`
        : k.max !== undefined
          ? `${k.max} or less`
          : k.filled
            ? 'filled in'
            : 'empty';
  const checkTable = (c) => {
    const r = result(c);
    return h(
      'table',
      {},
      h(
        'tr',
        {},
        ['', 'Check', 'Expected', 'On the site'].map((t) => h('th', { class: 'small' }, t)),
      ),
      c.checks.map((k, i) => {
        const x = r?.checks?.[i] ?? { ok: null, got: 'not run yet' };
        return h(
          'tr',
          {},
          h(
            'td',
            {},
            mark(
              x.ok ? ['PASS', 'pass'] : x.ok === false ? ['FAIL', 'fail'] : ['WARN', 'not seen'],
            ),
          ),
          h('td', {}, k.text),
          h('td', { class: 'mono' }, expected(k)),
          h('td', { class: 'mono' }, x.got),
        );
      }),
    );
  };
  const moreLabel = (c) => {
    const all = lines(c);
    const ks = c.checks ?? [];
    const pass = ks.filter((_, i) => result(c)?.checks?.[i]?.ok).length;
    return `Acceptance and checks: ${all.filter((l) => l.state === 'proven').length} of ${all.length} proven${
      ks.length ? `, ${pass} of ${ks.length} checks pass` : ''
    }`;
  };

  /** The badge: what went wrong, or how much of the card is proven. */
  const summary = (c) => {
    const all = lines(c);
    const r = c.held ? null : result(c);
    if (!c.held && c.scene) {
      const bad = health(r);
      if (bad[0] !== 'PASS') return bad;
    }
    if (r?.checks?.some((k) => k.ok === false)) return ['FAIL', 'check failed'];
    const n = all.filter((l) => l.state === 'proven').length;
    return [
      all.some((l) => l.state === 'not') ? 'FAIL' : n === all.length ? 'PASS' : 'WARN',
      `${n} of ${all.length} proven`,
    ];
  };

  const paint = (c) => {
    const a = ans(c);
    const el = els[c.id];
    const big = !c.held || open.has(c.id);
    el.className = `item${c.held ? ' held' : ''}${big ? ' open' : ''}${ALL[at] === c ? ' at' : ''}`;
    $('.tog', el)?.setAttribute('aria-expanded', String(big));
    const [cls, label] = !c.held && a.v ? ANSWER[a.v] : summary(c);
    const badge = $('.badge', el);
    badge.className = `v badge ${cls}`;
    badge.textContent = label;
    el.querySelectorAll('[data-v]').forEach((b) => {
      const on = b.dataset.v === a.v;
      b.dataset.on = String(on);
      if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(on));
      else $('input', b).checked = on;
    });
    // The note sits with the answers: in the box when the card is open, under the row when it is not.
    const why = whys[c.id];
    const home = big ? $('.decide', el) : $('.under', el);
    if (why.parentElement !== home) home.append(why);
    why.hidden = !big && !(a.note || a.v === 'bad' || a.v === 'back');
    const n = $('textarea', why);
    if (n !== document.activeElement) n.value = a.note;
    n.placeholder =
      a.v === 'back'
        ? `Required: why does this go back to ${BACK}?`
        : a.v === 'bad'
          ? c.held
            ? 'Required: what is not right?'
            : 'Required: what is not right? Or click the wrong line above.'
          : c.held
            ? 'Note, optional'
            : 'Optional. With Bad, click the wrong line above or say what you saw.';
    if (c.held) return;
    const buttons = el.querySelectorAll('.see button');
    lines(c).forEach((l, i) => {
      const w = a.wrong.includes(i);
      buttons[i].setAttribute('aria-pressed', String(w));
      const [sc, st] = w ? ['FAIL', 'wrong'] : STATE[l.state];
      const s = $('.s', buttons[i]);
      s.className = `s ${sc}`;
      s.textContent = st;
      // A line that is not proven says why in plain words, so nobody has to spot the difference.
      buttons[i].nextSibling.replaceChildren(
        ...(l.state === 'not' ? l.by.filter((b) => b.ok === false) : []).map((b) =>
          h(
            'div',
            {},
            !b.check
              ? `"${b.find}" is not on the page`
              : /^(the |nothing there)/.test(b.got ?? '')
                ? `${b.text}: ${b.got}`
                : `${b.text}: expected ${expected(b.check)}, the site shows ${b.got}`,
          ),
        ),
      );
    });
    $('.more summary', el).textContent = moreLabel(c);
    $('.more .in', el).replaceChildren(
      h('h4', {}, 'What backs each line'),
      evidence(c),
      c.checks?.length && h('h4', {}, 'Checks on the live site'),
      c.checks?.length && checkTable(c),
    );
    const st = $('.calls', el);
    if (st) {
      const r = result(c);
      const [hc, hl] = health(r);
      st.textContent = !r
        ? 'not run yet'
        : r.state === 'stopped'
          ? `couldn't check: the steps stopped at ${r.at}`
          : hl;
      st.className = `calls small ${hc}`;
      const list = [
        ...(r?.api?.failed ?? []),
        ...(r?.errors ?? []),
        ...(r?.api?.blocked ?? []).map((b) => `${b} (a save, stopped while the scene played)`),
      ];
      $('.detail', el).replaceChildren(
        ...list.slice(0, 8).map((x) => h('div', { class: 'mono' }, x)),
      );
    }
  };
  const tally = () => {
    const n = { good: 0, bad: 0, back: 0, skip: 0, '': 0 };
    D.cards.forEach((c) => n[ans(c).v]++);
    heldDone().forEach((c) => n[ans(c).v]++);
    $('#count').textContent = `${D.cards.length - n['']} of ${D.cards.length} answered`;
    $('#tally').textContent =
      `${n.good} good, ${n.bad} bad, ${n.back} pushed back, ${n.skip + n['']} skip`;
    $('#submit').classList.toggle('ready', n[''] === 0);
    $('#prog').replaceChildren(...D.cards.map((c) => h('i', { class: ans(c).v })));
    const left = pending().length;
    const cg = $('#confirm');
    cg.hidden = !left;
    cg.textContent = `Confirm all suggested Good (${left})`;
  };
  // Skip on a held card is the same as no answer: it stays where it is.
  const heldDone = () => D.hold.filter((c) => A[c.id]?.v && A[c.id].v !== 'skip');
  const pending = () =>
    D.cards.filter((c) => c.suggestion.verdict === 'good' && !live[c.id] && !ans(c).v);
  const nextOpen = (from) => {
    for (let k = 1; k <= D.cards.length; k++) {
      const j = (from + k) % D.cards.length;
      if (!ans(D.cards[j]).v) return j;
    }
    return -1;
  };
  const setAt = (c) => {
    const last = ALL[at];
    if (last === c) return;
    at = ALL.indexOf(c);
    if (last) paint(last);
    paint(c);
  };
  /** Bring a card into view and make it the one the keys act on. Nothing opens or closes. */
  const go = (i) => {
    if (!ALL[i]) return;
    setAt(ALL[i]);
    const el = els[ALL[i].id];
    el.scrollIntoView({ block: 'start' });
    ($('.tog', el) ?? $('.row', el)).focus({ preventScroll: true });
  };
  const toggle = (c) => {
    if (!open.delete(c.id)) open.add(c.id);
    setAt(c);
    paint(c);
  };
  const review = async (c) => {
    const btn = $('.review', els[c.id]);
    const st = $('.calls', els[c.id]);
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    st.textContent = 'playing on the live site…';
    st.className = 'calls small muted';
    const n = nextOpen(D.cards.indexOf(c));
    try {
      const j = await post('/review', {
        id: c.id,
        next: n >= 0 && D.cards[n] !== c ? D.cards[n].id : '',
        screen: {
          x: screen.availLeft || 0,
          y: screen.availTop || 0,
          w: screen.availWidth,
          h: screen.availHeight,
        },
      });
      live[c.id] = j.result;
      playing = c;
      paint(c);
      tally();
    } catch (e) {
      st.textContent = `could not open: ${e.message}`;
      st.className = 'calls small FAIL';
    }
    btn.disabled = false;
  };
  /** Answering changes the answer and nothing else: nothing closes, nothing moves. */
  const choose = (c, v, focus = true) => {
    if (over) return;
    const a = ans(c);
    const tip = c.held ? c.suggest : null;
    a.v = v;
    if (v !== 'bad') a.wrong = [];
    // A suggested Bad brings its reason along, to keep or edit. A push back is always the person's own words.
    if (v === 'bad' && tip?.verdict === 'bad' && !a.note.trim()) a.note = tip.why;
    else if (v !== 'bad' && tip && a.note === tip.why) a.note = '';
    save();
    setAt(c);
    paint(c);
    tally();
    $('#status').textContent = '';
    if (v !== 'bad' && v !== 'back') return;
    // What is on the live window right now is the evidence, so keep it.
    if (live[c.id])
      post('/shot', { id: c.id })
        .then((j) => {
          if (j.ok) $('.kept', whys[c.id]).textContent = 'Screenshot of the live window kept.';
        })
        .catch(() => {});
    if (focus) $('textarea', whys[c.id]).focus();
  };
  const wrong = (c, i) => {
    if (over) return;
    const a = ans(c);
    a.wrong = a.wrong.includes(i) ? a.wrong.filter((x) => x !== i) : [...a.wrong, i];
    if (a.wrong.length) choose(c, 'bad', false);
    else {
      save();
      paint(c);
    }
  };
  /** Go to the next card with no answer, and play it. */
  const next = () => {
    const i = nextOpen(at < D.cards.length ? at : -1);
    if (i < 0) {
      $('#status').textContent = 'Every card to test has an answer.';
      $('#submit').focus();
      return;
    }
    go(i);
    if (D.cards[i].scene) review(D.cards[i]);
  };

  // Arrow keys also change a radio. They must not throw the person into the note on the way past Bad.
  let pointer = false;
  document.addEventListener('pointerdown', () => {
    pointer = true;
  });
  document.addEventListener('keydown', () => {
    pointer = false;
  });
  const goes = (c) => ({
    good: `Good: moves to ${c.next} (g)`,
    bad: `Bad: stays in ${c.column}, with a comment on what is wrong (b)`,
    back: `Push back: not ready, moves to ${BACK}, with your reason (p)`,
    skip: 'Skip: stays, with no comment (s)',
  });
  const CHOICES = [
    ['good', 'Good', 'g'],
    ['bad', 'Bad', 'b'],
    ['back', 'Push back', 'p'],
    ['skip', 'Skip', 's'],
  ];
  const tipOf = (c) => (c.held ? c.suggest?.verdict : c.suggestion.verdict);
  const title = (c, v) => `${v === tipOf(c) ? 'Suggested. ' : ''}${goes(c)[v]}`;
  /** The answers as big buttons: every card to test, and a held card that is open. */
  const bigButtons = (c) =>
    h(
      'div',
      { class: 'big', role: 'group', 'aria-label': `Answer for ${c.title}` },
      CHOICES.map(([v, l, key]) =>
        h(
          'button',
          {
            type: 'button',
            'data-v': v,
            'aria-pressed': 'false',
            'data-suggested': v === tipOf(c) ? 'true' : null,
            title: title(c, v),
            onclick: () => choose(c, v),
          },
          l,
          h('kbd', {}, key),
        ),
      ),
      c.held
        ? h(
            'span',
            {
              class: `small ${c.suggest ? (c.suggest.verdict === 'good' ? 'PASS' : 'FAIL') : 'muted'}`,
            },
            c.suggest
              ? `suggested ${c.suggest.verdict === 'good' ? 'Good' : 'Bad'}`
              : 'no suggestion',
          )
        : h(
            'span',
            { class: `small ${c.suggestion.verdict ? 'PASS' : 'muted'}` },
            c.suggestion.verdict ? `suggested: ${c.suggestion.reason}` : c.suggestion.reason,
          ),
    );
  /** The answers as a row of radio buttons, on a held card that is closed. */
  const radios = (c) =>
    h(
      'div',
      { class: 'opts', role: 'radiogroup', 'aria-label': `Answer for ${c.title}` },
      CHOICES.map(([v, l]) =>
        h(
          'label',
          {
            class: 'opt',
            'data-v': v,
            'data-suggested': v === tipOf(c) ? 'true' : null,
            title: title(c, v),
          },
          h('input', {
            type: 'radio',
            name: `a-${c.id}`,
            value: v,
            onchange: () => choose(c, v, pointer),
          }),
          l,
        ),
      ),
    );
  const noteBox = (c) => {
    whys[c.id] = h(
      'div',
      { class: 'why' },
      h('textarea', {
        'aria-label': `Note on ${c.title}`,
        oninput: (e) => {
          ans(c).note = e.target.value;
          save();
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            e.target.blur();
            next();
          }
        },
      }),
      h('div', { class: 'small muted kept' }),
    );
    return whys[c.id];
  };

  let prev = '';
  const liveItem = (c, i) => {
    const site = S.sites[c.site].name || c.site;
    const who = `${c.site}/${c.login}`;
    const change = i > 0 && who !== prev;
    prev = who;
    noteBox(c);
    return h(
      'section',
      { class: 'item', id: `c-${c.id}` },
      h(
        'div',
        { class: 'row', tabindex: '-1' },
        h('span', { class: 'n' }, String(i + 1)),
        h('h3', { class: 't' }, c.title),
        h('span', { class: 'v badge' }),
      ),
      h(
        'div',
        { class: 'body' },
        h(
          'div',
          { class: 'where small muted' },
          c.area && h('span', {}, c.area),
          h('span', {}, `${site}, ${S.logins[c.login]}`),
          h('a', { href: c.card, target: '_blank', rel: 'noreferrer' }, 'Board card'),
          h(
            'a',
            { href: c.url, target: 'rapid-pm-site', rel: 'noreferrer' },
            'Open the page myself',
          ),
        ),
        change &&
          h(
            'p',
            { class: 'small muted' },
            `From here: ${site}, signed in as ${S.logins[c.login]}.`,
          ),
        c.note && h('p', { class: 'small muted' }, c.note),
        c.scene &&
          h(
            'div',
            { class: 'act' },
            h(
              'button',
              {
                type: 'button',
                class: 'review',
                title: 'Play this on the live site (r)',
                onclick: () => review(c),
              },
              'Review',
            ),
            h('div', {}, h('div', { class: 'calls small' }), h('div', { class: 'detail muted' })),
          ),
        h(
          'div',
          {},
          h('h4', {}, 'You should see'),
          h(
            'ul',
            { class: 'see' },
            c.see.map((s, n) =>
              h(
                'li',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': 'false',
                    title: 'Click the line that is wrong',
                    onclick: () => wrong(c, n),
                  },
                  h('span', { class: 'w' }, s.text),
                  h('span', { class: 's' }),
                ),
                h('div', { class: 'miss small FAIL' }),
              ),
            ),
          ),
          h('details', { class: 'more' }, h('summary', {}), h('div', { class: 'in' })),
        ),
        h('div', { class: 'decide' }, bigButtons(c)),
        h(
          'div',
          {},
          h('h4', {}, 'Steps'),
          h(
            'ol',
            { class: 'do' },
            c.do.map((s) => h('li', {}, s)),
          ),
        ),
        c.result?.shot &&
          h(
            'a',
            { href: c.result.shot, target: '_blank' },
            h('img', {
              class: 'shot',
              src: c.result.shot,
              loading: 'lazy',
              alt: `The page after the steps for ${c.title}`,
            }),
          ),
        h(
          'details',
          {},
          h('summary', {}, 'What the card says'),
          c.see.map((s) => h('blockquote', { class: 'small' }, s.quote)),
        ),
      ),
    );
  };
  /** A card that cannot be tested on the site now. Closed: a row of radio buttons. Open: the record and big buttons. */
  const heldItem = (c) => {
    noteBox(c);
    return h(
      'section',
      { class: 'item held', id: `c-${c.id}` },
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'tog', onclick: () => toggle(c) },
          h('span', { class: 't' }, c.title),
        ),
        h('span', { class: 'v badge' }),
        radios(c),
      ),
      h('div', { class: 'under' }),
      h(
        'div',
        { class: 'body' },
        h(
          'dl',
          {},
          [
            ['Problem', c.problem],
            ['Solution', c.solution],
            ['Why not now', c.why],
          ].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
          c.suggest && h('dt', {}, 'Suggested'),
          c.suggest &&
            h(
              'dd',
              {},
              h(
                'b',
                { class: c.suggest.verdict === 'good' ? 'PASS' : 'FAIL' },
                c.suggest.verdict === 'good' ? 'Good' : 'Bad',
              ),
              `: ${c.suggest.why}`,
            ),
        ),
        h('h4', {}, 'Acceptance, from the card and not tested here'),
        table(
          c.accept.map((l) => [
            [{}, mark(HELD[l.state])],
            [{}, l.text],
            [{ class: 'small' }, l.proof || h('span', { class: 'muted' }, 'no evidence yet')],
          ]),
        ),
        h('div', { class: 'decide' }, bigButtons(c)),
        h('a', { class: 'small', href: c.card, target: '_blank', rel: 'noreferrer' }, 'Board card'),
      ),
    );
  };
  const item = (c, i) => {
    els[c.id] = c.held ? heldItem(c) : liveItem(c, i);
    els[c.id].addEventListener('pointerdown', () => setAt(c));
    els[c.id].addEventListener('focusin', () => setAt(c));
    return els[c.id];
  };

  $('#list').append(...D.cards.map(item));
  if (D.hold.length)
    $('#list').after(
      h(
        'div',
        { class: 'hold' },
        h('h2', {}, `Not ready to test (${D.hold.length})`),
        h(
          'p',
          { class: 'small muted' },
          'Nothing here was tested on the site: what is proven, and any suggestion (dashed), comes from the card. No answer leaves it where it is.',
        ),
        ALL.filter((c) => c.held).map(item),
      ),
    );
  ALL.forEach(paint);
  tally();

  // Named, card by card: a bulk yes is only as good as knowing what it covers.
  $('#confirm').addEventListener('click', () => {
    const list = pending();
    if (
      !list.length ||
      !confirm(
        `Mark these ${list.length} Good? Every line was proven on the site and no call failed.\n\n${list
          .map((c) => `- ${c.title}`)
          .join('\n')}`,
      )
    )
      return;
    list.forEach((c) => {
      ans(c).v = 'good';
    });
    save();
    ALL.forEach(paint);
    tally();
  });
  $('#next').addEventListener('click', next);
  const rows = () =>
    D.cards.map((c) => ({
      id: c.id,
      verdict: ans(c).v || 'skip',
      wrong: ans(c).wrong,
      note: ans(c).note,
      proven: lines(c).flatMap((l, i) => (l.state === 'proven' ? [i] : [])),
    }));
  $('#copy').addEventListener('click', async () => {
    const text = D.cards
      .map(
        (c) =>
          `${(ans(c).v || 'skip').toUpperCase()}  ${c.title}${ans(c)
            .wrong.map((n) => `\n  not right: ${c.see[n].text}`)
            .join('')}${ans(c).note ? `\n  note: ${ans(c).note}` : ''}\n  ${c.card}`,
      )
      .concat(
        heldDone().map(
          (c) =>
            `${ans(c).v.toUpperCase()}  ${c.title} (not tested on the site)${ans(c).note ? `\n  note: ${ans(c).note}` : ''}\n  ${c.card}`,
        ),
      )
      .join('\n');
    await navigator.clipboard.writeText(text).then(
      () => {
        $('#status').textContent = 'copied';
      },
      () => {
        $('#status').textContent = 'the browser blocked copying';
      },
    );
  });
  const closeAll = async () => {
    const b = $('#close-reviews');
    if (b.disabled) return;
    b.disabled = true;
    try {
      const { closed } = await post('/close-reviews', {});
      $('#status').textContent = closed
        ? 'Closed all review windows.'
        : 'No review window is open.';
    } catch (e) {
      $('#status').textContent = `Could not close: ${e.message}`;
    }
    b.disabled = false;
  };
  $('#close-reviews').addEventListener('click', closeAll);
  $('#submit').addEventListener('click', async () => {
    const empty = ALL.find((c) => {
      const a = ans(c);
      return (a.v === 'back' || (a.v === 'bad' && !a.wrong.length)) && !a.note.trim();
    });
    if (empty) {
      if (empty.held) open.add(empty.id);
      go(ALL.indexOf(empty));
      $('textarea', whys[empty.id]).focus();
      $('#status').textContent = 'Say why on this one first.';
      return;
    }
    if (
      !confirm(
        `${$('#tally').textContent}.\n\nClaude shows you the card moves before making them. Submit?`,
      )
    )
      return;
    $('#submit').disabled = true;
    try {
      const j = await post('/decisions', {
        deck: D.hash,
        cards: rows(),
        hold: heldDone().map((c) => ({ id: c.id, verdict: ans(c).v, note: ans(c).note })),
      });
      over = true;
      $('#status').textContent =
        `Submitted: ${j.good} good, ${j.bad} bad, ${j.back} pushed back, ${j.skip} skip. Go back to Claude; you can close this page.`;
      document.querySelectorAll('button,textarea,input').forEach((b) => {
        b.disabled = true;
      });
      try {
        localStorage.removeItem(KEY);
      } catch {}
    } catch (e) {
      $('#submit').disabled = false;
      $('#status').textContent =
        `Not submitted: ${e.message}. Your answers are kept in this browser.`;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (over || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('textarea')) return;
    const c = ALL[at];
    const k = e.key;
    const radio = e.target.matches('input'); // arrows belong to the radio it is on
    if (k === 'j' || (k === 'ArrowDown' && !radio)) go(Math.min(ALL.length - 1, at + 1));
    else if (k === 'k' || (k === 'ArrowUp' && !radio)) go(Math.max(0, at - 1));
    else if (k === 'Enter' && !e.target.closest('button,a,summary')) next();
    else if (k === 'x') closeAll();
    else if (c?.held && k === 'o') toggle(c);
    else if (c && !c.held && k === 'r') review(c);
    else if (c && k.length === 1 && 'gbps'.includes(k))
      choose(c, { g: 'good', b: 'bad', p: 'back', s: 'skip' }[k]);
    else if (c && k === 'n') {
      whys[c.id].hidden = false;
      $('textarea', whys[c.id]).focus();
    } else return;
    e.preventDefault();
  });
  // While the person clicks around the live window, keep counting the site's calls and reading its checks.
  setInterval(async () => {
    const c = playing;
    if (over || !c || document.hidden) return;
    try {
      const { live: l } = await (await fetch(`./live/${c.id}`)).json();
      if (!l) return;
      const r = live[c.id];
      const now = JSON.stringify([l.total, l.failed, l.errors, l.checks]);
      if (r.seen === now) return;
      r.seen = now;
      Object.assign(r.api, { total: l.total, failed: l.failed });
      r.errors = l.errors;
      // What the scene proved stays proven when the person then goes to another page.
      r.checks = l.checks.map((k, i) => (k.ok === null ? (r.checks?.[i] ?? k) : k));
      paint(c);
    } catch {}
  }, 1500);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What each answer does, in the columns of this deck. */
function help(data) {
  const all = [...data.cards, ...data.hold];
  const one = (k) => {
    const v = new Set(all.map((c) => c[k]));
    return v.size === 1 ? [...v][0] : null;
  };
  const next = one('next');
  const from = one('column');
  const back = data.settings.columns.back || data.settings.columns.bad;
  return `<b class="PASS">Good</b> moves to ${next ? esc(next) : 'the next column'}. <b class="FAIL">Bad</b> stays ${from ? `in ${esc(from)}` : 'where it is'}, with a comment on what is wrong. <b class="MANUAL">Push back</b> moves to ${esc(back)}, with your reason. <b>Skip</b> stays, with no comment. Nothing changes until you Submit and say yes to Claude.`;
}

export function renderPage(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rapid PM</title><style>${CSS}</style></head><body>
<header class="topbar"><div><h1>Rapid PM</h1><span id="count" class="small muted"></span></div><div id="prog" class="prog" aria-hidden="true"></div></header>
<main><p class="small" style="padding:10px 0 4px">${help(data)}</p><p class="small muted" style="padding-bottom:6px">Keys: r review, g b p s answer, Enter next card, n note, j k move, o open a held card, x close all review windows. Once a scene ends, your clicks on the site are real.</p><div id="list"></div></main>
<div class="submitbar"><button type="button" id="submit">Submit</button><button type="button" id="next" title="Open and play the next card with no answer (Enter)">Next card</button><button type="button" id="confirm"></button><button type="button" id="close-reviews" title="Close every window Review opened (x)">Close all review windows</button><button type="button" id="copy">Copy answers</button><span id="tally" class="small muted"></span><span id="status" class="small" role="status"></span></div>
<script>${acceptance.toString()}
(${client.toString()})(${json})</script></body></html>`;
}

const FORM_CSS = `
main{display:grid;gap:14px;padding:18px 0}h1{font-size:22px}fieldset{border:1px solid var(--line);border-radius:6px;padding:12px;display:grid;gap:10px;margin:0}legend{font-weight:650;padding:0 6px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:600px){.two{grid-template-columns:1fr}}label{display:grid;gap:3px;font-size:13px;color:var(--muted)}input{font:inherit;font-size:15px;color:var(--fg);background:transparent;border:1px solid var(--line);border-radius:4px;padding:7px 9px;width:100%}
.foot{display:flex;gap:12px;align-items:center;flex-wrap:wrap}#save{background:var(--fg);color:var(--bg);border-color:var(--fg);font-weight:650;padding:9px 22px}
`;

function loginsClient(D) {
  const el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (v !== undefined) e.setAttribute(k, v);
    e.append(...kids.filter(Boolean));
    return e;
  };
  const list = document.getElementById('list');
  const forms = D.rows.map((r) => {
    const user = el('input', { autocomplete: 'off', spellcheck: 'false', value: r.user });
    const password = el('input', {
      type: 'password',
      autocomplete: 'new-password',
      placeholder: r.saved ? 'saved, leave empty to keep it' : '',
    });
    const signin = el('input', { placeholder: 'https://', value: r.signin, spellcheck: 'false' });
    const forget = el('button', { type: 'button', 'aria-pressed': 'false' }, 'Forget this login');
    const row = { site: r.site, login: r.login, forget: false };
    forget.onclick = () => {
      row.forget = !row.forget;
      forget.setAttribute('aria-pressed', String(row.forget));
      forget.textContent = row.forget ? 'Will be forgotten on Save (undo)' : 'Forget this login';
    };
    const state = r.refused
      ? `The site refused this login on ${r.refused}. Type it again.`
      : r.saved
        ? `Saved ${r.saved}.`
        : '';
    list.append(
      el(
        'fieldset',
        {},
        el('legend', {}, r.name),
        el(
          'p',
          { class: 'small' },
          'Only ever typed into ',
          el('b', {}, r.address || 'nothing: not an https address'),
        ),
        state && el('p', { class: `small ${r.refused ? 'FAIL' : 'muted'}` }, state),
        el(
          'div',
          { class: 'two' },
          el('label', {}, 'Email or username', user),
          el('label', {}, 'Password', password),
        ),
        el(
          'details',
          r.signin ? { open: '' } : {},
          el('summary', {}, 'The sign-in page is on another address'),
          el('label', {}, 'Address of the sign-in page', signin),
        ),
        r.saved && el('div', {}, forget),
      ),
    );
    return () => ({
      ...row,
      user: user.value,
      password: password.value,
      signin: signin.value.trim(),
    });
  });
  document.getElementById('form').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('msg');
    const save = document.getElementById('save');
    save.disabled = true;
    msg.className = 'small';
    msg.textContent = 'Saving…';
    try {
      const r = await fetch('./save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rows: forms.map((f) => f()) }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      document
        .querySelector('main')
        .replaceChildren(
          el('h1', {}, 'Saved'),
          el('p', {}, 'You can close this tab. Claude carries on from here.'),
        );
    } catch (x) {
      msg.className = 'small FAIL';
      msg.textContent = `Not saved: ${x.message}`;
      save.disabled = false;
    }
  };
}

/** The form for saved logins. It is told which logins exist, never a password. */
export function renderLogins(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Logins: Rapid PM</title><style>${CSS}${FORM_CSS}</style></head><body><main><h1>Logins</h1>
<p>Fill in only the ones you want saved. Passwords are encrypted on this computer and are not shown to Claude.</p>
<p class="small muted">If you sign in with a Microsoft, Google or other company account, leave it empty: you sign in to that yourself, in a window.</p>
<form id="form"><div id="list" style="display:grid;gap:14px"></div><div class="foot" style="margin-top:14px"><button id="save">Save and sign in</button><span id="msg" class="small" role="status"></span></div></form></main>
<script>(${loginsClient})(${json})</script></body></html>`;
}
