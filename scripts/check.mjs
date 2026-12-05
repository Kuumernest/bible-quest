#!/usr/bin/env node
// Checks public/data/. Exits non-zero on any failure.
//   node scripts/check.mjs            structure, links, references, known verses
// If .cache/sources/kjv.osis.xml exists, it also re-reads the CrossWire source
// and confirms every verse matches it exactly, apart from the published corrections.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { BOOKS } from './lib/books.mjs';
import { parseKjv, applyCorrections, verseText } from './lib/kjv.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const read = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));
let failures = 0;
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (err) {
    failures++;
    console.log(`FAIL ${name}\n     ${String(err.message).split('\n').slice(0, 12).join('\n     ')}`);
  }
}
const text = (v) => v.w.map((t) => (typeof t === 'string' ? t : t[0])).join(' ');
const plain = (v) => v.w.filter((t) => typeof t === 'string' || !(t[2] & 4)).map((t) => (typeof t === 'string' ? t : t[0])).join(' ');

const manifest = read('manifest.json');
const chunk = (id) => `${id[0]}-${String(Math.floor(parseInt(id.slice(1), 10) / manifest.lexChunk)).padStart(3, '0')}`;
const lexCache = new Map();
const lexChunk = (id) => {
  const f = chunk(id);
  if (!lexCache.has(f)) lexCache.set(f, fs.existsSync(path.join(DATA, 'lexicon', `${f}.json`)) ? read(`lexicon/${f}.json`) : { entries: {}, numbers: {} });
  return lexCache.get(f);
};

const all = new Map(); // "Gen.1.1" -> verse
test('manifest lists 66 books, 1,189 chapters and 31,102 verses in canonical order', () => {
  assert.deepEqual(manifest.books.map((b) => b.id), BOOKS.map((b) => b.id));
  assert.deepEqual(manifest.totals, { books: 66, chapters: 1189, verses: 31102 });
  let start = 0;
  for (const b of manifest.books) {
    assert.equal(b.start, start, `${b.id} start index`);
    start += b.verses.reduce((a, n) => a + n, 0);
  }
  assert.equal(start, 31102);
});

test('every book file exists and has the right number of chapters and verses', () => {
  for (const b of manifest.books) {
    const book = read(`text/KJV/${b.id}.json`);
    assert.equal(book.length, b.verses.length, `${b.id} chapter count`);
    b.verses.forEach((n, ci) => {
      const ch = book[ci];
      assert.equal(ch.length, n, `${b.id} ${ci + 1}`);
      ch.forEach((v, vi) => all.set(`${b.id}.${ci + 1}.${vi + 1}`, v));
    });
  }
  assert.equal(all.size, 31102);
});

test('known verses read in full (the old data dropped these words)', () => {
  assert.equal(plain(all.get('Gen.1.1')), 'In the beginning God created the heaven and the earth.');
  assert.match(plain(all.get('Gen.1.9')), /and it was so\.$/);
  assert.match(plain(all.get('Ps.3.1')), /rise up against me\.$/);
  assert.equal(plain(all.get('John.11.35')), 'Jesus wept.');
  assert.match(text(all.get('Ps.3.1')), /^A Psalm of David, when he fled from Absalom his son\. LORD,/);
});

test('corrections are applied and marked', () => {
  const corr = read('corrections.json');
  assert.equal(corr.length, manifest.stats.corrections);
  assert.match(plain(all.get('Gen.25.4')), /and Abidah, and Eldaah/);
  assert.match(plain(all.get('Josh.19.2')), /Beer–sheba, or Sheba, and Moladah/);
  assert.match(plain(all.get('1Cor.4.15')), /ten thousand instructers/);
  assert.match(plain(all.get('Acts.25.12')), /Cæsar/);
  corr.forEach((c, i) => assert.ok((all.get(c.verse).c || []).includes(i), `correction ${i} not marked on ${c.verse}`));
});

test('every link is well formed and every Strong\'s number has a lexicon record', () => {
  const problems = [];
  let links = 0;
  for (const [ref, v] of all) {
    const n = v.l.length;
    for (const t of v.w) {
      if (typeof t !== 'string' && (t[1] < -1 || t[1] >= n)) problems.push(`${ref}: token link ${t[1]} out of range`);
    }
    v.l.forEach((l, li) => {
      links++;
      if (!l.s.length || l.q.length !== l.s.length || l.x.length !== l.s.length) problems.push(`${ref} link ${li}: lengths`);
      l.x.forEach((x) => { if (x < -1 || x >= v.o.length) problems.push(`${ref} link ${li}: token ${x} out of range`); });
      if (!/^[ulgan]+$/.test(l.q)) problems.push(`${ref} link ${li}: status ${l.q}`);
      for (const s of l.s) {
        const rec = lexChunk(s).numbers[s];
        if (!rec || !rec.d.length) problems.push(`${ref}: ${s} has no lexicon entry`);
      }
      if (!v.w.some((t) => typeof t !== 'string' && t[1] === li)) problems.push(`${ref} link ${li}: no English words`);
    });
    for (const o of v.o) if (o.length < 7 || !o[0]) problems.push(`${ref}: bad original token`);
  }
  assert.ok(links > 340000, `only ${links} links`);
  assert.equal(problems.length, 0, problems.slice(0, 12).join('\n'));
});

test('the same English word maps to different original words in different verses', () => {
  const ids = (ref, word) => {
    const v = all.get(ref);
    const t = v.w.find((x) => typeof x !== 'string' && x[0].replace(/\W/g, '') === word);
    return v.l[t[1]].s;
  };
  // "love": Hebrew ahav (H157) in Deut 6:5, Greek agapao (G25) in John 3:16, phileo (G5368) in John 21:17
  assert.deepEqual(ids('Deut.6.5', 'love'), ['H157']);
  assert.deepEqual(ids('John.3.16', 'loved'), ['G25']);
  assert.ok(ids('John.21.17', 'lovest').includes('G5368'));
});

test('Aramaic words are marked as Aramaic', () => {
  const dan = all.get('Dan.2.4');
  assert.ok(dan.o.some((o) => o[5] === 'A'), 'Daniel 2:4 has Aramaic tokens');
  assert.ok(all.get('Gen.1.1').o.every((o) => o[5] === 'H'));
});

test('grammar codes have descriptions', () => {
  const g = read('grammar.json');
  assert.ok(g.H.HNcfsa && g.G['V-AAI-3S']);
  assert.ok(manifest.stats.grammarCodesMissing.length <= 1, manifest.stats.grammarCodesMissing.join(' '));
});

test('concordance, cross references and dictionary point at real verses', () => {
  const total = manifest.totals.verses;
  for (const f of fs.readdirSync(path.join(DATA, 'concordance'))) {
    for (const [id, enc] of Object.entries(read(`concordance/${f}`))) {
      let x = 0;
      for (const d of enc.split('.')) { x += parseInt(d, 36); assert.ok(x < total, `${id} index ${x}`); }
    }
  }
  let xr = 0;
  for (const f of fs.readdirSync(path.join(DATA, 'xref'))) {
    for (const list of Object.values(read(`xref/${f}`))) {
      for (const r of list) { xr++; assert.ok(r[0] < total && (r.length === 2 || r[1] < total)); }
    }
  }
  assert.equal(xr, manifest.stats.crossReferences.kept);
  const idx = read('dictionary/index.json');
  assert.equal(idx.length, 3964);
  const letters = new Map();
  for (const [, key, letter] of idx) {
    if (!letters.has(letter)) letters.set(letter, read(`dictionary/${letter}.json`));
    const e = letters.get(letter)[key];
    assert.ok(e, key);
    for (const r of e[1]) if (r[0] === 'r') assert.ok(all.has(r[2]), `${key}: ${r[2]}`);
  }
});

test('search text matches the chapter files', () => {
  const search = read('search.json');
  assert.equal(search.length, 31102);
  assert.equal(search[0], text(all.get('Gen.1.1')));
  assert.equal(search[31101], text(all.get('Rev.22.21')));
});

test('the site fits a Cloudflare Pages drag-and-drop upload (under 1,000 files, none over 25 MiB)', () => {
  const site = path.join(ROOT, 'public');
  let files = 0;
  let largest = ['', 0];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        files++;
        const size = fs.statSync(p).size;
        if (size > largest[1]) largest = [path.relative(site, p), size];
      }
    }
  };
  walk(site);
  assert.ok(files < 1000, `${files} files`);
  assert.ok(largest[1] < 25 * 1024 * 1024, `${largest[0]} is ${largest[1]} bytes`);
  console.log(`     ${files} files; largest ${largest[0]} (${(largest[1] / 1048576).toFixed(1)} MiB)`);
});

const src = path.join(ROOT, '.cache', 'sources', 'kjv.osis.xml');
if (fs.existsSync(src)) {
  test('every verse matches the CrossWire source exactly, apart from published corrections', () => {
    const verses = parseKjv(fs.readFileSync(src, 'utf8'));
    applyCorrections(verses, read('corrections.json'));
    const diffs = [];
    for (const [ref, v] of verses) if (verseText(v) !== text(all.get(ref))) diffs.push(ref);
    assert.equal(diffs.length, 0, diffs.slice(0, 10).join(', '));
  });
} else {
  console.log('skip source comparison (no .cache/sources; run npm run build:data first)');
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exitCode = failures ? 1 : 0;
