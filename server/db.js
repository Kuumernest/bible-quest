// Database schema. Tables are created on the first request, so setup only
// needs an empty D1 database bound as DB.

import WHO from './data/who-am-i.json';
import { SOCIAL_SCHEMA } from './social.js';

export const SCHEMA_VERSION = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE,
  name TEXT NOT NULL,
  pass TEXT,
  recovery TEXT,
  role TEXT NOT NULL DEFAULT 'player',
  status TEXT NOT NULL DEFAULT 'active',
  guest INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  streak_day TEXT,
  protect_day TEXT,
  tutorial INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS wallets (user_id INTEGER PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0));
CREATE TABLE IF NOT EXISTS wallet_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ref TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, at INTEGER NOT NULL,
  UNIQUE (user_id, ref));
CREATE TABLE IF NOT EXISTS lives (user_id INTEGER PRIMARY KEY, lives INTEGER NOT NULL, updated INTEGER NOT NULL, refill_day TEXT);
CREATE TABLE IF NOT EXISTS life_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ref TEXT NOT NULL,
  delta INTEGER NOT NULL, after INTEGER NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL,
  UNIQUE (user_id, ref));
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL,
  author TEXT, reviewer TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS questions_mode ON questions(mode, status);
CREATE TABLE IF NOT EXISTS question_overrides (id TEXT PRIMARY KEY, status TEXT NOT NULL, note TEXT, by TEXT, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS game_sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL,
  idx INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0,
  started INTEGER NOT NULL, finished INTEGER, result TEXT);
CREATE INDEX IF NOT EXISTS game_sessions_user ON game_sessions(user_id, started);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, session_id TEXT NOT NULL, idx INTEGER NOT NULL,
  qid TEXT NOT NULL, mode TEXT NOT NULL, correct INTEGER NOT NULL, hinted INTEGER NOT NULL DEFAULT 0, ms INTEGER, at INTEGER NOT NULL,
  UNIQUE (session_id, idx));
CREATE INDEX IF NOT EXISTS attempts_user ON attempts(user_id, at);
CREATE TABLE IF NOT EXISTS retention (user_id INTEGER NOT NULL, qid TEXT NOT NULL, box INTEGER NOT NULL, due INTEGER NOT NULL, PRIMARY KEY (user_id, qid));
CREATE INDEX IF NOT EXISTS retention_due ON retention(user_id, due);
CREATE TABLE IF NOT EXISTS stats (
  user_id INTEGER PRIMARY KEY, answered INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0, perfect INTEGER NOT NULL DEFAULT 0, words INTEGER NOT NULL DEFAULT 0,
  revisions INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
  missions INTEGER NOT NULL DEFAULT 0, books TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS daily (user_id INTEGER NOT NULL, day TEXT NOT NULL, missions TEXT NOT NULL, PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS achievements (user_id INTEGER NOT NULL, badge TEXT NOT NULL, tier INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, badge, tier));
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, qid TEXT NOT NULL, reason TEXT NOT NULL,
  text TEXT, status TEXT NOT NULL DEFAULT 'open', at INTEGER NOT NULL, resolved_by TEXT);
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS adv_progress (user_id INTEGER NOT NULL, node TEXT NOT NULL, state TEXT NOT NULL, stars INTEGER NOT NULL DEFAULT 0, completed_at INTEGER, PRIMARY KEY (user_id, node));
CREATE TABLE IF NOT EXISTS artifacts (user_id INTEGER NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, id));
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_attempts_key ON login_attempts(key, at);
`;

let ready = false;

export async function migrate(db) {
  if (ready) return;
  let version = 0;
  try {
    const row = await db.prepare("SELECT v FROM meta WHERE k = 'schema'").first();
    version = row ? parseInt(row.v, 10) : 0;
  } catch { version = 0; }
  if (version < SCHEMA_VERSION) {
    const statements = (SCHEMA + SOCIAL_SCHEMA).split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s));
    await db.batch(statements);
    const now = Date.now();
    const seed = WHO.map((c) => db.prepare(
      'INSERT OR IGNORE INTO questions (id, mode, status, data, author, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(`wai:${c.answer.toLowerCase().replace(/[^a-z]+/g, '-')}`, 'wai', 'review', JSON.stringify(c), 'seed (drafted, needs review)', now, now));
    await db.batch([...seed, db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('schema', ?)").bind(String(SCHEMA_VERSION))]);
  }
  ready = true;
}

export function resetMigrationFlag() { ready = false; }
