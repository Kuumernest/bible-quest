#!/usr/bin/env node
// Checks a deployed Bible Quest site. Uses a few guest accounts only: it does not
// register, use admin routes or change settings. Safe to run against the live site.
//   node tests/live_test.mjs https://your-site.pages.dev

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] || '').replace(/\/+$/, '');
if (!BASE) { console.error('Give the site address.'); process.exit(1); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADV = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/adventure.json'), 'utf8'));
const NODES = new Map(ADV.worlds.filter((w) => !w.soon).flatMap((w) => [...w.scenes, w.boss]).map((n) => [n.id, n]));

let passed = 0; let failed = 0;
const ok = (c, name, extra) => { if (c) { passed++; console.log(`  ok  ${name}`); } else { failed++; console.log(`  FAIL ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra).slice(0, 300)}` : ''}`); } };

class Client {
  constructor() { this.cookie = ''; }
  async req(method, p, body, extra = {}) {
    const { bare, ...rest } = extra;
    const h = { ...rest };
    if (method !== 'GET' && !bare && !('x-requested-with' in rest)) { h['x-requested-with'] = 'bible-quest'; h['content-type'] = 'application/json'; }
    if (this.cookie) h.cookie = this.cookie;
    const t = Date.now();
    const res = await fetch(`${BASE}/api/${p}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const ms = Date.now() - t;
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/bq_session=([^;]*)/); this.cookie = m && m[1] ? `bq_session=${m[1]}` : ''; this.lastCookie = sc; }
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data, ms };
  }
  get(p) { return this.req('GET', p); }
  post(p, b, e) { return this.req('POST', p, b || {}, e); }
}

function answer(id, step, pub) {
  const n = NODES.get(id); const p = (n.steps || [n.puzzle])[step];
  if (p.type === 'lock') return p.answer;
  if (p.type === 'riddle') return p.answer;
  if (p.type === 'cipher') return p.message;
  if (p.type === 'order') return p.items.map((it) => pub.items.find((x) => x.text === it.text).id);
  if (p.type === 'match') return Object.fromEntries(p.pairs.map((pr) => [pub.lefts.find((l) => l.text === pr.a).id, pub.rights.find((r) => r.text === pr.b).id]));
  return null;
}
async function solveNode(c, id) {
  const v = (await c.get(`adventure/node/${id}`)).data;
  const n = NODES.get(id); let last; let pub = v.puzzle;
  for (let step = v.step; step < v.steps; step++) {
    const p = (n.steps || [n.puzzle])[step];
    if (p.type === 'grid') { for (const w of p.words) last = await c.post('adventure/solve', { node: id, step, answer: p.placed[w] }); }
    else { last = await c.post('adventure/solve', { node: id, step, answer: answer(id, step, pub) }); pub = last.data?.nextPuzzle; }
  }
  return last;
}

async function main() {
  console.log(`Live checks for ${BASE}`);
  const home = await fetch(`${BASE}/`);
  ok(home.status === 200 && (await home.text()).includes('Bible Quest'), 'site loads');
  ok((await fetch(`${BASE}/data/text/KJV/Gen.json`)).status === 200, 'Bible data is served');
  const h = await new Client().get('health');
  ok(h.status === 200 && h.data?.ok, 'game server answers with a database', h.data);
  if (h.status !== 200) { console.log(`\n${passed} passed, ${failed} failed`); process.exit(1); }

  const anon = new Client();
  ok((await anon.get('me')).status === 401, 'no session, no data');
  ok((await anon.post('auth/guest', {}, { bare: true })).status === 403, 'POST without the request header refused');
  ok((await anon.post('auth/guest', {}, { 'x-requested-with': 'bible-quest', origin: 'https://evil.example' })).status === 403, 'POST from another site refused');

  const p = new Client();
  const g = await p.post('auth/guest');
  ok(g.status === 200 && p.cookie, 'guest account created');
  ok(/HttpOnly/i.test(p.lastCookie) && /Secure/i.test(p.lastCookie) && /SameSite=Lax/i.test(p.lastCookie), 'session cookie is HttpOnly, Secure, SameSite=Lax');
  let me = (await p.get('me')).data;
  ok(me.lives.n === 5 && me.xp === 500 && me.coins === 100, 'starts with 5 lives, 500 XP, 100 coins', { lives: me.lives?.n, xp: me.xp, coins: me.coins });
  ok(me.missions.length === 3, 'three daily missions');

  // Quiz: one non-life game answered, one wrong answer in a life game
  let s = (await p.post('game/start', { mode: 'cs' })).data;
  ok(s.question && !('answer' in s.question), 'quiz question sent without its answer');
  let r = await p.post('game/answer', { session: s.session, index: 0, answer: 0 });
  ok(r.status === 200 && r.data.explain?.ref, 'answer checked and explained with its verse');
  const r2 = await p.post('game/answer', { session: s.session, index: 0, answer: 0 });
  ok(r2.data.repeated === true, 'repeated answer not scored twice');
  s = (await p.post('game/start', { mode: 'fr' })).data;
  const wrongIdx = (await p.post('game/answer', { session: s.session, index: 0, answer: 99 })).data;
  ok(wrongIdx.correct === false && wrongIdx.lives === 4, 'wrong answer in a life mode costs one life', wrongIdx.lives);
  r = await p.post('lives/buy', { pack: 3, ref: `live-${Date.now()}` });
  ok(r.status === 409, 'cannot buy past the maximum of 5 lives');

  // Adventure
  const o = (await p.get('adventure')).data;
  ok(o.next === 'w1-light' && o.worlds.length === 9, 'adventure map: first scene open, nine worlds');
  ok((await p.get('adventure/node/w1-garden')).status === 403, 'locked scene refused');
  const v = (await p.get('adventure/node/w1-light')).data;
  ok(v.passage?.length === 5 && !('message' in v.puzzle), 'scene has its passage, cipher answer not sent');
  r = await solveNode(p, 'w1-light');
  ok(r.data.complete?.stars === 3 && r.data.complete.xp === 40, 'cipher scene solved: 3 stars, 40 XP', r.data.complete);
  await solveNode(p, 'w1-days');
  await solveNode(p, 'w1-garden');
  await solveNode(p, 'w1-brothers');
  const flood = NODES.get('w1-flood').puzzle;
  r = await p.post('adventure/solve', { node: 'w1-flood', step: 0, answer: flood.placed[flood.secret.word] });
  ok(r.data.treasure?.name === 'Olive Leaf', 'hidden treasure found in the word grid');
  r = await solveNode(p, 'w1-flood');
  ok(r.data.complete, 'word grid completed');
  const timing = [];
  for (let i = 0; i < 5; i++) timing.push((await p.get('me')).ms);
  timing.sort((a, b) => a - b);
  console.log(`  info: player summary takes about ${timing[2]} ms from here`);
  ok(timing[2] < 3000, 'responses come back in reasonable time', timing);

  // Parallel answers on a fresh game
  s = (await p.post('game/start', { mode: 'we' })).data;
  const burst = await Promise.all([0, 1, 2, 3].map(() => p.post('game/answer', { session: s.session, index: 0, answer: 0 })));
  ok(burst.filter((x) => x.status === 200 && !x.data.repeated).length === 1, 'parallel duplicate answers scored once', burst.map((x) => [x.status, x.data?.repeated]));

  me = (await p.get('me')).data;
  const prof = await p.get('profile');
  ok(prof.status === 200 && prof.data.badges.length >= 10, 'profile loads with badges');
  ok(me.coins >= 0, 'coins never negative');
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
