// Lives, coins, XP, ranks, missions, streaks, badges and revision scheduling.
// Every balance change is a row in wallet_tx or life_tx with a unique ref, so a
// repeated request can never pay out or charge twice.

import { fail, dayOf, addDays, seeded, shuffle } from './util.js';

export const DEFAULTS = {
  start_lives: 5, max_lives: 5, regen_minutes: 30, start_xp: 500, start_coins: 100,
  xp_correct: 10, xp_no_hint: 5, xp_complete: 30, xp_perfect: 50,
  coins_correct: 1, coins_complete: 5,
  mission_xp: 50, mission_coins: 20, missions_per_day: 3,
  revision_xp: 10, revision_coins: 5,
  wai_clue_bonus: 5, showdown_seconds: 15, showdown_speed_max: 5, showdown_win_coins: 10,
  price_life_1: 100, price_life_3: 250, price_life_5: 400,
  hint_remove_two: 20, hint_scripture: 15, hint_time: 10, hint_adventure: 10,
  daily_refill: 1,
  life_cost: { showdown: 1, wai: 1, daily: 1, fr: 1, cs: 0, sc: 0, we: 0, rev: 0, tutorial: 0 },
  ranks: [
    { name: 'Scripture Beginner', xp: 0, mastered: 0 },
    { name: 'Bible Explorer', xp: 1000, mastered: 10 },
    { name: 'Scripture Student', xp: 2500, mastered: 40 },
    { name: 'Bible Scholar', xp: 5000, mastered: 100 },
    { name: 'Scripture Master', xp: 10000, mastered: 250 },
    { name: 'Kingdom Champion', xp: 20000, mastered: 500 },
    { name: 'Bible Legend', xp: 40000, mastered: 1000 },
  ],
};

// Settings an administrator may change, with the allowed range for numbers.
export const SETTING_LIMITS = {
  start_lives: [0, 10], max_lives: [1, 10], regen_minutes: [1, 1440], start_xp: [0, 100000], start_coins: [0, 100000],
  xp_correct: [0, 1000], xp_no_hint: [0, 1000], xp_complete: [0, 1000], xp_perfect: [0, 1000],
  coins_correct: [0, 1000], coins_complete: [0, 1000], mission_xp: [0, 10000], mission_coins: [0, 10000], missions_per_day: [1, 5],
  revision_xp: [0, 1000], revision_coins: [0, 1000], wai_clue_bonus: [0, 100], showdown_seconds: [5, 120],
  showdown_speed_max: [0, 100], showdown_win_coins: [0, 1000],
  price_life_1: [1, 100000], price_life_3: [1, 100000], price_life_5: [1, 100000],
  hint_remove_two: [0, 10000], hint_scripture: [0, 10000], hint_time: [0, 10000], hint_adventure: [0, 10000], daily_refill: [0, 1],
};

let settingsCache = null;
let settingsAt = 0;
export function clearSettingsCache() { settingsCache = null; }

export async function loadSettings(db) {
  // Settings change rarely; keep them for 30 seconds per server instance.
  if (settingsCache && Date.now() - settingsAt < 30000) return structuredClone(settingsCache);
  const { results } = await db.prepare('SELECT k, v FROM settings').all();
  const cfg = structuredClone(DEFAULTS);
  for (const r of results) {
    try { cfg[r.k] = JSON.parse(r.v); } catch { /* ignore a bad row */ }
  }
  settingsCache = cfg;
  settingsAt = Date.now();
  return structuredClone(cfg);
}

export function validateSetting(k, v) {
  if (k in SETTING_LIMITS) {
    const [lo, hi] = SETTING_LIMITS[k];
    if (!Number.isInteger(v) || v < lo || v > hi) fail(400, 'bad_setting', `${k} must be a whole number from ${lo} to ${hi}`);
    return v;
  }
  if (k === 'life_cost') {
    if (!v || typeof v !== 'object') fail(400, 'bad_setting', 'life_cost must be an object');
    const out = {};
    for (const m of Object.keys(DEFAULTS.life_cost)) out[m] = v[m] ? 1 : 0;
    return out;
  }
  if (k === 'ranks') {
    if (!Array.isArray(v) || v.length < 1 || v.length > 12) fail(400, 'bad_setting', 'ranks must be a list of 1 to 12');
    let last = -1;
    return v.map((r, i) => {
      const xp = r.xp | 0; const mastered = r.mastered | 0;
      if (!r.name || typeof r.name !== 'string' || xp < 0 || mastered < 0 || (i === 0 && (xp || mastered)) || xp <= last && i) fail(400, 'bad_setting', 'each rank needs a name and a higher XP need than the one before; the first starts at 0');
      last = xp;
      return { name: r.name.slice(0, 40), xp, mastered };
    });
  }
  fail(400, 'bad_setting', `unknown setting ${k}`);
}

// ---------- Lives ----------

export function computeLives(row, cfg, now) {
  const max = cfg.max_lives;
  const regen = cfg.regen_minutes * 60000;
  let { lives, updated } = row;
  if (lives >= max) return { lives, updated, max, next: null, full: now };
  const n = Math.floor((now - updated) / regen);
  if (n > 0) {
    lives = Math.min(max, lives + n);
    updated = lives >= max ? now : updated + n * regen;
  }
  return { lives, updated, max, next: lives >= max ? null : updated + regen, full: lives >= max ? now : updated + (max - lives) * regen };
}

export async function getLives(db, userId, cfg, now) {
  const row = await db.prepare('SELECT lives, updated, refill_day FROM lives WHERE user_id = ?').bind(userId).first();
  if (!row) fail(500, 'no_lives_row');
  return { ...computeLives(row, cfg, now), raw: row };
}

// Changes lives by delta with optimistic locking and an idempotency ref.
// extra: statements to run in the same transaction only if the change happens.
export async function changeLives(db, userId, cfg, now, delta, ref, reason, opts = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const st = await getLives(db, userId, cfg, now);
    const done = await db.prepare('SELECT after FROM life_tx WHERE user_id = ? AND ref = ?').bind(userId, ref).first();
    if (done) return { lives: done.after, repeated: true };
    let after = st.lives + delta;
    if (after < 0) fail(409, 'no_lives', 'You have no lives left.');
    if (after > st.max) {
      if (opts.capExceeded === 'error') fail(409, 'lives_full', `You can hold at most ${st.max} lives.`);
      after = st.max;
    }
    const newUpdated = after >= st.max ? now : (st.lives >= st.max ? now : st.updated);
    const guard = 'user_id = ? AND lives = ? AND updated = ?';
    const g = [userId, st.raw.lives, st.raw.updated];
    const stmts = [];
    if (opts.price) {
      stmts.push(db.prepare(`UPDATE wallets SET coins = coins - ? WHERE user_id = ? AND coins >= ? AND EXISTS (SELECT 1 FROM lives WHERE ${guard}) AND NOT EXISTS (SELECT 1 FROM wallet_tx WHERE user_id = ? AND ref = ?)`)
        .bind(opts.price, userId, opts.price, ...g, userId, ref));
      stmts.push(db.prepare('INSERT INTO wallet_tx (user_id, ref, coins, xp, reason, at) SELECT ?, ?, ?, 0, ?, ? WHERE changes() = 1').bind(userId, ref, -opts.price, reason, now));
      stmts.push(db.prepare(`INSERT INTO life_tx (user_id, ref, delta, after, reason, at) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1`).bind(userId, ref, after - st.lives, after, reason, now));
    } else {
      stmts.push(db.prepare(`INSERT OR IGNORE INTO life_tx (user_id, ref, delta, after, reason, at) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM lives WHERE ${guard})`)
        .bind(userId, ref, after - st.lives, after, reason, now, ...g));
    }
    stmts.push(db.prepare(`UPDATE lives SET lives = ?, updated = ?${opts.refillDay ? ', refill_day = ?' : ''} WHERE ${guard} AND changes() = 1`)
      .bind(...[after, newUpdated, ...(opts.refillDay ? [opts.refillDay] : []), ...g]));
    const res = await db.batch(stmts);
    if (res[res.length - 1].meta.changes === 1) return { lives: after, repeated: false };
    if (opts.price) {
      const w = await db.prepare('SELECT coins FROM wallets WHERE user_id = ?').bind(userId).first();
      if (w.coins < opts.price) fail(409, 'not_enough_coins', 'Not enough Quest Coins.');
    }
  }
  fail(503, 'busy', 'Please try again.');
}

export async function buyLives(db, user, cfg, now, pack, ref) {
  const price = { 1: cfg.price_life_1, 3: cfg.price_life_3, 5: cfg.price_life_5 }[pack];
  if (!price) fail(400, 'bad_pack', 'Choose 1, 3 or 5 lives.');
  const st = await getLives(db, user.id, cfg, now);
  if (st.lives + pack > st.max) fail(409, 'lives_full', `You can hold at most ${st.max} lives. You have ${st.lives}.`);
  return changeLives(db, user.id, cfg, now, pack, `buy:${ref}`, `bought ${pack} ${pack === 1 ? 'life' : 'lives'}`, { price, capExceeded: 'error' });
}

export async function dailyRefill(db, user, cfg, now) {
  if (!cfg.daily_refill) fail(403, 'refill_off', 'The daily refill is turned off.');
  const st = await getLives(db, user.id, cfg, now);
  const day = dayOf(now);
  if (st.raw.refill_day === day) fail(409, 'refill_used', 'You have used today’s free refill.');
  if (st.lives >= st.max) fail(409, 'lives_full', 'Your lives are already full.');
  return changeLives(db, user.id, cfg, now, st.max - st.lives, `refill:${day}`, 'daily free refill', { refillDay: day });
}

// ---------- Coins and XP ----------

// Pays coins and XP once per ref. Returns true if paid now.
export function rewardStmts(db, userId, ref, coins, xp, reason, now) {
  return [
    db.prepare('INSERT OR IGNORE INTO wallet_tx (user_id, ref, coins, xp, reason, at) VALUES (?, ?, ?, ?, ?, ?)').bind(userId, ref, coins, xp, reason, now),
    db.prepare('UPDATE wallets SET coins = coins + ? WHERE user_id = ? AND changes() = 1').bind(coins, userId),
    db.prepare('UPDATE users SET xp = xp + ? WHERE id = ? AND changes() = 1').bind(xp, userId),
  ];
}

export async function reward(db, userId, ref, coins, xp, reason, now) {
  const r = await db.batch(rewardStmts(db, userId, ref, coins, xp, reason, now));
  return r[0].meta.changes === 1;
}

export async function spend(db, userId, ref, coins, reason, now) {
  if (coins <= 0) {
    const r = await db.prepare('INSERT OR IGNORE INTO wallet_tx (user_id, ref, coins, xp, reason, at) VALUES (?, ?, 0, 0, ?, ?)').bind(userId, ref, reason, now).run();
    return { paid: r.meta.changes === 1 };
  }
  const r = await db.batch([
    db.prepare('UPDATE wallets SET coins = coins - ? WHERE user_id = ? AND coins >= ? AND NOT EXISTS (SELECT 1 FROM wallet_tx WHERE user_id = ? AND ref = ?)').bind(coins, userId, coins, userId, ref),
    db.prepare('INSERT INTO wallet_tx (user_id, ref, coins, xp, reason, at) SELECT ?, ?, ?, 0, ?, ? WHERE changes() = 1').bind(userId, ref, -coins, reason, now),
  ]);
  if (r[1].meta.changes === 1) return { paid: true };
  const done = await db.prepare('SELECT 1 FROM wallet_tx WHERE user_id = ? AND ref = ?').bind(userId, ref).first();
  if (done) return { paid: false, repeated: true };
  fail(409, 'not_enough_coins', 'Not enough Quest Coins.');
}

// ---------- Ranks ----------

export function rankFor(xp, mastered, cfg) {
  let i = 0;
  cfg.ranks.forEach((r, j) => { if (xp >= r.xp && mastered >= r.mastered) i = j; });
  const next = cfg.ranks[i + 1] || null;
  return { index: i, name: cfg.ranks[i].name, next: next ? { name: next.name, xp: next.xp, mastered: next.mastered } : null };
}

export async function masteredCount(db, userId) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM retention WHERE user_id = ? AND box >= 3').bind(userId).first();
  return r.n;
}

// ---------- Revision (spaced repetition) ----------

const LADDER = [10 * 60000, 86400000, 3 * 86400000, 7 * 86400000, 14 * 86400000, 30 * 86400000];

export function retentionStmt(db, userId, qid, correct, isRevision, now) {
  if (!correct) {
    return db.prepare('INSERT INTO retention (user_id, qid, box, due) VALUES (?, ?, 0, ?) ON CONFLICT(user_id, qid) DO UPDATE SET box = 0, due = excluded.due')
      .bind(userId, qid, now + LADDER[0]);
  }
  if (isRevision) {
    // box + 1, due by the ladder step for the new box
    return db.prepare(`UPDATE retention SET box = MIN(box + 1, 5), due = ? + (CASE MIN(box + 1, 5) WHEN 1 THEN ${LADDER[1]} WHEN 2 THEN ${LADDER[2]} WHEN 3 THEN ${LADDER[3]} WHEN 4 THEN ${LADDER[4]} ELSE ${LADDER[5]} END) WHERE user_id = ? AND qid = ?`)
      .bind(now, userId, qid);
  }
  return db.prepare('INSERT OR IGNORE INTO retention (user_id, qid, box, due) VALUES (?, ?, 1, ?)').bind(userId, qid, now + LADDER[1]);
}

// ---------- Daily missions ----------

const MISSIONS = [
  { id: 'answer10', text: 'Answer 10 questions correctly', goal: 10 },
  { id: 'words2', text: 'Study two original-language words', goal: 2 },
  { id: 'review5', text: 'Review five earlier questions', goal: 5 },
  { id: 'memorize1', text: 'Put one verse back in order', goal: 1 },
  { id: 'daily1', text: 'Finish the Daily Challenge', goal: 1 },
  { id: 'wai1', text: 'Solve one Bible character mystery', goal: 1 },
  { id: 'refs5', text: 'Find five verse references', goal: 5 },
  { id: 'adventure1', text: 'Complete a new place in the Adventure', goal: 1 },
];

export async function getMissions(db, userId, cfg, now, haveWai) {
  const day = dayOf(now);
  const row = await db.prepare('SELECT missions FROM daily WHERE user_id = ? AND day = ?').bind(userId, day).first();
  if (row) return { day, list: JSON.parse(row.missions) };
  const pool = MISSIONS.filter((m) => haveWai || m.id !== 'wai1');
  const list = shuffle(pool, seeded(`${userId}|${day}`)).slice(0, cfg.missions_per_day).map((m) => ({ ...m, n: 0, done: false }));
  await db.prepare('INSERT OR IGNORE INTO daily (user_id, day, missions) VALUES (?, ?, ?)').bind(userId, day, JSON.stringify(list)).run();
  const again = await db.prepare('SELECT missions FROM daily WHERE user_id = ? AND day = ?').bind(userId, day).first();
  return { day, list: JSON.parse(again.missions) };
}

// events: { answer10: 1, words2: 1, ... }. Returns missions completed now.
export async function progressMissions(db, userId, cfg, now, events, haveWai) {
  const { day, list } = await getMissions(db, userId, cfg, now, haveWai);
  const before = JSON.stringify(list);
  const finished = [];
  for (const m of list) {
    if (m.done || !events[m.id]) continue;
    m.n = Math.min(m.goal, m.n + events[m.id]);
    if (m.n >= m.goal) { m.done = true; finished.push(m); }
  }
  if (JSON.stringify(list) === before) return [];
  const stmts = [db.prepare('UPDATE daily SET missions = ? WHERE user_id = ? AND day = ? AND missions = ?').bind(JSON.stringify(list), userId, day, before)];
  const res = await db.batch(stmts);
  if (res[0].meta.changes !== 1) return []; // a parallel request updated it first
  for (const m of finished) {
    await db.batch([
      ...rewardStmts(db, userId, `mission:${day}:${m.id}`, cfg.mission_coins, cfg.mission_xp, `daily mission: ${m.text}`, now),
      db.prepare('UPDATE stats SET missions = missions + 1 WHERE user_id = ?').bind(userId),
    ]);
  }
  return finished.map((m) => ({ id: m.id, text: m.text, xp: cfg.mission_xp, coins: cfg.mission_coins }));
}

// ---------- Streaks ----------

export function streakUpdate(user, now) {
  const today = dayOf(now);
  if (user.streak_day === today) return null;
  let streak = 1;
  let protect = user.protect_day;
  let usedProtection = false;
  if (user.streak_day === addDays(today, -1)) streak = user.streak + 1;
  else if (user.streak_day === addDays(today, -2) && user.streak >= 7 && (!protect || protect <= addDays(today, -7))) {
    streak = user.streak + 1;
    protect = today;
    usedProtection = true;
  }
  return { streak, streak_day: today, protect_day: protect, usedProtection };
}

// ---------- Badges ----------

export const BADGES = [
  { id: 'first-answer', name: 'First Steps', text: 'Answer your first question correctly', stat: 'correct', tiers: [1] },
  { id: 'perfect-scholar', name: 'Perfect Scholar', text: 'Finish challenges without a mistake', stat: 'perfect', tiers: [3, 10, 25, 50] },
  { id: 'word-detective', name: 'Word Detective', text: 'Study Greek and Hebrew words', stat: 'words', tiers: [25, 100, 250, 500] },
  { id: 'memory-keeper', name: 'Memory Keeper', text: 'Master questions through revision', stat: 'mastered', tiers: [10, 50, 150, 300] },
  { id: 'scripture-warrior', name: 'Scripture Warrior', text: 'Win Bible Showdowns', stat: 'wins', tiers: [5, 50, 100, 250] },
  { id: 'faithful-reviewer', name: 'Faithful Reviewer', text: 'Answer revision questions correctly', stat: 'revisions', tiers: [10, 50, 200, 500] },
  { id: 'bible-marathon', name: 'Bible Marathon', text: 'Keep a daily streak', stat: 'streak', tiers: [3, 7, 30, 100] },
  { id: 'book-explorer', name: 'Book Explorer', text: 'Answer correctly from different books', stat: 'books', tiers: [5, 20, 40, 66] },
  { id: 'treasure-hunter', name: 'Treasure Hunter', text: 'Collect artifacts in the Adventure', stat: 'artifacts', tiers: [1, 10, 26] },
  { id: 'pathfinder', name: 'Pathfinder', text: 'Complete places in the Adventure', stat: 'scenes', tiers: [10, 30, 72] },
  { id: 'secret-seeker', name: 'Secret Seeker', text: 'Find the hidden places of the Adventure', stat: 'secrets', tiers: [1, 5, 9] },
  { id: 'mission-keeper', name: 'Mission Keeper', text: 'Complete daily missions', stat: 'missions', tiers: [5, 30, 100, 300] },
];
export const TIER_NAMES = ['Bronze', 'Silver', 'Gold', 'Legendary'];

export async function awardBadges(db, userId, values, now) {
  const { results } = await db.prepare('SELECT badge, tier FROM achievements WHERE user_id = ?').bind(userId).all();
  const have = new Set(results.map((r) => `${r.badge}:${r.tier}`));
  const stmts = [];
  const earned = [];
  for (const b of BADGES) {
    b.tiers.forEach((need, t) => {
      if ((values[b.stat] || 0) >= need && !have.has(`${b.id}:${t}`)) {
        stmts.push(db.prepare('INSERT OR IGNORE INTO achievements (user_id, badge, tier, at) VALUES (?, ?, ?, ?)').bind(userId, b.id, t, now));
        earned.push({ id: b.id, name: b.name, tier: b.tiers.length > 1 ? TIER_NAMES[t] : null });
      }
    });
  }
  if (stmts.length) await db.batch(stmts);
  return earned;
}
