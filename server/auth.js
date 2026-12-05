// Accounts: guest play, registration (which keeps a guest's progress),
// password login, recovery codes and cookie sessions.

import { fail, randomHex, sha256, hashPassword, verifyPassword, validEmail, clean } from './util.js';

const COOKIE = 'bq_session';
// PBKDF2 rounds for new password hashes. Each stored hash records its own count,
// so this can be raised later without breaking existing accounts. The Workers
// free plan allows about 10 ms of CPU per request; 50,000 rounds measured about
// 6 ms locally. Set PBKDF2_ITERATIONS (up to 100000) on a paid plan.
let ITERATIONS = 50000;
export function configure(env) {
  const n = parseInt(env.PBKDF2_ITERATIONS, 10);
  ITERATIONS = n >= 10000 && n <= 100000 ? n : 50000;
}
const SESSION_DAYS = 30;
const LIMITS = { email: [5, 15 * 60000], ip: [30, 15 * 60000], guest: [10, 60 * 60000], register: [10, 60 * 60000] };

export function adminEmails(env) {
  return new Set(String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
}

export function isAdmin(user, env) {
  return !!user && (user.role === 'admin' || (user.email && adminEmails(env).has(user.email)));
}
export function canEditQuestions(user, env) {
  return isAdmin(user, env) || user?.role === 'editor';
}

function readCookie(request) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)bq_session=([a-f0-9]{64})/);
  return m ? m[1] : null;
}

export async function currentUser(db, request, now) {
  const token = readCookie(request);
  if (!token) return null;
  const row = await db.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?',
  ).bind(await sha256(token), now).first();
  if (!row || row.status !== 'active') return null;
  return row;
}

function cookieHeader(request, token, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function startSession(db, request, userId, now) {
  const token = randomHex(32);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires <= ?').bind(userId, now),
    db.prepare('INSERT INTO sessions (token, user_id, expires, created) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now + SESSION_DAYS * 86400000, now),
  ]);
  return cookieHeader(request, token, SESSION_DAYS * 86400);
}

export function clearCookie(request) { return cookieHeader(request, '', 0); }

// Rate limits are checked before any password hashing, so a flood of guesses
// costs almost no CPU.
async function limited(db, key, kind, now) {
  const [max, windowMs] = LIMITS[kind];
  const r = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, now - windowMs).first();
  return r.n >= max;
}
const note = (db, key, now) => db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(key, now);
export const clientIp = (request) => request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';

function newRecoveryCode() {
  const raw = randomHex(10).toUpperCase();
  return raw.match(/.{4}/g).join('-');
}

function starterStmts(db, userId, cfg, now) {
  return [
    db.prepare('INSERT INTO wallets (user_id, coins) VALUES (?, ?)').bind(userId, cfg.start_coins),
    db.prepare('INSERT INTO lives (user_id, lives, updated) VALUES (?, ?, ?)').bind(userId, Math.min(cfg.start_lives, cfg.max_lives), now),
    db.prepare('INSERT INTO stats (user_id) VALUES (?)').bind(userId),
    db.prepare("INSERT INTO wallet_tx (user_id, ref, coins, xp, reason, at) VALUES (?, 'starter', ?, ?, 'starting balance', ?)").bind(userId, cfg.start_coins, cfg.start_xp, now),
    db.prepare("INSERT INTO life_tx (user_id, ref, delta, after, reason, at) VALUES (?, 'starter', ?, ?, 'starting lives', ?)").bind(userId, cfg.start_lives, Math.min(cfg.start_lives, cfg.max_lives), now),
  ];
}

async function createUser(db, fields, cfg, now) {
  const r = await db.prepare('INSERT INTO users (email, name, pass, recovery, role, guest, xp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(fields.email, fields.name, fields.pass, fields.recovery, fields.role || 'player', fields.guest ? 1 : 0, cfg.start_xp, now).first();
  await db.batch(starterStmts(db, r.id, cfg, now));
  return r.id;
}

export async function guest(db, request, cfg, now) {
  const ip = clientIp(request);
  if (await limited(db, `guest:${ip}`, 'guest', now)) fail(429, 'slow_down', 'Too many new players from this network. Try again later.');
  await note(db, `guest:${ip}`, now).run();
  const id = await createUser(db, { email: null, name: `Pilgrim ${randomHex(2).toUpperCase()}`, pass: null, recovery: null, guest: true }, cfg, now);
  return { cookie: await startSession(db, request, id, now), userId: id };
}

export async function register(db, request, env, cfg, now, body, current) {
  const email = clean(body.email, 254).toLowerCase();
  const name = clean(body.name, 40) || email.split('@')[0];
  const password = String(body.password || '');
  if (!validEmail(email)) fail(400, 'bad_email', 'Enter a valid email address.');
  if (password.length < 8 || password.length > 200) fail(400, 'bad_password', 'Use a password of at least 8 characters.');
  const ip = clientIp(request);
  if (await limited(db, `register:${ip}`, 'register', now)) fail(429, 'slow_down', 'Too many sign-ups from this network. Try again later.');
  await note(db, `register:${ip}`, now).run();
  const taken = await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first();
  if (taken) fail(409, 'email_taken', 'That email already has an account. Log in instead.');
  const code = newRecoveryCode();
  const pass = await hashPassword(password, ITERATIONS);
  const recovery = await sha256(code.replace(/-/g, ''));
  const role = adminEmails(env).has(email) ? 'admin' : 'player';
  let userId;
  if (current && current.guest) {
    const r = await db.prepare('UPDATE users SET email = ?, name = ?, pass = ?, recovery = ?, role = ?, guest = 0 WHERE id = ? AND guest = 1')
      .bind(email, name, pass, recovery, role, current.id).run();
    if (r.meta.changes !== 1) fail(409, 'conflict', 'Please try again.');
    userId = current.id;
  } else {
    userId = await createUser(db, { email, name, pass, recovery, role }, cfg, now);
  }
  return { cookie: await startSession(db, request, userId, now), recoveryCode: code, userId };
}

export async function login(db, request, env, now, body) {
  const email = clean(body.email, 254).toLowerCase();
  const password = String(body.password || '');
  const ip = clientIp(request);
  if (await limited(db, `email:${email}`, 'email', now) || await limited(db, `ip:${ip}`, 'ip', now)) {
    fail(429, 'slow_down', 'Too many attempts. Wait 15 minutes and try again.');
  }
  const user = email ? await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first() : null;
  const ok = user && await verifyPassword(password, user.pass);
  if (!ok) {
    await db.batch([note(db, `email:${email}`, now), note(db, `ip:${ip}`, now)]);
    fail(401, 'bad_login', 'Email or password is wrong.');
  }
  if (user.status !== 'active') fail(403, 'suspended', 'This account is suspended. Contact the administrator.');
  if (adminEmails(env).has(email) && user.role !== 'admin') await db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(user.id).run();
  return { cookie: await startSession(db, request, user.id, now), userId: user.id };
}

export async function recover(db, request, now, body) {
  const email = clean(body.email, 254).toLowerCase();
  const code = String(body.code || '').toUpperCase().replace(/[^A-F0-9]/g, '');
  const password = String(body.password || '');
  if (password.length < 8 || password.length > 200) fail(400, 'bad_password', 'Use a password of at least 8 characters.');
  const ip = clientIp(request);
  if (await limited(db, `email:${email}`, 'email', now) || await limited(db, `ip:${ip}`, 'ip', now)) {
    fail(429, 'slow_down', 'Too many attempts. Wait 15 minutes and try again.');
  }
  const user = email ? await db.prepare('SELECT id, recovery, status FROM users WHERE email = ?').bind(email).first() : null;
  if (!user || !user.recovery || user.recovery !== await sha256(code)) {
    await db.batch([note(db, `email:${email}`, now), note(db, `ip:${ip}`, now)]);
    fail(401, 'bad_code', 'That email and recovery code do not match.');
  }
  if (user.status !== 'active') fail(403, 'suspended', 'This account is suspended. Contact the administrator.');
  const next = newRecoveryCode();
  await db.batch([
    db.prepare('UPDATE users SET pass = ?, recovery = ? WHERE id = ?').bind(await hashPassword(password, ITERATIONS), await sha256(next.replace(/-/g, '')), user.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  return { cookie: await startSession(db, request, user.id, now), recoveryCode: next };
}

export async function newCode(db, user, body) {
  if (user.guest) fail(400, 'guest', 'Create an account first.');
  if (!await verifyPassword(String(body.password || ''), user.pass)) fail(401, 'bad_login', 'Password is wrong.');
  const code = newRecoveryCode();
  await db.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(await sha256(code.replace(/-/g, '')), user.id).run();
  return code;
}

export async function adminResetCode(db, userId) {
  const code = newRecoveryCode();
  await db.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(await sha256(code.replace(/-/g, '')), userId).run();
  return code;
}

export async function logout(db, request) {
  const token = readCookie(request);
  if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha256(token)).run();
}
