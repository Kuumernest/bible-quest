#!/usr/bin/env node
// Bible Quest API tests, including cheating attempts.
// Run against a local server started with:
//   npx wrangler pages dev public --d1 DB --port 8788 --binding ALLOW_TEST_CLOCK=1 --binding ADMIN_EMAILS=admin@example.com
// then: node tests/api_test.mjs http://localhost:8788
//
// The test works out correct answers from the same public data the server
// builds questions from; the API itself never reveals an answer in advance.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] || 'http://localhost:8788';
const RUN = Date.now().toString(36);
const P1 = `player1-${RUN}@example.com`;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POOL = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/quest-pool.json'), 'utf8'));
const WHO = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/who-am-i.json'), 'utf8'));
const ADV = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/adventure.json'), 'utf8'));
const ADV_NODES = new Map(ADV.worlds.filter((w) => !w.soon).flatMap((w) => [...w.scenes, w.boss, ...(w.secret ? [w.secret] : [])]).map((n) => [n.id, n]));
const VERSE = new Map(POOL.verses.map((v) => [v.k, v]));
const BOOK = new Map(POOL.books.map(([id, name]) => [id, name]));
const WORD = new Map(POOL.words.map((w) => [`${w.k}:${w.s}`, w]));
const refLabel = (k) => { const [b, c, v] = k.split('.'); return `${BOOK.get(b)} ${c}:${v}`; };
const strip = (w) => w.replace(/^[^A-Za-zæÆ]+|[^A-Za-zæÆ]+$/g, '');

let passed = 0;
let failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra).slice(0, 400)}` : ''}`); }
};

let ipCounter = 1;
class Client {
  constructor() { this.cookie = ''; this.clock = 0; this.ip = `10.0.0.${ipCounter++}`; }
  async req(method, p, body, headers = {}) {
    const h = { 'x-test-clock': String(this.clock), 'cf-connecting-ip': this.ip, ...headers };
    if (method !== 'GET') { h['x-requested-with'] = 'bible-quest'; h['content-type'] = 'application/json'; }
    if (this.cookie) h.cookie = this.cookie;
    const res = await fetch(BASE + '/api/' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/bq_session=([^;]*)/); this.cookie = m && m[1] ? `bq_session=${m[1]}` : ''; }
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b || {}); }
  put(p, b) { return this.req('PUT', p, b || {}); }
}

// Correct answer for a question the player can see.
function solve(q, authored) {
  const [kind] = q.id.split(':');
  if (kind === 'sc') return q.chunks.map((c) => c.id).sort((a, b) => a - b);
  let want;
  if (kind === 'cs') { const [, k, t] = q.id.split(':'); want = strip(VERSE.get(k).t.split(/\s+/)[+t]); }
  else if (kind === 'fr') want = refLabel(q.id.slice(3));
  else if (kind === 'we') { const [, k, s, v] = q.id.split(':'); const w = WORD.get(`${k}:${s}`); want = v === 'a' ? `${w.l} (${w.tr})` : w.g; }
  else if (kind === 'wai') want = WHO.find((c) => `wai:${c.answer.toLowerCase().replace(/[^a-z]+/g, '-')}` === q.id).answer;
  else if (kind === 'mc') want = authored[q.id];
  const i = q.options.indexOf(want);
  if (i < 0) throw new Error(`cannot solve ${q.id}`);
  return i;
}
const wrongOf = (q, authored) => (q.chunks ? q.chunks.map((c) => c.id).sort((a, b) => b - a) : (solve(q, authored) + 1) % q.options.length);


// Correct answer for an adventure puzzle, worked out from its public view and the content file.
function advAnswer(nodeId, step, pub) {
  const n = ADV_NODES.get(nodeId);
  const p = (n.steps || [n.puzzle])[step];
  if (p.type === 'lock') return p.answer;
  if (p.type === 'riddle') return p.answer.toLowerCase();
  if (p.type === 'cipher') return p.message;
  if (p.type === 'order') return p.items.map((it) => pub.items.find((x) => x.text === it.text).id);
  if (p.type === 'match') return Object.fromEntries(p.pairs.map((pr) => [pub.lefts.find((l) => l.text === pr.a).id, pub.rights.find((r) => r.text === pr.b).id]));
  return null;
}
async function advSolveNode(c, id, { wrongFirst = false, treasure = false } = {}) {
  let v = (await c.get(`adventure/node/${id}`)).data;
  const n = ADV_NODES.get(id);
  let last;
  for (let step = v.step; step < v.steps; step++) {
    const p = (n.steps || [n.puzzle])[step];
    if (p.type === 'grid') {
      if (p.secret && treasure) await c.post('adventure/solve', { node: id, step, answer: p.placed[p.secret.word] });
      for (const w of p.words) last = await c.post('adventure/solve', { node: id, step, answer: p.placed[w] });
    } else {
      if (wrongFirst && step === 0) await c.post('adventure/solve', { node: id, step, answer: p.type === 'order' ? [...v.puzzle.items.map((x) => x.id)] : p.type === 'match' ? {} : 'WRONG' });
      last = await c.post('adventure/solve', { node: id, step, answer: advAnswer(id, step, v.puzzle) });
      v.puzzle = last.data.nextPuzzle;
    }
  }
  return last;
}

async function playAll(c, mode, { wrong = () => false, authored = {} } = {}) {
  const s = await c.post('game/start', { mode });
  if (s.status !== 200) return { start: s };
  let q = s.data.question;
  const results = [];
  let last;
  for (;;) {
    const ans = wrong(q.index, q) ? wrongOf(q, authored) : solve(q, authored);
    last = await c.post('game/answer', { session: s.data.session, index: q.index, answer: ans });
    results.push(last.data);
    if (last.status !== 200 || last.data.finished) break;
    q = last.data.next;
  }
  return { start: s, results, last: last.data, session: s.data.session };
}

async function main() {
  console.log(`Testing ${BASE}`);

  // ---------- Basics and request protection ----------
  const anon = new Client();
  ok((await anon.get('health')).data?.ok === true, 'health check');
  ok((await anon.get('me')).status === 401, 'me needs a session');
  let r = await fetch(BASE + '/api/auth/guest', { method: 'POST' });
  ok(r.status === 403, 'POST without the request header is refused');
  r = await fetch(BASE + '/api/auth/guest', { method: 'POST', headers: { 'x-requested-with': 'bible-quest', origin: 'https://evil.example' } });
  ok(r.status === 403, 'POST from another origin is refused');

  // ---------- Guest start ----------
  const p = new Client();
  r = await p.post('auth/guest');
  ok(r.status === 200 && p.cookie, 'guest account created');
  let me = (await p.get('me')).data;
  ok(me.lives.n === 5 && me.lives.max === 5, 'starts with 5 lives', me.lives);
  ok(me.xp === 500 && me.coins === 100, 'starts with 500 XP and 100 coins', { xp: me.xp, coins: me.coins });
  ok(me.missions.length === 3, 'three daily missions');
  ok(me.rank.name === 'Scripture Beginner', 'starting rank');
  ok(me.user.tutorial === false, 'tutorial not yet done');

  // ---------- Tutorial ----------
  let g = await playAll(p, 'tutorial');
  ok(g.last.finished && g.results.every((x) => x.xp === 0), 'tutorial pays no rewards');
  me = (await p.get('me')).data;
  ok(me.user.tutorial === true && me.xp === 500, 'tutorial marked done, XP unchanged');

  // ---------- A perfect non-life game ----------
  g = await playAll(p, 'cs');
  ok(g.results.length === 10 && g.results.every((x) => x.correct), 'Complete the Scripture: 10 correct answers');
  ok(g.results.every((x) => x.xp === 15 && x.coins === 1), 'each correct answer pays 10 XP + 5 no-hint XP and 1 coin', g.results.map((x) => x.xp));
  ok(g.results.every((x) => x.explain?.ref && x.explain?.text), 'every answer comes with the verse and reference');
  const fin = g.last.finished;
  ok(fin.perfect === true && fin.xp === 150 + 80, 'finish pays 30 XP + 50 perfect bonus', fin);
  const missionXp = g.results.flatMap((x) => x.missions || []).reduce((a, m) => a + m.xp, 0);
  const missionCoins = g.results.flatMap((x) => x.missions || []).reduce((a, m) => a + m.coins, 0);
  me = (await p.get('me')).data;
  ok(me.xp === 500 + fin.xp + missionXp, 'XP balance matches the rewards', { xp: me.xp, fin: fin.xp, missionXp });
  ok(me.coins === 100 + fin.coins + missionCoins, 'coin balance matches the rewards', { coins: me.coins, fin: fin.coins, missionCoins });
  ok(me.lives.n === 5, 'no lives used in a non-life mode');

  // ---------- Replays and out-of-order answers ----------
  let s = (await p.post('game/start', { mode: 'cs' })).data;
  const q0 = s.question;
  ok(!('answer' in q0), 'question sent without its answer');
  r = await p.post('game/answer', { session: s.session, index: 1, answer: 0 });
  ok(r.status === 409, 'cannot answer ahead of the current question');
  const a1 = await p.post('game/answer', { session: s.session, index: 0, answer: solve(q0) });
  const xpAfter1 = (await p.get('me')).data.xp;
  const a2 = await p.post('game/answer', { session: s.session, index: 0, answer: solve(q0) });
  ok(a2.data.repeated === true && a2.data.xp === a1.data.xp, 'repeated answer returns the stored result');
  ok((await p.get('me')).data.xp === xpAfter1, 'repeated answer pays nothing more');
  // Five identical answers at once for the next question.
  const q1 = a1.data.next;
  const burst = await Promise.all([0, 1, 2, 3, 4].map(() => p.post('game/answer', { session: s.session, index: 1, answer: solve(q1) })));
  ok(burst.filter((x) => x.status === 200 && !x.data.repeated).length === 1, 'parallel duplicates: exactly one is scored', burst.map((x) => [x.status, x.data?.repeated]));
  ok((await p.get('me')).data.xp === xpAfter1 + 15, 'parallel duplicates paid once');
  r = await p.post('game/answer', { session: 'g-doesnotexist', index: 0, answer: 0 });
  ok(r.status === 404, 'unknown session refused');
  const other = new Client();
  await other.post('auth/guest');
  r = await other.post('game/answer', { session: s.session, index: 2, answer: 0 });
  ok(r.status === 404, 'cannot answer another player’s game');
  r = await p.post('game/answer', { session: s.session, index: 2, answer: 'x' });
  ok(r.status === 200 && r.data.correct === false, 'malformed answer counts as wrong, does not crash');

  // ---------- Lives ----------
  const L = new Client();
  await L.post('auth/guest');
  s = (await L.post('game/start', { mode: 'fr' })).data;
  ok(s.lifeCost === 1, 'Find the Reference uses lives');
  let w = await L.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  ok(w.data.correct === false && w.data.lives === 4, 'wrong answer costs exactly one life', w.data);
  w = await L.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  ok(w.data.repeated && (await L.get('me')).data.lives.n === 4, 'repeating a wrong answer does not cost another life');
  let q = w.data.next || (await L.get('game/current')).data.game.question;
  const c1 = await L.post('game/answer', { session: s.session, index: 1, answer: solve(q) });
  ok(c1.data.correct && c1.data.lives === 4, 'correct answer costs no life');
  q = c1.data.next;
  let last;
  for (let i = 2; ; i++) {
    last = await L.post('game/answer', { session: s.session, index: i, answer: wrongOf(q) });
    if (last.data.finished) break;
    q = last.data.next;
  }
  ok(last.data.lives === 0 && last.data.finished.result === 'out_of_lives', 'game ends when lives reach zero', last.data.finished);
  r = await L.post('game/start', { mode: 'fr' });
  ok(r.status === 409 && r.data.error === 'no_lives', 'cannot start a life mode with zero lives');
  r = await L.post('game/start', { mode: 'we' });
  ok(r.status === 200, 'non-life modes still open with zero lives');
  me = (await L.get('me')).data;
  ok(me.lives.next && me.lives.next > me.serverTime, 'next life time is given');
  L.clock = 29 * 60000;
  ok((await L.get('me')).data.lives.n === 0, 'no life back before 30 minutes');
  L.clock = 30 * 60000 + 1000;
  ok((await L.get('me')).data.lives.n === 1, 'one life back after 30 minutes');
  L.clock = 95 * 60000;
  ok((await L.get('me')).data.lives.n === 3, 'three lives after 90 minutes');
  L.clock = 10 * 3600000;
  ok((await L.get('me')).data.lives.n === 5, 'never above the maximum');

  // ---------- Buying lives ----------
  r = await L.post('lives/buy', { pack: 1, ref: 'buy-full-0001' });
  ok(r.status === 409 && r.data.error === 'lives_full', 'cannot buy past the maximum');
  s = (await L.post('game/start', { mode: 'fr' })).data;
  await L.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  me = (await L.get('me')).data;
  const coins0 = me.coins;
  r = await L.post('lives/buy', { pack: 1, ref: 'buy-one-0001' });
  ok(r.status === 200 && r.data.coins === coins0 - 100 && r.data.livesNow.n === 5, 'bought 1 life for 100 coins', r.data);
  r = await L.post('lives/buy', { pack: 1, ref: 'buy-one-0001' });
  ok((r.status === 200 && r.data.repeated) || r.data?.error === 'lives_full', 'repeated purchase id does not charge again');
  ok((await L.get('me')).data.coins === coins0 - 100, 'coins unchanged by repeat');
  r = await L.post('lives/buy', { pack: 3, ref: 'buy-three-001' });
  ok(r.status === 409, 'cannot buy 3 when that would exceed 5');
  // Spend down to fewer coins than a life costs, then try buying in parallel.
  s = (await L.post('game/start', { mode: 'fr' })).data;
  q = s.question;
  for (let i = 0; i < 3; i++) {
    const x = await L.post('game/answer', { session: s.session, index: i, answer: wrongOf(q) });
    q = x.data.next;
  }
  me = (await L.get('me')).data;
  const tries = await Promise.all([1, 2, 3, 4].map((n) => L.post('lives/buy', { pack: 1, ref: `par-buy-${n}-000` })));
  const bought = tries.filter((x) => x.status === 200).length;
  const me2 = (await L.get('me')).data;
  ok(me2.coins >= 0 && me2.coins === me.coins - bought * 100, 'parallel purchases never overspend', { before: me.coins, after: me2.coins, bought });
  ok(bought === Math.min(Math.floor(me.coins / 100), 5 - me.lives.n), 'parallel purchases buy only what coins and the cap allow', { bought, coins: me.coins, lives: me.lives.n });

  // ---------- Daily refill ----------
  const R = new Client();
  await R.post('auth/guest');
  r = await R.post('lives/refill');
  ok(r.status === 409 && r.data.error === 'lives_full', 'refill refused when lives are full');
  s = (await R.post('game/start', { mode: 'fr' })).data;
  await R.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  r = await R.post('lives/refill');
  ok(r.status === 200 && r.data.livesNow.n === 5, 'daily refill restores to full');
  s = (await R.post('game/start', { mode: 'fr' })).data;
  await R.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  r = await R.post('lives/refill');
  ok(r.status === 409 && r.data.error === 'refill_used', 'only one free refill per day');
  R.clock = 86400000;
  s = (await R.post('game/start', { mode: 'fr' })).data;
  await R.post('game/answer', { session: s.session, index: 0, answer: wrongOf(s.question) });
  r = await R.post('lives/refill');
  ok(r.status === 200, 'refill available again the next day');

  // ---------- Hints ----------
  const H = new Client();
  await H.post('auth/guest');
  s = (await H.post('game/start', { mode: 'fr' })).data;
  r = await H.post('game/hint', { session: s.session, index: 0, type: 'remove2' });
  ok(r.status === 200 && r.data.coins === 80 && r.data.question.removed.length === 2, 'Remove Two costs 20 coins', r.data);
  ok(!r.data.question.removed.includes(solve(s.question)), 'Remove Two never removes the right answer');
  r = await H.post('game/hint', { session: s.session, index: 0, type: 'remove2' });
  ok(r.status === 409 && (await H.get('me')).data.coins === 80, 'Remove Two cannot be bought twice for one question');
  r = await H.post('game/hint', { session: s.session, index: 0, type: 'scripture' });
  ok(r.status === 200 && /Testament/.test(r.data.question.hint) && r.data.coins === 65, 'Scripture Hint gives a clue for 15 coins', r.data.question.hint);
  r = await H.post('game/hint', { session: s.session, index: 0, type: 'time' });
  ok(r.status === 400, 'extra time only in Bible Showdown');
  r = await H.post('game/answer', { session: s.session, index: 0, answer: solve(s.question) });
  ok(r.data.correct && r.data.xp === 10, 'hinted correct answer pays 10 XP, no no-hint bonus', r.data.xp);
  r = await H.post('game/hint', { session: s.session, index: 0, type: 'scripture' });
  ok(r.status === 409, 'no hints on an answered question');
  // Not enough coins.
  for (let i = 1; i < 4; i++) {
    const cur = (await H.get('game/current')).data.game.question;
    await H.post('game/hint', { session: s.session, index: cur.index, type: 'remove2' });
    await H.post('game/answer', { session: s.session, index: cur.index, answer: solve(cur) });
  }
  const coinsNow = (await H.get('me')).data.coins;
  const cur = (await H.get('game/current')).data.game.question;
  r = await H.post('game/hint', { session: s.session, index: cur.index, type: 'remove2' });
  if (coinsNow < 20) ok(r.status === 409 && r.data.error === 'not_enough_coins', 'cannot spend coins you do not have');
  else ok(r.status === 200, 'hint bought with enough coins');
  ok((await H.get('me')).data.coins >= 0, 'coins never negative');

  // ---------- Bible Showdown ----------
  const S = new Client();
  await S.post('auth/guest');
  s = (await S.post('game/start', { mode: 'showdown' })).data;
  ok(s.question.seconds === 15 && s.question.deadline, 'Showdown question has a 15 second timer');
  r = await S.post('game/answer', { session: s.session, index: 0, answer: solve(s.question) });
  ok(r.data.correct && r.data.ai && typeof r.data.ai.correct === 'boolean', 'Showdown shows the opponent’s result', r.data.ai);
  ok(r.data.xp >= 15 && r.data.xp <= 20, 'fast answer earns a speed bonus', r.data.xp);
  S.clock = 20000;
  r = await S.post('game/answer', { session: s.session, index: 1, answer: solve(r.data.next) });
  ok(r.data.timedOut === true && r.data.correct === false && r.data.lives === 4, 'answer after the timer counts as wrong and costs a life', r.data);
  q = r.data.next;
  r = await S.post('game/hint', { session: s.session, index: 2, type: 'time' });
  ok(r.status === 200 && r.data.question.seconds === 25, 'Time Extension adds 10 seconds');
  S.clock = 20000 + 22000;
  r = await S.post('game/answer', { session: s.session, index: 2, answer: solve(q) });
  ok(r.data.correct === true, 'extended time is honoured');
  q = r.data.next;
  for (let i = 3; ; i++) {
    r = await S.post('game/answer', { session: s.session, index: i, answer: solve(q) });
    if (r.data.finished) break;
    q = r.data.next;
  }
  ok(typeof r.data.finished.win === 'boolean' && r.data.finished.aiScore !== undefined, 'Showdown ends with a win or loss', r.data.finished);

  // ---------- Revision ----------
  me = (await L.get('me')).data;
  L.clock = 11 * 3600000;
  me = (await L.get('me')).data;
  ok(me.reviewDue > 0, 'missed questions are due for review', me.reviewDue);
  g = await playAll(L, 'rev');
  ok(g.start.status === 200 && g.results.every((x) => x.correct && x.xp === 10 && x.coins === 5), 'revision pays 10 XP + 5 coins per correct answer', g.results?.map((x) => [x.xp, x.coins]));
  ok(g.start.data.lifeCost === 0, 'revision uses no lives');
  r = await L.post('game/start', { mode: 'rev' });
  ok(r.status === 409 && r.data.error === 'nothing_due', 'reviewed questions move to a later date');
  L.clock = 11 * 3600000 + 86400000 + 60000;
  ok((await L.get('me')).data.reviewDue > 0, 'they come back a day later');

  // ---------- Daily challenge ----------
  const D = new Client();
  await D.post('auth/guest');
  const d1 = (await D.post('game/start', { mode: 'daily' })).data;
  const d2 = (await D.post('game/start', { mode: 'daily' })).data;
  ok(d2.resumed && d1.session === d2.session, 'Daily Challenge resumes instead of restarting');
  const D2 = new Client();
  await D2.post('auth/guest');
  const d3 = (await D2.post('game/start', { mode: 'daily' })).data;
  ok(d3.question.id === d1.question.id, 'everyone gets the same Daily Challenge');
  g = await playAll(D, 'daily');
  ok(g.last.finished?.result === 'completed', 'Daily Challenge completes');
  r = await D.post('game/start', { mode: 'daily' });
  ok(r.status === 409 && r.data.error === 'daily_done', 'Daily Challenge only once per day');
  ok((await D.get('me')).data.dailyDone === true, 'dashboard shows daily done');

  // ---------- Accounts ----------
  const A = new Client();
  await A.post('auth/guest');
  await playAll(A, 'cs');
  const guestXp = (await A.get('me')).data.xp;
  r = await A.post('auth/register', { email: P1, password: 'short', name: 'Player One' });
  ok(r.status === 400, 'short password refused');
  r = await A.post('auth/register', { email: P1, password: 'correct horse', name: 'Player One' });
  ok(r.status === 200 && /^[0-9A-F]{4}(-[0-9A-F]{4}){4}$/.test(r.data.recoveryCode), 'guest registers and gets a recovery code');
  const code = r.data.recoveryCode;
  me = (await A.get('me')).data;
  ok(me.xp === guestXp && me.user.guest === false && me.user.email === P1, 'registration keeps guest progress');
  r = await new Client().post('auth/register', { email: P1, password: 'another one' });
  ok(r.status === 409, 'email can only be registered once');
  await A.post('auth/logout');
  ok((await A.get('me')).status === 401, 'logout ends the session');
  r = await A.post('auth/login', { email: P1, password: 'wrong password' });
  ok(r.status === 401, 'wrong password refused');
  r = await A.post('auth/login', { email: P1.toUpperCase(), password: 'correct horse' });
  ok(r.status === 200 && (await A.get('me')).data.xp === guestXp, 'login restores progress');
  const B = new Client();
  for (let i = 0; i < 5; i++) await B.post('auth/login', { email: P1, password: `bad ${i}` });
  r = await B.post('auth/login', { email: P1, password: 'correct horse' });
  ok(r.status === 429, 'login locked after 5 failures');
  const C = new Client();
  C.clock = 16 * 60000;
  r = await C.post('auth/recover', { email: P1, code: 'AAAA-BBBB-CCCC-DDDD-EEEE', password: 'new password 1' });
  ok(r.status === 401, 'wrong recovery code refused');
  r = await C.post('auth/recover', { email: P1, code: code.toLowerCase(), password: 'new password 1' });
  ok(r.status === 200 && r.data.recoveryCode && r.data.recoveryCode !== code, 'recovery code resets the password and issues a new code');
  ok((await A.get('me')).status === 401, 'recovery signs out old sessions');
  r = await C.post('auth/recover', { email: P1, code, password: 'new password 2' });
  ok(r.status === 401, 'a recovery code works only once');
  ok((await C.get('me')).data.xp === guestXp, 'progress kept after recovery');

  // ---------- Admin ----------
  ok((await C.get('admin/questions')).status === 403, 'players cannot use admin routes');
  const AD = new Client();
  r = await AD.post('auth/register', { email: 'admin@example.com', password: 'admin password', name: 'Admin' });
  if (r.status === 409) r = await AD.post('auth/login', { email: 'admin@example.com', password: 'admin password' });
  me = (await AD.get('me')).data;
  ok(me.user.admin === true, 'ADMIN_EMAILS account is an administrator');
  r = await AD.get('admin/questions?mode=wai');
  ok(r.data.items.length === 30, 'the 30 drafted Who Am I? questions are in the bank', r.data.items?.length);
  const fresh = r.data.items.every((x) => x.status === 'review');
  if (fresh) ok(true, 'drafted questions wait for review before players see them');
  if (fresh) ok((await C.get('modes')).data.modes.find((m) => m.id === 'wai').available === false, 'Who Am I? closed until something is published');
  for (const it of r.data.items.slice(0, 6)) await AD.post(`admin/questions/${encodeURIComponent(it.id)}/status`, { status: 'published' });
  ok((await C.get('modes')).data.modes.find((m) => m.id === 'wai').available === true, 'Who Am I? opens after publishing');
  s = (await C.post('game/start', { mode: 'wai' })).data;
  ok(s.question.clues.length === 1 && s.question.moreClues, 'Who Am I? starts with one clue');
  r = await C.post('game/hint', { session: s.session, index: 0, type: 'clue' });
  ok(r.data.question.clues.length === 2 && r.data.spent === 0, 'next clue is free');
  r = await C.post('game/answer', { session: s.session, index: 0, answer: solve(s.question) });
  ok(r.data.correct && r.data.xp === 15 + 2 * 5, 'earlier answers earn more (2 unused clues x 5 XP)', r.data.xp);
  ok(r.data.explain.clues.every((c) => c.kjv), 'answer shows every clue with its KJV verse');
  // Custom question
  r = await AD.post('admin/questions', { mode: 'mc', data: { prompt: 'Who built the ark?', options: ['Noah', 'Moses', 'Abraham', 'David'], answer: 0, ref: 'Gen.99.1', explanation: 'x' } });
  ok(r.status === 400 && r.data.error === 'bad_ref', 'reference checked against the KJV');
  r = await AD.post('admin/questions', { mode: 'mc', data: { prompt: 'Who was told to make an ark of gopher wood?', options: ['Noah', 'Moses', 'Abraham', 'David'], answer: 0, ref: 'Gen.6.14', explanation: 'God spoke to Noah in Genesis 6.' } });
  ok(r.status === 200 && r.data.status === 'review', 'custom question saved for review');
  const mcId = r.data.id;
  r = await AD.post('admin/questions', { mode: 'wai', data: { answer: 'Rahab', clues: [{ text: 'I hid two spies.', ref: 'Josh.2.4', keyword: 'spies' }, { text: 'x', ref: 'Josh.2.1', keyword: 'harlot' }, { text: 'y', ref: 'Josh.2.18', keyword: 'zebra' }] } });
  ok(r.status === 400 && r.data.error === 'keyword', 'clue keyword checked against the verse', r.data);
  r = await AD.get(`admin/questions/${encodeURIComponent(mcId)}`);
  ok(r.data.preview?.options?.length === 4, 'admin can preview a question');
  r = await AD.post(`admin/questions/${encodeURIComponent(mcId)}/status`, { status: 'nonsense' });
  ok(r.status === 400, 'bad status refused');
  // Generated question switches
  r = await AD.get('admin/generated?kind=fr&q=John%203:16');
  ok(r.data.items.length >= 1, 'admin can search generated questions');
  const gid = r.data.items[0].id;
  r = await AD.post(`admin/generated/${encodeURIComponent(gid)}`, { action: 'disable', note: 'test' });
  ok(r.data.disabled === true, 'admin can switch off a generated question');
  // Reports
  r = await C.post('report', { qid: s.question.id, reason: 'unclear', text: 'testing' });
  ok(r.status === 200, 'player can report a question');
  r = await AD.get('admin/reports');
  ok(r.data.items.some((x) => x.qid === s.question.id), 'admin sees the report');
  // Settings
  r = await AD.put('admin/settings', { settings: { xp_correct: -5 } });
  ok(r.status === 400, 'invalid setting refused');
  r = await AD.put('admin/settings', { settings: { xp_correct: 20 } });
  ok(r.status === 200 && r.data.settings.xp_correct === 20, 'admin changes XP per answer');
  s = (await C.post('game/start', { mode: 'cs' })).data;
  r = await C.post('game/answer', { session: s.session, index: 0, answer: solve(s.question) });
  ok(r.data.xp === 25, 'new XP setting applies (20 + 5)', r.data.xp);
  await AD.put('admin/settings', { reset: ['xp_correct'] });
  r = await AD.post('challenges', { kind: 'tournament', title: 'Test tournament', starts: new Date(Date.now() - 1000).toISOString(), ends: new Date(Date.now() + 86400000).toISOString(), questions: 7 });
  ok(r.status === 200, 'admin creates a tournament');
  ok((await C.get('challenges')).data.tournaments.some((t) => t.id === r.data.id && t.state === 'open'), 'players see the open tournament');
  // Players
  r = await AD.get(`admin/players?q=${RUN}`);
  const pid = r.data.items[0]?.id;
  ok(pid, 'admin finds a player');
  r = await AD.get(`admin/players/${pid}`);
  ok(r.data.wallet.length > 0 && r.data.lives.length > 0, 'admin sees coin and life transactions');
  ok((await C.get('admin/settings')).status === 403, 'players cannot read settings');
  r = await AD.post(`admin/players/${pid}`, { action: 'suspend' });
  ok(r.status === 200 && (await C.get('me')).status === 401, 'suspended player is signed out');
  r = await C.post('auth/login', { email: P1, password: 'new password 1' });
  ok(r.status === 403, 'suspended player cannot log in');
  await AD.post(`admin/players/${pid}`, { action: 'activate' });
  r = await AD.post(`admin/players/${pid}`, { action: 'reset-code' });
  ok(/^[0-9A-F-]{24}$/.test(r.data.recoveryCode), 'admin can issue a new recovery code');
  r = await AD.get('admin/audit');
  ok(r.data.items.length >= 5, 'admin actions are logged');
  r = await AD.get('admin/analytics');
  ok(r.status === 200 && r.data.players >= 2 && r.data.byMode.length > 0, 'analytics available');
  // Editor role
  await AD.post(`admin/players/${pid}`, { action: 'role', role: 'editor' });
  await C.post('auth/login', { email: P1, password: 'new password 1' });
  ok((await C.get('admin/questions')).status === 200, 'editor can manage questions');
  ok((await C.get('admin/settings')).status === 403, 'editor cannot change the economy');


  // ---------- Adventure ----------
  const V = new Client();
  await V.post('auth/guest');
  let o = (await V.get('adventure')).data;
  ok(o.next === 'w1-light' && o.worlds[0].nodes[1].status === 'locked', 'adventure starts at the first scene, the rest locked');
  ok(o.worlds.length === 9 && o.worlds.every((w) => !w.soon), 'all nine worlds are on the map');
  ok(o.worlds[0].nodes.at(-1).secret && o.worlds[0].nodes.at(-1).status === 'hidden' && !('title' in o.worlds[0].nodes.at(-1) && o.worlds[0].nodes.at(-1).title !== 'A hidden place'), 'secret level hidden until its treasure is found');
  ok((await V.get('adventure/node/w1-secret')).status === 403, 'hidden secret level refused');
  r = await V.get('adventure/node/w1-days');
  ok(r.status === 403, 'cannot open a locked scene');
  r = await V.post('adventure/solve', { node: 'w1-days', step: 0, answer: [] });
  ok(r.status === 403, 'cannot solve a locked scene');
  let v = (await V.get('adventure/node/w1-light')).data;
  ok(v.passage.length === 5 && v.passage[0].text.startsWith('In the beginning'), 'scene shows its KJV passage');
  ok(!JSON.stringify(v).toLowerCase().includes('divided the light from the darkness"') && !('message' in v.puzzle), 'cipher answer not sent to the browser');
  r = await V.post('adventure/solve', { node: 'w1-light', step: 0, answer: 'the light was good' });
  ok(r.data.ok === false && r.data.mistakes === 1, 'wrong cipher answer counted as a mistake');
  ok((await V.get('me')).data.lives.n === 5, 'scene mistakes cost no lives');
  r = await V.post('adventure/hint', { node: 'w1-light', step: 0 });
  ok(r.status === 200 && r.data.puzzle.numbers === true && r.data.coins === 90, 'first cipher hint shows word numbers for 10 coins');
  r = await V.post('adventure/solve', { node: 'w1-light', step: 0, answer: 'GOD   divided the light, from the darkness!' });
  ok(r.data.complete && r.data.complete.stars === 2 && r.data.complete.xp === 40, 'solved with 1 mistake and 1 hint: 2 stars, 40 XP', r.data.complete);
  r = await V.post('adventure/solve', { node: 'w1-light', step: 0, answer: 'God divided the light from the darkness' });
  ok(r.status === 409, 'a solved scene cannot be solved again without restarting');
  await V.post('adventure/restart', { node: 'w1-light' });
  const xpBefore = (await V.get('me')).data.xp;
  r = await advSolveNode(V, 'w1-light');
  ok(r.data.complete.stars === 3 && r.data.complete.xp === 0, 'replay earns 3 stars but no second reward');
  ok((await V.get('me')).data.xp === xpBefore, 'replay paid nothing');
  // Order puzzle: ids are relabelled, so sorting them gives nothing away.
  v = (await V.get('adventure/node/w1-days')).data;
  const sortedIds = v.puzzle.items.map((x) => x.id).sort((a, b) => a - b);
  r = await V.post('adventure/solve', { node: 'w1-days', step: 0, answer: sortedIds });
  ok(r.data.ok === false, 'sorting the item ids does not solve the order puzzle');
  r = await V.post('adventure/solve', { node: 'w1-days', step: 0, answer: [sortedIds[0], sortedIds[0], ...sortedIds.slice(2)] });
  ok(r.status === 400, 'order answer with a repeated item refused');
  r = await V.post('adventure/solve', { node: 'w1-days', step: 0, answer: [...advAnswer('w1-days', 0, v.puzzle)].reverse() });
  ok(r.data.ok === false && typeof r.data.right === 'number', 'wrong order reports how many are in place', r.data);
  r = await advSolveNode(V, 'w1-days');
  ok(r.data.complete, 'creation days put in order');
  r = await advSolveNode(V, 'w1-garden');
  ok(r.data.complete, 'rivers matched');
  r = await advSolveNode(V, 'w1-brothers');
  ok(r.data.complete, 'lock opened');
  // Word grid with hidden treasure
  const flood = ADV_NODES.get('w1-flood').puzzle;
  r = await V.post('adventure/solve', { node: 'w1-flood', step: 0, answer: [0, 0, 0, 3] });
  ok(r.data.found === null || flood.words.includes(r.data.found), 'random grid pick finds nothing unless it is a word');
  r = await V.post('adventure/solve', { node: 'w1-flood', step: 0, answer: [...flood.placed[flood.secret.word].slice(2), ...flood.placed[flood.secret.word].slice(0, 2)] });
  ok(r.data.treasure?.name === 'Olive Leaf', 'hidden word found backwards gives the treasure', r.data);
  r = await V.post('adventure/solve', { node: 'w1-flood', step: 0, answer: flood.placed.GOPHER });
  ok(r.data.found === 'GOPHER' && !r.data.ok, 'listed word found, puzzle not finished yet');
  r = await advSolveNode(V, 'w1-flood');
  ok(r.data.complete, 'all grid words found');
  o = (await V.get('adventure')).data;
  ok(o.artifacts.find((a) => a.id === 'olive-leaf').owned && !o.artifacts.find((a) => a.id === 'ark').owned, 'treasure is in the satchel');
  ok(!('name' in o.artifacts.find((a) => a.id === 'ark')), 'artifacts not yet found stay hidden');
  await advSolveNode(V, 'w1-babel');
  // Boss trial costs lives
  v = (await V.get('adventure/node/w1-boss')).data;
  ok(v.boss && v.lives === 5, 'trial shows lives');
  r = await V.post('adventure/solve', { node: 'w1-boss', step: 0, answer: [...advAnswer('w1-boss', 0, v.puzzle)].reverse() });
  ok(r.data.ok === false && r.data.lives === 4, 'wrong answer in a trial costs one life');
  r = await advSolveNode(V, 'w1-boss');
  ok(r.data.complete?.artifact?.name === "Noah's Ark" && r.data.complete.worldDone && r.data.complete.next === 'w2-journey', 'trial complete: artifact and the next world opens', r.data.complete);
  o = (await V.get('adventure')).data;
  ok(o.worlds[1].open && o.next === 'w2-journey', 'world 2 open after the trial');
  ok(o.worlds[0].nodes.at(-1).status === 'open' && o.worlds[0].nodes.at(-1).title === 'He Walked with God', 'secret level revealed by the Olive Leaf');
  r = await advSolveNode(V, 'w1-secret');
  ok(r.data.complete && r.data.complete.xp === 60 && r.data.complete.next === null, 'secret level pays 60 XP and does not block the road');
  // Losing every life in a trial resets it
  const T = new Client();
  await T.post('auth/guest');
  for (const id of ['w1-light', 'w1-days', 'w1-garden', 'w1-brothers', 'w1-flood', 'w1-babel']) await advSolveNode(T, id);
  v = (await T.get('adventure/node/w1-boss')).data;
  let lr;
  for (let k = 0; k < 5; k++) lr = await T.post('adventure/solve', { node: 'w1-boss', step: 0, answer: [...advAnswer('w1-boss', 0, v.puzzle)].reverse() });
  ok(lr.data.failed === true && (await T.get('me')).data.lives.n === 0, 'trial ends when lives run out');
  r = await T.post('adventure/solve', { node: 'w1-boss', step: 0, answer: [] });
  ok(r.status === 409 && r.data.error === 'no_lives', 'cannot attempt a trial with no lives');
  // Every scene in worlds 1 to 3 can be solved from its passage
  const W = new Client();
  await W.post('auth/guest');
  let allOk = true;
  for (const id of ADV_NODES.keys()) { const x = await advSolveNode(W, id, { treasure: true }); if (!x?.data?.complete) { allOk = false; console.log('   could not solve', id, x?.data); break; } }
  ok(allOk, 'every scene, trial and secret level in all nine worlds can be completed');
  o = (await W.get('adventure')).data;
  ok(o.next === null && o.stars === o.maxStars, 'full run: all places done with 3 stars');
  const prof = (await W.get('profile')).data;
  ok(prof.badges.find((b) => b.id === 'pathfinder').tiers[2].earned, 'Pathfinder badge for completing all 72 places');
  ok(prof.badges.find((b) => b.id === 'treasure-hunter').tiers[2].earned && prof.badges.find((b) => b.id === 'secret-seeker').tiers[2].earned, 'all 26 artifacts and all 9 secret levels found');
  ok(o.artifacts.every((a) => a.owned), 'satchel full');


  // ---------- Playing together ----------
  const Q1 = new Client(); const Q2 = new Client(); const Q3 = new Client();
  for (const x of [Q1, Q2, Q3]) await x.post('auth/guest');
  r = await Q1.post('challenges', { kind: 'duel' });
  ok(r.status === 200 && /^[A-Z0-9]{6}$/.test(r.data.id) && r.data.questions === 7, 'duel created with a 6-letter code');
  const duel = r.data.id;
  let g1 = (await Q1.post(`challenges/${duel}/play`)).data;
  ok(g1.question?.seconds === 20 && g1.lifeCost === 0, 'challenge questions are timed, 20 seconds, no lives');
  const g2 = (await Q2.post(`challenges/${duel}/play`)).data;
  ok(g1.question.id === g2.question.id, 'both players get the same questions');
  r = await Q3.post(`challenges/${duel}/play`);
  ok(r.status === 409 && r.data.error === 'full', 'a duel takes only two players');
  for (const [c, g] of [[Q1, g1], [Q2, g2]]) {
    let q = g.question; let last;
    for (;;) { last = await c.post('game/answer', { session: g.session, index: q.index, answer: c === Q1 ? solve(q) : wrongOf(q) }); if (last.data.finished) break; q = last.data.next; }
    ok(last.data.finished.challenge === duel, 'challenge game finishes and links back to the challenge');
  }
  r = await Q1.post(`challenges/${duel}/play`);
  ok(r.status === 409 && r.data.error === 'played', 'one try per player');
  r = await Q1.get(`challenges/${duel}`);
  ok(r.data.entries.length === 2 && r.data.entries[0].you && r.data.outcome?.includes('wins'), 'duel result: the player with right answers wins', r.data);
  r = await Q2.post('challenges', { kind: 'group' });
  const grp = r.data.id;
  const players = await Promise.all([Q1, Q2, Q3].map((c) => c.post(`challenges/${grp}/play`)));
  ok(players.every((x) => x.status === 200), 'group battle takes many players');
  r = await Q1.post('challenges', { kind: 'custom', books: ['John'], kinds: ['fr'], questions: 5, title: 'Gospel of John' });
  ok(r.status === 200 && r.data.title === 'Gospel of John', 'player-made challenge from chosen books');
  g1 = (await Q1.post(`challenges/${r.data.id}/play`)).data;
  ok(g1.question.id.startsWith('fr:John.'), 'custom challenge only asks about the chosen book');
  r = await Q1.post('challenges', { kind: 'tournament', starts: new Date().toISOString(), ends: new Date(Date.now() + 86400000).toISOString() });
  ok(r.status === 403, 'players cannot create tournaments');
  r = await Q1.get('challenges/ZZZZZZ');
  ok(r.status === 404, 'unknown code refused');
  // Leagues
  r = await Q1.post('leagues', { name: 'Grace Chapel' });
  ok(r.status === 400 && r.data.error === 'guest', 'guests cannot start leagues');
  const LG = new Client();
  await LG.post('auth/register', { email: `league-${RUN}@example.com`, password: 'league pass 1', name: 'League Owner' });
  r = await LG.post('leagues', { name: 'Grace Chapel' });
  ok(r.status === 200 && r.data.id, 'registered player starts a league');
  const lid = r.data.id;
  ok((await Q1.get(`leagues/${lid}`)).status === 403, 'league table only for members');
  r = await Q1.post(`leagues/${lid}/join`);
  ok(r.status === 200, 'join a league by code');
  r = await Q1.get(`leagues/${lid}`);
  ok(r.data.table.length === 2 && r.data.table[0].week >= r.data.table[1].week, 'league table ranks members by XP this week', r.data.table);
  r = await LG.post(`leagues/${lid}/leave`);
  ok(r.status === 400, 'the league owner cannot leave');
  r = await Q1.post('challenges', { kind: 'custom', questions: 5, league: lid });
  ok(r.status === 200 && (await Q1.get(`leagues/${lid}`)).data.challenges.length === 1, 'challenge posted to a league');
  r = await new Client().get('leaderboard?period=week');
  ok(r.status === 200 && Array.isArray(r.data.items) && r.data.items.every((x) => !('email' in x)), 'weekly leaderboard without emails');

  // ---------- Learning ----------
  r = await p.get('learning');
  ok(r.status === 200 && r.data.books.length === 66 && r.data.books.some((b) => b.answered > 0), 'learning page: 66 books with progress');
  ok(r.data.retention.boxes.length === 6 && r.data.byMode.length > 0, 'memory boxes and accuracy by game');
  r = await p.get('characters');
  ok(r.status === 200 && r.data.items.length >= 1 && r.data.items.every((c) => c.facts.every((f) => f.kjv)), 'character encyclopedia lists published characters with their verses');

  // ---------- Profile and leaderboard ----------
  s = (await p.post('game/start', { mode: 'we' })).data;
  await p.post('game/answer', { session: s.session, index: 0, answer: 0 });
  await p.post('game/start', { mode: 'cs' }); // leaves the first game unfinished
  r = await p.get('profile');
  ok(r.status === 200, 'profile loads after an unfinished game', r.data);
  ok(r.data.badges.find((b) => b.id === 'first-answer').tiers[0].earned, 'first badge earned');
  ok(r.data.games.length > 0 && r.data.stats.answered > 0, 'profile shows games and stats');
  r = await p.get('leaderboard');
  ok(Array.isArray(r.data.items) && r.data.items.every((x) => !('email' in x)), 'leaderboard hides emails');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
