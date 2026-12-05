// Administrator tools: question review and editing, reports, generated-question
// switches, economy settings, players, transactions, audit log and analytics.

import { fail, clean, dayOf } from './util.js';
import { previewQuestion } from './game.js';
import { sampleGenerated, knownBook, poolStats } from './questions.js';
import { loadSettings, validateSetting, DEFAULTS, BADGES, clearSettingsCache } from './economy.js';
import { adminResetCode, isAdmin } from './auth.js';
import WHO from './data/who-am-i.json';

const STATUSES = ['draft', 'review', 'published', 'archived', 'rejected'];

export const audit = (db, actor, action, target, detail, now) =>
  db.prepare('INSERT INTO audit_log (actor, action, target, detail, at) VALUES (?, ?, ?, ?, ?)')
    .bind(actor.email || `user ${actor.id}`, action, target || null, detail ? JSON.stringify(detail).slice(0, 2000) : null, now);

const REF = /^([1-3]?[A-Z][A-Za-z]+)\.(\d{1,3})\.(\d{1,3})$/;

// Checks a reference against the published KJV text and returns the verse.
async function kjvVerse(env, request, ref) {
  const m = REF.exec(ref || '');
  if (!m || !knownBook(m[1])) fail(400, 'bad_ref', `“${ref}” is not a reference like John.3.16.`);
  let book;
  try {
    const url = new URL(`/data/text/KJV/${m[1]}.json`, request.url);
    const res = env.ASSETS ? await env.ASSETS.fetch(url) : await fetch(url);
    book = await res.json();
  } catch { fail(503, 'kjv_unavailable', 'Could not read the KJV text to check the reference.'); }
  const v = book?.[+m[2] - 1]?.[+m[3] - 1];
  if (!v) fail(400, 'bad_ref', `${ref} does not exist in the KJV.`);
  return v.w.map((t) => (typeof t === 'string' ? t : t[0])).join(' ');
}

async function validateAuthored(env, request, mode, d) {
  if (mode === 'wai') {
    const answer = clean(d.answer, 60);
    if (!answer) fail(400, 'missing', 'The character name is required.');
    if (!Array.isArray(d.clues) || d.clues.length < 3 || d.clues.length > 6) fail(400, 'clues', 'Give 3 to 6 clues.');
    const clues = [];
    for (const c of d.clues) {
      const text = clean(c.text, 240);
      const ref = clean(c.ref, 20);
      const keyword = clean(c.keyword, 60);
      if (!text) fail(400, 'clues', 'Every clue needs text.');
      const kjv = await kjvVerse(env, request, ref);
      if (keyword && !kjv.toLowerCase().includes(keyword.toLowerCase())) fail(400, 'keyword', `“${keyword}” is not in ${ref}.`);
      clues.push({ text, ref, keyword, kjv });
    }
    const book = REF.exec(clues[0].ref)[1];
    return { answer, book, clues };
  }
  if (mode === 'mc') {
    const prompt = clean(d.prompt, 300);
    if (!prompt) fail(400, 'missing', 'The question text is required.');
    if (!Array.isArray(d.options) || d.options.length !== 4) fail(400, 'options', 'Give exactly 4 choices.');
    const options = d.options.map((o) => clean(o, 120));
    if (options.some((o) => !o) || new Set(options.map((o) => o.toLowerCase())).size !== 4) fail(400, 'options', 'The 4 choices must be filled in and different.');
    const answer = d.answer;
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) fail(400, 'answer', 'Mark which choice is correct.');
    const ref = clean(d.ref, 20);
    if (!ref) fail(400, 'missing', 'Every question needs a source reference.');
    const kjv = await kjvVerse(env, request, ref);
    const explanation = clean(d.explanation, 600);
    if (!explanation) fail(400, 'missing', 'Add an explanation shown after the answer.');
    const difficulty = [1, 2, 3].includes(d.difficulty) ? d.difficulty : 2;
    return { prompt, options, answer, ref, verse: d.showVerse ? kjv : undefined, explanation, difficulty, showVerse: !!d.showVerse };
  }
  fail(400, 'bad_mode', 'Authored questions are Who Am I? (wai) or multiple choice (mc).');
}

export async function handleAdmin(path, method, body, url, ctx) {
  const { db, env, request, user, now } = ctx;
  const full = isAdmin(user, env);
  const needFull = () => { if (!full) fail(403, 'forbidden', 'Administrators only.'); };
  const p = path.split('/').filter(Boolean); // ['admin', ...]
  const part = p[1];

  if (part === 'overview' && method === 'GET') {
    return { admin: full, editor: true, pool: poolStats(), badges: BADGES.length };
  }

  // ----- Authored questions -----
  if (part === 'questions' && !p[2] && method === 'GET') {
    const mode = url.searchParams.get('mode');
    const status = url.searchParams.get('status');
    const q = (url.searchParams.get('q') || '').toLowerCase();
    let sql = 'SELECT id, mode, status, data, author, reviewer, updated FROM questions WHERE 1 = 1';
    const args = [];
    if (mode) { sql += ' AND mode = ?'; args.push(mode); }
    if (status) { sql += ' AND status = ?'; args.push(status); }
    sql += ' ORDER BY updated DESC LIMIT 500';
    const { results } = await db.prepare(sql).bind(...args).all();
    const items = results.map((r) => ({ ...r, data: JSON.parse(r.data) }))
      .filter((r) => !q || JSON.stringify(r.data).toLowerCase().includes(q));
    const { results: counts } = await db.prepare('SELECT mode, status, COUNT(*) AS n FROM questions GROUP BY mode, status').all();
    return { items, counts };
  }
  if (part === 'questions' && !p[2] && method === 'POST') {
    const mode = body.mode;
    const data = await validateAuthored(env, request, mode, body.data || {});
    const id = `${mode}:${mode === 'wai' ? data.answer.toLowerCase().replace(/[^a-z]+/g, '-') : crypto.randomUUID().slice(0, 8)}`;
    const exists = await db.prepare('SELECT 1 FROM questions WHERE id = ?').bind(id).first();
    if (exists) fail(409, 'exists', 'A question for that character already exists. Edit it instead.');
    const status = body.status === 'draft' ? 'draft' : 'review';
    await db.batch([
      db.prepare('INSERT INTO questions (id, mode, status, data, author, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, mode, status, JSON.stringify(data), user.email, now, now),
      audit(db, user, 'question.create', id, { status }, now),
    ]);
    return { id, status };
  }
  if (part === 'questions' && p[2]) {
    const id = decodeURIComponent(p[2]);
    const row = await db.prepare('SELECT * FROM questions WHERE id = ?').bind(id).first();
    if (!row) fail(404, 'not_found', 'Question not found.');
    if (method === 'GET') {
      const data = JSON.parse(row.data);
      return { ...row, data, preview: previewQuestion(id, data) };
    }
    if (method === 'PUT') {
      const data = await validateAuthored(env, request, row.mode, body.data || {});
      if (row.mode === 'wai' && data.answer !== JSON.parse(row.data).answer) fail(400, 'rename', 'Create a new question to change the character.');
      const status = row.status === 'published' ? 'review' : row.status;
      await db.batch([
        db.prepare('UPDATE questions SET data = ?, status = ?, updated = ? WHERE id = ?').bind(JSON.stringify(data), status, now, id),
        audit(db, user, 'question.edit', id, { from: row.status, to: status }, now),
      ]);
      return { id, status };
    }
    if (method === 'POST' && p[3] === 'status') {
      const status = body.status;
      if (!STATUSES.includes(status)) fail(400, 'bad_status', `Status must be one of ${STATUSES.join(', ')}.`);
      if (status === 'published' && row.author === user.email && !full) fail(403, 'self_review', 'Another reviewer must publish your own question.');
      await db.batch([
        db.prepare('UPDATE questions SET status = ?, reviewer = ?, updated = ? WHERE id = ?').bind(status, status === 'published' ? user.email : row.reviewer, now, id),
        audit(db, user, 'question.status', id, { from: row.status, to: status, note: clean(body.note, 300) || undefined }, now),
      ]);
      return { id, status };
    }
  }

  // ----- Generated questions -----
  if (part === 'generated' && method === 'GET' && !p[2]) {
    const kind = ['cs', 'fr', 'sc', 'we'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'fr';
    const ids = sampleGenerated(kind, url.searchParams.get('q'), 30);
    const { results } = await db.prepare('SELECT id, status, note FROM question_overrides').all();
    const off = new Map(results.map((r) => [r.id, r]));
    return {
      items: ids.map((id) => ({ id, preview: previewQuestion(id), override: off.get(id) || null })),
      disabled: results.filter((r) => r.status === 'disabled'),
    };
  }
  if (part === 'generated' && p[2] && method === 'POST') {
    const id = decodeURIComponent(p[2]);
    if (!previewQuestion(id)) fail(404, 'not_found', 'No generated question has that id.');
    const enable = body.action === 'enable';
    await db.batch([
      enable ? db.prepare('DELETE FROM question_overrides WHERE id = ?').bind(id)
        : db.prepare('INSERT OR REPLACE INTO question_overrides (id, status, note, by, updated) VALUES (?, ?, ?, ?, ?)').bind(id, 'disabled', clean(body.note, 300), user.email, now),
      audit(db, user, enable ? 'generated.enable' : 'generated.disable', id, { note: clean(body.note, 300) || undefined }, now),
    ]);
    return { id, disabled: !enable };
  }

  // ----- Reports -----
  if (part === 'reports' && method === 'GET') {
    const status = url.searchParams.get('status') || 'open';
    const { results } = await db.prepare('SELECT r.*, u.name, u.email FROM reports r JOIN users u ON u.id = r.user_id WHERE r.status = ? ORDER BY r.at DESC LIMIT 200').bind(status).all();
    return { items: results.map((r) => ({ ...r, preview: previewForReport(r.qid) })) };
  }
  if (part === 'reports' && p[2] && method === 'POST') {
    const id = parseInt(p[2], 10);
    const r = await db.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first();
    if (!r) fail(404, 'not_found', 'Report not found.');
    const status = body.status === 'dismissed' ? 'dismissed' : 'resolved';
    const stmts = [db.prepare('UPDATE reports SET status = ?, resolved_by = ? WHERE id = ?').bind(status, user.email, id), audit(db, user, `report.${status}`, r.qid, { report: id }, now)];
    if (body.disable) {
      if (/^(wai|mc):/.test(r.qid)) stmts.push(db.prepare("UPDATE questions SET status = 'review', updated = ? WHERE id = ?").bind(now, r.qid));
      else stmts.push(db.prepare('INSERT OR REPLACE INTO question_overrides (id, status, note, by, updated) VALUES (?, ?, ?, ?, ?)').bind(r.qid, 'disabled', `report ${id}`, user.email, now));
    }
    await db.batch(stmts);
    return { id, status };
  }

  // Everything below changes the economy or players: full administrators only.
  needFull();

  if (part === 'settings' && method === 'GET') {
    return { settings: await loadSettings(db), defaults: DEFAULTS };
  }
  if (part === 'settings' && method === 'PUT') {
    const changes = body.settings || {};
    const stmts = [];
    const done = {};
    for (const [k, v] of Object.entries(changes)) {
      const val = validateSetting(k, v);
      done[k] = val;
      stmts.push(db.prepare('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)').bind(k, JSON.stringify(val)));
    }
    if (body.reset) for (const k of body.reset) { if (k in DEFAULTS) stmts.push(db.prepare('DELETE FROM settings WHERE k = ?').bind(k)); }
    if (!stmts.length) fail(400, 'nothing', 'No settings to change.');
    stmts.push(audit(db, user, 'settings.update', null, { set: done, reset: body.reset }, now));
    await db.batch(stmts);
    clearSettingsCache();
    return { settings: await loadSettings(db) };
  }

  if (part === 'players' && !p[2] && method === 'GET') {
    const q = `%${(url.searchParams.get('q') || '').toLowerCase()}%`;
    const { results } = await db.prepare(`SELECT u.id, u.email, u.name, u.role, u.status, u.guest, u.xp, u.streak, u.created_at, w.coins, l.lives
      FROM users u LEFT JOIN wallets w ON w.user_id = u.id LEFT JOIN lives l ON l.user_id = u.id
      WHERE lower(COALESCE(u.email, '')) LIKE ? OR lower(u.name) LIKE ? ORDER BY u.id DESC LIMIT 100`).bind(q, q).all();
    return { items: results };
  }
  if (part === 'players' && p[2] && method === 'GET') {
    const id = parseInt(p[2], 10);
    const u = await db.prepare('SELECT id, email, name, role, status, guest, xp, streak, created_at FROM users WHERE id = ?').bind(id).first();
    if (!u) fail(404, 'not_found', 'Player not found.');
    const wallet = await db.prepare('SELECT * FROM wallet_tx WHERE user_id = ? ORDER BY id DESC LIMIT 100').bind(id).all();
    const lives = await db.prepare('SELECT * FROM life_tx WHERE user_id = ? ORDER BY id DESC LIMIT 100').bind(id).all();
    const stats = await db.prepare('SELECT * FROM stats WHERE user_id = ?').bind(id).first();
    return { user: u, stats, wallet: wallet.results, lives: lives.results };
  }
  if (part === 'players' && p[2] && method === 'POST') {
    const id = parseInt(p[2], 10);
    const u = await db.prepare('SELECT id, email, role FROM users WHERE id = ?').bind(id).first();
    if (!u) fail(404, 'not_found', 'Player not found.');
    if (u.id === user.id && body.action !== 'reset-code') fail(400, 'self', 'You cannot change your own account here.');
    let out = { id };
    const stmts = [];
    if (body.action === 'suspend' || body.action === 'activate') {
      stmts.push(db.prepare('UPDATE users SET status = ? WHERE id = ?').bind(body.action === 'suspend' ? 'suspended' : 'active', id));
      if (body.action === 'suspend') stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
    } else if (body.action === 'role') {
      if (!['player', 'editor', 'admin'].includes(body.role)) fail(400, 'bad_role', 'Role is player, editor or admin.');
      stmts.push(db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id));
    } else if (body.action === 'reset-code') {
      if (!u.email) fail(400, 'guest', 'Guests have no account to recover.');
      out.recoveryCode = await adminResetCode(db, id);
    } else fail(400, 'bad_action', 'Unknown action.');
    stmts.push(audit(db, user, `player.${body.action}`, String(id), body.role ? { role: body.role } : null, now));
    await db.batch(stmts);
    return out;
  }

  if (part === 'audit' && method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300').all();
    return { items: results };
  }

  if (part === 'analytics' && method === 'GET') {
    const dayStart = Date.parse(`${dayOf(now)}T00:00:00Z`);
    const one = async (sql, ...a) => (await db.prepare(sql).bind(...a).first());
    const [players, guests, activeToday, answersToday, coins, livesToday, openReports] = await Promise.all([
      one('SELECT COUNT(*) AS n FROM users WHERE guest = 0'),
      one('SELECT COUNT(*) AS n FROM users WHERE guest = 1'),
      one('SELECT COUNT(DISTINCT user_id) AS n FROM attempts WHERE at >= ?', dayStart),
      one('SELECT COUNT(*) AS n, COALESCE(SUM(correct), 0) AS c FROM attempts WHERE at >= ?', dayStart),
      one("SELECT COALESCE(SUM(CASE WHEN coins > 0 AND ref != 'starter' THEN coins END), 0) AS earned, COALESCE(-SUM(CASE WHEN coins < 0 THEN coins END), 0) AS spent FROM wallet_tx"),
      one("SELECT COALESCE(-SUM(CASE WHEN delta < 0 THEN delta END), 0) AS lost, COALESCE(SUM(CASE WHEN delta > 0 AND ref != 'starter' THEN delta END), 0) AS gained FROM life_tx WHERE at >= ?", dayStart),
      one("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
    ]);
    const { results: byMode } = await db.prepare('SELECT mode, COUNT(*) AS n, SUM(correct) AS c FROM attempts GROUP BY mode').all();
    const { results: hardest } = await db.prepare('SELECT qid, COUNT(*) AS n, SUM(correct) AS c FROM attempts GROUP BY qid HAVING n >= 3 ORDER BY (1.0 * SUM(correct) / COUNT(*)) ASC LIMIT 10').all();
    return {
      players: players.n, guests: guests.n, activeToday: activeToday.n, answersToday: answersToday.n, correctToday: answersToday.c,
      coinsEarned: coins.earned, coinsSpent: coins.spent, livesLostToday: livesToday.lost, livesRestoredToday: livesToday.gained,
      openReports: openReports.n, byMode, hardest,
    };
  }

  fail(404, 'not_found', 'Unknown admin request.');
}

function previewForReport(qid) {
  if (/^(wai|mc):/.test(qid)) return null;
  return previewQuestion(qid);
}

export const WHO_SEED = WHO.length;
