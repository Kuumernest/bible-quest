// On-device Bible Quest server for the offline apps (Android and Windows).
//
// The same code that runs on Cloudflare (server/app.js) runs here, inside the
// app, against an SQLite database (sql.js) that is saved in IndexedDB on the
// device. public/js/quest/api.js sends requests here instead of the network
// when the page is marked <html data-offline="1">.
//
// Built by scripts/build-app.mjs into www/js/offline/engine.js.

import initSqlJs from 'sql.js';
import { handle } from '../../server/app.js';
import { resetMigrationFlag } from '../../server/db.js';

const IDB_NAME = 'bible-quest-offline';
const IDB_STORE = 'db';
const IDB_KEY = 'main';
const SESSION_KEY = 'bq-offline-session';

// ---------- IndexedDB persistence ----------

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function loadBytes() {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const r = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(IDB_KEY);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}
async function saveBytes(bytes) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- D1-compatible wrapper over sql.js ----------

const isRead = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE)\b/i.test(sql);
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

class Statement {
  constructor(d1, sql, params = []) { this.d1 = d1; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.d1, this.sql, params.map(norm)); }
  _exec() {
    const db = this.d1.sql;
    const st = db.prepare(this.sql);
    try {
      if (this.params.length) st.bind(this.params);
      const rows = [];
      while (st.step()) rows.push(st.getAsObject());
      const changes = isRead(this.sql) ? 0 : db.getRowsModified();
      if (!isRead(this.sql)) this.d1.dirty = true;
      let last = 0;
      if (/^\s*INSERT/i.test(this.sql)) last = db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0][0] || 0;
      return { results: rows, success: true, meta: { changes, last_row_id: last, rows_read: rows.length, rows_written: changes } };
    } finally {
      st.free();
    }
  }
  async first(col) {
    const row = this._exec().results[0];
    if (!row) return null;
    return col ? (row[col] ?? null) : row;
  }
  async all() { return this._exec(); }
  async run() { return this._exec(); }
  async raw() { return this._exec().results.map((r) => Object.values(r)); }
}

class D1 {
  constructor(sql) { this.sql = sql; this.dirty = false; }
  prepare(q) { return new Statement(this, q); }
  // D1 runs a batch as one transaction: all statements succeed or none do.
  async batch(stmts) {
    this.sql.exec('BEGIN');
    try {
      const out = stmts.map((s) => s._exec());
      this.sql.exec('COMMIT');
      return out;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }
  async exec(q) { this.sql.exec(q); this.dirty = true; return { count: 1, duration: 0 }; }
}

// ---------- Start-up ----------

let ready = null;
let env = null;
let saveTimer = null;

async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!env || !env.DB.dirty) return;
  env.DB.dirty = false;
  try { await saveBytes(env.DB.sql.export()); } catch (e) { env.DB.dirty = true; console.error('Could not save game progress', e); }
}
function scheduleSave() {
  if (!saveTimer) saveTimer = setTimeout(save, 250);
}

async function init() {
  const base = new URL('js/offline/', document.baseURI).href;
  const SQL = await initSqlJs({ locateFile: (f) => base + f });
  const bytes = await loadBytes().catch(() => null);
  const db = new D1(bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database());
  env = {
    DB: db,
    ADMIN_EMAILS: '',
    // The device does the hashing, not a shared server: use the stronger setting.
    PBKDF2_ITERATIONS: '100000',
  };
  // Create the tables, then publish the drafted Who Am I? questions: there is
  // no administrator to publish them in the offline app. Their references are
  // checked against the KJV by scripts/build-quest.mjs.
  await handle({ url: new URL('api/health', document.baseURI).href, method: 'GET', headers: new Headers(), text: async () => '' }, env);
  db.sql.exec("UPDATE questions SET status = 'published' WHERE status = 'review' AND author LIKE 'seed%'");
  db.dirty = true;
  await save();
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
}

// ---------- The fetch replacement used by api.js ----------

export async function localFetch(path, { method = 'GET', headers = {}, body } = {}) {
  if (!ready) ready = init();
  await ready;
  const h = new Headers(headers);
  const session = localStorage.getItem(SESSION_KEY);
  if (session) h.set('cookie', `bq_session=${session}`);
  h.set('cf-connecting-ip', 'device');
  // A plain object, not a Request: browsers strip a Cookie header from Requests.
  const req = {
    url: new URL(`api/${path}`, document.baseURI).href,
    method,
    headers: h,
    text: async () => (typeof body === 'string' ? body : ''),
  };
  const res = await handle(req, env);
  const cookie = res.localSetCookie;
  if (cookie) {
    const m = /bq_session=([a-f0-9]*);.*?Max-Age=(\d+)/i.exec(cookie);
    if (m && m[1] && m[2] !== '0') localStorage.setItem(SESSION_KEY, m[1]);
    else localStorage.removeItem(SESSION_KEY);
  }
  if (env.DB.dirty) scheduleSave();
  return res;
}

// Whole-game backup and restore (Profile page in the offline apps).
export async function exportGame() {
  if (!ready) ready = init();
  await ready;
  return env.DB.sql.export();
}
export async function importGame(bytes) {
  if (!ready) ready = init();
  await ready;
  const SQL = await initSqlJs({ locateFile: (f) => new URL('js/offline/', document.baseURI).href + f });
  const test = new SQL.Database(new Uint8Array(bytes));
  test.exec("SELECT v FROM meta WHERE k = 'schema'"); // throws if this is not a game file
  env.DB.sql.close();
  env.DB.sql = test;
  env.DB.dirty = true;
  resetMigrationFlag(); // an older backup gets any newer tables on the next request
  await save();
}
