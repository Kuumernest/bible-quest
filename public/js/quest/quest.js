// Bible Quest screens: home, play, the game itself, rewards, profile and account.

import { el, toast, copyText, downloadFile, appDownloads } from '../util.js';
import { put } from './put.js';
import * as api from './api.js';
import { play as sfx } from './sound.js';

const MODE_ICON = { showdown: '⚔️', wai: '❓', fr: '📍', cs: '✍️', sc: '🧩', we: '🔤', daily: '📅', rev: '🔁', tutorial: '🎓' };
const fmtTime = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

// One ticking clock for every countdown on screen.
let ticking = false;
function tick() {
  for (const n of document.querySelectorAll('[data-until]')) {
    const left = +n.dataset.until - api.serverNow();
    n.textContent = fmtTime(left);
    if (left <= 0 && n.dataset.reload && !n.dataset.reloaded) {
      n.dataset.reloaded = '1';
      api.loadMe().catch(() => {});
    }
  }
}
function startTicking() {
  if (ticking) return;
  ticking = true;
  setInterval(tick, 1000);
}

function errorBox(e, retry) {
  return el('div', { class: 'error-box' }, e.message, retry ? el('button', { type: 'button', class: 'btn', text: 'Try again', onclick: retry }) : null);
}

function page(main, title, ...children) {
  document.title = `${title} · Bible Quest`;
  put(main, el('div', { class: 'quest' }, ...children));
}

// ---------- Status bar ----------

export function statusBar(m) {
  const hearts = el('span', { class: 'hearts', title: `${m.lives.n} of ${m.lives.max} lives`, 'aria-label': `${m.lives.n} of ${m.lives.max} lives` },
    ...Array.from({ length: m.lives.max }, (_, i) => el('span', { class: i < m.lives.n ? 'heart on' : 'heart', 'aria-hidden': 'true', text: '❤' })));
  const next = m.lives.next ? el('span', { class: 'small muted' }, ' next in ', el('span', { 'data-until': m.lives.next, 'data-reload': '1', text: fmtTime(m.lives.next - api.serverNow()) })) : el('span', { class: 'small muted', text: ' full' });
  startTicking();
  return el('div', { class: 'statusbar' },
    el('a', { class: 'stat', href: '#/rewards' }, hearts, next),
    el('a', { class: 'stat', href: '#/rewards', title: 'Quest Coins' }, el('span', { 'aria-hidden': 'true', text: '🪙 ' }), el('strong', { class: 'coins', text: m.coins.toLocaleString() }), el('span', { class: 'sr-only', text: ' coins' })),
    el('a', { class: 'stat', href: '#/profile', title: 'Experience points' }, el('span', { 'aria-hidden': 'true', text: '⭐ ' }), el('strong', { class: 'xp', text: m.xp.toLocaleString() }), ' XP'),
    el('a', { class: 'stat', href: '#/profile' }, el('span', { 'aria-hidden': 'true', text: '🏅 ' }), m.rank.name),
    el('span', { class: 'stat', title: 'Daily streak' }, el('span', { 'aria-hidden': 'true', text: '🔥 ' }), `${m.streak} day${m.streak === 1 ? '' : 's'}`));
}

function missionList(m) {
  return el('ul', { class: 'missions' }, ...m.missions.map((x) => el('li', { class: x.done ? 'done' : '' },
    el('div', { class: 'mission-row' }, el('span', { text: `${x.done ? '✅' : '◻️'} ${x.text}` }), el('span', { class: 'small muted', text: `${x.n}/${x.goal}` })),
    el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(x.goal), 'aria-valuenow': String(x.n), 'aria-label': x.text },
      el('span', { style: `width:${Math.round((x.n / x.goal) * 100)}%` })))),
  el('li', { class: 'small muted', text: `Each mission: ${m.rewards.mission.xp} XP and ${m.rewards.mission.coins} coins.` }));
}

function modeCard(mode, m) {
  const blocked = mode.lifeCost && m && m.lives.n < 1;
  const href = `#/play/${mode.id}`;
  return el('a', { class: `mode-card${!mode.available || blocked ? ' off' : ''}`, href: mode.available ? href : undefined, 'aria-disabled': !mode.available ? 'true' : undefined },
    el('span', { class: 'mode-icon', 'aria-hidden': 'true', text: MODE_ICON[mode.id] || '•' }),
    el('strong', { text: mode.name }),
    el('span', { class: 'small', text: mode.about }),
    el('span', { class: 'small muted', text: !mode.available ? 'Waiting for reviewed questions' : mode.lifeCost ? 'Wrong answers cost a life' : 'No lives used' }));
}

// ---------- Home ----------

export async function home(main) {
  page(main, 'Home', el('p', { class: 'muted', text: 'Loading…' }));
  let m;
  try { m = await api.loadMe(); } catch (e) { return page(main, 'Home', welcome(main, e)); }
  if (!m) return page(main, 'Home', welcome(main));
  if (!m.user.tutorial) return page(main, 'Welcome', onboarding(main, m));
  let cur = null;
  try { cur = (await api.get('game/current')).game; } catch { /* ignore */ }
  const quick = el('div', { class: 'quick' },
    cur ? el('a', { class: 'btn btn-primary', href: `#/play/${cur.mode}?resume=1`, text: `Continue ${cur.name}` }) : null,
    el('a', { class: `btn${m.dailyDone ? '' : ' btn-primary'}`, href: '#/play/daily', text: m.dailyDone ? '📅 Daily Challenge done' : '📅 Daily Challenge' }),
    el('a', { class: 'btn', href: '#/play/rev', text: `🔁 Revision${m.reviewDue ? ` (${m.reviewDue} due)` : ''}` }),
    api.OFFLINE ? null : el('a', { class: 'btn', href: '#/together', text: '⚔️ Challenge a friend' }));
  const adv = m.adventure;
  const advCard = el('a', { class: 'adventure-card', href: adv.next ? `#/adventure/${adv.next}` : '#/adventure' },
    el('span', { class: 'adv-map', 'aria-hidden': 'true', text: '🗺️' }),
    el('span', {}, el('strong', { text: adv.done ? 'Continue your adventure' : 'Begin the adventure' }),
      el('span', { class: 'small', text: adv.done ? `${adv.done} of ${adv.total} places explored. Puzzles, hidden treasures and a trial at the end of every world.` : 'Travel through the Bible from Creation onward. Read each passage, solve its puzzle, find hidden treasures.' })),
    el('span', { class: 'btn btn-primary', text: adv.done ? 'Continue →' : 'Start →' }));
  page(main, 'Home',
    statusBar(m),
    el('h1', { text: `Welcome back, ${m.user.name}` }),
    advCard,
    m.user.guest ? el('p', { class: 'banner-soft' }, 'You are playing as a guest. ', el('a', { href: '#/account/register', text: 'Create an account' }), ' to keep your progress on any device.') : null,
    quick,
    el('section', { class: 'card' }, el('h2', { text: 'Today’s missions' }), missionList(m)),
    rankCard(m),
    el('h2', { text: 'Quick challenges' }),
    el('div', { class: 'mode-grid' }, ...m.modes.filter((x) => !['daily', 'rev'].includes(x.id)).map((x) => modeCard(x, m))));
}

function rankCard(m) {
  const n = m.rank.next;
  if (!n) return el('section', { class: 'card' }, el('h2', { text: m.rank.name }), el('p', { text: 'You have reached the highest rank.' }));
  const xpPct = Math.min(100, Math.round((m.xp / n.xp) * 100));
  const mPct = n.mastered ? Math.min(100, Math.round((m.mastered / n.mastered) * 100)) : 100;
  return el('section', { class: 'card' },
    el('h2', { text: `${m.rank.name} → ${n.name}` }),
    el('p', { class: 'small', text: `${m.xp.toLocaleString()} of ${n.xp.toLocaleString()} XP` }),
    el('div', { class: 'bar' }, el('span', { style: `width:${xpPct}%` })),
    el('p', { class: 'small', text: `${m.mastered} of ${n.mastered} questions mastered (answered right again in revision)` }),
    el('div', { class: 'bar' }, el('span', { style: `width:${mPct}%` })));
}

function welcome(main, err) {
  const offline = !!err;
  return el('div', { class: 'welcome' },
    el('h1', { text: 'Bible Quest' }),
    el('p', { class: 'lead', text: 'Learn the King James Bible by playing: verses, references, Bible characters and the Hebrew and Greek words behind the English.' }),
    offline ? el('div', { class: 'error-box', text: err.message }) : el('div', { class: 'quick' },
      el('button', { type: 'button', class: 'btn btn-primary', text: 'Start playing', onclick: async (e) => {
        e.target.disabled = true;
        try { await api.post('auth/guest'); await home(main); } catch (x) { toast(x.message); e.target.disabled = false; }
      } }),
      el('a', { class: 'btn', href: '#/account/login', text: 'I have an account' })),
    el('p', {}, el('a', { href: '#/Gen/1', text: 'Or just read the Bible →' })),
    appDownloads());
}

function onboarding(main, m) {
  return el('div', { class: 'welcome' },
    el('h1', { text: 'Welcome to Bible Quest' }),
    el('p', { class: 'lead', text: 'Here is how it works.' }),
    el('ul', { class: 'how' },
      el('li', {}, el('strong', { text: `❤ ${m.lives.max} lives. ` }), `Some challenges cost a life for each wrong answer. One life comes back every ${m.rewards.regenMinutes} minutes, even when you are away.`),
      el('li', {}, el('strong', { text: '⭐ XP ' }), 'measures what you have learned and sets your rank. It cannot be spent.'),
      el('li', {}, el('strong', { text: '🪙 Quest Coins ' }), `buy lives and hints. A life costs ${m.prices.life1} coins.`),
      el('li', {}, el('strong', { text: '🔁 Revision. ' }), 'Questions you miss come back later until you know them. Revision never costs lives.'),
      el('li', {}, el('strong', { text: '📖 Every answer ' }), 'shows the verse it comes from, so you can read it in context.')),
    el('p', {}, `You start with ${m.lives.n} lives, ${m.xp} XP and ${m.coins} coins.`),
    el('div', { class: 'quick' },
      el('a', { class: 'btn btn-primary', href: '#/play/tutorial', text: 'Try three practice questions' }),
      el('button', { type: 'button', class: 'btn', text: 'Go straight to the adventure', onclick: async () => { await api.post('tutorial/skip'); location.hash = '#/adventure'; } }),
      el('button', { type: 'button', class: 'btn', text: 'Skip', onclick: async () => { await api.post('tutorial/skip'); home(main); } })));
}

// ---------- Play ----------

export async function play(main, mode, query) {
  if (!mode) {
    let m;
    try { m = await api.loadMe(); } catch (e) { return page(main, 'Play', errorBox(e, () => play(main))); }
    if (!m) return page(main, 'Play', welcome(main));
    return page(main, 'Play', statusBar(m), el('h1', { text: 'Play' }), el('div', { class: 'mode-grid' }, ...m.modes.map((x) => modeCard(x, m))));
  }
  page(main, 'Play', el('p', { class: 'muted', text: 'Starting…' }));
  let m;
  try { m = await api.loadMe(); } catch (e) { return page(main, 'Play', errorBox(e, () => play(main, mode))); }
  if (!m) return page(main, 'Play', welcome(main));
  let g;
  try {
    const cur = query?.resume ? (await api.get('game/current')).game : null;
    g = cur && cur.mode === mode ? cur : await api.post('game/start', { mode });
  } catch (e) {
    return page(main, 'Play', statusBar(m), el('div', { class: 'card' },
      el('p', { text: e.message }),
      e.code === 'no_lives' ? el('a', { class: 'btn btn-primary', href: '#/rewards', text: 'Get lives' }) : null,
      el('a', { class: 'btn', href: '#/', text: 'Home' })));
  }
  runGame(main, g);
}

export function runGame(main, g) {
  const state = { g, q: g.question, picked: [], done: false, timer: null, baseSeconds: g.question.seconds || 0 };
  const head = el('div', { class: 'game-head' });
  const body = el('div', { class: 'game-body' });
  page(main, g.name, head, body);
  const refreshHead = () => {
    const m = api.me();
    put(head, 
      el('a', { href: '#/', class: 'btn-link', text: '← Home', onclick: () => clearInterval(state.timer) }),
      el('strong', { text: `${MODE_ICON[g.mode] || ''} ${g.name}` }),
      el('span', { class: 'small', text: `Question ${state.q.index + 1} of ${state.q.total}` }),
      m ? el('span', { class: 'small', 'aria-label': `${m.lives.n} lives` }, `❤ ${m.lives.n}  🪙 ${m.coins}`) : null,
      g.lifeCost ? el('span', { class: 'small muted', text: 'wrong answers cost a life' }) : el('span', { class: 'small muted', text: 'no lives used' }));
  };
  const show = () => { refreshHead(); renderQuestion(state, body, refreshHead, show, main); };
  show();
}

function renderQuestion(state, body, refreshHead, show, main) {
  const { g, q } = state;
  clearInterval(state.timer);
  state.picked = [];
  const card = el('section', { class: 'card qcard', 'aria-live': 'polite' });
  const prompt = el('div', {}, el('h2', { class: 'qtext', text: q.prompt.text }),
    q.prompt.verse ? el('blockquote', { class: 'verse-q', text: q.prompt.verse }) : null,
    q.prompt.ref && q.kind !== 'fr' ? el('p', { class: 'small muted', text: q.prompt.ref }) : null);
  card.append(prompt);
  if (q.clues) {
    card.append(el('ol', { class: 'clues' }, ...q.clues.map((c) => el('li', {}, c.text, ' ', el('span', { class: 'small muted', text: `(${c.ref})` })))));
  }
  if (q.hint) card.append(el('p', { class: 'hint-text', text: `Hint: ${q.hint}` }));

  let timerBar = null;
  if (q.deadline) {
    timerBar = el('div', { class: 'timer', role: 'timer' }, el('span'), el('em'));
    card.prepend(timerBar);
    const total = q.seconds * 1000;
    const step = () => {
      if (!timerBar.isConnected) { clearInterval(state.timer); return; } // player left the game page
      const left = q.deadline - api.serverNow();
      timerBar.firstChild.style.width = `${Math.max(0, (left / total) * 100)}%`;
      const secs = Math.max(0, Math.ceil(left / 1000));
      if (secs <= 5 && secs > 0 && secs !== state.lastTick) { state.lastTick = secs; sfx('tick'); }
      timerBar.lastChild.textContent = `${secs} s`;
      if (left <= 0 && !state.done) { clearInterval(state.timer); submit(null); }
    };
    step();
    state.timer = setInterval(step, 200);
  }

  const answerArea = el('div', { class: 'answers' });
  card.append(answerArea);
  if (q.options) {
    q.options.forEach((o, i) => {
      answerArea.append(el('button', {
        type: 'button', class: 'answer', disabled: q.removed?.includes(i), dataset: { i: String(i) },
        onclick: () => submit(i),
      }, el('span', { class: 'answer-letter', 'aria-hidden': 'true', text: 'ABCD'[i] }), el('span', { class: q.kind === 'we' && /[֐-׿]/.test(o) ? 'heb' : /[Ͱ-Ͽἀ-῿]/.test(o) ? 'grk' : '', text: o })));
    });
  } else if (q.chunks) {
    const built = el('div', { class: 'built', 'aria-label': 'Your verse so far' });
    const pool = el('div', { class: 'chunks' });
    const go = el('button', { type: 'button', class: 'btn btn-primary', text: 'Check', disabled: true, onclick: () => submit(state.picked.slice()) });
    const redraw = () => {
      put(built, ...(state.picked.length ? state.picked.map((id) => el('span', { class: 'chip', text: q.chunks.find((c) => c.id === id).text })) : [el('span', { class: 'muted small', text: 'Tap the pieces in order.' })]));
      put(pool, ...q.chunks.map((c) => el('button', { type: 'button', class: 'chip-btn', disabled: state.picked.includes(c.id), text: c.text, onclick: () => { state.picked.push(c.id); redraw(); } })));
      go.disabled = state.picked.length !== q.chunks.length;
    };
    redraw();
    answerArea.append(built, pool, el('div', { class: 'quick' },
      el('button', { type: 'button', class: 'btn', text: 'Undo', onclick: () => { state.picked.pop(); redraw(); } }),
      el('button', { type: 'button', class: 'btn', text: 'Clear', onclick: () => { state.picked = []; redraw(); } }), go));
  }

  const prices = api.me()?.prices || {};
  const hints = el('div', { class: 'hints' });
  const hintBtn = (type, label, cost) => el('button', {
    type: 'button', class: 'btn', text: cost ? `${label} · 🪙${cost}` : label,
    onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api.post('game/hint', { session: g.session, index: q.index, type });
        api.patchMe((m) => { m.coins = r.coins; });
        state.q = r.question;
        show();
      } catch (x) { toast(x.message); e.target.disabled = false; }
    },
  });
  if (q.kind === 'wai' && q.moreClues) hints.append(hintBtn('clue', 'Next clue (fewer points)', 0));
  if (q.options && q.options.length >= 4 && !q.removed?.length) hints.append(hintBtn('remove2', 'Remove Two', prices.removeTwo));
  if (!q.hint) hints.append(hintBtn('scripture', q.kind === 'cs' ? 'Ask the Scroll' : 'Scripture Hint', prices.scripture));
  if (q.deadline && q.seconds <= state.baseSeconds) hints.append(hintBtn('time', '+10 seconds', prices.time));
  hints.append(el('button', { type: 'button', class: 'btn-link small', text: 'Stop', onclick: async () => {
    if (!confirm('Stop this game? Answers so far are kept. No life is charged for stopping.')) return;
    clearInterval(state.timer);
    try { const r = await api.post('game/quit', { session: g.session }); summary(main, g, r.finished); } catch (x) { toast(x.message); }
  } }));
  card.append(hints);
  put(body, card);
  card.querySelector('.answer:not([disabled]), .chip-btn')?.focus({ preventScroll: true });

  async function submit(answer) {
    if (state.done) return;
    state.done = true;
    clearInterval(state.timer);
    card.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    let r;
    try {
      r = await api.post('game/answer', { session: g.session, index: q.index, answer });
    } catch (x) {
      state.done = false;
      card.querySelectorAll('.answer, .chip-btn, .hints .btn').forEach((b) => { b.disabled = false; });
      toast(`${x.message} Your answer was not counted; try again.`);
      return;
    }
    api.patchMe((m) => {
      if (typeof r.lives === 'number') m.lives.n = r.lives;
      m.coins += r.coins || 0;
      m.xp += r.xp || 0;
    });
    sfx(r.correct ? 'correct' : g.lifeCost ? 'life' : 'wrong');
    refreshHead();
    for (const ms of r.missions || []) toast(`Mission complete: ${ms.text} (+${ms.xp} XP, +${ms.coins} coins)`);
    feedback(card, { ...q, lifeCost: g.lifeCost }, r, answer);
    const nextBtn = el('button', { type: 'button', class: 'btn btn-primary', text: r.finished ? 'See results' : 'Next question',
      onclick: () => {
        if (r.finished) return summary(main, g, r.finished);
        state.q = r.next;
        state.done = false;
        show();
      } });
    card.append(el('div', { class: 'quick' }, nextBtn, reportLink(q.id)));
    nextBtn.focus();
  }
}

function feedback(card, q, r, given) {
  if (q.options) {
    card.querySelectorAll('.answer').forEach((b) => {
      const i = +b.dataset.i;
      if (i === r.answer) b.classList.add('right');
      else if (i === given) b.classList.add('wrong');
    });
  }
  const verdict = r.timedOut ? '⏱ Time is up.' : r.correct ? '✅ Correct!' : '❌ Not quite.';
  const gains = [];
  if (r.xp) gains.push(`+${r.xp} XP`);
  if (r.coins) gains.push(`+${r.coins} coin${r.coins === 1 ? '' : 's'}`);
  if (!r.correct && q.lifeCost) gains.push('−1 life');
  const ex = r.explain || {};
  const box = el('div', { class: `feedback ${r.correct ? 'ok' : 'no'}` },
    el('p', { class: 'verdict' }, el('strong', { text: verdict }), gains.length ? ` ${gains.join(', ')}` : ''),
    q.kind === 'sc' && !r.correct ? el('p', { text: `The verse reads: ${r.answer.join(' ')}` }) : null,
    r.ai ? el('p', { class: 'small', text: `Scroll Keeper ${r.ai.correct ? 'got it right' : 'missed it'} in ${r.ai.seconds} s. Score: you ${r.ai.yourScore}, Scroll Keeper ${r.ai.score}.` }) : null);
  if (ex.word) {
    box.append(el('p', {},
      el('span', { class: ex.word.lang === 'Greek' ? 'grk big' : 'heb big', text: ex.word.lemma }), ` ${ex.word.translit} · “${ex.word.gloss}” · `,
      el('a', { href: ex.word.link, text: `Strong's ${ex.word.strongs}` }),
      el('span', { class: 'small muted', text: ` (in this verse: ${ex.word.form}, translated “${ex.word.english}”)` })));
  }
  if (ex.clues) {
    box.append(el('ul', { class: 'small' }, ...ex.clues.map((c) => el('li', {}, el('a', { href: c.link, text: c.ref }), `: ${c.kjv}`))));
  } else if (ex.text) {
    box.append(el('blockquote', { class: 'verse-q small' }, ex.text, ' ', el('a', { href: ex.link, text: `${ex.ref} →` })));
  } else if (ex.note) {
    box.append(el('p', { text: ex.note }), ex.link ? el('a', { href: ex.link, text: `Read ${ex.ref} →` }) : null);
  }
  card.append(box);
}

function reportLink(qid) {
  return el('button', { type: 'button', class: 'btn-link small', text: 'Report a problem', onclick: () => {
    const reason = el('select', { 'aria-label': 'Reason' }, ...[['wrong_answer', 'The answer is wrong'], ['unclear', 'The question is unclear'], ['typo', 'Spelling or typo'], ['offensive', 'Offensive'], ['other', 'Something else']].map(([v, t]) => el('option', { value: v, text: t })));
    const text = el('textarea', { maxlength: '500', placeholder: 'What is wrong? (optional)' });
    const dlg = el('dialog', { class: 'dialog' }, el('h2', { text: 'Report this question' }), reason, text,
      el('div', { class: 'quick' },
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Send', onclick: async () => {
          try { await api.post('report', { qid, reason: reason.value, text: text.value }); toast('Thank you. An administrator will look at it.'); dlg.close(); } catch (x) { toast(x.message); }
        } }),
        el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dlg.close() })));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  } });
}

async function summary(main, g, f) {
  const title = f.result === 'out_of_lives' ? 'Out of lives' : f.result === 'stopped' ? 'Game stopped' : f.perfect ? 'Perfect!' : 'Challenge complete';
  const m = await api.loadMe().catch(() => api.me());
  sfx(f.result === 'out_of_lives' ? 'fail' : f.perfect || f.win ? 'fanfare' : f.result === 'completed' ? 'complete' : 'tap');
  page(main, title,
    m ? statusBar(m) : null,
    el('section', { class: 'card summary' },
      el('h1', { text: title }),
      el('p', { class: 'big', text: `${f.correct} of ${f.total} correct` }),
      f.win !== null && f.win !== undefined ? el('p', { text: f.win ? `🏆 You beat the Scroll Keeper, ${f.score} to ${f.aiScore}.` : `The Scroll Keeper won, ${f.aiScore} to ${f.score}.` }) : null,
      el('p', { text: `This game: ${f.xp >= 0 ? '+' : ''}${f.xp} XP, ${f.coins >= 0 ? '+' : ''}${f.coins} coins.` }),
      f.result === 'out_of_lives' ? el('p', { text: 'The questions you missed are waiting in Revision, which never costs lives.' }) : null,
      f.rankUp ? el('p', { class: 'banner-soft', text: `🎉 New rank: ${f.rankUp}` }) : null,
      ...(f.badges || []).map((b) => el('p', { class: 'banner-soft', text: `🏅 Badge earned: ${b.name}${b.tier ? ` (${b.tier})` : ''}` })),
      ...(f.missions || []).map((x) => el('p', { text: `✅ Mission complete: ${x.text}` })),
      f.usedProtection ? el('p', { text: '🛡 Your free streak protection kept your streak going.' }) : null,
      f.streak ? el('p', { class: 'small muted', text: `Daily streak: ${f.streak}` }) : null,
      el('div', { class: 'quick' },
        f.challenge ? el('a', { class: 'btn btn-primary', href: `#/challenge/${f.challenge}?r=${Date.now()}`, text: 'See the results' }) : null,
        !f.challenge && g.mode !== 'daily' && g.mode !== 'tutorial' ? el('a', { class: 'btn btn-primary', href: `#/play/${g.mode}?again=${Date.now()}`, text: 'Play again' }) : null,
        el('a', { class: `btn${g.mode === 'tutorial' ? ' btn-primary' : ''}`, href: '#/', text: 'Home' }),
        el('a', { class: 'btn', href: '#/play/rev', text: 'Revision' }))));
}

// ---------- Rewards ----------

export async function rewards(main) {
  let m;
  try { m = await api.loadMe(); } catch (e) { return page(main, 'Rewards', errorBox(e, () => rewards(main))); }
  if (!m) return page(main, 'Rewards', welcome(main));
  const buy = (pack, price) => el('button', {
    type: 'button', class: 'btn', disabled: m.lives.n + pack > m.lives.max || m.coins < price,
    text: `${pack} ${pack === 1 ? 'life' : 'lives'} · 🪙${price}`,
    onclick: async (e) => {
      e.target.disabled = true;
      try { await api.post('lives/buy', { pack, ref: api.purchaseId() }); toast('Lives added.'); } catch (x) { toast(x.message); }
      rewards(main);
    },
  });
  let board = [];
  if (!api.OFFLINE) try { board = (await api.get('leaderboard')).items; } catch { /* optional */ }
  page(main, 'Rewards',
    statusBar(m),
    el('h1', { text: 'Rewards' }),
    el('section', { class: 'card' },
      el('h2', { text: 'Lives' }),
      el('p', {}, `You have ${m.lives.n} of ${m.lives.max}. One comes back every ${m.rewards.regenMinutes} minutes. `,
        m.lives.n < m.lives.max ? el('span', {}, 'Full in ', el('span', { 'data-until': m.lives.full, 'data-reload': '1', text: fmtTime(m.lives.full - api.serverNow()) }), '.') : 'You are full.'),
      el('div', { class: 'quick' }, buy(1, m.prices.life1), buy(3, m.prices.life3), buy(5, m.prices.life5)),
      m.lives.refillOn ? el('p', {}, el('button', {
        type: 'button', class: 'btn', disabled: m.lives.refillUsed || m.lives.n >= m.lives.max,
        text: m.lives.refillUsed ? 'Free refill used today' : 'Free refill (once a day)',
        onclick: async () => { try { await api.post('lives/refill'); toast('Lives refilled.'); } catch (x) { toast(x.message); } rewards(main); },
      })) : null,
      el('p', { class: 'small muted', text: 'You cannot buy more lives than the maximum. Revision, Word Explorer, Complete the Scripture and Scramble never cost lives.' })),
    el('section', { class: 'card' },
      el('h2', { text: 'Hints during a game' }),
      el('ul', {},
        el('li', { text: `Remove Two (🪙${m.prices.removeTwo}): takes away two wrong choices.` }),
        el('li', { text: `Scripture Hint (🪙${m.prices.scripture}): a clue from the text.` }),
        el('li', { text: `+10 seconds (🪙${m.prices.time}): more time in Bible Showdown.` }),
        el('li', { text: 'Next clue (free) in Who Am I?, for fewer points.' })),
      el('p', { class: 'small muted', text: 'A hint removes the 5 XP no-hint bonus. Hints never cost a life.' })),
    el('section', { class: 'card' }, el('h2', { text: 'Today’s missions' }), missionList(m)),
    board.length ? el('section', { class: 'card' }, el('h2', { text: 'Leaderboard' }),
      el('ol', { class: 'board' }, ...board.map((b) => el('li', {}, el('span', { text: b.name }), el('span', { class: 'muted', text: `${b.xp.toLocaleString()} XP` }))))) : null);
}

// ---------- Profile ----------

export async function profile(main) {
  let m;
  let p;
  try { m = await api.loadMe(); if (m) p = await api.get('profile'); } catch (e) { return page(main, 'Profile', errorBox(e, () => profile(main))); }
  if (!m) return page(main, 'Profile', welcome(main));
  const s = p.stats;
  const acc = s.answered ? Math.round((s.correct / s.answered) * 100) : 0;
  page(main, 'Profile',
    statusBar(m),
    el('h1', { text: p.name }),
    el('div', { class: 'quick' }, el('a', { class: 'btn', href: '#/rewards', text: '🎁 Rewards and lives' }), el('a', { class: 'btn', href: '#/learn', text: '📈 Your learning' }), installButton()),
    el('p', { class: 'muted', text: `${p.rank.name} · ${p.xp.toLocaleString()} XP · ${p.mastered} mastered · playing since ${new Date(p.since).toLocaleDateString()}` }),
    el('section', { class: 'card' }, el('h2', { text: 'Ranks' }),
      el('ol', { class: 'ranks' }, ...p.ranks.map((r, i) => el('li', { class: i === p.rank.index ? 'current' : i < p.rank.index ? 'past' : '' },
        el('strong', { text: r.name }), el('span', { class: 'small muted', text: ` ${r.xp.toLocaleString()} XP${r.mastered ? `, ${r.mastered} mastered` : ''}` }))))),
    el('section', { class: 'card' }, el('h2', { text: 'Statistics' }),
      el('dl', { class: 'stats' },
        ...[['Games', s.games], ['Answers', s.answered], ['Correct', `${s.correct} (${acc}%)`], ['Perfect games', s.perfect],
          ['Showdown', `${s.wins} won, ${s.losses} lost`], ['Words studied', s.words], ['Revision answers', s.revisions],
          ['Missions', s.missions], ['Books explored', s.books.length], ['Streak', `${p.streak} days`]]
          .flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })]))),
    el('section', { class: 'card' }, el('h2', { text: 'Badges' }),
      el('div', { class: 'badges' }, ...p.badges.map((b) => el('div', { class: `badge${b.tiers.some((t) => t.earned) ? ' earned' : ''}` },
        el('strong', { text: b.name }), el('span', { class: 'small', text: b.text }),
        el('span', { class: 'small muted', text: b.tiers.map((t) => `${t.earned ? '✓' : '○'} ${t.name ? `${t.name} ` : ''}${t.need}`).join(' · ') }),
        el('span', { class: 'small', text: `Progress: ${b.value}` }))))),
    p.games.length ? el('section', { class: 'card' }, el('h2', { text: 'Recent games' }),
      el('ul', {}, ...p.games.map((x) => el('li', { text: `${new Date(x.at).toLocaleString()}: ${x.name}, ${x.correct}/${x.total}${x.perfect ? ' (perfect)' : ''}${x.win === true ? ', won' : x.win === false ? ', lost' : ''}${x.result === 'out_of_lives' ? ', out of lives' : ''}` })))) : null,
    accountCard(main, m),
    api.OFFLINE ? backupCard() : appDownloads());
}

// Offline apps: the game lives in a database on this device. Let the player
// save it to a file and bring it back (new phone, reinstall).
function backupCard() {
  const file = el('input', { type: 'file', accept: '.bqgame,application/octet-stream', hidden: true, onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    if (!confirm('Replace the game progress on this device with the progress in this file?')) return;
    try {
      const engine = await import('../offline/engine.js');
      await engine.importGame(new Uint8Array(await f.arrayBuffer()));
      toast('Game progress restored.');
      location.hash = '#/';
      location.reload();
    } catch { toast('That file is not a Bible Quest game backup.'); }
  } });
  return el('section', { class: 'card' }, el('h2', { text: 'Game progress on this device' }),
    el('p', { class: 'small', text: 'This app plays without the internet, so your progress is kept on this device only. Save a backup to move it to another device or keep it safe. Bible bookmarks, notes and highlights have their own backup under Tools.' }),
    el('div', { class: 'quick' },
      el('button', { type: 'button', class: 'btn', text: '💾 Save a backup', onclick: async () => {
        const engine = await import('../offline/engine.js');
        const bytes = await engine.exportGame();
        await downloadFile(`bible-quest-${new Date().toISOString().slice(0, 10)}.bqgame`, bytes, 'application/octet-stream');
      } }),
      el('button', { type: 'button', class: 'btn', text: '📂 Restore a backup', onclick: () => file.click() }),
      file));
}

// The browser's "install app" offer, saved when it arrives.
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
function installButton() {
  const standalone = api.OFFLINE || window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return null;
  return el('button', { type: 'button', class: 'btn', text: '📲 Install the app', onclick: async () => {
    if (installEvent) { installEvent.prompt(); await installEvent.userChoice; installEvent = null; return; }
    toast(/iphone|ipad/i.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'Use your browser menu and choose Install app or Add to Home screen.');
  } });
}

function accountCard(main, m) {
  if (m.user.guest) {
    return el('section', { class: 'card' }, el('h2', { text: 'Save your progress' }),
      el('p', { text: 'You are playing as a guest on this browser. Create an account to keep your progress and play on other devices.' }),
      el('a', { class: 'btn btn-primary', href: '#/account/register', text: 'Create an account' }));
  }
  const nameBox = el('input', { value: m.user.name, maxlength: '40', 'aria-label': 'Display name' });
  return el('section', { class: 'card' }, el('h2', { text: 'Account' }),
    el('p', { text: `Signed in as ${m.user.email}` }),
    el('div', { class: 'quick' }, nameBox, el('button', { type: 'button', class: 'btn', text: 'Save name', onclick: async () => {
      try { await api.post('auth/name', { name: nameBox.value }); toast('Name saved.'); } catch (x) { toast(x.message); }
    } })),
    el('div', { class: 'quick' },
      el('button', { type: 'button', class: 'btn', text: 'New recovery code', onclick: async () => {
        const pw = prompt('Enter your password to make a new recovery code. The old code will stop working.');
        if (!pw) return;
        try { const r = await api.post('auth/recovery-code', { password: pw }); showCode(r.recoveryCode); } catch (x) { toast(x.message); }
      } }),
      el('button', { type: 'button', class: 'btn', text: 'Log out', onclick: async () => { await api.post('auth/logout'); await api.loadMe(); location.hash = '#/'; } })));
}

function showCode(code, then) {
  const dlg = el('dialog', { class: 'dialog' },
    el('h2', { text: 'Your recovery code' }),
    el('p', { text: 'Write this down or save it somewhere safe. It is the only way to get back into your account if you forget your password. It will not be shown again.' }),
    el('p', { class: 'code', text: code }),
    el('div', { class: 'quick' },
      el('button', { type: 'button', class: 'btn', text: 'Copy', onclick: async () => toast((await copyText(code)) ? 'Copied.' : 'Copy failed. Write it down.') }),
      el('button', { type: 'button', class: 'btn btn-primary', text: 'I have saved it', onclick: () => dlg.close() })));
  dlg.addEventListener('close', () => { dlg.remove(); then?.(); });
  document.body.append(dlg);
  dlg.showModal();
}

// ---------- Account: log in, register, recover ----------

export async function account(main, tab = 'login') {
  let m = null;
  try { m = await api.loadMe(); } catch { /* offline handled below */ }
  const field = (label, attrs) => el('label', { class: 'field' }, el('span', { text: label }), el('input', attrs));
  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const tabs = el('div', { class: 'study-tabs', role: 'tablist' }, ...[['login', 'Log in'], ['register', 'Create account'], ['recover', 'Forgot password']].map(([id, label]) =>
    el('a', { role: 'tab', class: 'tab-link', href: `#/account/${id}`, 'aria-selected': tab === id ? 'true' : 'false', text: label })));
  let form;
  const run = (fn) => async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await fn(new FormData(form)); } catch (x) { msg.textContent = x.message; } finally { btn.disabled = false; }
  };
  if (tab === 'register') {
    form = el('form', { class: 'card form', onsubmit: run(async (d) => {
      const r = await api.post('auth/register', { name: d.get('name'), email: d.get('email'), password: d.get('password') });
      await api.loadMe();
      showCode(r.recoveryCode, () => { location.hash = '#/'; });
    }) },
    m?.user.guest ? el('p', { class: 'small', text: 'Your guest progress will be kept.' }) : null,
    field('Display name', { name: 'name', maxlength: '40', autocomplete: 'nickname' }),
    field('Email', { name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field('Password (at least 8 characters)', { name: 'password', type: 'password', required: true, minlength: '8', autocomplete: 'new-password' }),
    el('button', { type: 'submit', class: 'btn btn-primary', text: 'Create account' }), msg);
  } else if (tab === 'recover') {
    form = el('form', { class: 'card form', onsubmit: run(async (d) => {
      const r = await api.post('auth/recover', { email: d.get('email'), code: d.get('code'), password: d.get('password') });
      await api.loadMe();
      showCode(r.recoveryCode, () => { location.hash = '#/'; });
    }) },
    el('p', { class: 'small', text: 'Use the recovery code you saved when you created your account. If you have lost it, ask the administrator for a new one.' }),
    field('Email', { name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field('Recovery code', { name: 'code', required: true, autocomplete: 'off', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX' }),
    field('New password', { name: 'password', type: 'password', required: true, minlength: '8', autocomplete: 'new-password' }),
    el('button', { type: 'submit', class: 'btn btn-primary', text: 'Reset password' }), msg);
  } else {
    form = el('form', { class: 'card form', onsubmit: run(async (d) => {
      await api.post('auth/login', { email: d.get('email'), password: d.get('password') });
      await api.loadMe();
      location.hash = '#/';
    }) },
    m && !m.user.guest ? el('p', { class: 'small', text: `You are signed in as ${m.user.email}.` }) : null,
    m?.user.guest ? el('p', { class: 'small', text: 'Logging in to another account leaves this guest progress behind. To keep it, create an account instead.' }) : null,
    field('Email', { name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field('Password', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' }),
    el('button', { type: 'submit', class: 'btn btn-primary', text: 'Log in' }), msg);
  }
  page(main, 'Account', el('h1', { text: 'Account' }), tabs, form);
}
