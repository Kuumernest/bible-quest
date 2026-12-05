// Question bank. Generated questions come from the KJV and lexicon data, so
// their answers are true by construction. Each one has a stable id from which
// the same question can be rebuilt (for revision, reports and admin review).
// Authored questions (Who Am I? and custom multiple choice) live in D1 and only
// reach players once an administrator publishes them.

import POOL from './data/quest-pool.json';
import WHO from './data/who-am-i.json';
import { seeded, shuffle, pick } from './util.js';

const BOOK = new Map(POOL.books.map(([id, name, t]) => [id, { id, name, t }]));
const VERSE = new Map(POOL.verses.map((v) => [v.k, v]));
const byTier = { 1: [], 2: [], 3: [] };
for (const v of POOL.verses) byTier[v.tier].push(v);
const versesUpTo = (tier) => POOL.verses.filter((v) => v.tier <= tier);
const VERSES_UPTO = { 1: versesUpTo(1), 2: versesUpTo(2), 3: versesUpTo(3) };
const WORDS = POOL.words;
const WORD = new Map(WORDS.map((w) => [`${w.k}:${w.s}`, w]));
const WORDS_UPTO = { 1: WORDS.filter((w) => w.tier <= 1), 2: WORDS.filter((w) => w.tier <= 2), 3: WORDS };
const byBook = new Map();
for (const v of POOL.verses) {
  const b = v.k.split('.')[0];
  if (!byBook.has(b)) byBook.set(b, []);
  byBook.get(b).push(v);
}

const STOP = new Set('unto them they their there these those which shall would should could have hath with from that this were what when then thee thou thy thine your yours upon into also even said saith shalt will about because before after every being made make many much more most other some such than very know come came went were whom whose where while again among neither nor only own same both each'.split(' '));
const strip = (w) => w.replace(/^[^A-Za-zæÆ]+|[^A-Za-zæÆ]+$/g, '');
const VOCAB = { short: [], mid: [], long: [] };
{
  const seen = new Set();
  for (const v of POOL.verses) {
    for (const raw of v.t.split(/\s+/)) {
      const w = strip(raw);
      if (w.length < 4 || STOP.has(w.toLowerCase()) || /^[A-Z]/.test(w) || seen.has(w)) continue;
      seen.add(w);
      (w.length <= 5 ? VOCAB.short : w.length <= 7 ? VOCAB.mid : VOCAB.long).push(w);
    }
  }
}

export const refLabel = (key) => {
  const [b, c, v] = key.split('.');
  return `${BOOK.get(b)?.name || b} ${c}:${v}`;
};
export const bookOf = (key) => key.split('.')[0];
const link = (key) => `#/${key.split('.').join('/')}`;
const verseExplain = (key, extra) => ({ ref: refLabel(key), key, link: link(key), text: VERSE.get(key)?.t, ...extra });

export function whoList() { return WHO; }

// ---------- Choosing ids ----------

function blankable(v, rnd) {
  const toks = v.t.split(/\s+/);
  const cands = [];
  toks.forEach((t, i) => {
    const w = strip(t);
    if (w.length >= 4 && !STOP.has(w.toLowerCase()) && !/^(LORD|GOD)$/.test(w)) cands.push(i);
  });
  return cands.length ? pick(cands, rnd) : -1;
}

// Returns up to n new question ids of one kind for a tier, avoiding `exclude`.
export function chooseIds(kind, tier, n, exclude, rnd = Math.random) {
  const out = [];
  const tries = n * 30;
  for (let i = 0; i < tries && out.length < n; i++) {
    let id = null;
    if (kind === 'cs') {
      const v = pick(VERSES_UPTO[tier], rnd);
      const t = blankable(v, rnd);
      if (t >= 0) id = `cs:${v.k}:${t}`;
    } else if (kind === 'fr') {
      id = `fr:${pick(VERSES_UPTO[tier], rnd).k}`;
    } else if (kind === 'sc') {
      const v = pick(VERSES_UPTO[tier], rnd);
      const wc = v.t.split(/\s+/).length;
      if (wc >= 6 && wc <= 18) id = `sc:${v.k}`;
    } else if (kind === 'we') {
      const w = pick(WORDS_UPTO[tier], rnd);
      id = `we:${w.k}:${w.s}:${rnd() < 0.5 ? 'a' : 'b'}`;
    }
    if (!id) continue;
    const base = id.replace(/:[ab]$/, '');
    if (exclude.has(id) || exclude.has(base) || out.some((x) => x.startsWith(base))) continue;
    out.push(id);
  }
  return out;
}

// ---------- Building a question from its id ----------
// Returns { id, kind, prompt, options?, chunks?, answer, explain, hintRef, book }
// `answer` never leaves the server.

export function build(id, authored, shuffleSeed = '') {
  const kind = id.split(':')[0];
  const rnd = seeded(`${id}|${shuffleSeed}`);
  const fixed = seeded(id);
  if (kind === 'cs') {
    const [, key, ti] = id.split(':');
    const v = VERSE.get(key);
    if (!v) return null;
    const toks = v.t.split(/\s+/);
    const raw = toks[+ti];
    if (!raw) return null;
    const answer = strip(raw);
    const lead = raw.slice(0, raw.indexOf(answer));
    const trail = raw.slice(raw.indexOf(answer) + answer.length);
    const prompt = toks.map((t, i) => (i === +ti ? `${lead}_____${trail}` : t)).join(' ');
    const bucket = answer.length <= 5 ? VOCAB.short : answer.length <= 7 ? VOCAB.mid : VOCAB.long;
    const wrong = new Set();
    for (let i = 0; wrong.size < 3 && i < 200; i++) {
      const w = pick(bucket, fixed);
      if (w.toLowerCase() !== answer.toLowerCase() && !v.t.toLowerCase().split(/\W+/).includes(w.toLowerCase())) wrong.add(answer[0] === answer[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
    }
    return choice(id, kind, { text: 'Complete the verse', verse: prompt, ref: refLabel(key) }, answer, [...wrong], rnd, verseExplain(key), key);
  }
  if (kind === 'fr') {
    const key = id.slice(3);
    const v = VERSE.get(key);
    if (!v) return null;
    const b = bookOf(key);
    const wrong = new Set();
    const same = (byBook.get(b) || []).filter((x) => x.k !== key && x.k.split('.')[1] !== key.split('.')[1]);
    if (same.length) wrong.add(refLabel(pick(same, fixed).k));
    for (let i = 0; wrong.size < 3 && i < 100; i++) {
      const o = pick(POOL.verses, fixed);
      if (bookOf(o.k) !== b) wrong.add(refLabel(o.k));
    }
    return choice(id, kind, { text: 'Where is this verse found?', verse: v.t }, refLabel(key), [...wrong].slice(0, 3), rnd, verseExplain(key), key,
      `${BOOK.get(b).t === 'OT' ? 'Old' : 'New'} Testament`);
  }
  if (kind === 'sc') {
    const key = id.slice(3);
    const v = VERSE.get(key);
    if (!v) return null;
    const chunks = chunk(v.t);
    const order = shuffle(chunks.map((_, i) => i), rnd);
    if (order.every((x, i) => x === i)) order.reverse();
    return {
      id, kind, book: bookOf(key), hintRef: refLabel(key),
      prompt: { text: 'Put the verse back in order', ref: refLabel(key) },
      chunks: order.map((i) => ({ id: i, text: chunks[i] })),
      answer: chunks.join(' '), parts: chunks, explain: verseExplain(key),
    };
  }
  if (kind === 'we') {
    const [, key, s, variant] = id.split(':');
    const w = WORD.get(`${key}:${s}`);
    if (!w) return null;
    const lang = w.lang === 'G' ? 'Greek' : w.lang === 'A' ? 'Aramaic' : 'Hebrew';
    const same = WORDS.filter((x) => (x.lang === 'G') === (w.lang === 'G'));
    const explain = verseExplain(key, {
      word: { lemma: w.l, translit: w.tr, gloss: w.g, strongs: w.s, form: w.f, english: w.e, lang, link: `#/lexicon/${w.s}` },
    });
    if (variant === 'a') {
      const wrong = new Set();
      for (let i = 0; wrong.size < 3 && i < 300; i++) {
        const o = pick(same, fixed);
        if (o.s !== w.s && o.g !== w.g) wrong.add(`${o.l} (${o.tr})`);
      }
      return choice(id, kind, { text: `Which ${lang} word is behind “${w.e}” in ${refLabel(key)}?`, verse: VERSE.get(key).t, ref: refLabel(key) },
        `${w.l} (${w.tr})`, [...wrong], rnd, explain, key, `Strong's ${w.s}`);
    }
    const wrong = new Set();
    for (let i = 0; wrong.size < 3 && i < 300; i++) {
      const o = pick(same, fixed);
      if (o.s !== w.s && o.g.toLowerCase() !== w.g.toLowerCase()) wrong.add(o.g);
    }
    return choice(id, kind, { text: `What does the ${lang} word ${w.l} (${w.tr}) mean?`, ref: refLabel(key) },
      w.g, [...wrong], rnd, explain, key, `It is translated “${w.e}” in ${refLabel(key)}`);
  }
  if (kind === 'wai') {
    if (!authored) return null;
    const c = authored;
    const wrong = shuffle(WHO.map((x) => x.answer).filter((n) => n !== c.answer), fixed).slice(0, 3);
    const q = choice(id, kind, { text: 'Who am I?' }, c.answer, wrong, rnd, {
      ref: c.clues.map((cl) => refLabel(cl.ref)).join('; '),
      clues: c.clues.map((cl) => ({ text: cl.text, ref: refLabel(cl.ref), link: link(cl.ref), kjv: cl.kjv })),
    }, c.clues[0].ref, null);
    q.clues = c.clues.map((cl) => ({ text: cl.text, ref: refLabel(cl.ref) }));
    q.book = c.book;
    return q;
  }
  if (kind === 'mc') {
    if (!authored) return null;
    const a = authored;
    return choice(id, kind, { text: a.prompt, verse: a.verse || undefined }, a.options[a.answer], a.options.filter((_, i) => i !== a.answer), rnd,
      { ref: a.ref ? refLabel(a.ref) : '', key: a.ref, link: a.ref ? link(a.ref) : undefined, note: a.explanation }, a.ref, a.ref ? refLabel(a.ref) : null);
  }
  return null;
}

function choice(id, kind, prompt, answer, wrong, rnd, explain, key, hint) {
  const options = shuffle([answer, ...wrong], rnd);
  return {
    id, kind, prompt, options, answer: options.indexOf(answer), explain,
    book: key ? bookOf(key) : null, hintRef: hint === undefined ? (key ? refLabel(key) : null) : hint,
  };
}

// Splits a verse into 4 to 6 pieces at punctuation, then by length.
export function chunk(text) {
  let parts = text.split(/(?<=[,;:.?!])\s+/);
  const words = text.split(/\s+/);
  const target = Math.min(6, Math.max(3, Math.round(words.length / 3)));
  if (parts.length < target || parts.length > 6) {
    const size = Math.ceil(words.length / target);
    parts = [];
    for (let i = 0; i < words.length; i += size) parts.push(words.slice(i, i + size).join(' '));
  }
  return parts;
}

// What the player sees. Drops the answer and anything that gives it away.
export function publicView(q, extra = {}) {
  const out = { id: q.id, kind: q.kind, prompt: q.prompt, ...extra };
  if (q.options) out.options = q.options;
  if (q.chunks) out.chunks = q.chunks;
  return out;
}

export function check(q, given) {
  if (q.kind === 'sc') {
    if (!Array.isArray(given) || given.length !== q.chunks.length) return false;
    const byId = new Map(q.chunks.map((c) => [c.id, c.text]));
    if (new Set(given).size !== given.length || given.some((g) => !byId.has(g))) return false;
    return given.map((g) => byId.get(g)).join(' ') === q.answer;
  }
  return Number.isInteger(given) && given === q.answer;
}

export const poolStats = () => ({ verses: POOL.verses.length, words: WORDS.length, who: WHO.length });

export function sampleGenerated(kind, q, limit = 30) {
  const out = [];
  const query = (q || '').toLowerCase();
  if (kind === 'we') {
    for (const w of WORDS) {
      if (query && !`${w.e} ${w.l} ${w.tr} ${w.g} ${w.s} ${refLabel(w.k)}`.toLowerCase().includes(query)) continue;
      out.push(`we:${w.k}:${w.s}:a`, `we:${w.k}:${w.s}:b`);
      if (out.length >= limit) break;
    }
  } else {
    for (const v of POOL.verses) {
      if (query && !`${v.t} ${refLabel(v.k)}`.toLowerCase().includes(query)) continue;
      if (kind === 'cs') { const t = blankable(v, seeded(v.k)); if (t >= 0) out.push(`cs:${v.k}:${t}`); }
      else if (kind === 'sc') { const wc = v.t.split(/\s+/).length; if (wc >= 6 && wc <= 18) out.push(`sc:${v.k}`); }
      else out.push(`fr:${v.k}`);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function knownBook(id) { return BOOK.has(id); }
export function bookName(id) { return BOOK.get(id)?.name; }
export const BOOK_IDS = [...BOOK.keys()];
