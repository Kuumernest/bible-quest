// Game sessions. The server picks the questions, keeps the answers, times
// Bible Showdown, and pays rewards. The browser only ever sees the question.

import { fail, dayOf, seeded, shuffle, randomHex } from './util.js';
import { chooseIds, build, publicView, check, bookName, refLabel } from './questions.js';
import {
  getLives, changeLives, rewardStmts, spend, reward, retentionStmt, progressMissions,
  streakUpdate, awardBadges, rankFor, masteredCount,
} from './economy.js';

export function safeParse(text) {
  try { return JSON.parse(text || 'null'); } catch { return { result: String(text) }; }
}

export const MODES = {
  showdown: { name: 'Bible Showdown', about: 'Seven quick questions against the Scroll Keeper. 15 seconds each.', n: 7 },
  wai: { name: 'Who Am I?', about: 'Name the Bible character. Fewer clues, more points.', n: 5 },
  fr: { name: 'Find the Reference', about: 'Read the verse and pick where it is found.', n: 10 },
  cs: { name: 'Complete the Scripture', about: 'Fill in the missing word.', n: 10 },
  sc: { name: 'Scripture Scramble', about: 'Put the pieces of the verse back in order.', n: 5 },
  we: { name: 'Word Explorer', about: 'Learn the Hebrew and Greek words behind the KJV.', n: 10 },
  challenge: { name: 'Challenge', about: 'A shared set of questions. Everyone gets the same ones.', n: 7, hidden: true },
  daily: { name: 'Daily Challenge', about: 'Ten questions, the same for everyone today. Once a day.', n: 10 },
  rev: { name: 'Revision', about: 'Questions you missed come back here until you know them.', n: 10 },
  tutorial: { name: 'Tutorial', about: 'Three practice questions. No lives used.', n: 3 },
};

const AI_SKILL = { 1: 0.55, 2: 0.65, 3: 0.75 };

async function authoredMap(db, ids) {
  const want = ids.filter((id) => id.startsWith('wai:') || id.startsWith('mc:'));
  if (!want.length) return new Map();
  const { results } = await db.prepare(`SELECT id, data, status FROM questions WHERE id IN (${want.map(() => '?').join(',')})`).bind(...want).all();
  return new Map(results.map((r) => [r.id, { ...JSON.parse(r.data), status: r.status }]));
}

async function published(db, mode) {
  const { results } = await db.prepare('SELECT id FROM questions WHERE mode = ? AND status = ?').bind(mode, 'published').all();
  return results.map((r) => r.id);
}

export async function publishedCount(db, mode) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM questions WHERE mode = ? AND status = ?').bind(mode, 'published').first();
  return r.n;
}

async function chooseTier(db, user, cfg) {
  const mastered = await masteredCount(db, user.id);
  const rank = rankFor(user.xp, mastered, cfg).index;
  let tier = rank === 0 ? 1 : rank <= 2 ? 2 : 3;
  const { results } = await db.prepare('SELECT correct FROM attempts WHERE user_id = ? ORDER BY id DESC LIMIT 20').bind(user.id).all();
  if (results.length >= 10) {
    const acc = results.reduce((a, r) => a + r.correct, 0) / results.length;
    if (acc >= 0.8) tier++;
    else if (acc < 0.5) tier--;
  }
  return Math.max(1, Math.min(3, tier));
}

function view(s, data, i, cfg) {
  const q = data.qs[i];
  const extra = { index: i, total: data.qs.length };
  if (q.kind === 'wai') extra.clues = q.clues.slice(0, q.shown);
  if (q.kind === 'wai') extra.moreClues = q.shown < q.clues.length;
  if (q.removed?.length) extra.removed = q.removed;
  if (q.hintText) extra.hint = q.hintText;
  const base = data.seconds || (s.mode === 'showdown' ? cfg.showdown_seconds : 0);
  if (base) {
    extra.seconds = base + (q.ext || 0);
    extra.deadline = data.served + extra.seconds * 1000;
  }
  return publicView(q, extra);
}

export async function start(db, user, cfg, now, mode, fixed = null) {
  const M = fixed ? { name: fixed.name, n: fixed.ids.length } : MODES[mode];
  if (!M) fail(400, 'bad_mode', 'Unknown game mode.');
  const cost = fixed ? 0 : cfg.life_cost[mode] ? 1 : 0;
  const lives = await getLives(db, user.id, cfg, now);
  if (cost && lives.lives < 1) fail(409, 'no_lives', 'You have no lives left. Wait for one to come back, use the daily refill, or buy one with coins.', { next: lives.next });

  const day = dayOf(now);
  let sid = `g-${randomHex(12)}`;
  if (mode === 'daily') {
    sid = `d-${user.id}-${day}`;
    const old = await db.prepare('SELECT * FROM game_sessions WHERE id = ?').bind(sid).first();
    if (old && old.finished) fail(409, 'daily_done', 'You have finished today’s Daily Challenge. Come back tomorrow.');
    if (old) {
      const data = JSON.parse(old.data);
      return { session: sid, mode, name: M.name, lifeCost: cost, question: view(old, data, old.idx, cfg), resumed: true };
    }
  }
  await db.prepare(`UPDATE game_sessions SET finished = ?, result = '{"result":"abandoned"}' WHERE user_id = ? AND finished IS NULL AND mode != 'daily'`).bind(now, user.id).run();

  const disabled = new Set((await db.prepare("SELECT id FROM question_overrides WHERE status = 'disabled'").all()).results.map((r) => r.id));
  const recent = new Set((await db.prepare('SELECT qid FROM attempts WHERE user_id = ? ORDER BY id DESC LIMIT 400').bind(user.id).all()).results.map((r) => r.qid));
  const exclude = new Set([...disabled, ...recent]);
  const tier = mode === 'daily' ? 2 : mode === 'tutorial' ? 1 : await chooseTier(db, user, cfg);
  const rnd = mode === 'daily' ? seeded(`daily|${day}`) : Math.random;
  let ids = [];

  if (fixed) {
    ids = fixed.ids;
  } else if (['cs', 'fr', 'sc', 'we'].includes(mode)) {
    ids = chooseIds(mode, tier, M.n, exclude, rnd);
    if (ids.length < M.n) ids = ids.concat(chooseIds(mode, tier, M.n - ids.length, new Set([...disabled, ...ids]), rnd));
  } else if (mode === 'showdown') {
    const mc = shuffle((await published(db, 'mc')).filter((id) => !exclude.has(id))).slice(0, 1);
    ids = shuffle([...chooseIds('fr', tier, 3, exclude), ...chooseIds('cs', tier, 2, exclude), ...chooseIds('we', tier, 2 - mc.length, exclude), ...mc]);
  } else if (mode === 'daily') {
    const wai = (await published(db, 'wai')).filter((id) => !disabled.has(id)).sort();
    const dis = disabled;
    ids = [...chooseIds('fr', tier, 3, dis, rnd), ...chooseIds('cs', tier, 3, dis, rnd), ...chooseIds('we', tier, 2, dis, rnd), ...chooseIds('sc', tier, wai.length ? 1 : 2, dis, rnd)];
    if (wai.length) ids.push(wai[Math.floor(rnd() * wai.length)]);
    ids = shuffle(ids, rnd);
  } else if (mode === 'wai') {
    const all = (await published(db, 'wai')).filter((id) => !disabled.has(id));
    if (!all.length) fail(409, 'no_questions', 'No Who Am I? questions have been published yet. An administrator needs to review and publish them.');
    const fresh = all.filter((id) => !recent.has(id));
    ids = shuffle(fresh.length >= M.n ? fresh : all).slice(0, M.n);
  } else if (mode === 'rev') {
    const { results } = await db.prepare('SELECT qid FROM retention WHERE user_id = ? AND due <= ? ORDER BY due LIMIT ?').bind(user.id, now, M.n).all();
    ids = results.map((r) => r.qid).filter((id) => !disabled.has(id));
    if (!ids.length) {
      const next = await db.prepare('SELECT MIN(due) AS due FROM retention WHERE user_id = ? AND box < 5').bind(user.id).first();
      fail(409, 'nothing_due', 'Nothing to review right now. Questions you miss will come back here.', { next: next?.due || null });
    }
  } else if (mode === 'tutorial') {
    ids = [...chooseIds('cs', 1, 1, exclude), ...chooseIds('fr', 1, 1, exclude), ...chooseIds('we', 1, 1, exclude)];
  }

  const authored = await authoredMap(db, ids);
  const qs = [];
  for (const id of ids) {
    const a = authored.get(id);
    if ((id.startsWith('wai:') || id.startsWith('mc:')) && (!a || (a.status !== 'published' && mode !== 'rev'))) continue;
    if ((id.startsWith('wai:') || id.startsWith('mc:')) && a.status !== 'published') continue;
    const q = build(id, a, sid);
    if (!q) continue;
    qs.push({ ...q, shown: q.kind === 'wai' ? 1 : undefined, hinted: false, hintText: null, removed: [] });
  }
  if (!qs.length) fail(409, 'no_questions', 'No questions are available for this mode right now.');

  const data = { qs, tier, cost, served: now, results: [], ai: null, score: 0, aiScore: 0, seconds: fixed ? fixed.seconds : (mode === 'showdown' ? cfg.showdown_seconds : 0), challenge: fixed?.challenge, name: M.name };
  if (mode === 'showdown') {
    const r = seeded(sid);
    data.ai = qs.map(() => ({ correct: r() < AI_SKILL[tier], ms: Math.round(3000 + r() * 9000) }));
  }
  await db.prepare('INSERT INTO game_sessions (id, user_id, mode, data, started) VALUES (?, ?, ?, ?, ?)').bind(sid, user.id, mode, JSON.stringify(data), now).run();
  return { session: sid, mode, name: M.name, lifeCost: cost, challenge: fixed?.challenge, question: view({ mode }, data, 0, cfg) };
}

async function loadSession(db, user, sid) {
  const s = await db.prepare('SELECT * FROM game_sessions WHERE id = ? AND user_id = ?').bind(String(sid || ''), user.id).first();
  if (!s) fail(404, 'no_session', 'That game was not found.');
  return { s, data: JSON.parse(s.data) };
}

export async function current(db, user, cfg) {
  const s = await db.prepare('SELECT * FROM game_sessions WHERE user_id = ? AND finished IS NULL ORDER BY started DESC LIMIT 1').bind(user.id).first();
  if (!s) return null;
  const data = JSON.parse(s.data);
  return { session: s.id, mode: s.mode, name: data.name || MODES[s.mode].name, lifeCost: data.cost, challenge: data.challenge, question: view(s, data, s.idx, cfg) };
}

function hintFor(q) {
  if (q.kind === 'fr') return `It is in the ${q.hintRef}.`;
  if (q.kind === 'cs') {
    const word = q.options[q.answer];
    return `The missing word starts with “${word[0]}” and has ${word.length} letters.`;
  }
  if (q.kind === 'we') return q.hintRef;
  if (q.kind === 'sc') return `It begins: “${q.parts[0]}”`;
  if (q.kind === 'wai') return `Look in ${bookName(q.book) || q.book}.`;
  if (q.kind === 'mc') return q.hintRef ? `See ${q.hintRef}.` : 'No reference was given for this question.';
  return null;
}

export async function hint(db, user, cfg, now, body) {
  const { s, data } = await loadSession(db, user, body.session);
  const idx = body.index;
  if (s.finished || idx !== s.idx) fail(409, 'not_current', 'That question is no longer open.');
  const q = data.qs[idx];
  const type = body.type;
  let price;
  if (type === 'clue') {
    if (q.kind !== 'wai') fail(400, 'bad_hint', 'Clues are for Who Am I? questions.');
    if (q.shown >= q.clues.length) fail(409, 'no_more', 'All clues are showing.');
    q.shown++;
    price = 0;
  } else if (type === 'remove2') {
    if (!q.options || q.options.length < 4) fail(400, 'bad_hint', 'Remove Two works on multiple-choice questions.');
    if (q.removed.length) fail(409, 'used', 'Already used on this question.');
    const wrong = shuffle(q.options.map((_, i) => i).filter((i) => i !== q.answer), seeded(`${s.id}|${idx}`)).slice(0, 2);
    q.removed = wrong.sort();
    q.hinted = true;
    price = cfg.hint_remove_two;
  } else if (type === 'scripture') {
    if (q.hintText) fail(409, 'used', 'Already used on this question.');
    q.hintText = hintFor(q);
    q.hinted = true;
    price = cfg.hint_scripture;
  } else if (type === 'time') {
    if (!data.seconds && s.mode !== 'showdown') fail(400, 'bad_hint', 'Extra time is for timed games.');
    if (q.ext) fail(409, 'used', 'Already used on this question.');
    if (now > data.served + (data.seconds || cfg.showdown_seconds) * 1000) fail(409, 'too_late', 'Time is already up.');
    q.ext = 10;
    q.hinted = true;
    price = cfg.hint_time;
  } else fail(400, 'bad_hint', 'Unknown hint.');

  const ref = `hint:${s.id}:${idx}:${type}`;
  if (price > 0) {
    const r = await spend(db, user.id, ref, price, `hint: ${type}`, now);
    if (r.repeated) fail(409, 'used', 'Already used on this question.');
  }
  const res = await db.prepare('UPDATE game_sessions SET data = ? WHERE id = ? AND idx = ? AND finished IS NULL AND data = ?').bind(JSON.stringify(data), s.id, idx, s.data).run();
  if (res.meta.changes !== 1) {
    if (price > 0) await reward(db, user.id, `refund:${ref}`, price, 0, `refund: ${type}`, now);
    fail(409, 'not_current', 'That question changed. Please try again.');
  }
  return { question: view(s, data, idx, cfg), spent: price };
}

export async function answer(db, user, cfg, now, body, haveWai) {
  const { s, data } = await loadSession(db, user, body.session);
  const idx = body.index;
  if (!Number.isInteger(idx) || idx < 0 || idx >= data.qs.length) fail(400, 'bad_index', 'Bad question number.');
  const lives0 = await getLives(db, user.id, cfg, now);
  if (idx < s.idx && data.results[idx]) return { ...data.results[idx], repeated: true, lives: lives0.lives, finished: s.finished ? safeParse(s.result) : null };
  if (s.finished) fail(409, 'finished', 'This game is over.');
  if (idx !== s.idx) fail(409, 'out_of_order', 'Answer the current question first.');

  const q = data.qs[idx];
  let timedOut = false;
  const base = data.seconds || (s.mode === 'showdown' ? cfg.showdown_seconds : 0);
  if (base) {
    const limit = data.served + (base + (q.ext || 0)) * 1000 + 3000;
    if (now > limit || body.answer === null) timedOut = true;
  }
  const correct = !timedOut && check(q, body.answer);
  const isRev = s.mode === 'rev';
  const tutorial = s.mode === 'tutorial';
  let xp = 0;
  let coins = 0;
  let speed = 0;
  if (correct && !tutorial) {
    if (isRev) { xp = cfg.revision_xp; coins = cfg.revision_coins; }
    else {
      xp = cfg.xp_correct + (q.hinted ? 0 : cfg.xp_no_hint);
      coins = cfg.coins_correct;
      if (q.kind === 'wai') xp += (q.clues.length - q.shown) * cfg.wai_clue_bonus;
      if (base) {
        const left = Math.max(0, data.served + (base + (q.ext || 0)) * 1000 - now);
        speed = Math.round((left / ((base + (q.ext || 0)) * 1000)) * cfg.showdown_speed_max);
        xp += speed;
      }
    }
  }
  let ai = null;
  if (base) data.score += correct ? 10 + speed : 0;
  if (data.ai) {
    ai = data.ai[idx];
    data.aiScore += ai.correct ? 10 + Math.round(((cfg.showdown_seconds * 1000 - ai.ms) / (cfg.showdown_seconds * 1000)) * cfg.showdown_speed_max) : 0;
  }

  const result = {
    index: idx, correct, timedOut, xp, coins,
    answer: q.kind === 'sc' ? q.parts : q.answer,
    explain: q.explain,
    ai: ai ? { correct: ai.correct, seconds: Math.round(ai.ms / 100) / 10, score: data.aiScore, yourScore: data.score } : undefined,
  };
  data.results[idx] = result;
  const last = idx === data.qs.length - 1;
  data.served = now;
  const adv = await db.prepare('UPDATE game_sessions SET idx = ?, correct = correct + ?, score = score + ?, data = ? WHERE id = ? AND idx = ? AND finished IS NULL')
    .bind(idx + 1, correct ? 1 : 0, xp, JSON.stringify(data), s.id, idx).run();
  if (adv.meta.changes !== 1) {
    const again = await loadSession(db, user, s.id);
    const r = again.data.results[idx];
    if (r) return { ...r, repeated: true, lives: (await getLives(db, user.id, cfg, now)).lives };
    fail(409, 'conflict', 'Please try again.');
  }

  const stmts = [
    db.prepare('INSERT OR IGNORE INTO attempts (user_id, session_id, idx, qid, mode, correct, hinted, ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, s.id, idx, q.id, s.mode, correct ? 1 : 0, q.hinted ? 1 : 0, now - (data.results.length > 1 ? 0 : 0), now),
  ];
  if (!tutorial) {
    if (xp || coins) stmts.push(...rewardStmts(db, user.id, `ans:${s.id}:${idx}`, coins, xp, `${MODES[s.mode].name}: correct answer`, now));
    stmts.push(retentionStmt(db, user.id, q.id, correct, isRev, now));
    const book = correct && q.book ? q.book : null;
    stmts.push(db.prepare(`UPDATE stats SET answered = answered + 1, correct = correct + ?, words = words + ?, revisions = revisions + ?,
      books = CASE WHEN ? IS NULL OR instr(',' || books || ',', ',' || ? || ',') > 0 THEN books WHEN books = '' THEN ? ELSE books || ',' || ? END WHERE user_id = ?`)
      .bind(correct ? 1 : 0, correct && q.kind === 'we' ? 1 : 0, correct && isRev ? 1 : 0, book, book, book, book, user.id));
  }
  await db.batch(stmts);

  let lives = lives0.lives;
  if (!correct && data.cost) {
    lives = (await changeLives(db, user.id, cfg, now, -1, `ans:${s.id}:${idx}`, `${MODES[s.mode].name}: wrong answer`)).lives;
  }

  const events = {};
  if (!tutorial) {
    if (correct) events.answer10 = 1;
    if (correct && q.kind === 'we') events.words2 = 1;
    if (isRev) events.review5 = 1;
    if (correct && q.kind === 'sc') events.memorize1 = 1;
    if (correct && q.kind === 'fr') events.refs5 = 1;
    if (correct && q.kind === 'wai') events.wai1 = 1;
  }
  const missions = Object.keys(events).length ? await progressMissions(db, user.id, cfg, now, events, haveWai) : [];

  const out = { ...result, lives, missions };
  if (last || (data.cost && lives === 0)) {
    out.finished = await finish(db, user, cfg, now, s.id, last ? 'completed' : 'out_of_lives', haveWai);
  } else {
    out.next = view(s, data, idx + 1, cfg);
  }
  return out;
}

export async function finish(db, user, cfg, now, sid, reason, haveWai) {
  const { s, data } = await loadSession(db, user, sid);
  const answered = data.results.filter(Boolean).length;
  const correct = data.results.filter((r) => r && r.correct).length;
  const total = data.qs.length;
  const perfect = reason === 'completed' && correct === total && total >= 3;
  const win = s.mode === 'showdown' && reason === 'completed' ? data.score > data.aiScore : null;
  const summary = { result: reason, correct, total, perfect, win, score: data.score, aiScore: data.ai ? data.aiScore : undefined };
  const fin = await db.prepare('UPDATE game_sessions SET finished = ?, result = ? WHERE id = ? AND finished IS NULL').bind(now, JSON.stringify(summary), s.id).run();
  if (fin.meta.changes !== 1) return safeParse((await db.prepare('SELECT result FROM game_sessions WHERE id = ?').bind(s.id).first()).result);

  const mastered0 = await masteredCount(db, user.id);
  const rank0 = rankFor(user.xp, mastered0, cfg);
  const stmts = [];
  if (s.mode === 'tutorial') {
    stmts.push(db.prepare('UPDATE users SET tutorial = 1 WHERE id = ?').bind(user.id));
  } else if (reason === 'completed') {
    const xp = cfg.xp_complete + (perfect ? cfg.xp_perfect : 0);
    const coins = cfg.coins_complete + (win ? cfg.showdown_win_coins : 0);
    stmts.push(...rewardStmts(db, user.id, `fin:${s.id}`, coins, xp, `${MODES[s.mode].name}: finished${perfect ? ', perfect' : ''}${win ? ', won' : ''}`, now));
  }
  if (data.challenge) {
    stmts.push(db.prepare('UPDATE challenge_entries SET score = ?, correct = ?, finished_at = ? WHERE challenge_id = ? AND user_id = ? AND finished_at IS NULL')
      .bind(data.score, correct, now, data.challenge, user.id));
  }
  if (s.mode !== 'tutorial') {
    stmts.push(db.prepare('UPDATE stats SET games = games + 1, perfect = perfect + ?, wins = wins + ?, losses = losses + ? WHERE user_id = ?')
      .bind(perfect ? 1 : 0, win === true ? 1 : 0, win === false ? 1 : 0, user.id));
  }
  const u = await db.prepare('SELECT streak, streak_day, protect_day FROM users WHERE id = ?').bind(user.id).first();
  const st = answered && s.mode !== 'tutorial' ? streakUpdate(u, now) : null;
  if (st) stmts.push(db.prepare('UPDATE users SET streak = ?, streak_day = ?, protect_day = ? WHERE id = ?').bind(st.streak, st.streak_day, st.protect_day, user.id));
  if (stmts.length) await db.batch(stmts);

  const missions = s.mode === 'daily' && reason === 'completed' ? await progressMissions(db, user.id, cfg, now, { daily1: 1 }, haveWai) : [];
  const totals = await db.prepare("SELECT COALESCE(SUM(xp), 0) AS xp, COALESCE(SUM(coins), 0) AS coins FROM wallet_tx WHERE user_id = ? AND (ref LIKE ? OR ref LIKE ? OR ref = ? OR ref LIKE ?)")
    .bind(user.id, `ans:${s.id}:%`, `hint:${s.id}:%`, `fin:${s.id}`, `refund:hint:${s.id}:%`).first();
  const stats = await db.prepare('SELECT * FROM stats WHERE user_id = ?').bind(user.id).first();
  const me = await db.prepare('SELECT xp, streak FROM users WHERE id = ?').bind(user.id).first();
  const mastered = await masteredCount(db, user.id);
  const badges = s.mode === 'tutorial' ? [] : await awardBadges(db, user.id, {
    ...stats, books: stats.books ? stats.books.split(',').length : 0, mastered, streak: me.streak,
    artifacts: (await db.prepare('SELECT COUNT(*) AS n FROM artifacts WHERE user_id = ?').bind(user.id).first()).n,
    scenes: (await db.prepare('SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL').bind(user.id).first()).n,
    secrets: (await db.prepare("SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL AND node LIKE '%-secret'").bind(user.id).first()).n,
  }, now);
  const rank = rankFor(me.xp, mastered, cfg);
  return {
    ...summary, challenge: data.challenge, xp: totals.xp, coins: totals.coins, missions, badges,
    streak: me.streak, usedProtection: st?.usedProtection || false,
    rankUp: rank.index > rank0.index ? rank.name : null,
  };
}

export async function quit(db, user, cfg, now, body, haveWai) {
  const { s } = await loadSession(db, user, body.session);
  if (s.finished) fail(409, 'finished', 'This game is over.');
  return finish(db, user, cfg, now, s.id, 'stopped', haveWai);
}

export function previewQuestion(id, authored) {
  const q = build(id, authored, 'preview');
  if (!q) return null;
  return { ...q, refLabel: q.explain?.ref };
}

export { refLabel };
