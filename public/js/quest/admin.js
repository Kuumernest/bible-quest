// Administrator screens.

import { el, toast } from '../util.js';
import { put } from './put.js';
import * as api from './api.js';

const TABS = [
  ['analytics', 'Overview', true],
  ['questions', 'Questions', false],
  ['new', 'New question', false],
  ['generated', 'Generated', false],
  ['reports', 'Reports', false],
  ['tournaments', 'Tournaments', true],
  ['players', 'Players', true],
  ['settings', 'Economy', true],
  ['audit', 'Audit log', true],
];
const MODE_NAMES = { wai: 'Who Am I?', mc: 'Multiple choice' };
const KIND_NAMES = { fr: 'Find the Reference', cs: 'Complete the Scripture', sc: 'Scripture Scramble', we: 'Word Explorer' };
const when = (t) => (t ? new Date(t).toLocaleString() : '');

export async function admin(main, tab, arg) {
  let m;
  try { m = await api.loadMe(); } catch (e) { put(main, el('div', { class: 'error-box', text: e.message })); return; }
  if (!m || !m.user.editor) {
    document.title = 'Admin · Bible Quest';
    put(main, el('div', { class: 'quest' }, el('h1', { text: 'Admin' }), el('p', { text: 'This area is for administrators. Log in with an administrator account.' }), el('a', { class: 'btn', href: '#/account/login', text: 'Log in' })));
    return;
  }
  const full = m.user.admin;
  tab = tab || (full ? 'analytics' : 'questions');
  const nav = el('div', { class: 'study-tabs admin-tabs', role: 'tablist' }, ...TABS.filter(([, , needFull]) => full || !needFull).map(([id, label]) =>
    el('a', { role: 'tab', class: 'tab-link', href: `#/admin/${id}`, 'aria-selected': tab === id ? 'true' : 'false', text: label })));
  const body = el('div', { class: 'admin-body' }, el('p', { class: 'muted', text: 'Loading…' }));
  document.title = 'Admin · Bible Quest';
  put(main, el('div', { class: 'quest wide' }, el('h1', { text: full ? 'Administration' : 'Question editor' }), nav, body));
  const views = { analytics, questions, new: newQuestion, generated, reports, players, settings, audit, tournaments };
  try { await (views[tab] || questions)(body, arg); } catch (e) { put(body, el('div', { class: 'error-box', text: e.message })); }
}

function table(head, rows) {
  return el('div', { class: 'table-wrap' }, el('table', { class: 'admin-table' },
    el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { text: h })))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))))));
}

async function act(fn, after) {
  try { await fn(); toast('Saved.'); after?.(); } catch (e) { toast(e.message); }
}

// ---------- Overview ----------
async function analytics(body) {
  const a = await api.get('admin/analytics');
  const o = await api.get('admin/overview');
  const pct = (c, n) => (n ? `${Math.round((c / n) * 100)}%` : '–');
  put(body, 
    el('div', { class: 'tiles' }, ...[
      ['Registered players', a.players], ['Guests', a.guests], ['Played today', a.activeToday], ['Answers today', `${a.answersToday} (${pct(a.correctToday, a.answersToday)} right)`],
      ['Coins earned', a.coinsEarned], ['Coins spent', a.coinsSpent], ['Lives lost today', a.livesLostToday], ['Lives restored today', a.livesRestoredToday],
      ['Open reports', a.openReports], ['Generated pool', `${o.pool.verses} verses, ${o.pool.words} words`],
    ].map(([k, v]) => el('div', { class: 'tile' }, el('span', { class: 'small muted', text: k }), el('strong', { text: String(v) })))),
    el('h2', { text: 'Accuracy by mode' }),
    table(['Mode', 'Answers', 'Right'], a.byMode.map((r) => [r.mode, String(r.n), pct(r.c, r.n)])),
    el('h2', { text: 'Hardest questions (3+ answers)' }),
    table(['Question', 'Answers', 'Right'], a.hardest.map((r) => [r.qid, String(r.n), pct(r.c, r.n)])),
    el('p', { class: 'small muted', text: 'Coins earned excludes starting balances. Lives restored counts purchases and refills, not the 30-minute timer.' }));
}

// ---------- Authored questions ----------
function statusButtons(id, status, after) {
  const to = (s, label, cls = 'btn') => el('button', { type: 'button', class: cls, text: label, onclick: () => act(() => api.post(`admin/questions/${encodeURIComponent(id)}/status`, { status: s }), after) });
  return el('div', { class: 'quick' },
    status !== 'published' ? to('published', 'Publish', 'btn btn-primary') : null,
    status === 'published' ? to('review', 'Unpublish') : null,
    status !== 'rejected' && status !== 'published' ? to('rejected', 'Reject') : null,
    status !== 'archived' ? to('archived', 'Archive') : null,
    status === 'archived' || status === 'rejected' ? to('review', 'Back to review') : null);
}

function authoredDetail(q) {
  const d = q.data;
  if (q.mode === 'wai') {
    return el('div', {}, el('p', {}, el('strong', { text: `Answer: ${d.answer}` })),
      el('ol', {}, ...d.clues.map((c) => el('li', {}, c.text, el('div', { class: 'small muted' }, `${c.ref}${c.keyword ? `, keyword “${c.keyword}”` : ''}: `, el('em', { text: c.kjv || '' }))))));
  }
  return el('div', {}, el('p', { text: d.prompt }),
    el('ol', { type: 'A' }, ...d.options.map((o, i) => el('li', { class: i === d.answer ? 'right-text' : '', text: `${o}${i === d.answer ? '  ✓' : ''}` }))),
    el('p', { class: 'small', text: `Source: ${d.ref}. Difficulty ${d.difficulty}. ${d.explanation}` }));
}

async function questions(body) {
  const mode = el('select', { 'aria-label': 'Mode' }, el('option', { value: '', text: 'All types' }), ...Object.entries(MODE_NAMES).map(([v, t]) => el('option', { value: v, text: t })));
  const status = el('select', { 'aria-label': 'Status' }, el('option', { value: '', text: 'Any status' }), ...['review', 'published', 'draft', 'rejected', 'archived'].map((s) => el('option', { value: s, text: s })));
  status.value = 'review';
  const q = el('input', { type: 'search', placeholder: 'Search text', 'aria-label': 'Search questions' });
  const list = el('div', {});
  const counts = el('p', { class: 'small muted' });
  const load = async () => {
    const params = new URLSearchParams();
    if (mode.value) params.set('mode', mode.value);
    if (status.value) params.set('status', status.value);
    if (q.value) params.set('q', q.value);
    const r = await api.get(`admin/questions?${params}`);
    counts.textContent = r.counts.map((c) => `${MODE_NAMES[c.mode] || c.mode} ${c.status}: ${c.n}`).join(' · ') || 'No authored questions yet.';
    put(list, ...(r.items.length ? r.items.map((it) => el('details', { class: 'card qrow' },
      el('summary', {}, el('strong', { text: it.mode === 'wai' ? it.data.answer : it.data.prompt }), el('span', { class: `pill ${it.status}`, text: it.status }), el('span', { class: 'small muted', text: ` ${MODE_NAMES[it.mode]} · ${it.author || ''}${it.reviewer ? ` · published by ${it.reviewer}` : ''} · ${when(it.updated)}` })),
      authoredDetail(it),
      statusButtons(it.id, it.status, load),
      el('a', { class: 'btn-link small', href: `#/admin/new/${encodeURIComponent(it.id)}`, text: 'Edit' }))) : [el('p', { class: 'muted', text: 'Nothing matches.' })]));
  };
  [mode, status].forEach((x) => x.addEventListener('change', load));
  q.addEventListener('change', load);
  put(body, 
    el('p', { class: 'small', text: 'Drafted Who Am I? questions start in review. Check each clue against its verse, then publish. Players only see published questions. Editing a published question sends it back to review.' }),
    el('div', { class: 'filters' }, mode, status, q), counts, list);
  await load();
}

async function newQuestion(body, editId) {
  let existing = null;
  if (editId) existing = await api.get(`admin/questions/${encodeURIComponent(editId)}`);
  const type = el('select', { 'aria-label': 'Question type', disabled: !!existing }, el('option', { value: 'wai', text: 'Who Am I?' }), el('option', { value: 'mc', text: 'Multiple choice' }));
  if (existing) type.value = existing.mode;
  const area = el('div', {});
  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const input = (label, attrs = {}) => { const i = el('input', attrs); return [el('label', { class: 'field' }, el('span', { text: label }), i), i]; };
  const draw = () => {
    put(area);
    if (type.value === 'wai') {
      const d = existing?.mode === 'wai' ? existing.data : { answer: '', clues: [] };
      const [aL, a] = input('Character', { value: d.answer, maxlength: '60', disabled: !!existing });
      const rows = [];
      for (let i = 0; i < 4; i++) {
        const c = d.clues[i] || {};
        const [tL, t] = input(`Clue ${i + 1}${i === 0 ? ' (hardest)' : i === 3 ? ' (easiest)' : ''}`, { value: c.text || '', maxlength: '240' });
        const [rL, r] = input('Reference, like Exod.3.2', { value: c.ref || '', maxlength: '20' });
        const [kL, k] = input('Keyword that must appear in the verse (optional)', { value: c.keyword || '', maxlength: '60' });
        rows.push({ t, r, k });
        area.append(el('fieldset', { class: 'card' }, tL, el('div', { class: 'row2' }, rL, kL)));
      }
      area.prepend(aL);
      area.collect = () => ({ answer: a.value, clues: rows.filter((x) => x.t.value.trim()).map((x) => ({ text: x.t.value, ref: x.r.value.trim(), keyword: x.k.value })) });
    } else {
      const d = existing?.mode === 'mc' ? existing.data : { prompt: '', options: ['', '', '', ''], answer: 0, ref: '', explanation: '', difficulty: 2 };
      const [pL, p] = input('Question', { value: d.prompt, maxlength: '300' });
      const opts = d.options.map((o, i) => input(`Choice ${'ABCD'[i]}`, { value: o, maxlength: '120' }));
      const right = el('select', { 'aria-label': 'Correct choice' }, ...'ABCD'.split('').map((l, i) => el('option', { value: String(i), text: `Correct: ${l}` })));
      right.value = String(d.answer);
      const [rL, r] = input('Source reference, like Gen.6.14', { value: d.ref, maxlength: '20' });
      const ex = el('textarea', { maxlength: '600', 'aria-label': 'Explanation' });
      ex.value = d.explanation;
      const diff = el('select', { 'aria-label': 'Difficulty' }, ...[1, 2, 3].map((n) => el('option', { value: String(n), text: `Difficulty ${n}` })));
      diff.value = String(d.difficulty || 2);
      const show = el('input', { type: 'checkbox', checked: !!d.showVerse });
      area.append(pL, ...opts.map((o) => o[0]), el('div', { class: 'quick' }, right, diff), rL,
        el('label', { class: 'field' }, el('span', { text: 'Explanation shown after answering' }), ex),
        el('label', {}, show, ' Show the verse text with the question'));
      area.collect = () => ({ prompt: p.value, options: opts.map((o) => o[1].value), answer: +right.value, ref: r.value.trim(), explanation: ex.value, difficulty: +diff.value, showVerse: show.checked });
    }
  };
  type.addEventListener('change', draw);
  draw();
  const save = el('button', { type: 'button', class: 'btn btn-primary', text: existing ? 'Save changes' : 'Save for review', onclick: async () => {
    msg.textContent = '';
    save.disabled = true;
    try {
      if (existing) await api.put(`admin/questions/${encodeURIComponent(existing.id)}`, { data: area.collect() });
      else await api.post('admin/questions', { mode: type.value, data: area.collect() });
      toast('Saved. It is waiting in review.');
      location.hash = '#/admin/questions';
    } catch (e) { msg.textContent = e.message; } finally { save.disabled = false; }
  } });
  put(body, 
    el('p', { class: 'small', text: 'Every reference is checked against the KJV text before saving. A keyword, if given, must appear in that verse. New and edited questions go to review; publish them from the Questions tab.' }),
    type, area, el('div', { class: 'quick' }, save), msg);
}

// ---------- Generated ----------
function previewBlock(p) {
  if (!p) return el('p', { class: 'muted', text: 'No preview.' });
  return el('div', { class: 'small' },
    el('p', {}, el('strong', { text: p.prompt.text }), p.prompt.verse ? el('div', { class: 'verse-q', text: p.prompt.verse }) : null),
    p.options ? el('ol', { type: 'A' }, ...p.options.map((o, i) => el('li', { class: i === p.answer ? 'right-text' : '', text: `${o}${i === p.answer ? '  ✓' : ''}` }))) : null,
    p.parts ? el('p', { text: `Answer: ${p.parts.join(' | ')}` }) : null,
    p.explain?.ref ? el('p', { class: 'muted', text: `Source: ${p.explain.ref}` }) : null);
}

async function generated(body) {
  const kind = el('select', { 'aria-label': 'Kind' }, ...Object.entries(KIND_NAMES).map(([v, t]) => el('option', { value: v, text: t })));
  const q = el('input', { type: 'search', placeholder: 'Search verse text or reference (John 3:16)', 'aria-label': 'Search' });
  const list = el('div', {});
  const off = el('div', {});
  const load = async () => {
    const r = await api.get(`admin/generated?kind=${kind.value}&q=${encodeURIComponent(q.value)}`);
    put(off, r.disabled.length ? el('details', { class: 'card' }, el('summary', { text: `${r.disabled.length} switched off` }),
      el('ul', {}, ...r.disabled.map((d) => el('li', {}, `${d.id} `, el('span', { class: 'small muted', text: d.note || '' }), ' ',
        el('button', { type: 'button', class: 'btn-link', text: 'Switch on', onclick: () => act(() => api.post(`admin/generated/${encodeURIComponent(d.id)}`, { action: 'enable' }), load) }))))) : '');
    put(list, ...r.items.map((it) => el('div', { class: 'card qrow' },
      el('div', { class: 'small muted', text: it.id }), previewBlock(it.preview),
      it.override ? el('button', { type: 'button', class: 'btn', text: 'Switch on', onclick: () => act(() => api.post(`admin/generated/${encodeURIComponent(it.id)}`, { action: 'enable' }), load) })
        : el('button', { type: 'button', class: 'btn', text: 'Switch off', onclick: () => { const note = prompt('Why? (optional)') ?? ''; act(() => api.post(`admin/generated/${encodeURIComponent(it.id)}`, { action: 'disable', note }), load); } }))));
  };
  kind.addEventListener('change', load);
  q.addEventListener('change', load);
  put(body, 
    el('p', { class: 'small', text: 'These questions are built from the KJV text, the STEPBible lexicon and OpenBible cross references, so their answers come straight from the data. Wrong-answer choices are picked automatically; switch off any question whose choices are confusing.' }),
    el('div', { class: 'filters' }, kind, q), off, list);
  await load();
}

// ---------- Reports ----------
async function reports(body) {
  const status = el('select', { 'aria-label': 'Status' }, ...['open', 'resolved', 'dismissed'].map((s) => el('option', { value: s, text: s })));
  const list = el('div', {});
  const load = async () => {
    const r = await api.get(`admin/reports?status=${status.value}`);
    put(list, ...(r.items.length ? r.items.map((it) => el('div', { class: 'card qrow' },
      el('p', {}, el('strong', { text: it.reason.replace('_', ' ') }), ` from ${it.name}${it.email ? ` (${it.email})` : ''}, ${when(it.at)}`),
      it.text ? el('p', { text: `“${it.text}”` }) : null,
      el('p', { class: 'small muted', text: it.qid }),
      it.preview ? previewBlock(it.preview) : el('a', { href: '#/admin/questions', class: 'small', text: 'Find it in Questions' }),
      it.status === 'open' ? el('div', { class: 'quick' },
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Switch question off and resolve', onclick: () => act(() => api.post(`admin/reports/${it.id}`, { status: 'resolved', disable: true }), load) }),
        el('button', { type: 'button', class: 'btn', text: 'Resolve', onclick: () => act(() => api.post(`admin/reports/${it.id}`, { status: 'resolved' }), load) }),
        el('button', { type: 'button', class: 'btn', text: 'Dismiss', onclick: () => act(() => api.post(`admin/reports/${it.id}`, { status: 'dismissed' }), load) })) : el('p', { class: 'small muted', text: `${it.status} by ${it.resolved_by || ''}` }))) : [el('p', { class: 'muted', text: 'No reports.' })]));
  };
  status.addEventListener('change', load);
  put(body, el('div', { class: 'filters' }, status), list);
  await load();
}

// ---------- Players ----------
async function players(body, id) {
  if (id) return player(body, id);
  const q = el('input', { type: 'search', placeholder: 'Email or name', 'aria-label': 'Search players' });
  const list = el('div', {});
  const load = async () => {
    const r = await api.get(`admin/players?q=${encodeURIComponent(q.value)}`);
    put(list, table(['Name', 'Email', 'Role', 'Status', 'XP', 'Coins', 'Lives', ''], r.items.map((u) => [
      u.name, u.email || '(guest)', u.role, u.status, String(u.xp), String(u.coins ?? ''), String(u.lives ?? ''),
      el('a', { href: `#/admin/players/${u.id}`, text: 'Open' })])));
  };
  q.addEventListener('change', load);
  put(body, el('div', { class: 'filters' }, q), list);
  await load();
}

async function player(body, id) {
  const r = await api.get(`admin/players/${id}`);
  const u = r.user;
  const reload = () => player(body, id);
  const role = el('select', { 'aria-label': 'Role' }, ...['player', 'editor', 'admin'].map((x) => el('option', { value: x, text: x })));
  role.value = u.role;
  put(body, 
    el('a', { href: '#/admin/players', class: 'btn-link', text: '← All players' }),
    el('h2', { text: `${u.name} ${u.email ? `(${u.email})` : '(guest)'}` }),
    el('p', { text: `Status ${u.status} · ${u.xp} XP · streak ${u.streak} · joined ${when(u.created_at)}` }),
    el('div', { class: 'quick' },
      u.status === 'active' ? el('button', { type: 'button', class: 'btn', text: 'Suspend', onclick: () => confirm('Suspend this player? They will be signed out.') && act(() => api.post(`admin/players/${id}`, { action: 'suspend' }), reload) })
        : el('button', { type: 'button', class: 'btn', text: 'Reactivate', onclick: () => act(() => api.post(`admin/players/${id}`, { action: 'activate' }), reload) }),
      u.email ? el('button', { type: 'button', class: 'btn', text: 'Issue new recovery code', onclick: async () => {
        if (!confirm('Make a new recovery code for this player? Their old code stops working. Give the new code to them privately.')) return;
        try { const x = await api.post(`admin/players/${id}`, { action: 'reset-code' }); prompt('New recovery code (copy it now):', x.recoveryCode); } catch (e) { toast(e.message); }
      } }) : null,
      role, el('button', { type: 'button', class: 'btn', text: 'Set role', onclick: () => act(() => api.post(`admin/players/${id}`, { action: 'role', role: role.value }), reload) })),
    r.stats ? el('p', { class: 'small', text: `Games ${r.stats.games} · answers ${r.stats.answered} · correct ${r.stats.correct} · missions ${r.stats.missions}` }) : null,
    el('h3', { text: 'Coin and XP transactions (latest 100)' }),
    table(['When', 'Coins', 'XP', 'Reason', 'Ref'], r.wallet.map((t) => [when(t.at), String(t.coins), String(t.xp), t.reason, el('span', { class: 'small muted', text: t.ref })])),
    el('h3', { text: 'Life transactions (latest 100)' }),
    table(['When', 'Change', 'After', 'Reason'], r.lives.map((t) => [when(t.at), String(t.delta), String(t.after), t.reason])));
}

// ---------- Settings ----------
const SETTING_GROUPS = [
  ['Starting balance', [['start_lives', 'Lives'], ['start_xp', 'XP'], ['start_coins', 'Coins']]],
  ['Lives', [['max_lives', 'Maximum lives'], ['regen_minutes', 'Minutes per life'], ['daily_refill', 'Daily free refill (1 on, 0 off)']]],
  ['Rewards', [['xp_correct', 'XP per correct answer'], ['xp_no_hint', 'Extra XP without hints'], ['xp_complete', 'XP for finishing'], ['xp_perfect', 'Extra XP for a perfect game'],
    ['coins_correct', 'Coins per correct answer'], ['coins_complete', 'Coins for finishing'], ['revision_xp', 'Revision XP'], ['revision_coins', 'Revision coins'],
    ['mission_xp', 'Mission XP'], ['mission_coins', 'Mission coins'], ['missions_per_day', 'Missions per day']]],
  ['Modes', [['wai_clue_bonus', 'Who Am I? XP per unused clue'], ['showdown_seconds', 'Showdown seconds per question'], ['showdown_speed_max', 'Showdown speed bonus (max XP)'], ['showdown_win_coins', 'Coins for beating the Scroll Keeper']]],
  ['Prices', [['price_life_1', '1 life'], ['price_life_3', '3 lives'], ['price_life_5', '5 lives'], ['hint_remove_two', 'Remove Two'], ['hint_scripture', 'Scripture Hint'], ['hint_time', '+10 seconds'], ['hint_adventure', 'Adventure hint']]],
];
const LIFE_MODES = { showdown: 'Bible Showdown', wai: 'Who Am I?', daily: 'Daily Challenge', fr: 'Find the Reference', cs: 'Complete the Scripture', sc: 'Scripture Scramble', we: 'Word Explorer', rev: 'Revision', tutorial: 'Tutorial' };

async function settings(body) {
  const { settings: s, defaults } = await api.get('admin/settings');
  const inputs = {};
  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const groups = SETTING_GROUPS.map(([title, fields]) => el('fieldset', { class: 'card' }, el('legend', { text: title }),
    el('div', { class: 'settings-grid' }, ...fields.map(([k, label]) => {
      inputs[k] = el('input', { type: 'number', value: String(s[k]), step: '1', min: '0' });
      return el('label', { class: 'field' }, el('span', { text: `${label}${s[k] !== defaults[k] ? ` (default ${defaults[k]})` : ''}` }), inputs[k]);
    }))));
  const lifeBoxes = {};
  const lifeSet = el('fieldset', { class: 'card' }, el('legend', { text: 'Which modes cost a life per wrong answer' }),
    ...Object.entries(LIFE_MODES).map(([k, label]) => { lifeBoxes[k] = el('input', { type: 'checkbox', checked: !!s.life_cost[k] }); return el('label', { class: 'check' }, lifeBoxes[k], ` ${label}`); }));
  const rankRows = s.ranks.map((r) => ({ name: el('input', { value: r.name, maxlength: '40', 'aria-label': 'Rank name' }), xp: el('input', { type: 'number', value: String(r.xp), 'aria-label': 'XP needed' }), mastered: el('input', { type: 'number', value: String(r.mastered), 'aria-label': 'Mastered questions needed' }) }));
  const rankSet = el('fieldset', { class: 'card' }, el('legend', { text: 'Ranks (XP and mastered questions both needed)' }),
    table(['Rank', 'XP', 'Mastered'], rankRows.map((r) => [r.name, r.xp, r.mastered])));
  const save = el('button', { type: 'button', class: 'btn btn-primary', text: 'Save economy settings', onclick: async () => {
    msg.textContent = '';
    const out = {};
    for (const [k, i] of Object.entries(inputs)) { const v = parseInt(i.value, 10); if (v !== s[k]) out[k] = v; }
    const lc = Object.fromEntries(Object.entries(lifeBoxes).map(([k, b]) => [k, b.checked ? 1 : 0]));
    if (JSON.stringify(lc) !== JSON.stringify(s.life_cost)) out.life_cost = lc;
    const ranks = rankRows.map((r) => ({ name: r.name.value, xp: parseInt(r.xp.value, 10), mastered: parseInt(r.mastered.value, 10) }));
    if (JSON.stringify(ranks) !== JSON.stringify(s.ranks)) out.ranks = ranks;
    if (!Object.keys(out).length) { msg.textContent = 'Nothing changed.'; return; }
    try { await api.put('admin/settings', { settings: out }); toast('Saved. New values apply from the next request.'); settings(body); } catch (e) { msg.textContent = e.message; }
  } });
  const reset = el('button', { type: 'button', class: 'btn', text: 'Reset everything to defaults', onclick: () => confirm('Reset all economy settings to the defaults?') && act(() => api.put('admin/settings', { reset: Object.keys(defaults) }), () => settings(body)) });
  put(body, el('p', { class: 'small', text: 'Every change is recorded in the audit log. Balances already paid are not changed.' }), ...groups, lifeSet, rankSet, el('div', { class: 'quick' }, save, reset), msg);
}

// ---------- Audit ----------
async function audit(body) {
  const r = await api.get('admin/audit');
  put(body, table(['When', 'Who', 'Action', 'Target', 'Detail'], r.items.map((a) => [when(a.at), a.actor, a.action, a.target || '', el('span', { class: 'small', text: a.detail || '' })])));
}

// ---------- Tournaments and seasonal events ----------
async function tournaments(body) {
  const d = await api.get('challenges');
  const title = el('input', { maxlength: '60', placeholder: 'e.g. Easter Tournament 2027', 'aria-label': 'Title' });
  const starts = el('input', { type: 'datetime-local', 'aria-label': 'Starts' });
  const ends = el('input', { type: 'datetime-local', 'aria-label': 'Ends' });
  const count = el('select', { 'aria-label': 'Questions' }, ...[7, 10, 15].map((n) => el('option', { value: String(n), text: `${n} questions` })));
  const books = el('select', { multiple: true, size: '6', 'aria-label': 'Books (optional)' }, ...d.books.map((b) => el('option', { value: b.id, text: b.name })));
  const msg = el('p', { class: 'form-msg', role: 'alert' });
  const create = el('button', { type: 'button', class: 'btn btn-primary', text: 'Create tournament', onclick: async () => {
    msg.textContent = '';
    try {
      const r = await api.post('challenges', { kind: 'tournament', title: title.value, starts: new Date(starts.value).toISOString(), ends: new Date(ends.value).toISOString(), questions: +count.value, books: [...books.selectedOptions].map((o) => o.value) });
      toast(`Tournament ${r.id} created.`);
      tournaments(body);
    } catch (e) { msg.textContent = e.message; }
  } });
  put(body,
    el('p', { class: 'small', text: 'A tournament is one fixed set of questions open to every player between two dates, one try each, ranked by score. Use it for seasonal events (Easter, Christmas, a church week). It appears on every player\'s Together page.' }),
    el('div', { class: 'card form' }, el('label', { class: 'field' }, el('span', { text: 'Title' }), title),
      el('div', { class: 'row2' }, el('label', { class: 'field' }, el('span', { text: 'Starts' }), starts), el('label', { class: 'field' }, el('span', { text: 'Ends' }), ends)),
      count, el('label', { class: 'field' }, el('span', { text: 'Only these books (optional; hold Ctrl or Cmd for several)' }), books), create, msg),
    el('h2', { text: 'Current and recent' }),
    d.tournaments.length ? table(['Title', 'Code', 'Opens', 'Closes', 'Players', ''], d.tournaments.map((t) => [t.title, t.id, when(t.starts), when(t.ends), String(t.players), el('a', { href: `#/challenge/${t.id}`, text: 'Results' })]))
      : el('p', { class: 'muted', text: 'No tournaments yet.' }));
}
