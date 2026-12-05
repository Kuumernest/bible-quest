// Bible Quest API. Runs as a Cloudflare Pages Function with a D1 database bound
// as DB. All routes live under /api/.

import { json, fail, HttpError, clock, clean } from './util.js';
import { migrate } from './db.js';
import * as auth from './auth.js';
import * as game from './game.js';
import {
  loadSettings, getLives, buyLives, dailyRefill, getMissions, rankFor, masteredCount, BADGES, TIER_NAMES,
} from './economy.js';
import { handleAdmin } from './admin.js';
import * as adventure from './adventure.js';
import * as social from './social.js';
import * as learn from './learning.js';
import { bookName } from './questions.js';

const BOOKS = { get: bookName };

const REPORT_REASONS = ['wrong_answer', 'unclear', 'typo', 'offensive', 'other'];

export async function handle(request, env) {
  try {
    if (!env.DB) fail(503, 'no_database', 'The game server has no database yet. Bind a D1 database named DB in the Pages project settings.');
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
    const method = request.method;

    if (method !== 'GET' && method !== 'HEAD') {
      // Basic cross-site request protection for cookie-based sessions.
      if (request.headers.get('x-requested-with') !== 'bible-quest') fail(403, 'csrf', 'Missing request header.');
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) fail(403, 'csrf', 'Cross-site request refused.');
    }

    const db = env.DB;
    auth.configure(env);
    await migrate(db);
    if (env.ALLOW_TEST_CLOCK === '1' && request.headers.get('x-test-clock')) env.__clockOffset = parseInt(request.headers.get('x-test-clock'), 10) || 0;
    else env.__clockOffset = 0;
    const now = clock(env);
    let body = {};
    if (method === 'POST' || method === 'PUT') {
      const text = await request.text();
      if (text.length > 20000) fail(413, 'too_big', 'Request too large.');
      try { body = text ? JSON.parse(text) : {}; } catch { fail(400, 'bad_json', 'Bad request body.'); }
      if (!body || typeof body !== 'object') body = {};
    }
    const [cfg, user] = await Promise.all([loadSettings(db), auth.currentUser(db, request, now)]);
    const haveWai = async () => (await game.publishedCount(db, 'wai')) > 0;

    // ----- Public -----
    if (path === 'health') return json({ ok: true });
    if (path === 'modes' && method === 'GET') return json({ modes: await modeList(db, cfg) });
    if (path === 'leaderboard' && method === 'GET') return json(await social.leaderboard(db, user, now, url.searchParams.get('period')));

    // ----- Accounts -----
    if (path === 'auth/guest' && method === 'POST') {
      if (user) return json({ ok: true, already: true });
      const r = await auth.guest(db, request, cfg, now);
      return json({ ok: true }, 200, { 'set-cookie': r.cookie });
    }
    if (path === 'auth/register' && method === 'POST') {
      const r = await auth.register(db, request, env, cfg, now, body, user);
      return json({ ok: true, recoveryCode: r.recoveryCode }, 200, { 'set-cookie': r.cookie });
    }
    if (path === 'auth/login' && method === 'POST') {
      const r = await auth.login(db, request, env, now, body);
      return json({ ok: true }, 200, { 'set-cookie': r.cookie });
    }
    if (path === 'auth/recover' && method === 'POST') {
      const r = await auth.recover(db, request, now, body);
      return json({ ok: true, recoveryCode: r.recoveryCode }, 200, { 'set-cookie': r.cookie });
    }
    if (path === 'auth/logout' && method === 'POST') {
      await auth.logout(db, request);
      return json({ ok: true }, 200, { 'set-cookie': auth.clearCookie(request) });
    }

    if (!user) fail(401, 'login', 'Sign in or play as a guest first.');

    if (path === 'auth/recovery-code' && method === 'POST') return json({ recoveryCode: await auth.newCode(db, user, body) });
    if (path === 'auth/name' && method === 'POST') {
      const name = clean(body.name, 40);
      if (!name) fail(400, 'bad_name', 'Enter a name.');
      await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id).run();
      return json({ ok: true });
    }

    // ----- Player state -----
    if (path === 'me' && method === 'GET') return json(await me(db, env, user, cfg, now, await haveWai()));
    if (path === 'lives/buy' && method === 'POST') {
      const ref = clean(body.ref, 40);
      if (!/^[a-zA-Z0-9-]{8,40}$/.test(ref)) fail(400, 'bad_ref', 'Missing purchase id.');
      const r = await buyLives(db, user, cfg, now, body.pack, ref);
      return json({ ...r, ...(await balances(db, user, cfg, now)) });
    }
    if (path === 'lives/refill' && method === 'POST') {
      const r = await dailyRefill(db, user, cfg, now);
      return json({ ...r, ...(await balances(db, user, cfg, now)) });
    }
    if (path === 'tutorial/skip' && method === 'POST') {
      await db.prepare('UPDATE users SET tutorial = 1 WHERE id = ?').bind(user.id).run();
      return json({ ok: true });
    }
    if (path === 'profile' && method === 'GET') return json(await profile(db, user, cfg, now));
    if (path === 'report' && method === 'POST') {
      const qid = clean(body.qid, 80);
      if (!/^(cs|fr|sc|we|wai|mc):/.test(qid)) fail(400, 'bad_qid', 'Unknown question.');
      if (!REPORT_REASONS.includes(body.reason)) fail(400, 'bad_reason', 'Pick a reason.');
      const recent = await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE user_id = ? AND at > ?').bind(user.id, now - 86400000).first();
      if (recent.n >= 20) fail(429, 'slow_down', 'You have sent many reports today. Thank you. Try again tomorrow.');
      await db.prepare('INSERT INTO reports (user_id, qid, reason, text, at) VALUES (?, ?, ?, ?, ?)').bind(user.id, qid, body.reason, clean(body.text, 500), now).run();
      return json({ ok: true });
    }

    // ----- Games -----
    if (path === 'game/start' && method === 'POST') return json(await game.start(db, user, cfg, now, body.mode));
    if (path === 'game/current' && method === 'GET') return json({ game: await game.current(db, user, cfg) });
    if (path === 'game/answer' && method === 'POST') return json(await game.answer(db, user, cfg, now, body, await haveWai()));
    if (path === 'game/hint' && method === 'POST') return json({ ...(await game.hint(db, user, cfg, now, body)), ...(await balances(db, user, cfg, now)) });
    if (path === 'game/quit' && method === 'POST') return json({ finished: await game.quit(db, user, cfg, now, body, await haveWai()) });

    // ----- Adventure -----
    if (path === 'adventure' && method === 'GET') return json(await adventure.overview(db, user, BOOKS));
    if (path.startsWith('adventure/node/') && method === 'GET') return json(await adventure.node(db, user, cfg, now, decodeURIComponent(path.slice(15)), BOOKS));
    if (path === 'adventure/solve' && method === 'POST') return json({ ...(await adventure.solve(db, user, cfg, now, body, BOOKS, await haveWai())), ...(await balances(db, user, cfg, now)) });
    if (path === 'adventure/hint' && method === 'POST') return json({ ...(await adventure.hint(db, user, cfg, now, body, BOOKS)), ...(await balances(db, user, cfg, now)) });
    if (path === 'adventure/restart' && method === 'POST') return json(await adventure.restart(db, user, body));

    // ----- Learning -----
    if (path === 'learning' && method === 'GET') return json(await learn.learning(db, user, now));
    if (path === 'characters' && method === 'GET') return json(await learn.characters(db));

    // ----- Playing together -----
    if (path === 'challenges' && method === 'GET') return json(await social.myChallenges(db, user, now));
    if (path === 'challenges' && method === 'POST') return json(await social.createChallenge(db, user, now, body, auth.isAdmin(user, env)));
    if (path.startsWith('challenges/') && method === 'GET') return json(await social.challengeView(db, user, now, path.split('/')[1]));
    if (path.startsWith('challenges/') && path.endsWith('/play') && method === 'POST') return json(await social.playChallenge(db, user, cfg, now, path.split('/')[1]));
    if (path === 'leagues' && method === 'GET') return json(await social.myLeagues(db, user));
    if (path === 'leagues' && method === 'POST') return json(await social.createLeague(db, user, now, body));
    if (path.startsWith('leagues/') && path.endsWith('/join') && method === 'POST') return json(await social.joinLeague(db, user, now, path.split('/')[1]));
    if (path.startsWith('leagues/') && path.endsWith('/leave') && method === 'POST') return json(await social.leaveLeague(db, user, path.split('/')[1]));
    if (path.startsWith('leagues/') && method === 'GET') return json(await social.leagueView(db, user, now, path.split('/')[1]));

    // ----- Admin -----
    if (path.startsWith('admin/') || path === 'admin') {
      if (!auth.canEditQuestions(user, env)) fail(403, 'forbidden', 'Administrators only.');
      return json(await handleAdmin(path, method, body, url, { db, env, request, user, now }));
    }

    fail(404, 'not_found', 'Unknown request.');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.extra || {}) }, e.status);
    console.error(e);
    return json({ error: 'server', message: 'Something went wrong on the server.' }, 500);
  }
}

async function modeList(db, cfg) {
  const wai = await game.publishedCount(db, 'wai');
  return Object.entries(game.MODES).filter(([id, m]) => id !== 'tutorial' && !m.hidden).map(([id, m]) => ({
    id, name: m.name, about: m.about, questions: m.n, lifeCost: cfg.life_cost[id] ? 1 : 0,
    available: id === 'wai' ? wai > 0 : true,
  }));
}

async function balances(db, user, cfg, now) {
  const w = await db.prepare('SELECT coins FROM wallets WHERE user_id = ?').bind(user.id).first();
  const l = await getLives(db, user.id, cfg, now);
  return { coins: w.coins, livesNow: { n: l.lives, max: l.max, next: l.next, full: l.full } };
}

async function me(db, env, user, cfg, now, haveWai) {
  // Independent reads run in parallel: each one is a round trip to the database.
  const day = new Date(now).toISOString().slice(0, 10);
  const [w, u, l, mastered, missions, due, daily, modes, adventureInfo] = await Promise.all([
    db.prepare('SELECT coins FROM wallets WHERE user_id = ?').bind(user.id).first(),
    db.prepare('SELECT xp, streak, streak_day, tutorial FROM users WHERE id = ?').bind(user.id).first(),
    getLives(db, user.id, cfg, now),
    masteredCount(db, user.id),
    getMissions(db, user.id, cfg, now, haveWai),
    db.prepare('SELECT COUNT(*) AS n FROM retention WHERE user_id = ? AND due <= ?').bind(user.id, now).first(),
    db.prepare('SELECT finished FROM game_sessions WHERE id = ?').bind(`d-${user.id}-${day}`).first(),
    modeList(db, cfg),
    adventureSummary(db, user),
  ]);
  return {
    serverTime: now,
    user: {
      id: user.id, name: user.name, email: user.email, guest: !!user.guest, role: user.role,
      admin: auth.isAdmin(user, env), editor: auth.canEditQuestions(user, env), tutorial: !!u.tutorial,
    },
    xp: u.xp, coins: w.coins, streak: u.streak, streakDay: u.streak_day, mastered,
    rank: rankFor(u.xp, mastered, cfg),
    lives: { n: l.lives, max: l.max, next: l.next, full: l.full, refillUsed: l.raw.refill_day === missions.day, refillOn: !!cfg.daily_refill },
    missions: missions.list, reviewDue: due.n, dailyDone: !!daily?.finished,
    prices: { life1: cfg.price_life_1, life3: cfg.price_life_3, life5: cfg.price_life_5, removeTwo: cfg.hint_remove_two, scripture: cfg.hint_scripture, time: cfg.hint_time },
    rewards: { mission: { xp: cfg.mission_xp, coins: cfg.mission_coins }, regenMinutes: cfg.regen_minutes },
    modes,
    adventure: adventureInfo,
  };
}

async function adventureSummary(db, user) {
  const { results } = await db.prepare('SELECT node FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL').bind(user.id).all();
  const done = new Set(results.map((r) => r.node));
  const order = adventure.nodeOrder();
  return { done: done.size, total: order.length, next: order.find((id) => !done.has(id)) || null };
}

async function profile(db, user, cfg, now) {
  const stats = await db.prepare('SELECT * FROM stats WHERE user_id = ?').bind(user.id).first();
  const u = await db.prepare('SELECT name, email, guest, xp, streak, created_at FROM users WHERE id = ?').bind(user.id).first();
  const mastered = await masteredCount(db, user.id);
  const { results: earned } = await db.prepare('SELECT badge, tier, at FROM achievements WHERE user_id = ?').bind(user.id).all();
  const { results: games } = await db.prepare("SELECT mode, started, finished, result FROM game_sessions WHERE user_id = ? AND finished IS NOT NULL AND result NOT LIKE '%abandoned%' ORDER BY started DESC LIMIT 10").bind(user.id).all();
  const { results: byMode } = await db.prepare('SELECT mode, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? GROUP BY mode').bind(user.id).all();
  const art = await db.prepare('SELECT COUNT(*) AS n FROM artifacts WHERE user_id = ?').bind(user.id).first();
  const scenes = await db.prepare('SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL').bind(user.id).first();
  const values = { ...stats, books: stats.books ? stats.books.split(',').length : 0, mastered, streak: u.streak, artifacts: art.n, scenes: scenes.n,
    secrets: (await db.prepare("SELECT COUNT(*) AS n FROM adv_progress WHERE user_id = ? AND completed_at IS NOT NULL AND node LIKE '%-secret'").bind(user.id).first()).n };
  const badges = BADGES.map((b) => {
    const tiers = b.tiers.map((need, t) => ({ need, name: b.tiers.length > 1 ? TIER_NAMES[t] : null, earned: earned.some((e) => e.badge === b.id && e.tier === t) }));
    return { id: b.id, name: b.name, text: b.text, value: values[b.stat] || 0, tiers };
  });
  return {
    name: u.name, email: u.email, guest: !!u.guest, xp: u.xp, streak: u.streak, since: u.created_at,
    rank: rankFor(u.xp, mastered, cfg), ranks: cfg.ranks, mastered,
    stats: { ...stats, books: stats.books ? stats.books.split(',') : [] },
    byMode, badges,
    games: games.map((g) => ({ mode: g.mode, name: game.MODES[g.mode]?.name, at: g.finished, ...(game.safeParse(g.result) || {}) })),
  };
}
