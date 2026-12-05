// Adventure mode: a map of worlds, each a path of scenes with a puzzle, and a
// final trial. Answers stay on the server. Lists are shuffled and relabelled
// per player, so ids in the browser say nothing about the answer.

import ADV from './data/adventure.json';
import { fail, seeded, shuffle, randomHex } from './util.js';
import { changeLives, getLives, rewardStmts, spend, progressMissions, awardBadges, masteredCount } from './economy.js';

const LIVE = ADV.worlds.filter((w) => !w.soon);
const NODES = new Map();
LIVE.forEach((w) => {
  const list = [...w.scenes, w.boss];
  list.forEach((n, i) => NODES.set(n.id, { node: n, world: w, index: i, boss: n === w.boss, steps: n.steps || [n.puzzle] }));
  if (w.secret) NODES.set(w.secret.id, { node: w.secret, world: w, index: list.length, boss: false, secret: true, steps: [w.secret.puzzle] });
});
const ORDER = LIVE.flatMap((w) => [...w.scenes.map((s) => s.id), w.boss.id]);
const REWARD = { scene: { xp: 40, coins: 10 }, boss: { xp: 150, coins: 50 }, secret: { xp: 60, coins: 20 } };
const rewardFor = (info) => (info.boss ? REWARD.boss : info.secret ? REWARD.secret : REWARD.scene);

const norm = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const refLabelOf = (key, books) => { const [b, c, v] = key.split('.'); return `${books.get(b) || b} ${c}:${v}`; };

export function nodeOrder() { return ORDER; }

async function progressMap(db, userId) {
  const { results } = await db.prepare('SELECT node, state, stars, completed_at FROM adv_progress WHERE user_id = ?').bind(userId).all();
  return new Map(results.map((r) => [r.node, r]));
}

async function ownedArtifacts(db, userId) {
  const { results } = await db.prepare('SELECT id FROM artifacts WHERE user_id = ?').bind(userId).all();
  return new Set(results.map((r) => r.id));
}

function status(id, prog, owned) {
  const p = prog.get(id);
  if (p?.completed_at) return 'done';
  const info = NODES.get(id);
  if (info?.secret) return owned?.has(info.node.requires) ? 'open' : 'hidden';
  const i = ORDER.indexOf(id);
  if (i === 0) return 'open';
  return prog.get(ORDER[i - 1])?.completed_at ? 'open' : 'locked';
}

export async function overview(db, user, books) {
  const [prog, owned] = await Promise.all([progressMap(db, user.id), ownedArtifacts(db, user.id)]);
  const worlds = ADV.worlds.map((w) => {
    if (w.soon) return { id: w.id, name: w.name, icon: w.icon, about: w.about, soon: true };
    const nodes = [...w.scenes, w.boss].map((n) => ({
      id: n.id, title: n.title, place: n.place, icon: n.icon, boss: n === w.boss,
      status: status(n.id, prog, owned), stars: prog.get(n.id)?.stars || 0,
      treasure: n.puzzle?.secret ? owned.has(n.puzzle.secret.artifact) : undefined,
    }));
    if (w.secret) {
      const st = status(w.secret.id, prog, owned);
      nodes.push(st === 'hidden'
        ? { id: w.secret.id, secret: true, status: 'hidden', title: 'A hidden place', place: 'Find this world\'s treasure to reveal it', icon: '✦', stars: 0 }
        : { id: w.secret.id, secret: true, status: st, title: w.secret.title, place: w.secret.place, icon: w.secret.icon, stars: prog.get(w.secret.id)?.stars || 0 });
    }
    const main = nodes.filter((n) => !n.secret);
    return { id: w.id, name: w.name, icon: w.icon, about: w.about, intro: w.intro, nodes, open: main[0].status !== 'locked', done: main[main.length - 1].status === 'done' };
  });
  const next = ORDER.find((id) => status(id, prog, owned) === 'open') || null;
  const artifacts = Object.entries(ADV.artifacts).map(([id, a]) => (owned.has(id)
    ? { id, name: a.name, icon: a.icon, text: a.text, ref: refLabelOf(a.ref, books), key: a.ref, kjv: a.kjv, owned: true }
    : { id, owned: false }));
  const stars = [...prog.values()].reduce((s, p) => s + (p.stars || 0), 0);
  return { worlds, next, artifacts, stars, maxStars: NODES.size * 3 };
}

function freshState() {
  return { seed: randomHex(6), step: 0, mistakes: 0, hints: 0, found: [], secret: false, reveal: {}, extra: {} };
}

async function loadNode(db, user, id) {
  const info = NODES.get(String(id || ''));
  if (!info) fail(404, 'no_node', 'That place is not on the map.');
  const [prog, owned] = await Promise.all([progressMap(db, user.id), info.secret ? ownedArtifacts(db, user.id) : null]);
  const st = status(info.node.id, prog, owned);
  if (st === 'locked') fail(403, 'locked', 'You have not reached this place yet. Finish the scene before it.');
  if (st === 'hidden') fail(403, 'hidden', 'This place is hidden. Find the treasure of this world to reveal it.');
  let row = prog.get(info.node.id);
  if (!row) {
    const state = freshState();
    await db.prepare('INSERT OR IGNORE INTO adv_progress (user_id, node, state, stars) VALUES (?, ?, ?, 0)').bind(user.id, info.node.id, JSON.stringify(state)).run();
    row = await db.prepare('SELECT node, state, stars, completed_at FROM adv_progress WHERE user_id = ? AND node = ?').bind(user.id, info.node.id).first();
  }
  return { info, row, state: JSON.parse(row.state) };
}

// Per-player permutations for ordered and matched lists.
function perms(puzzle, state, stepIndex) {
  const n = (puzzle.items || puzzle.pairs).length;
  const r = seeded(`${state.seed}|${stepIndex}`);
  const label = shuffle([...Array(n).keys()], r);   // label[i] = public id of item i
  let shown = shuffle([...Array(n).keys()], r);      // display order of items (original indices)
  if (puzzle.type === 'order' && shown.every((x, i) => x === i)) shown = shown.reverse();
  const rightLabel = shuffle([...Array(n).keys()], r);
  const rightShown = shuffle([...Array(n).keys()], r);
  return { label, shown, rightLabel, rightShown };
}

function publicPuzzle(p, state, i, books) {
  const rv = state.reveal[i] || {};
  const base = { type: p.type, prompt: p.prompt };
  if (p.type === 'lock') {
    const r = seeded(`${state.seed}|${i}|tiles`);
    const decoys = shuffle([...'ABCDEFGHIKLMNOPRSTUWY'].filter((c) => !p.answer.includes(c)), r).slice(0, Math.max(3, 8 - p.answer.length));
    return { ...base, length: p.answer.length, tiles: shuffle([...p.answer, ...decoys], r), revealed: p.answer.slice(0, rv.n || 0) };
  }
  if (p.type === 'riddle') return { ...base, ref: rv.ref ? refLabelOf(p.ref, books) : undefined, first: rv.first ? p.answer[0] : undefined };
  if (p.type === 'cipher') {
    const words = p.message.split(/\s+/);
    return { ...base, codes: p.codes.map((c, j) => ({ code: `${c[0]}·${c[1]}`, word: rv.words?.includes(j) ? words[j] : undefined })), numbers: !!rv.numbers };
  }
  if (p.type === 'order') {
    const pm = perms(p, state, i);
    const fixed = {};
    for (const pos of rv.fixed || []) fixed[pos] = pm.label[pos];
    return { ...base, items: pm.shown.map((j) => ({ id: pm.label[j], text: p.items[j].text })), fixed };
  }
  if (p.type === 'match') {
    const pm = perms(p, state, i);
    const pairs = {};
    for (const j of rv.pairs || []) pairs[pm.label[j]] = pm.rightLabel[j];
    return {
      ...base, left: p.left, right: p.right,
      lefts: p.pairs.map((x, j) => ({ id: pm.label[j], text: x.a })),
      rights: pm.rightShown.map((j) => ({ id: pm.rightLabel[j], text: p.pairs[j].b })), revealed: pairs,
    };
  }
  if (p.type === 'grid') {
    const found = state.found.filter((w) => p.words.includes(w));
    return {
      ...base, rows: p.rows, words: p.words, found, foundCells: found.map((w) => p.placed[w]),
      secret: p.secret ? { prompt: p.secret.prompt, found: state.secret, cells: state.secret ? p.placed[p.secret.word] : undefined, length: p.secret.word.length } : undefined,
      hintCells: (rv.cells || []).map((w) => p.placed[w].slice(0, 2)),
    };
  }
  return base;
}

export async function node(db, user, cfg, now, id, books) {
  const { info, row, state } = await loadNode(db, user, id);
  return view(info, row, state, books, cfg, db, user, now);
}

async function view(info, row, state, books, cfg, db, user, now) {
  const n = info.node;
  const out = {
    id: n.id, world: { id: info.world.id, name: info.world.name, icon: info.world.icon }, title: n.title, place: n.place, icon: n.icon,
    boss: info.boss, secret: !!info.secret, story: n.story, worldIntro: info.index === 0 ? info.world.intro : undefined,
    passage: n.passage.map((p) => ({ key: p.key, ref: refLabelOf(p.key, books), text: p.text })),
    steps: info.steps.length, step: Math.min(state.step, info.steps.length - 1),
    puzzle: state.step < info.steps.length ? publicPuzzle(info.steps[state.step], state, state.step, books) : null,
    mistakes: state.mistakes, hints: state.hints, stars: row.stars, done: !!row.completed_at, finishedRun: state.step >= info.steps.length,
    hintPrice: cfg.hint_adventure, reward: rewardFor(info),
    artifactHint: n.artifact ? { icon: ADV.artifacts[n.artifact].icon, name: row.completed_at ? ADV.artifacts[n.artifact].name : null } : null,
  };
  if (info.boss) out.lives = (await getLives(db, user.id, cfg, now)).lives;
  return out;
}

async function save(db, user, id, oldText, state, extra = {}) {
  const sets = ['state = ?'];
  const args = [JSON.stringify(state)];
  if (extra.stars !== undefined) { sets.push('stars = MAX(stars, ?)'); args.push(extra.stars); }
  if (extra.completed) { sets.push('completed_at = COALESCE(completed_at, ?)'); args.push(extra.completed); }
  const r = await db.prepare(`UPDATE adv_progress SET ${sets.join(', ')} WHERE user_id = ? AND node = ? AND state = ?`).bind(...args, user.id, id, oldText).run();
  if (r.meta.changes !== 1) fail(409, 'busy', 'Something changed. Please try again.');
}

function judge(p, state, i, answer) {
  if (p.type === 'lock') return { ok: norm(answer).replace(/ /g, '') === p.answer };
  if (p.type === 'riddle') return { ok: [p.answer, ...(p.accept || [])].map(norm).includes(norm(answer)) };
  if (p.type === 'cipher') return { ok: norm(answer).replace(/ /g, '') === norm(p.message).replace(/ /g, '') };
  if (p.type === 'order') {
    if (!Array.isArray(answer) || answer.length !== p.items.length) fail(400, 'bad_answer', 'Place every item.');
    const pm = perms(p, state, i);
    const orig = answer.map((lab) => pm.label.indexOf(lab));
    if (orig.some((x) => x < 0) || new Set(orig).size !== orig.length) fail(400, 'bad_answer', 'Place every item once.');
    const right = orig.filter((x, pos) => x === pos).length;
    return { ok: right === orig.length, right, of: orig.length };
  }
  if (p.type === 'match') {
    if (!answer || typeof answer !== 'object') fail(400, 'bad_answer', 'Pair every item.');
    const pm = perms(p, state, i);
    let right = 0;
    p.pairs.forEach((_, j) => { if (answer[pm.label[j]] === pm.rightLabel[j]) right++; });
    if (Object.keys(answer).length !== p.pairs.length) fail(400, 'bad_answer', 'Pair every item.');
    return { ok: right === p.pairs.length, right, of: p.pairs.length };
  }
  return { ok: false };
}

function gridPick(p, state, answer) {
  if (!Array.isArray(answer) || answer.length !== 4 || !answer.every((x) => Number.isInteger(x) && x >= 0 && x < p.rows.length)) fail(400, 'bad_answer', 'Pick a start and end letter.');
  let [r1, c1, r2, c2] = answer;
  const dr = Math.sign(r2 - r1);
  const dc = Math.sign(c2 - c1);
  const len = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1)) + 1;
  if (!(r1 === r2 || c1 === c2 || Math.abs(r2 - r1) === Math.abs(c2 - c1))) return null;
  let word = '';
  for (let k = 0; k < len; k++) word += p.rows[r1 + dr * k][c1 + dc * k];
  const rev = [...word].reverse().join('');
  for (const w of [...p.words, ...(p.secret ? [p.secret.word] : [])]) {
    const pl = p.placed[w];
    const same = (pl[0] === r1 && pl[1] === c1 && pl[2] === r2 && pl[3] === c2) || (pl[0] === r2 && pl[1] === c2 && pl[2] === r1 && pl[3] === c1);
    if ((w === word || w === rev) && same) return w;
  }
  return null;
}

export async function solve(db, user, cfg, now, body, books, haveWai) {
  const { info, row, state } = await loadNode(db, user, body.node);
  const oldText = row.state;
  const i = body.step;
  if (state.step >= info.steps.length) fail(409, 'finished', 'This place is already solved. Start it again to replay.');
  if (i !== state.step) fail(409, 'not_current', 'That puzzle is not the current one.');
  const p = info.steps[i];
  const res = { step: i };

  if (p.type === 'grid') {
    const w = gridPick(p, state, body.answer);
    if (!w) { res.found = null; }
    else if (p.secret && w === p.secret.word) {
      if (!state.secret) {
        state.secret = true;
        res.treasure = { ...ADV.artifacts[p.secret.artifact], id: p.secret.artifact, ref: refLabelOf(ADV.artifacts[p.secret.artifact].ref, books) };
        await db.prepare('INSERT OR IGNORE INTO artifacts (user_id, id, at) VALUES (?, ?, ?)').bind(user.id, p.secret.artifact, now).run();
      }
      res.found = w;
    } else {
      if (!state.found.includes(w)) state.found.push(w);
      res.found = w;
    }
    res.ok = p.words.every((x) => state.found.includes(x));
  } else {
    if (info.boss) {
      const l = await getLives(db, user.id, cfg, now);
      if (l.lives < 1) fail(409, 'no_lives', 'You need at least one life for this trial.', { next: l.next });
    }
    Object.assign(res, judge(p, state, i, body.answer));
    if (!res.ok) {
      state.mistakes++;
      if (info.boss) {
        const lr = await changeLives(db, user.id, cfg, now, -1, `adv:${info.node.id}:${state.seed}:${state.mistakes}`, `Adventure trial: ${info.node.title}`);
        res.lives = lr.lives;
        if (lr.lives === 0) {
          const fresh = freshState();
          await save(db, user, info.node.id, oldText, fresh);
          return { ...res, failed: true, message: 'You are out of lives. The trial starts again when you return.' };
        }
      }
    }
  }

  let complete = null;
  if (res.ok) {
    state.step++;
    if (state.step >= info.steps.length) {
      const total = state.mistakes + state.hints;
      const stars = total === 0 ? 3 : total <= 2 ? 2 : 1;
      const first = !row.completed_at;
      await save(db, user, info.node.id, oldText, state, { stars, completed: now });
      const rw = rewardFor(info);
      const stmts = rewardStmts(db, user.id, `adv:${info.node.id}`, rw.coins, rw.xp, `Adventure: ${info.node.title}`, now);
      if (info.node.artifact) stmts.push(db.prepare('INSERT OR IGNORE INTO artifacts (user_id, id, at) VALUES (?, ?, ?)').bind(user.id, info.node.artifact, now));
      const r = await db.batch(stmts);
      const paid = r[0].meta.changes === 1;
      const missions = first ? await progressMissions(db, user.id, cfg, now, { adventure1: 1 }, haveWai) : [];
      const art = info.node.artifact ? ADV.artifacts[info.node.artifact] : null;
      const nextId = info.secret ? null : ORDER[ORDER.indexOf(info.node.id) + 1] || null;
      const badges = await adventureBadges(db, user, now);
      complete = {
        stars, xp: paid ? rw.xp : 0, coins: paid ? rw.coins : 0, missions, badges,
        artifact: art ? { ...art, id: info.node.artifact, ref: refLabelOf(art.ref, books) } : null,
        next: nextId, worldDone: info.boss, nextWorld: info.boss ? (ADV.worlds.find((w) => w.id === info.world.id + 1) || null) : null,
      };
      if (complete.nextWorld) complete.nextWorld = { id: complete.nextWorld.id, name: complete.nextWorld.name, soon: !!complete.nextWorld.soon };
      return { ...res, complete };
    }
  }
  await save(db, user, info.node.id, oldText, state);
  if (res.ok) res.nextPuzzle = publicPuzzle(info.steps[state.step], state, state.step, books);
  else if (p.type === 'grid') res.puzzle = publicPuzzle(p, state, i, books);
  res.mistakes = state.mistakes;
  return res;
}

async function adventureBadges(db, user, now) {
  const stats = await db.prepare('SELECT * FROM stats WHERE user_id = ?').bind(user.id).first();
  const me = await db.prepare('SELECT streak FROM users WHERE id = ?').bind(user.id).first();
  const a = await db.prepare('SELECT COUNT(*) AS n FROM artifacts WHERE user_id = ?').bind(user.id).first();
  const s = await db.prepare('SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL').bind(user.id).first();
  return awardBadges(db, user.id, {
    ...stats, books: stats.books ? stats.books.split(',').length : 0, mastered: await masteredCount(db, user.id), streak: me.streak,
    artifacts: a.n, scenes: s.n,
    secrets: (await db.prepare("SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL AND node LIKE '%-secret'").bind(user.id).first()).n,
  }, now);
}

export async function hint(db, user, cfg, now, body, books) {
  const { info, row, state } = await loadNode(db, user, body.node);
  const i = body.step;
  if (i !== state.step || state.step >= info.steps.length) fail(409, 'not_current', 'That puzzle is not the current one.');
  const p = info.steps[i];
  const rv = state.reveal[i] || (state.reveal[i] = {});
  let text = '';
  if (p.type === 'lock') {
    if ((rv.n || 0) >= p.answer.length - 1) fail(409, 'no_more', 'No more letters to reveal.');
    rv.n = (rv.n || 0) + 1;
    text = 'One more letter is in place.';
  } else if (p.type === 'riddle') {
    if (!rv.ref) { rv.ref = true; text = `Look at ${refLabelOf(p.ref, books)}.`; }
    else if (!rv.first) { rv.first = true; text = `It starts with ${p.answer[0]}.`; }
    else fail(409, 'no_more', 'No more hints for this riddle.');
  } else if (p.type === 'cipher') {
    if (!rv.numbers) { rv.numbers = true; text = 'Word numbers are now shown in the passage.'; }
    else {
      rv.words = rv.words || [];
      const j = p.codes.findIndex((_, k) => !rv.words.includes(k));
      if (j < 0 || rv.words.length >= p.codes.length - 1) fail(409, 'no_more', 'No more words to reveal.');
      rv.words.push(j);
      text = 'One word is decoded for you.';
    }
  } else if (p.type === 'order') {
    rv.fixed = rv.fixed || [];
    const pos = [...Array(p.items.length).keys()].find((k) => !rv.fixed.includes(k));
    if (pos === undefined || rv.fixed.length >= p.items.length - 1) fail(409, 'no_more', 'No more hints for this puzzle.');
    rv.fixed.push(pos);
    text = `Position ${pos + 1} is now fixed.`;
  } else if (p.type === 'match') {
    rv.pairs = rv.pairs || [];
    const j = p.pairs.findIndex((_, k) => !rv.pairs.includes(k));
    if (j < 0 || rv.pairs.length >= p.pairs.length - 1) fail(409, 'no_more', 'No more hints for this puzzle.');
    rv.pairs.push(j);
    text = 'One pair is joined for you.';
  } else if (p.type === 'grid') {
    rv.cells = rv.cells || [];
    const w = p.words.find((x) => !state.found.includes(x) && !rv.cells.includes(x));
    if (!w) fail(409, 'no_more', 'No more hints here.');
    rv.cells.push(w);
    text = 'The first letter of a word is marked.';
  }
  state.hints++;
  const oldText = row.state;
  if (cfg.hint_adventure > 0) await spend(db, user.id, `advhint:${info.node.id}:${state.seed}:${state.hints}`, cfg.hint_adventure, `Adventure hint: ${info.node.title}`, now);
  try { await save(db, user, info.node.id, oldText, state); } catch (e) {
    await db.batch(rewardStmts(db, user.id, `refund:advhint:${info.node.id}:${state.seed}:${state.hints}`, cfg.hint_adventure, 0, 'refund: adventure hint', now));
    throw e;
  }
  return { text, puzzle: publicPuzzle(p, state, i, books), hints: state.hints };
}

export async function restart(db, user, body) {
  const { info, row } = await loadNode(db, user, body.node);
  if (!row.completed_at) {
    const st = JSON.parse(row.state);
    if (st.mistakes || st.hints || st.step) fail(409, 'in_progress', 'Finish this place first. Replays are for places you have solved.');
  }
  await save(db, user, info.node.id, row.state, freshState());
  return { ok: true };
}

export const artifactCount = () => Object.keys(ADV.artifacts).length;
