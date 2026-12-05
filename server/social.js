// Playing together. Everything is turn-based: each player answers the same
// questions in their own time, and the scores are compared.
//  - duel: two players, shared by link or code
//  - group: up to 50 players (a class, a youth group, a family)
//  - custom: a player chooses the books and kinds of question
//  - tournament: set up by an administrator, open between two dates (seasonal events)
// Leagues are groups (a church, a class) with a weekly XP table.

import { fail, clean, seeded, shuffle, randomHex } from './util.js';
import { chooseIds, knownBook, bookName } from './questions.js';
import POOL from './data/quest-pool.json';
import * as game from './game.js';

const KINDS = { duel: 2, group: 50, custom: 50, tournament: 100000 };
const SECONDS = 20;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const SOCIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, creator_id INTEGER NOT NULL, qids TEXT NOT NULL,
  books TEXT, starts INTEGER, ends INTEGER, max_players INTEGER NOT NULL, created INTEGER NOT NULL, league_id TEXT);
CREATE INDEX IF NOT EXISTS challenges_kind ON challenges(kind, ends);
CREATE TABLE IF NOT EXISTS challenge_entries (
  challenge_id TEXT NOT NULL, user_id INTEGER NOT NULL, score INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
  session_id TEXT, started INTEGER NOT NULL, finished_at INTEGER, PRIMARY KEY (challenge_id, user_id));
CREATE TABLE IF NOT EXISTS leagues (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS league_members (league_id TEXT NOT NULL, user_id INTEGER NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY (league_id, user_id));
CREATE INDEX IF NOT EXISTS league_members_user ON league_members(user_id);
`;

function code(len = 6) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return [...a].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

export function weekStart(now) {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

// Picks questions, optionally only from some books.
function pickQuestions(n, kinds, books, seed) {
  const rnd = seeded(seed);
  const want = books?.length ? new Set(books) : null;
  const ids = [];
  const exclude = new Set();
  const perKind = Math.ceil(n / kinds.length);
  for (const k of kinds) {
    let got = 0;
    for (let tries = 0; tries < 400 && got < perKind && ids.length < n; tries++) {
      const [id] = chooseIds(k, 3, 1, exclude, rnd);
      if (!id) continue;
      exclude.add(id);
      const book = id.split(':')[1].split('.')[0];
      if (want && !want.has(book)) continue;
      ids.push(id);
      got++;
    }
  }
  return shuffle(ids, rnd).slice(0, n);
}

export async function createChallenge(db, user, now, body, isAdmin) {
  const kind = body.kind;
  if (!KINDS[kind]) fail(400, 'bad_kind', 'Choose a duel, a group battle, a custom challenge or a tournament.');
  if (kind === 'tournament' && !isAdmin) fail(403, 'forbidden', 'Only administrators can set up tournaments.');
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM challenges WHERE creator_id = ? AND created > ?').bind(user.id, now - 86400000).first();
  if (recent.n >= 30 && !isAdmin) fail(429, 'slow_down', 'You have made many challenges today. Try again tomorrow.');
  const n = Math.max(5, Math.min(15, parseInt(body.questions, 10) || 7));
  let kinds = Array.isArray(body.kinds) ? body.kinds.filter((k) => ['fr', 'cs', 'we'].includes(k)) : [];
  if (!kinds.length) kinds = ['fr', 'cs', 'we'];
  let books = Array.isArray(body.books) ? [...new Set(body.books.map(String))].filter(knownBook).slice(0, 20) : [];
  if (kind !== 'custom' && kind !== 'tournament') books = [];
  const id = code();
  const ids = pickQuestions(n, kinds, books, `${id}|${now}`);
  if (ids.length < 5) fail(400, 'too_few', 'Not enough questions in those books. Add more books or more kinds of question.');
  let starts = null;
  let ends = null;
  if (kind === 'tournament') {
    starts = Date.parse(body.starts);
    ends = Date.parse(body.ends);
    if (!starts || !ends || ends <= starts) fail(400, 'bad_dates', 'Give a start and an end date, with the end after the start.');
  }
  let league = null;
  if (body.league) {
    league = normCode(body.league);
    const m = await db.prepare('SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?').bind(league, user.id).first();
    if (!m) fail(403, 'not_member', 'You can only post challenges to leagues you belong to.');
  }
  const title = clean(body.title, 60) || defaultTitle(kind, books, user);
  await db.prepare('INSERT INTO challenges (id, kind, title, creator_id, qids, books, starts, ends, max_players, created, league_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, kind, title, user.id, JSON.stringify(ids), books.length ? JSON.stringify(books) : null, starts, ends, KINDS[kind], now, league).run();
  return { id, kind, title, questions: ids.length };
}

function defaultTitle(kind, books, user) {
  if (kind === 'duel') return `${user.name}'s duel`;
  if (kind === 'group') return `${user.name}'s group battle`;
  if (books.length) return `${books.slice(0, 3).map(bookName).join(', ')}${books.length > 3 ? ' and more' : ''} challenge`;
  return `${user.name}'s challenge`;
}

async function loadChallenge(db, id) {
  const c = await db.prepare('SELECT * FROM challenges WHERE id = ?').bind(normCode(id)).first();
  if (!c) fail(404, 'no_challenge', 'No challenge has that code. Check it and try again.');
  return c;
}

export async function challengeView(db, user, now, id) {
  const c = await loadChallenge(db, id);
  const { results } = await db.prepare(`SELECT e.user_id, u.name, e.score, e.correct, e.finished_at FROM challenge_entries e JOIN users u ON u.id = e.user_id
    WHERE e.challenge_id = ? ORDER BY (e.finished_at IS NULL), e.score DESC, e.finished_at LIMIT 100`).bind(c.id).all();
  const creator = await db.prepare('SELECT name FROM users WHERE id = ?').bind(c.creator_id).first();
  const mine = results.find((r) => r.user_id === user.id);
  const finished = results.filter((r) => r.finished_at);
  const state = c.starts && now < c.starts ? 'upcoming' : c.ends && now > c.ends ? 'closed' : results.length >= c.max_players && !mine ? 'full' : 'open';
  let outcome = null;
  if (c.kind === 'duel' && finished.length === 2) {
    const [a, b] = finished;
    outcome = a.score === b.score ? 'A draw!' : `${a.name} wins`;
  }
  return {
    id: c.id, kind: c.kind, title: c.title, by: creator?.name, questions: JSON.parse(c.qids).length, seconds: SECONDS,
    books: c.books ? JSON.parse(c.books).map((b) => bookName(b)) : null, starts: c.starts, ends: c.ends, maxPlayers: c.max_players,
    state, played: !!mine?.finished_at, playing: !!mine && !mine.finished_at, outcome,
    entries: results.map((r, i) => ({ rank: r.finished_at ? i + 1 : null, name: r.name, score: r.score, correct: r.correct, done: !!r.finished_at, you: r.user_id === user.id })),
  };
}

export async function playChallenge(db, user, cfg, now, id) {
  const c = await loadChallenge(db, id);
  if (c.starts && now < c.starts) fail(409, 'upcoming', 'This tournament has not started yet.');
  if (c.ends && now > c.ends) fail(409, 'closed', 'This challenge has closed.');
  const mine = await db.prepare('SELECT * FROM challenge_entries WHERE challenge_id = ? AND user_id = ?').bind(c.id, user.id).first();
  if (mine?.finished_at) fail(409, 'played', 'You have already played this challenge. Everyone gets one try.');
  if (mine) {
    const cur = await game.current(db, user, cfg);
    if (cur && cur.challenge === c.id) return cur;
    fail(409, 'played', 'You already started this challenge. Everyone gets one try.');
  }
  // Claim a place atomically: the insert only succeeds while there is room.
  const r = await db.prepare(`INSERT INTO challenge_entries (challenge_id, user_id, started)
    SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM challenge_entries WHERE challenge_id = ?) < ?`).bind(c.id, user.id, now, c.id, c.max_players).run();
  if (r.meta.changes !== 1) fail(409, 'full', c.kind === 'duel' ? 'Two players have already taken this duel.' : 'This challenge is full.');
  const g = await game.start(db, user, cfg, now, 'challenge', { ids: JSON.parse(c.qids), name: c.title, seconds: SECONDS, challenge: c.id });
  await db.prepare('UPDATE challenge_entries SET session_id = ? WHERE challenge_id = ? AND user_id = ?').bind(g.session, c.id, user.id).run();
  return g;
}

export async function myChallenges(db, user, now) {
  const { results: mine } = await db.prepare(`SELECT c.id, c.kind, c.title, c.created, e.score, e.finished_at,
      (SELECT COUNT(*) FROM challenge_entries x WHERE x.challenge_id = c.id AND x.finished_at IS NOT NULL) AS players
    FROM challenges c LEFT JOIN challenge_entries e ON e.challenge_id = c.id AND e.user_id = ?
    WHERE (c.creator_id = ? OR e.user_id = ?) AND c.kind != 'tournament' ORDER BY c.created DESC LIMIT 30`).bind(user.id, user.id, user.id).all();
  const { results: tournaments } = await db.prepare(`SELECT c.id, c.title, c.starts, c.ends,
      (SELECT COUNT(*) FROM challenge_entries x WHERE x.challenge_id = c.id AND x.finished_at IS NOT NULL) AS players,
      (SELECT finished_at FROM challenge_entries y WHERE y.challenge_id = c.id AND y.user_id = ?) AS played
    FROM challenges c WHERE c.kind = 'tournament' AND c.ends > ? ORDER BY c.starts LIMIT 20`).bind(user.id, now - 7 * 86400000).all();
  return {
    challenges: mine,
    tournaments: tournaments.map((t) => ({ ...t, state: now < t.starts ? 'upcoming' : now > t.ends ? 'closed' : 'open' })),
    books: POOL.books.map(([id, name, t]) => ({ id, name, testament: t })),
  };
}

// ---------- Leagues ----------

export async function createLeague(db, user, now, body) {
  if (user.guest) fail(400, 'guest', 'Create an account before starting a league, so its members can find it again.');
  const name = clean(body.name, 50);
  if (name.length < 3) fail(400, 'bad_name', 'Give the league a name of at least 3 letters.');
  const owned = await db.prepare('SELECT COUNT(*) AS n FROM leagues WHERE owner_id = ?').bind(user.id).first();
  if (owned.n >= 5) fail(409, 'too_many', 'You can run up to 5 leagues.');
  const id = code(6);
  await db.batch([
    db.prepare('INSERT INTO leagues (id, name, owner_id, created) VALUES (?, ?, ?, ?)').bind(id, name, user.id, now),
    db.prepare('INSERT INTO league_members (league_id, user_id, joined) VALUES (?, ?, ?)').bind(id, user.id, now),
  ]);
  return { id, name };
}

export async function joinLeague(db, user, now, id) {
  const l = await db.prepare('SELECT * FROM leagues WHERE id = ?').bind(normCode(id)).first();
  if (!l) fail(404, 'no_league', 'No league has that code.');
  const count = await db.prepare('SELECT COUNT(*) AS n FROM league_members WHERE league_id = ?').bind(l.id).first();
  if (count.n >= 500) fail(409, 'full', 'This league is full.');
  await db.prepare('INSERT OR IGNORE INTO league_members (league_id, user_id, joined) VALUES (?, ?, ?)').bind(l.id, user.id, now).run();
  return { id: l.id, name: l.name };
}

export async function leaveLeague(db, user, id) {
  const l = await db.prepare('SELECT * FROM leagues WHERE id = ?').bind(normCode(id)).first();
  if (!l) fail(404, 'no_league', 'No league has that code.');
  if (l.owner_id === user.id) fail(400, 'owner', 'You started this league, so you cannot leave it.');
  await db.prepare('DELETE FROM league_members WHERE league_id = ? AND user_id = ?').bind(l.id, user.id).run();
  return { ok: true };
}

export async function myLeagues(db, user) {
  const { results } = await db.prepare(`SELECT l.id, l.name, l.owner_id = ? AS owner, (SELECT COUNT(*) FROM league_members m WHERE m.league_id = l.id) AS members
    FROM leagues l JOIN league_members me ON me.league_id = l.id AND me.user_id = ? ORDER BY l.name`).bind(user.id, user.id).all();
  return { items: results };
}

export async function leagueView(db, user, now, id) {
  const l = await db.prepare('SELECT * FROM leagues WHERE id = ?').bind(normCode(id)).first();
  if (!l) fail(404, 'no_league', 'No league has that code.');
  const member = await db.prepare('SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?').bind(l.id, user.id).first();
  if (!member) fail(403, 'not_member', 'Join this league to see its table.');
  const since = weekStart(now);
  const { results } = await db.prepare(`SELECT u.id, u.name, u.xp,
      COALESCE((SELECT SUM(t.xp) FROM wallet_tx t WHERE t.user_id = u.id AND t.at >= ? AND t.ref != 'starter'), 0) AS week
    FROM league_members m JOIN users u ON u.id = m.user_id WHERE m.league_id = ? ORDER BY week DESC, u.xp DESC LIMIT 500`).bind(since, l.id).all();
  const { results: challenges } = await db.prepare(`SELECT c.id, c.title, c.kind, c.created,
      (SELECT COUNT(*) FROM challenge_entries x WHERE x.challenge_id = c.id AND x.finished_at IS NOT NULL) AS players
    FROM challenges c WHERE c.league_id = ? ORDER BY c.created DESC LIMIT 20`).bind(l.id).all();
  return {
    id: l.id, name: l.name, owner: l.owner_id === user.id, weekStart: since,
    table: results.map((r, i) => ({ rank: i + 1, name: r.name, week: r.week, total: r.xp, you: r.id === user.id })),
    challenges,
  };
}

// ---------- Leaderboards ----------

export async function leaderboard(db, user, now, period) {
  if (period === 'week') {
    const since = weekStart(now);
    const { results } = await db.prepare(`SELECT u.name, SUM(t.xp) AS xp, u.id = ? AS you FROM wallet_tx t JOIN users u ON u.id = t.user_id
      WHERE t.at >= ? AND t.ref != 'starter' AND u.guest = 0 AND u.status = 'active' GROUP BY u.id HAVING SUM(t.xp) > 0 ORDER BY xp DESC LIMIT 20`).bind(user?.id || 0, since).all();
    return { period: 'week', since, items: results };
  }
  const { results } = await db.prepare("SELECT name, xp, streak, id = ? AS you FROM users WHERE guest = 0 AND status = 'active' ORDER BY xp DESC, id LIMIT 20").bind(user?.id || 0).all();
  return { period: 'all', items: results };
}

export const challengeSeconds = SECONDS;
export const newCode = code;
export { randomHex };
