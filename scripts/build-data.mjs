#!/usr/bin/env node
// Builds public/data/ from the pinned source datasets.
//
//   node scripts/build-data.mjs                  download sources into .cache/sources, then build
//   node scripts/build-data.mjs --sources DIR    build from local copies (same file names)
//
// Behind a proxy, Node's fetch needs NODE_USE_ENV_PROXY=1 (Node 22.21+).

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { BOOKS, BY_ID, aliasesFor } from './lib/books.mjs';
import { parseKjv, applyCorrections, verseText, tokenFlags, tokenLink, tokenText } from './lib/kjv.mjs';
import { parseTahot, parseTagnt, parseLexicon, parseGrammarTable, stepRef } from './lib/step.mjs';
import { alignVerse } from './lib/align.mjs';
import { num, readZip, richText, strongId, writeJSON, decodeEntities } from './lib/util.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');
const LEX_CHUNK = 100;

const STEP = 'https://raw.githubusercontent.com/STEPBible/STEPBible-Data/5de0a47f35f0fc13dfe1430d104e5db8a4285f9c/';
const STRONGS = 'https://raw.githubusercontent.com/openscriptures/strongs/0acd2f251c2d35ff8db2dece4e0593979d3ac223/';
const stepFile = (dir, name) => ({ file: name, url: STEP + encodeURI(`${dir}/${name}`) });
const AMALG = 'Translators Amalgamated OT+NT';

export const SOURCES = [
  {
    id: 'kjv', name: 'CrossWire KJV module 3.1 (OSIS)', licence: 'CrossWire grants use "for any purpose"; module config lists GPL. KJV text: public domain outside the UK.',
    attribution: 'King James Version with Strong\'s numbers from the CrossWire Bible Society KJV module.',
    home: 'https://gitlab.com/crosswire-bible-society/kjv', version: 'commit d490be7',
    files: [{ file: 'kjv.osis.xml', url: 'https://gitlab.com/crosswire-bible-society/kjv/-/raw/d490be7e34762deb2c76cb2c1306d4808e27890d/kjv.osis.xml' }],
  },
  {
    id: 'step', name: 'STEPBible Data (TAHOT, TAGNT, TBESH, TBESG, TEHMC, TEGMC)', licence: 'CC BY 4.0',
    attribution: 'Hebrew and Greek data from STEP Bible (www.STEPBible.org), based on work at Tyndale House Cambridge, CC BY 4.0.',
    home: 'https://github.com/STEPBible/STEPBible-Data', version: 'commit 5de0a47',
    files: [
      stepFile(AMALG, 'TAHOT Gen-Deu - Translators Amalgamated Hebrew OT - STEPBible.org CC BY.txt'),
      stepFile(AMALG, 'TAHOT Jos-Est - Translators Amalgamated Hebrew OT - STEPBible.org CC BY.txt'),
      stepFile(AMALG, 'TAHOT Job-Sng - Translators Amalgamated Hebrew OT - STEPBible.org CC BY.txt'),
      stepFile(AMALG, 'TAHOT Isa-Mal - Translators Amalgamated Hebrew OT - STEPBible.org CC BY.txt'),
      stepFile(AMALG, 'TAGNT Mat-Jhn - Translators Amalgamated Greek NT - STEPBible.org CC-BY.txt'),
      stepFile(AMALG, 'TAGNT Act-Rev - Translators Amalgamated Greek NT - STEPBible.org CC-BY.txt'),
      stepFile('Lexicons', 'TBESH - Translators Brief lexicon of Extended Strongs for Hebrew - STEPBible.org CC BY.txt'),
      stepFile('Lexicons', 'TBESG - Translators Brief lexicon of Extended Strongs for Greek - STEPBible.org CC BY.txt'),
      stepFile('Morphology codes', 'TEHMC - Translators Expansion of Hebrew Morphology Codes - STEPBible.org CC BY.txt'),
      stepFile('Morphology codes', 'TEGMC - Translators Expansion of Greek Morphhology Codes - STEPBible.org CC BY.txt'),
    ],
  },
  {
    id: 'strongs', name: 'Strong\'s Hebrew and Greek dictionaries (Open Scriptures)', licence: 'CC BY-SA. Used only for derivation, roots and pronunciation, in the files under data/strongs/, which carry the same licence.',
    attribution: 'Derivations and pronunciations from Strong\'s dictionaries as digitised by Open Scriptures, CC BY-SA.',
    home: 'https://github.com/openscriptures/strongs', version: 'commit 0acd2f2',
    files: [
      { file: 'strongs-hebrew-dictionary.js', url: `${STRONGS}hebrew/strongs-hebrew-dictionary.js` },
      { file: 'strongs-greek-dictionary.js', url: `${STRONGS}greek/strongs-greek-dictionary.js` },
    ],
  },
  {
    id: 'xref', name: 'OpenBible.info cross references', licence: 'CC BY',
    attribution: 'Cross references from OpenBible.info (CC BY), drawn mainly from the Treasury of Scripture Knowledge.',
    home: 'https://www.openbible.info/labs/cross-references/', version: 'file dated in its header',
    files: [{ file: 'cross-references.zip', url: 'https://a.openbible.info/data/cross-references.zip' }],
  },
  {
    id: 'easton', name: 'Easton\'s Bible Dictionary (1897), CCEL ThML edition', licence: 'Public domain',
    attribution: 'Easton\'s Bible Dictionary (1897), public domain, from the Christian Classics Ethereal Library.',
    home: 'https://ccel.org/ccel/easton/ebd2', version: 'CCEL ebd2.xml',
    files: [{ file: 'ebd2.xml', url: 'https://ccel.org/ccel/easton/ebd2.xml' }],
  },
];

async function ensureSources(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const src of SOURCES) {
    for (const f of src.files) {
      const dest = path.join(dir, f.file);
      if (fs.existsSync(dest) && fs.statSync(dest).size > 0) continue;
      process.stdout.write(`Downloading ${f.file}\n`);
      const res = await fetch(f.url);
      if (!res.ok) throw new Error(`Download failed (${res.status}): ${f.url}`);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    }
  }
}

const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

function readStrongsJs(text) {
  const start = text.indexOf('{', text.search(/=\s*\{/));
  return JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
}

async function main() {
  const { values } = parseArgs({ options: { sources: { type: 'string' } } });
  const dir = values.sources ? path.resolve(values.sources) : path.join(ROOT, '.cache', 'sources');
  if (!values.sources) await ensureSources(dir);
  const log = (...a) => console.log(...a);

  // ---------- KJV text ----------
  const verses = parseKjv(read(dir, 'kjv.osis.xml'));
  const corrections = JSON.parse(fs.readFileSync(path.join(ROOT, 'data-src', 'corrections.json'), 'utf8')).corrections;
  applyCorrections(verses, corrections);
  log(`KJV: ${verses.size} verses, ${corrections.length} corrections applied`);

  // Global order and verse index.
  const order = [];
  const chapterCounts = {};
  for (const key of verses.keys()) {
    const [b, c] = key.split('.');
    if (!BY_ID[b]) throw new Error(`Unknown book ${b}`);
    order.push(key);
    (chapterCounts[b] ??= []);
    chapterCounts[b][+c - 1] = (chapterCounts[b][+c - 1] || 0) + 1;
  }
  order.sort((x, y) => {
    const [bx, cx, vx] = x.split('.');
    const [by, cy, vy] = y.split('.');
    return BOOKS.indexOf(BY_ID[bx]) - BOOKS.indexOf(BY_ID[by]) || cx - cy || vx - vy;
  });
  const indexOf = new Map(order.map((k, i) => [k, i]));

  // ---------- Original-language tokens ----------
  const orig = new Map();
  for (const f of SOURCES[1].files.slice(0, 4)) parseTahot(read(dir, f.file), orig);
  for (const f of SOURCES[1].files.slice(4, 6)) parseTagnt(read(dir, f.file), orig);
  log(`STEPBible: ${orig.size} verses of original-language tokens`);

  const status = { OT: {}, NT: {} };
  const addStats = (t, s) => { for (const [k, n] of Object.entries(s)) status[t][k] = (status[t][k] || 0) + n; };
  let missingOrig = [];
  for (const key of order) {
    const v = verses.get(key);
    const [b, c, n] = key.split('.');
    const t = BY_ID[b].testament;
    let toks = orig.get(key) || [];
    let titleRange = 0;
    if (b === 'Ps' && n === '1' && orig.has(`Ps.${c}.0`)) {
      const title = orig.get(`Ps.${c}.0`);
      titleRange = title.length;
      toks = [...title, ...toks];
    }
    if (!toks.length) missingOrig.push(key);
    v.o = toks;
    addStats(t, alignVerse(v, toks, { testament: t, titleRange: titleRange || null }));
  }
  log('Link statuses', JSON.stringify(status), `verses with no STEPBible tokens: ${missingOrig.length}`);

  // ---------- Lexicon ----------
  const lex = new Map();
  parseLexicon(read(dir, SOURCES[1].files[6].file), lex);
  parseLexicon(read(dir, SOURCES[1].files[7].file), lex);
  const bases = new Map();
  for (const [d, e] of lex) {
    if (!bases.has(e.base)) bases.set(e.base, []);
    bases.get(e.base).push(d);
  }

  // Strong's derivations (CC BY-SA, kept in their own files).
  const strongs = { ...readStrongsJs(read(dir, 'strongs-hebrew-dictionary.js')), ...readStrongsJs(read(dir, 'strongs-greek-dictionary.js')) };
  const derived = new Map();
  for (const [id, e] of Object.entries(strongs)) {
    for (const r of new Set((e.derivation || '').match(/[HG]\d+/g) || [])) {
      if (r === id) continue;
      if (!derived.has(r)) derived.set(r, []);
      derived.get(r).push(id);
    }
  }

  // ---------- Concordance and KJV renderings, from the KJV links ----------
  const conc = new Map();
  const renderings = new Map();
  const linkCount = new Map();
  order.forEach((key, vi) => {
    const v = verses.get(key);
    v.l.forEach((link, li) => {
      const eng = v.w.filter((t) => tokenLink(t) === li && !(tokenFlags(t) & 1))
        .map((t) => tokenText(t).toLowerCase().replace(/[^a-zæ'’\- ]/g, '')).join(' ').trim();
      for (const s of new Set(link.s)) {
        if (!conc.has(s)) conc.set(s, new Set());
        conc.get(s).add(vi);
        linkCount.set(s, (linkCount.get(s) || 0) + 1);
        if (eng) {
          if (!renderings.has(s)) renderings.set(s, new Map());
          const m = renderings.get(s);
          m.set(eng, (m.get(eng) || 0) + 1);
        }
      }
    });
  });

  // ---------- Write ----------
  fs.rmSync(OUT, { recursive: true, force: true });

  // Bible text, one file per book: text/<translation>/<book>.json = [chapter][verse].
  // (One file per book keeps the site under 1,000 files, the limit for
  // Cloudflare Pages drag-and-drop uploads.)
  const wordStats = { OT: { words: 0, linked: 0, supplied: 0 }, NT: { words: 0, linked: 0, supplied: 0 } };
  for (const book of BOOKS) {
    const chapters = chapterCounts[book.id].map((n, ci) => {
      const out = [];
      for (let vi = 1; vi <= n; vi++) {
        const v = verses.get(`${book.id}.${ci + 1}.${vi}`);
        if (!v) throw new Error(`Missing ${book.id} ${ci + 1}:${vi}`);
        for (const t of v.w) {
          const ws = wordStats[book.testament];
          const count = (tokenText(t).match(/[A-Za-zæÆ]+/g) || []).length;
          ws.words += count;
          if (tokenLink(t) >= 0) ws.linked += count;
          else if (tokenFlags(t) & 1) ws.supplied += count;
        }
        const rec = { w: v.w, l: v.l, o: v.o };
        if (v.c) rec.c = v.c;
        out.push(rec);
      }
      return out;
    });
    writeJSON(path.join(OUT, 'text', 'KJV', `${book.id}.json`), chapters);
  }

  // Lexicon chunks: entries by dStrong, plus per-number index and KJV statistics.
  const chunkOf = (id) => `${id[0]}-${String(Math.floor(num(id) / LEX_CHUNK)).padStart(3, '0')}`;
  const stepToRef = (r) => stepRef(r);
  const lexChunks = {};
  const lexIndex = [];
  for (const [d, e] of lex) {
    const ch = (lexChunks[chunkOf(d)] ??= { entries: {}, numbers: {} });
    ch.entries[d] = [e.lemma, e.translit, e.pos, e.gloss, richText(e.def, stepToRef), e.variant ? 1 : 0];
    lexIndex.push([d, e.lemma, e.translit, e.gloss, e.pos]);
  }
  const allNumbers = new Set([...bases.keys(), ...conc.keys()]);
  for (const id of allNumbers) {
    const ch = (lexChunks[chunkOf(id)] ??= { entries: {}, numbers: {} });
    const r = renderings.get(id);
    ch.numbers[id] = {
      d: (bases.get(id) || []).sort(),
      n: linkCount.get(id) || 0,
      v: conc.get(id)?.size || 0,
      r: r ? [...r.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40) : [],
    };
  }
  for (const [name, data] of Object.entries(lexChunks)) writeJSON(path.join(OUT, 'lexicon', `${name}.json`), data);
  writeJSON(path.join(OUT, 'lexicon', 'index.json'), lexIndex);

  // Concordance: number -> verse indexes, delta-encoded in base 36.
  const concChunks = {};
  for (const [id, set] of conc) {
    const list = [...set].sort((a, b) => a - b);
    let prev = 0;
    const enc = list.map((x) => { const d = x - prev; prev = x; return d.toString(36); }).join('.');
    (concChunks[chunkOf(id)] ??= {})[id] = enc;
  }
  for (const [name, data] of Object.entries(concChunks)) writeJSON(path.join(OUT, 'concordance', `${name}.json`), data);

  // Strong's derivations (CC BY-SA).
  const strongsChunks = {};
  for (const [rawId, e] of Object.entries(strongs)) {
    const id = strongId(rawId);
    if (!id) continue;
    const roots = [...new Set((e.derivation || '').match(/[HG]\d+/g) || [])].filter((r) => r !== rawId).map(strongId);
    (strongsChunks[chunkOf(id)] ??= {})[id] = [
      (e.derivation || '').trim(), (e.pron || '').trim(), roots, (derived.get(rawId) || []).map(strongId),
    ];
  }
  for (const [name, data] of Object.entries(strongsChunks)) writeJSON(path.join(OUT, 'strongs', `${name}.json`), data);

  // Grammar descriptions, only for codes that occur.
  const heb = parseGrammarTable(read(dir, SOURCES[1].files[8].file));
  const grk = parseGrammarTable(read(dir, SOURCES[1].files[9].file));
  const grammar = { H: {}, G: {} };
  const missingGrammar = new Set();
  const want = (code, table, out) => {
    if (out[code] !== undefined) return;
    if (table.has(code)) { out[code] = table.get(code); return; }
    // Some codes carry an extra suffix ("A-GPN-S"); fall back to the base code.
    let base = code;
    while (base.includes('-')) {
      base = base.slice(0, base.lastIndexOf('-'));
      if (table.has(base)) { out[code] = table.get(base); return; }
    }
    missingGrammar.add(code);
  };
  for (const v of verses.values()) {
    for (const o of v.o) {
      if (o[5] === 'G') { if (o[3]) want(o[3], grk, grammar.G); continue; }
      const lang = o[3][0];
      o[3].split('/').filter(Boolean).forEach((seg, i) => {
        const code = i === 0 ? seg : lang + seg;
        want(code, heb, grammar.H);
      });
    }
    for (const link of v.l) for (const m of link.m || []) want(m, grk, grammar.G);
  }
  writeJSON(path.join(OUT, 'grammar.json'), grammar);

  // Cross references (votes above zero), one file per book.
  const zip = readZip(path.join(dir, 'cross-references.zip'));
  const xtxt = zip['cross_references.txt'].toString('utf8');
  const xrefHeader = xtxt.split('\n', 1)[0];
  const xref = {};
  let xKept = 0;
  let xDropped = 0;
  for (const line of xtxt.split('\n').slice(1)) {
    const [from, to, votes] = line.trim().split('\t');
    if (!from) continue;
    const [toStart, toEnd] = to.split('-');
    const fi = indexOf.get(from);
    const ti = indexOf.get(toStart);
    const te = toEnd ? indexOf.get(toEnd) : undefined;
    if (fi === undefined || ti === undefined || (toEnd && te === undefined) || +votes <= 0) { xDropped++; continue; }
    const [b, c, vv] = from.split('.');
    ((xref[b] ??= {})[`${c}.${vv}`] ??= []).push(te !== undefined ? [ti, te, +votes] : [ti, +votes]);
    xKept++;
  }
  for (const [b, data] of Object.entries(xref)) {
    for (const k of Object.keys(data)) data[k].sort((x, y) => y[y.length - 1] - x[x.length - 1]);
    writeJSON(path.join(OUT, 'xref', `${b}.json`), data);
  }

  // Easton's Bible Dictionary.
  const ebd = read(dir, 'ebd2.xml');
  const dict = {};
  const dictIndex = [];
  const termRe = /<term[^>]*>([\s\S]*?)<\/term>\s*<def[^>]*>([\s\S]*?)<\/def>/g;
  const easRef = (r) => {
    const m = /^Bible:([^-\s]+)/.exec(r);
    return m && indexOf.has(m[1]) ? m[1] : null;
  };
  for (const m of ebd.matchAll(termRe)) {
    const term = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim();
    const body = richText(m[2].replace(/<scripCom[^>]*\/>/g, ''), easRef);
    let key = term.toLowerCase();
    while (dictIndex.some((x) => x[1] === key)) key += '_';
    const letter = /^[a-z]/i.test(term) ? term[0].toUpperCase() : '_';
    (dict[letter] ??= {})[key] = [term, body];
    dictIndex.push([term, key, letter]);
  }
  for (const [letter, data] of Object.entries(dict)) writeJSON(path.join(OUT, 'dictionary', `${letter}.json`), data);
  writeJSON(path.join(OUT, 'dictionary', 'index.json'), dictIndex);

  // Plain text for search, in global verse order.
  writeJSON(path.join(OUT, 'search.json'), order.map((k) => verseText(verses.get(k))));

  // Corrections, as published.
  writeJSON(path.join(OUT, 'corrections.json'), corrections);

  // Manifest.
  let start = 0;
  const books = BOOKS.map((b) => {
    const rec = { id: b.id, name: b.name, testament: b.testament, verses: chapterCounts[b.id], start, aliases: aliasesFor(b) };
    start += chapterCounts[b.id].reduce((a, n) => a + n, 0);
    return rec;
  });
  const manifest = {
    version: 2,
    built: new Date().toISOString().slice(0, 10),
    lexChunk: LEX_CHUNK,
    translations: [{ id: 'KJV', name: 'King James Version (1769)', default: true, linked: true }],
    books,
    totals: { books: books.length, chapters: books.reduce((a, b) => a + b.verses.length, 0), verses: order.length },
    sources: SOURCES.map(({ files, ...s }) => s),
    stats: {
      words: wordStats, linkStatus: status, versesWithoutOriginal: missingOrig,
      lexiconEntries: lex.size, strongsNumbersUsed: conc.size, dictionaryEntries: dictIndex.length,
      crossReferences: { kept: xKept, dropped: xDropped, header: xrefHeader },
      grammarCodesMissing: [...missingGrammar].sort(),
      corrections: corrections.length,
    },
  };
  writeJSON(path.join(OUT, 'manifest.json'), manifest);
  log(JSON.stringify(manifest.totals), 'words', JSON.stringify(wordStats));
  log('cross references kept', xKept, 'dropped', xDropped, '| dictionary', dictIndex.length, '| lexicon', lex.size,
    '| grammar codes missing', missingGrammar.size, [...missingGrammar].slice(0, 15).join(' '));
}

main().catch((err) => { console.error(err.stack || err.message); process.exitCode = 1; });
