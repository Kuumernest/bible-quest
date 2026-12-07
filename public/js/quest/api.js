// Talks to the Bible Quest server under /api/.

let clockOffset = 0; // server time minus browser time

// True in the Android and Windows apps, which play without a server.
export const OFFLINE = document.documentElement.dataset.offline === '1';

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function api(method, path, body) {
  const headers = {};
  if (method !== 'GET') { headers['x-requested-with'] = 'bible-quest'; headers['content-type'] = 'application/json'; }
  let res;
  const init = { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' };
  if (OFFLINE) {
    // The offline apps run the game on the device (see app/engine/local-api.js).
    try {
      const engine = await import('../offline/engine.js');
      res = await engine.localFetch(path, init);
    } catch (e) {
      console.error(e);
      throw new ApiError(0, 'offline', 'The game could not start on this device.');
    }
  } else {
    try {
      res = await fetch(`api/${path}`, init);
    } catch {
      throw new ApiError(0, 'offline', 'Could not reach the game server. Check your connection.');
    }
  }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!data) throw new ApiError(res.status, 'offline', 'The game server is not available here. Bible reading still works.');
  if (!res.ok) throw new ApiError(res.status, data.error, data.message || 'Something went wrong.', data);
  if (data.serverTime) clockOffset = data.serverTime - Date.now();
  return data;
}

export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b || {});
export const put = (p, b) => api('PUT', p, b || {});

export const serverNow = () => Date.now() + clockOffset;
export function setServerTime(t) { if (t) clockOffset = t - Date.now(); }

// The latest player summary, shared by every screen.
let meCache = null;
const listeners = new Set();
export async function loadMe() {
  try {
    meCache = await get('me');
  } catch (e) {
    if (e.status === 401) meCache = null;
    else throw e;
  }
  listeners.forEach((f) => f(meCache));
  return meCache;
}
export const me = () => meCache;
export function patchMe(fn) {
  if (!meCache) return;
  fn(meCache);
  listeners.forEach((f) => f(meCache));
}
export const onMe = (f) => { listeners.add(f); return () => listeners.delete(f); };

export function purchaseId() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
