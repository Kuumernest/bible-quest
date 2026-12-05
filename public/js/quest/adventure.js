// Adventure screens: the world map, scenes with their puzzles, and the satchel.

import { el, toast } from '../util.js';
import { put } from './put.js';
import * as api from './api.js';
import { play } from './sound.js';
import * as narr from './narrate.js';

const STAR = (n, of = 3) => '★'.repeat(n) + '☆'.repeat(of - n);

function page(main, title, ...children) {
  document.title = `${title} · Bible Quest`;
  put(main, el('div', { class: 'quest adventure' }, ...children));
}

// ---------- Map ----------

export async function map(main, worldArg) {
  page(main, 'Adventure', el('p', { class: 'muted', text: 'Unrolling the map…' }));
  let m;
  let o;
  try {
    m = await api.loadMe();
    if (!m) { location.hash = '#/'; return; }
    o = await api.get('adventure');
  } catch (e) { page(main, 'Adventure', el('div', { class: 'error-box', text: e.message })); return; }
  const nextWorld = o.worlds.find((w) => w.nodes?.some((n) => n.id === o.next))?.id || 1;
  const sel = +worldArg || nextWorld;
  const world = o.worlds.find((w) => w.id === sel) || o.worlds[0];

  const tabs = el('div', { class: 'world-tabs', role: 'tablist', 'aria-label': 'Worlds' }, ...o.worlds.map((w) => el('a', {
    role: 'tab', href: `#/adventure/world/${w.id}`, class: `world-tab${w.id === world.id ? ' current' : ''}${w.soon ? ' soon' : !w.open ? ' locked' : ''}`,
    'aria-selected': w.id === world.id ? 'true' : 'false',
  }, el('span', { class: 'wt-icon', 'aria-hidden': 'true', text: w.soon || !w.open ? '🔒' : w.icon }), el('span', { class: 'wt-name', text: `${w.id}. ${w.name}` }), w.done ? el('span', { class: 'small', text: '✓' }) : null)));

  let body;
  if (world.soon) {
    body = el('section', { class: 'map-sky' }, el('h2', { text: `${world.icon} ${world.name}` }), el('p', { text: world.about }),
      el('p', { class: 'muted', text: 'This world is not written yet. It will open in a later update.' }));
  } else {
    const path = el('ol', { class: 'trail' }, ...world.nodes.map((n, i) => {
      const cls = `stop ${n.status}${n.boss ? ' boss' : ''}${n.secret ? ' secret' : ''} pos${i % 4}`;
      const closed = n.status === 'locked' || n.status === 'hidden';
      const inner = [
        el('span', { class: 'stop-dot', 'aria-hidden': 'true', text: n.status === 'locked' ? '🔒' : n.status === 'hidden' ? '?' : n.icon }),
        el('span', { class: 'stop-label' }, el('strong', { text: n.title }), el('span', { class: 'small muted', text: n.place }),
          n.status === 'done' ? el('span', { class: 'stars', 'aria-label': `${n.stars} of 3 stars`, text: STAR(n.stars) }) : null,
          n.secret && !closed ? el('span', { class: 'small', text: '✦ secret level' }) : null,
          n.treasure !== undefined && n.status !== 'locked' ? el('span', { class: 'small', text: n.treasure ? '💎 treasure found' : '💎 a treasure is hidden here' }) : null),
      ];
      return el('li', { class: cls },
        closed ? el('div', { class: 'stop-btn', 'aria-disabled': 'true' }, ...inner)
          : el('a', { class: 'stop-btn', href: `#/adventure/${n.id}`, 'aria-current': n.id === o.next ? 'step' : undefined }, ...inner));
    }));
    const auto = narr.supported() ? el('label', { class: 'check small' }, el('input', { type: 'checkbox', checked: narr.autoOn(), onchange: (e) => narr.setAuto(e.target.checked) }), ' Read stories aloud automatically') : null;
    body = el('section', { class: 'map-sky' },
      el('h2', { text: `${world.icon} ${world.name}` }), el('p', { text: world.about }),
      world.intro ? el('div', { class: 'world-intro' }, ...world.intro.map((t) => el('p', { text: t }))) : null,
      el('div', { class: 'quick' }, narr.listenButton(el, () => [`World ${world.id}. ${world.name}.`, ...(world.intro || [])], 'Hear the story of this world'), auto),
      !world.open ? el('p', { text: 'Finish the trial at the end of the world before this one to open it.' }) : null,
      path);
  }

  const satchel = el('section', { class: 'card' }, el('h2', { text: '🎒 Your satchel' }),
    el('div', { class: 'satchel' }, ...o.artifacts.map((a) => (a.owned
      ? el('details', { class: 'artifact' }, el('summary', {}, el('span', { class: 'art-icon', 'aria-hidden': 'true', text: a.icon }), a.name),
        el('p', { class: 'small', text: a.text }), el('p', { class: 'small' }, el('a', { href: `#/${a.key.split('.').join('/')}`, text: a.ref }), `: ${a.kjv}`))
      : el('div', { class: 'artifact empty', title: 'Not found yet' }, el('span', { class: 'art-icon', 'aria-hidden': 'true', text: '?' }), el('span', { class: 'small muted', text: 'Not found yet' }))))));

  page(main, 'Adventure',
    el('div', { class: 'adv-head' }, el('h1', { text: 'Adventure' }),
      el('span', { class: 'small muted', text: `${o.stars} of ${o.maxStars} stars` }),
      o.next ? el('a', { class: 'btn btn-primary', href: `#/adventure/${o.next}`, text: 'Continue the journey' }) : null),
    tabs, body, satchel);
  const trail = main.querySelector('.trail');
  if (trail) {
    drawRoad(trail);
    const redraw = () => { if (trail.isConnected) drawRoad(trail); else window.removeEventListener('resize', redraw); };
    window.addEventListener('resize', redraw);
  }
  main.querySelector('.stop-btn[aria-current]')?.scrollIntoView({ block: 'center' });
}

// A winding road through the lamp of every place; lit up to the furthest place reached.
function drawRoad(trail) {
  trail.querySelector('svg.road')?.remove();
  const box = trail.getBoundingClientRect();
  const pts = [...trail.querySelectorAll('.stop-dot')].map((d) => {
    const r = d.getBoundingClientRect();
    return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
  });
  if (pts.length < 2) return;
  const curve = (list) => list.reduce((acc, [x, y], i) => {
    if (!i) return `M ${x} ${y}`;
    const [px, py] = list[i - 1];
    const my = (py + y) / 2;
    return `${acc} C ${px} ${my}, ${x} ${my}, ${x} ${y}`;
  }, '');
  const stops = [...trail.querySelectorAll('.stop')];
  const reached = stops.reduce((n, s, i) => (s.classList.contains('locked') || s.classList.contains('hidden') ? n : i), 0);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'road');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cls, list] of [['road-base', pts], ['road-lit', pts.slice(0, reached + 1)]]) {
    if (list.length < 2) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', cls);
    path.setAttribute('d', curve(list));
    svg.append(path);
  }
  trail.prepend(svg);
}

// ---------- Scene ----------

export async function scene(main, id) {
  page(main, 'Adventure', el('p', { class: 'muted', text: 'Travelling…' }));
  let s;
  try {
    if (!(await api.loadMe())) { location.hash = '#/'; return; }
    s = await api.get(`adventure/node/${encodeURIComponent(id)}`);
  } catch (e) {
    page(main, 'Adventure', el('div', { class: 'card' }, el('p', { text: e.message }), el('a', { class: 'btn', href: '#/adventure', text: 'Back to the map' })));
    return;
  }
  render(main, s);
}

function render(main, s) {
  const puzzleBox = el('section', { class: 'card puzzle', 'aria-live': 'polite' });
  const passage = el('section', { class: 'scroll' }, el('h2', { text: '📜 Read' }),
    ...s.passage.map((v) => el('p', { class: 'scroll-verse' }, el('a', { class: 'vref', href: `#/${v.key.split('.').join('/')}`, text: v.ref }), ' ', numbered(v.text, s.puzzle?.numbers))));
  const head = el('div', { class: 'scene-head' },
    el('a', { href: `#/adventure/world/${s.world.id}`, class: 'btn-link', text: `← ${s.world.icon} ${s.world.name}` }),
    el('h1', {}, el('span', { 'aria-hidden': 'true', text: `${s.icon} ` }), s.title),
    s.secret ? el('p', { class: 'small', text: '✦ A secret level, opened by the treasure you found.' }) : null,
    el('p', { class: 'muted', text: s.place }));
  const lines = () => [`${s.title}. ${s.place}.`, ...(s.worldIntro || []), ...s.story];
  page(main, s.title, head,
    el('section', { class: 'parchment story' },
      el('div', { class: 'story-tools' }, narr.listenButton(el, lines, 'Listen')),
      s.worldIntro ? el('div', { class: 'prologue' }, ...s.worldIntro.map((t) => el('p', { text: t }))) : null,
      ...s.story.map((t) => el('p', { text: t }))),
    passage, puzzleBox);
  if (narr.autoOn() && !s.finishedRun) setTimeout(() => narr.narrate(lines()), 300);
  if (s.finishedRun) return showComplete(puzzleBox, s, null);
  drawPuzzle(puzzleBox, s, main);
}

function numbered(text, on) {
  if (!on) return text;
  return el('span', {}, ...text.split(/\s+/).map((w, i) => el('span', { class: 'nw' }, el('sup', { text: String(i + 1) }), w, ' ')));
}

function drawPuzzle(box, s, main) {
  const p = s.puzzle;
  const status = el('p', { class: 'puzzle-status', role: 'status' });
  const header = el('div', { class: 'puzzle-head' },
    el('strong', { text: s.boss ? `Trial ${s.step + 1} of ${s.steps}` : 'Puzzle' }),
    s.boss ? el('span', { class: 'small', text: `❤ ${s.lives} · each wrong answer costs a life` }) : el('span', { class: 'small muted', text: 'No lives used. Take your time.' }),
    el('span', { class: 'small muted', text: `Mistakes ${s.mistakes} · hints ${s.hints}` }));
  const hintBtn = el('button', { type: 'button', class: 'btn', text: `Hint · 🪙${s.hintPrice}`, onclick: async () => {
    hintBtn.disabled = true;
    try {
      const r = await api.post('adventure/hint', { node: s.id, step: s.step });
      api.patchMe((m) => { m.coins = r.coins; });
      s.puzzle = r.puzzle;
      s.hints = r.hints;
      play('unlock');
      toast(r.text);
      if (p.type === 'cipher' && r.puzzle.numbers) return render(main, s);
      drawPuzzle(box, s, main);
    } catch (e) { toast(e.message); hintBtn.disabled = false; }
  } });

  async function submit(answer, quiet) {
    let r;
    try { r = await api.post('adventure/solve', { node: s.id, step: s.step, answer }); } catch (e) { toast(e.message); return null; }
    api.patchMe((m) => { m.coins = r.coins; if (r.livesNow) m.lives.n = r.livesNow.n; });
    if (r.lives !== undefined) s.lives = r.lives;
    if (r.failed) {
      play('fail');
      put(box, el('h2', { text: 'The trial is lost, for now' }), el('p', { text: r.message }),
        el('div', { class: 'quick' }, el('a', { class: 'btn btn-primary', href: '#/rewards', text: 'Get lives' }), el('a', { class: 'btn', href: '#/adventure', text: 'Back to the map' })));
      return null;
    }
    if (r.treasure) { play('treasure'); treasure(r.treasure); }
    if (r.complete) { play(s.boss ? 'fanfare' : 'complete'); showComplete(box, s, r.complete); return r; }
    if (r.ok && r.nextPuzzle) {
      s.puzzle = r.nextPuzzle;
      s.step++;
      s.mistakes = r.mistakes;
      play('correct');
      toast('Correct! The next trial awaits.');
      drawPuzzle(box, s, main);
      return r;
    }
    s.mistakes = r.mistakes ?? s.mistakes;
    if (!quiet) {
      play(s.boss ? 'life' : 'wrong');
      status.textContent = r.right !== undefined ? `Not yet: ${r.right} of ${r.of} are right.` : 'Not yet. Read the passage again.';
      status.className = 'puzzle-status no';
      header.lastChild.textContent = `Mistakes ${s.mistakes} · hints ${s.hints}`;
      if (s.boss) header.children[1].textContent = `❤ ${s.lives} · each wrong answer costs a life`;
    }
    return r;
  }

  const widget = WIDGETS[p.type](p, submit, status, s);
  put(box, header, el('h2', { class: 'qtext', text: p.prompt }), widget, status, el('div', { class: 'quick hints' }, hintBtn));
}

// ---------- Puzzle widgets ----------

const WIDGETS = {
  lock(p, submit) {
    const slots = Array(p.length).fill(null);
    [...p.revealed].forEach((c, i) => { slots[i] = { c, fixed: true }; });
    const used = new Set();
    const row = el('div', { class: 'lock-slots', 'aria-label': 'Your word' });
    const tiles = el('div', { class: 'lock-tiles' });
    const go = el('button', { type: 'button', class: 'btn btn-primary', text: 'Open the lock' });
    const draw = () => {
      put(row, ...slots.map((x, i) => el('button', {
        type: 'button', class: `slot${x?.fixed ? ' fixed' : ''}`, 'aria-label': x ? `Letter ${x.c}, tap to remove` : `Empty letter ${i + 1}`,
        text: x?.c || '', disabled: !x || x.fixed, onclick: () => { used.delete(x.t); slots[i] = null; draw(); },
      })));
      put(tiles, ...p.tiles.map((c, t) => el('button', {
        type: 'button', class: 'tile', text: c, disabled: used.has(t),
        onclick: () => { const i = slots.findIndex((x) => !x); if (i < 0) return; play('pick'); slots[i] = { c, t }; used.add(t); draw(); },
      })));
      go.disabled = slots.some((x) => !x);
    };
    go.onclick = async () => {
      go.disabled = true;
      const r = await submit(slots.map((x) => x.c).join(''));
      if (r && !r.ok) { slots.forEach((x, i) => { if (x && !x.fixed) slots[i] = null; }); used.clear(); draw(); }
    };
    draw();
    return el('div', { class: 'lock' }, row, tiles, el('div', { class: 'quick' }, go));
  },

  riddle(p, submit) {
    const input = el('input', { type: 'text', autocomplete: 'off', 'aria-label': 'Your answer', placeholder: p.first ? `${p.first}…` : 'Your answer' });
    const form = el('form', { class: 'quick', onsubmit: async (e) => { e.preventDefault(); if (input.value.trim()) await submit(input.value); } },
      input, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Answer' }));
    return el('div', {}, p.ref ? el('p', { class: 'hint-text', text: `Look at ${p.ref}.` }) : null, form);
  },

  cipher(p, submit) {
    const codes = el('div', { class: 'codes' }, ...p.codes.map((c) => el('span', { class: `code-chip${c.word ? ' solved' : ''}`, text: c.word ? `${c.code} = ${c.word}` : c.code })));
    const input = el('input', { type: 'text', autocomplete: 'off', 'aria-label': 'Decoded message', placeholder: 'The decoded message' });
    return el('div', {},
      el('p', { class: 'small muted', text: 'Example: 3·2 means verse 3, word 2. Count every word, including small ones like "and" and "the".' }),
      codes,
      el('form', { class: 'quick', onsubmit: async (e) => { e.preventDefault(); if (input.value.trim()) await submit(input.value); } },
        input, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Decode' })));
  },

  order(p, submit) {
    const n = p.items.length;
    const byId = new Map(p.items.map((x) => [x.id, x]));
    const fixedIds = new Set(Object.values(p.fixed));
    let list = Array(n).fill(null);
    for (const [pos, id] of Object.entries(p.fixed)) list[+pos] = id;
    const rest = p.items.map((x) => x.id).filter((id) => !fixedIds.has(id));
    list = list.map((x) => (x === null ? rest.shift() : x));
    const ol = el('ol', { class: 'order-list' });
    const move = (i, d) => {
      const j = i + d;
      if (j < 0 || j >= n || fixedIds.has(list[i]) || fixedIds.has(list[j])) return;
      play('tap');
      [list[i], list[j]] = [list[j], list[i]];
      draw(j, d);
    };
    const draw = (focusIndex, d) => {
      put(ol, ...list.map((id, i) => {
        const fixed = fixedIds.has(id);
        return el('li', { class: `order-item${fixed ? ' fixed' : ''}` },
          el('span', { class: 'order-n', text: String(i + 1) }),
          el('span', { class: 'order-text', text: byId.get(id).text }),
          fixed ? el('span', { class: 'small muted', text: '📌' }) : el('span', { class: 'order-btns' },
            el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${byId.get(id).text} up`, disabled: i === 0, onclick: () => move(i, -1), text: '▲' }),
            el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${byId.get(id).text} down`, disabled: i === n - 1, onclick: () => move(i, 1), text: '▼' })));
      }));
      if (focusIndex !== undefined) ol.children[focusIndex]?.querySelector(`button[aria-label*="${d < 0 ? 'up' : 'down'}"]`)?.focus();
    };
    draw();
    return el('div', {}, ol, el('div', { class: 'quick' }, el('button', { type: 'button', class: 'btn btn-primary', text: 'Check the order', onclick: () => submit(list.slice()) })));
  },

  match(p, submit) {
    const pairs = { ...p.revealed };
    let pick = null;
    const lefts = el('div', { class: 'match-col' });
    const rights = el('div', { class: 'match-col' });
    const go = el('button', { type: 'button', class: 'btn btn-primary', text: 'Check the pairs' });
    const fixed = new Set(Object.keys(p.revealed).map(Number));
    const numberOf = (leftId) => p.lefts.findIndex((l) => l.id === leftId) + 1;
    const draw = () => {
      put(lefts, el('div', { class: 'small muted', text: p.left }), ...p.lefts.map((l) => el('button', {
        type: 'button', class: `match-item${pick === l.id ? ' picked' : ''}${pairs[l.id] !== undefined ? ' paired' : ''}`, disabled: fixed.has(l.id),
        'aria-pressed': pick === l.id ? 'true' : 'false',
        onclick: () => { play('pick'); pick = pick === l.id ? null : l.id; draw(); },
      }, el('span', { class: 'badge-n', text: String(numberOf(l.id)) }), l.text)));
      put(rights, el('div', { class: 'small muted', text: p.right }), ...p.rights.map((r) => {
        const owner = Object.keys(pairs).find((k) => pairs[k] === r.id);
        return el('button', {
          type: 'button', class: `match-item${owner !== undefined ? ' paired' : ''}`, disabled: owner !== undefined && fixed.has(+owner),
          onclick: () => {
            if (pick === null) { if (owner !== undefined) { delete pairs[owner]; draw(); } else toast(`Pick a ${p.left.toLowerCase()} first.`); return; }
            if (owner !== undefined) delete pairs[owner];
            play('pick');
            pairs[pick] = r.id;
            pick = null;
            draw();
          },
        }, owner !== undefined ? el('span', { class: 'badge-n', text: String(numberOf(+owner)) }) : null, r.text);
      }));
      go.disabled = Object.keys(pairs).length !== p.lefts.length;
    };
    go.onclick = () => submit(Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, v])));
    draw();
    return el('div', {}, el('p', { class: 'small muted', text: `Tap a ${p.left.toLowerCase()}, then the ${p.right.toLowerCase()} that goes with it. Matching numbers show your pairs.` }),
      el('div', { class: 'match' }, lefts, rights), el('div', { class: 'quick' }, go));
  },

  grid(p, submit, status) {
    const size = p.rows.length;
    let start = null;
    const state = { found: [...p.found], cells: [...p.foundCells], secret: p.secret?.cells || null };
    const wordList = el('ul', { class: 'word-list' });
    const g = el('div', { class: 'grid', style: `grid-template-columns:repeat(${size}, 1fr)`, role: 'grid', 'aria-label': 'Letter grid' });
    const inLine = ([r1, c1, r2, c2], r, c) => {
      const dr = Math.sign(r2 - r1); const dc = Math.sign(c2 - c1);
      const len = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1)) + 1;
      for (let k = 0; k < len; k++) if (r1 + dr * k === r && c1 + dc * k === c) return true;
      return false;
    };
    const draw = () => {
      put(g, ...p.rows.flatMap((row, r) => [...row].map((ch, c) => el('button', {
        type: 'button',
        class: `cell${state.cells.some((x) => inLine(x, r, c)) ? ' found' : ''}${state.secret && inLine(state.secret, r, c) ? ' secret' : ''}${start && start[0] === r && start[1] === c ? ' start' : ''}${p.hintCells.some(([hr, hc]) => hr === r && hc === c) ? ' hinted' : ''}`,
        text: ch, 'aria-label': `${ch}, row ${r + 1}, column ${c + 1}`,
        onclick: () => pickCell(r, c),
      }))));
      put(wordList, ...p.words.map((w) => el('li', { class: state.found.includes(w) ? 'done' : '', text: w })),
        p.secret ? el('li', { class: state.secret ? 'done secret-word' : 'secret-word', text: state.secret ? '💎 found!' : `💎 ${'_ '.repeat(p.secret.length).trim()}` }) : null);
    };
    async function pickCell(r, c) {
      if (!start) { play('pick'); start = [r, c]; status.textContent = 'Now tap the last letter of the word.'; status.className = 'puzzle-status'; draw(); return; }
      const a = [start[0], start[1], r, c];
      start = null;
      if (a[0] === a[2] && a[1] === a[3]) { draw(); status.textContent = ''; return; }
      const res = await submit(a, true);
      if (!res) return;
      if (res.complete) return;
      if (res.puzzle) {
        state.found = res.puzzle.found;
        state.cells = res.puzzle.foundCells;
        state.secret = res.puzzle.secret?.cells || null;
        p.hintCells = res.puzzle.hintCells;
      }
      if (!res.treasure) play(res.found ? 'found' : 'wrong');
      status.textContent = res.found ? `Found ${res.found}!` : 'No listed word there. Try again.';
      status.className = `puzzle-status ${res.found ? 'ok' : 'no'}`;
      draw();
    }
    draw();
    return el('div', {}, p.secret && !p.secret.found ? el('p', { class: 'hint-text', text: p.secret.prompt }) : null,
      el('div', { class: 'grid-wrap' }, g, wordList));
  },
};

function treasure(t) {
  const dlg = el('dialog', { class: 'dialog treasure' },
    el('div', { class: 'treasure-icon', 'aria-hidden': 'true', text: t.icon }),
    el('h2', { text: `Treasure found: ${t.name}` }), el('p', { text: t.text }), el('p', { class: 'small muted', text: t.ref }),
    el('p', { class: 'small', text: 'It is in your satchel. You still need to find the listed words to finish this place.' }),
    el('button', { type: 'button', class: 'btn btn-primary', text: 'Keep exploring', onclick: () => dlg.close() }));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function showComplete(box, s, c) {
  const next = c?.next;
  box.classList.add('complete');
  put(box, 
    el('h2', { text: s.boss ? '🏆 Trial complete!' : '✨ Solved!' }),
    c ? el('p', { class: 'stars big', 'aria-label': `${c.stars} of 3 stars`, text: STAR(c.stars) }) : el('p', { class: 'stars big', text: STAR(s.stars) }),
    c ? el('p', { text: c.xp ? `+${c.xp} XP, +${c.coins} coins` : 'You have solved this place before, so there is no new reward. Your best stars are kept.' }) : null,
    c && c.stars < 3 ? el('p', { class: 'small muted', text: 'Three stars: solve it with no mistakes and no hints. You can replay it from the map.' }) : null,
    c?.artifact ? el('div', { class: 'artifact-reveal' }, el('span', { class: 'treasure-icon', 'aria-hidden': 'true', text: c.artifact.icon }),
      el('div', {}, el('strong', { text: `New artifact: ${c.artifact.name}` }), el('p', { class: 'small', text: c.artifact.text }), el('p', { class: 'small muted', text: c.artifact.ref }))) : null,
    ...(c?.badges || []).map((b) => el('p', { class: 'banner-soft', text: `🏅 Badge earned: ${b.name}${b.tier ? ` (${b.tier})` : ''}` })),
    ...(c?.missions || []).map((x) => el('p', { text: `✅ Mission complete: ${x.text}` })),
    c?.worldDone ? el('p', { class: 'banner-soft', text: c.nextWorld && !c.nextWorld.soon ? `The road to world ${c.nextWorld.id}, ${c.nextWorld.name}, is open.` : c.nextWorld ? `You have finished every world written so far. ${c.nextWorld.name} arrives in a later update.` : 'You have finished the adventure.' }) : null,
    el('div', { class: 'quick' },
      next && !(c?.worldDone && c?.nextWorld?.soon) ? el('a', { class: 'btn btn-primary', href: `#/adventure/${next}`, text: 'Continue the journey →' }) : null,
      el('a', { class: 'btn', href: `#/adventure/world/${s.world.id}`, text: 'Back to the map' }),
      el('button', { type: 'button', class: 'btn-link small', text: 'Replay this place', onclick: async () => {
        try { await api.post('adventure/restart', { node: s.id }); location.hash = `#/adventure/${s.id}?r=${Date.now()}`; } catch (e) { toast(e.message); }
      } })));
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
