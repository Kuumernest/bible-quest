#!/usr/bin/env node
// Builds the Bible Quest question pool from the already-built Bible data.
//   node scripts/build-quest.mjs        (run after build-data)
//
// Output: server/data/quest-pool.json (bundled into the game server, not public)
//         server/data/who-am-i.json     (drafted questions, checked against the KJV)
//
// Verses are ranked by how often other verses point to them in the OpenBible
// cross references (sum of reader votes). The most-referenced verses are the
// best known, so they make the beginner tier.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const OUT = path.join(ROOT, 'server', 'data');
const read = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));

const POOL_SIZE = 2400;
const TIERS = [300, 1000]; // rank < 300 -> tier 1, < 1000 -> tier 2, else tier 3

const manifest = read('manifest.json');
const keys = [];
const bookOf = [];
for (const b of manifest.books) {
  b.verses.forEach((n, ci) => {
    for (let v = 1; v <= n; v++) { keys.push(`${b.id}.${ci + 1}.${v}`); bookOf.push(b.id); }
  });
}
const indexOf = new Map(keys.map((k, i) => [k, i]));

const books = {};
for (const b of manifest.books) books[b.id] = read(`text/KJV/${b.id}.json`);
const verse = (key) => {
  const [b, c, v] = key.split('.');
  return books[b]?.[+c - 1]?.[+v - 1];
};
const tokText = (t) => (typeof t === 'string' ? t : t[0]);
const tokFlags = (t) => (typeof t === 'string' ? 0 : t[2]);
const tokLink = (t) => (typeof t === 'string' ? -1 : t[1]);
const plain = (v) => v.w.filter((t) => !(tokFlags(t) & 4)).map(tokText).join(' ');
const withTitles = (v) => v.w.map(tokText).join(' ');

// ---------- Popularity ----------
const score = new Float64Array(keys.length);
for (const f of fs.readdirSync(path.join(DATA, 'xref'))) {
  for (const list of Object.values(read(`xref/${f}`))) {
    for (const r of list) score[r[0]] += r[r.length - 1];
  }
}
const ranked = [...keys.keys()].sort((a, b) => score[b] - score[a]);

// ---------- Lexicon lookups ----------
const lexCache = new Map();
const chunkName = (id) => `${id[0]}-${String(Math.floor(parseInt(id.slice(1), 10) / manifest.lexChunk)).padStart(3, '0')}`;
function lexEntry(dStrong) {
  const base = `${dStrong[0]}${parseInt(dStrong.slice(1), 10)}`;
  const f = chunkName(base);
  if (!lexCache.has(f)) lexCache.set(f, read(`lexicon/${f}.json`));
  const e = lexCache.get(f).entries[dStrong];
  return e ? { lemma: e[0], translit: e[1], pos: e[2], gloss: e[3] } : null;
}

// Words worth asking about: nouns, verbs, adjectives, adverbs. Not names,
// articles, particles, prepositions, conjunctions or pronouns.
const GOOD_POS = /^[HAG]:(N-[MFN]|N$|N-M\/F|V|A|Adv|ADV)/;
const SKIP_GLOSS = /^\[|^(the|and|but|or|not|to|of|in|for|with)$/i;

// ---------- Pool ----------
const verses = [];
const words = [];
let rank = 0;
for (const i of ranked) {
  if (verses.length >= POOL_SIZE) break;
  const key = keys[i];
  const v = verse(key);
  if (!v) continue;
  const text = plain(v);
  const wc = text.split(/\s+/).length;
  if (wc < 5 || wc > 60) continue;
  const tier = rank < TIERS[0] ? 1 : rank < TIERS[1] ? 2 : 3;
  rank++;
  verses.push({ k: key, t: text, tier });

  // Up to three verified word links per verse.
  let added = 0;
  for (let li = 0; li < v.l.length && added < 2; li++) {
    const link = v.l[li];
    if (link.s.length !== 1 || link.q !== 'u') continue;
    const tok = v.o[link.x[0]];
    if (!tok) continue;
    const entry = lexEntry(tok[2]);
    if (!entry || !GOOD_POS.test(entry.pos) || SKIP_GLOSS.test(entry.gloss)) continue;
    const eng = v.w.filter((t) => tokLink(t) === li && !(tokFlags(t) & 1)).map(tokText).join(' ')
      .replace(/[^A-Za-zæÆ' -]/g, '').trim();
    if (eng.length < 3 || eng.split(" ").length > 2 || /^(the|and|that|which|unto|shall)$/i.test(eng)) continue;
    words.push({
      k: key, e: eng, s: link.s[0], lang: tok[5],
      l: entry.lemma, tr: entry.translit, g: entry.gloss, f: tok[0].replace(/\//g, '').replace(/[.,;:·׃]+$/u, ''), tier,
    });
    added++;
  }
}

fs.mkdirSync(OUT, { recursive: true });
const pool = {
  about: 'Generated from the KJV (CrossWire), STEPBible and OpenBible cross references by scripts/build-quest.mjs. Do not edit by hand.',
  books: manifest.books.map((b) => [b.id, b.name, b.testament]),
  verses,
  words,
};
fs.writeFileSync(path.join(OUT, 'quest-pool.json'), JSON.stringify(pool));

// ---------- Who Am I? drafts: check every clue against the KJV ----------
const who = JSON.parse(fs.readFileSync(path.join(ROOT, 'data-src', 'who-am-i.json'), 'utf8'));
const problems = [];
const norm = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, '-');
for (const c of who.characters) {
  if (c.clues.length < 3) problems.push(`${c.answer}: fewer than 3 clues`);
  for (const cl of c.clues) {
    const v = verse(cl.ref);
    if (!v) { problems.push(`${c.answer}: ${cl.ref} does not exist`); continue; }
    if (!norm(withTitles(v)).includes(norm(cl.keyword))) problems.push(`${c.answer}: "${cl.keyword}" not in ${cl.ref}: ${withTitles(v)}`);
    cl.kjv = withTitles(v);
  }
}
if (problems.length) {
  console.error(`Who Am I? check failed:\n${problems.join('\n')}`);
  process.exit(1);
}
fs.writeFileSync(path.join(OUT, 'who-am-i.json'), JSON.stringify(who.characters));

const size = fs.statSync(path.join(OUT, 'quest-pool.json')).size;
console.log(`Quest pool: ${verses.length} verses (tiers: ${[1, 2, 3].map((t) => verses.filter((v) => v.tier === t).length).join('/')}), `
  + `${words.length} word questions (${words.filter((w) => w.lang !== 'G').length} Hebrew/Aramaic, ${words.filter((w) => w.lang === 'G').length} Greek), ${(size / 1024).toFixed(0)} KB. `
  + `Who Am I?: ${who.characters.length} characters, all ${who.characters.reduce((a, c) => a + c.clues.length, 0)} clue references checked.`);

// ---------- Adventure: check every puzzle against the KJV, build grids and ciphers ----------
{
  const adv = JSON.parse(fs.readFileSync(path.join(ROOT, 'data-src', 'adventure.json'), 'utf8'));
  const errs = [];
  const has = (ref, kw, where) => {
    const v = verse(ref);
    if (!v) { errs.push(`${where}: ${ref} does not exist`); return; }
    if (kw && !norm(plain(v)).includes(norm(kw))) errs.push(`${where}: "${kw}" not in ${ref}: ${plain(v)}`);
  };
  const expand = (spec) => {
    const m = /^(\w+)\.(\d+)\.(\d+)(?:-(\d+))?$/.exec(spec);
    if (!m) { errs.push(`bad reading ${spec}`); return []; }
    const out = [];
    for (let n = +m[3]; n <= +(m[4] || m[3]); n++) out.push(`${m[1]}.${m[2]}.${n}`);
    return out;
  };
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const bare = (w) => w.replace(/[^A-Za-zæÆ']/g, '').toLowerCase();

  function cipher(message, keys, where) {
    const chapters = new Set(keys.map((k) => k.split('.').slice(0, 2).join('.')));
    if (chapters.size !== 1) errs.push(`${where}: cipher reading must be one chapter`);
    const words = keys.map((k) => ({ v: +k.split('.')[2], w: plain(verse(k)).split(/\s+/).map(bare) }));
    return message.split(/\s+/).map((mw) => {
      const want = bare(mw);
      const spots = [];
      for (const x of words) x.w.forEach((w, i) => { if (w === want) spots.push([x.v, i + 1]); });
      if (!spots.length) { errs.push(`${where}: "${mw}" is not in the reading`); return [0, 0]; }
      return spots[Math.floor(rnd() * spots.length)];
    });
  }

  function grid(words, secret, passage, where) {
    const size = 10;
    const all = [...words, ...(secret ? [secret.word] : [])];
    for (const w of all) if (!passage.toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).some((x) => x.startsWith(w) || x === w)) errs.push(`${where}: ${w} is not in the reading`);
    for (let attempt = 0; attempt < 500; attempt++) {
      const g = Array.from({ length: size }, () => Array(size).fill(''));
      const placed = {};
      let ok = true;
      for (const w of [...all].sort((a, b) => b.length - a.length)) {
        let done = false;
        for (let t = 0; t < 300 && !done; t++) {
          const [dr, dc] = [[0, 1], [1, 0], [1, 1]][Math.floor(rnd() * 3)];
          const r = Math.floor(rnd() * (size - dr * (w.length - 1)));
          const c = Math.floor(rnd() * (size - dc * (w.length - 1)));
          if ([...w].every((ch, i) => !g[r + dr * i][c + dc * i] || g[r + dr * i][c + dc * i] === ch)) {
            [...w].forEach((ch, i) => { g[r + dr * i][c + dc * i] = ch; });
            placed[w] = [r, c, r + dr * (w.length - 1), c + dc * (w.length - 1)];
            done = true;
          }
        }
        if (!done) { ok = false; break; }
      }
      if (!ok) continue;
      const AZ = 'ABCDEFGHIKLMNOPRSTUWY';
      for (const row of g) for (let i = 0; i < size; i++) if (!row[i]) row[i] = AZ[Math.floor(rnd() * AZ.length)];
      return { rows: g.map((r) => r.join('')), placed };
    }
    errs.push(`${where}: could not fit the words in a grid`);
    return null;
  }

  function checkPuzzle(p, keys, where) {
    if (p.type === 'lock') has(p.ref, p.answer, where);
    else if (p.type === 'riddle') has(p.ref, p.keyword, where);
    else if (p.type === 'order' || p.type === 'match') {
      for (const it of p.items || p.pairs) has(it.ref, it.keyword, `${where} (${it.text || it.a})`);
      if (p.type === 'match' && new Set(p.pairs.map((x) => x.b)).size !== p.pairs.length) errs.push(`${where}: duplicate answers`);
    } else if (p.type === 'cipher') p.codes = cipher(p.message, keys, where);
    else if (p.type === 'grid') {
      const passage = keys.map((k) => plain(verse(k))).join(' ');
      const gr = grid(p.words, p.secret, passage, where);
      if (gr) { p.rows = gr.rows; p.placed = gr.placed; }
      if (p.secret && !adv.artifacts[p.secret.artifact]) errs.push(`${where}: unknown artifact ${p.secret.artifact}`);
    } else errs.push(`${where}: unknown puzzle type ${p.type}`);
  }

  for (const [id, a] of Object.entries(adv.artifacts)) { has(a.ref, null, `artifact ${id}`); if (verse(a.ref)) a.kjv = plain(verse(a.ref)); }
  const ids = new Set();
  for (const w of adv.worlds) {
    if (w.soon) continue;
    if (w.secret && !adv.artifacts[w.secret.requires]) errs.push(`${w.secret.id}: unknown required artifact ${w.secret.requires}`);
    for (const node of [...w.scenes, w.boss, ...(w.secret ? [w.secret] : [])]) {
      if (ids.has(node.id)) errs.push(`duplicate id ${node.id}`);
      ids.add(node.id);
      const keys = node.read.flatMap(expand);
      node.passage = keys.map((k) => { const v = verse(k); if (!v) errs.push(`${node.id}: ${k} does not exist`); return v ? { key: k, text: plain(v) } : null; }).filter(Boolean);
      if (node.puzzle) checkPuzzle(node.puzzle, keys, node.id);
      (node.steps || []).forEach((p, i) => checkPuzzle(p, keys, `${node.id} step ${i + 1}`));
      if (node.artifact && !adv.artifacts[node.artifact]) errs.push(`${node.id}: unknown artifact ${node.artifact}`);
    }
  }
  if (errs.length) { console.error(`Adventure check failed:\n${errs.join('\n')}`); process.exit(1); }
  fs.writeFileSync(path.join(OUT, 'adventure.json'), JSON.stringify(adv));
  const live = adv.worlds.filter((w) => !w.soon);
  console.log(`Adventure: ${live.length} worlds, ${live.reduce((a, w) => a + w.scenes.length, 0)} scenes, ${live.length} trials and ${live.filter((w) => w.secret).length} secret levels; ${Object.keys(adv.artifacts).length} artifacts. All puzzle answers checked against the KJV.`);
}
