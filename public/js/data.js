// Data access. Every file is fetched once and cached; failed fetches are not
// cached, so a retry fetches again.

const cache = new Map();

export class DataError extends Error {}

async function getJSON(path) {
  let res;
  try {
    res = await fetch(`data/${path}`);
  } catch {
    throw new DataError('Could not reach the server. Check your connection and try again.');
  }
  if (!res.ok) throw new DataError(`Could not load ${path} (HTTP ${res.status}).`);
  try {
    return await res.json();
  } catch {
    throw new DataError(`${path} did not contain valid data.`);
  }
}

export function load(path) {
  if (!cache.has(path)) {
    const p = getJSON(path).catch((err) => { cache.delete(path); throw err; });
    cache.set(path, p);
  }
  return cache.get(path);
}

export let manifest = null;
const aliasMap = new Map();
let refKeys = null; // global index -> "Gen.1.1"

export async function init() {
  manifest = await load('manifest.json');
  manifest.books.forEach((b, i) => {
    b.index = i;
    b.total = b.verses.reduce((a, n) => a + n, 0);
    for (const a of b.aliases) aliasMap.set(a, b);
  });
  return manifest;
}

export const bookById = (id) => manifest.books.find((b) => b.id === id);

export function allRefKeys() {
  if (!refKeys) {
    refKeys = [];
    for (const b of manifest.books) b.verses.forEach((n, ci) => { for (let v = 1; v <= n; v++) refKeys.push(`${b.id}.${ci + 1}.${v}`); });
  }
  return refKeys;
}

export const keyOfIndex = (i) => allRefKeys()[i];
export function indexOfKey(key) {
  const [id, c, v] = key.split('.');
  const b = bookById(id);
  if (!b) return -1;
  let i = b.start;
  for (let k = 0; k < +c - 1; k++) i += b.verses[k];
  return i + (+v - 1);
}

export function formatRef(key, end) {
  const [id, c, v] = key.split('.');
  const b = bookById(id);
  let s = `${b ? b.name : id} ${c}${v ? `:${v}` : ''}`;
  if (end) {
    const [eid, ec, ev] = end.split('.');
    if (eid !== id) s += `–${formatRef(end)}`;
    else if (ec !== c) s += `–${ec}:${ev}`;
    else if (ev !== v) s += `–${ev}`;
  }
  return s;
}

export const verseExists = (id, c, v) => {
  const b = bookById(id);
  return !!b && c >= 1 && c <= b.verses.length && (v === undefined || (v >= 1 && v <= b.verses[c - 1]));
};

// Find a book from what the user typed: exact alias, else a unique prefix of a name.
export function findBook(text) {
  const key = text.toLowerCase().replace(/[\s.]/g, '');
  if (!key) return null;
  if (aliasMap.has(key)) return aliasMap.get(key);
  const hits = manifest.books.filter((b) => b.aliases.some((a) => a.startsWith(key)));
  return hits.length === 1 ? hits[0] : null;
}

// "John 3:16", "jn 3.16-18", "1 Cor 13", "Gen 1:1-2:3", "Psalm 23"
export function parseReference(input) {
  const m = /^\s*((?:[123]|i{1,3}|first|second|third)?\s*[a-z][a-z .]*?)\s*(\d+)?(?:\s*[:.]\s*(\d+))?(?:\s*[-–]\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$/i.exec(input || '');
  if (!m) return null;
  const book = findBook(m[1]);
  if (!book) return null;
  const chapter = m[2] ? +m[2] : 1;
  if (chapter < 1 || chapter > book.verses.length) return { book, error: `${book.name} has ${book.verses.length} chapters.` };
  const verse = m[3] ? +m[3] : null;
  if (verse && verse > book.verses[chapter - 1]) return { book, error: `${book.name} ${chapter} has ${book.verses[chapter - 1]} verses.` };
  let end = null;
  if (m[4]) {
    if (m[5]) end = { chapter: +m[4], verse: +m[5] };
    else if (verse) end = { chapter, verse: +m[4] };
    else end = { chapter: +m[4], verse: null };
    if (end.chapter > book.verses.length) end.chapter = book.verses.length;
    if (end.verse && end.verse > book.verses[end.chapter - 1]) end.verse = book.verses[end.chapter - 1];
  }
  return { book, chapter, verse, end, explicitChapter: !!m[2] };
}

// Verse ids ("Gen.1.1") are shared by every translation; the KJV is the default.
export const translation = () => (manifest.translations || []).find((t) => t.default)?.id || 'KJV';
export async function chapter(id, c) {
  const book = await load(`text/${translation()}/${id}.json`);
  const ch = book[c - 1];
  if (!ch) throw new DataError(`${id} has no chapter ${c}.`);
  return ch;
}
export async function verse(key) {
  const [id, c, v] = key.split('.');
  const ch = await chapter(id, +c);
  return ch[+v - 1];
}

export const verseTokensText = (v, { titles = true } = {}) =>
  v.w.filter((t) => titles || typeof t === 'string' || !(t[2] & 4)).map((t) => (typeof t === 'string' ? t : t[0])).join(' ');

// Lexicon and related files, chunked by Strong's number.
const chunkName = (id) => `${id[0]}-${String(Math.floor(parseInt(id.slice(1), 10) / manifest.lexChunk)).padStart(3, '0')}`;
export const baseOf = (dStrong) => `${dStrong[0]}${parseInt(dStrong.slice(1), 10)}`;

export async function lexNumber(id) {
  const ch = await load(`lexicon/${chunkName(id)}.json`);
  return ch.numbers[id] || null;
}
export async function lexEntry(dStrong) {
  const ch = await load(`lexicon/${chunkName(baseOf(dStrong))}.json`);
  const e = ch.entries[dStrong];
  if (!e) return null;
  const [lemma, translit, pos, gloss, def, variant] = e;
  return { dStrong, lemma, translit, pos, gloss, def, variant: !!variant };
}
export async function strongsInfo(id) {
  try {
    const ch = await load(`strongs/${chunkName(id)}.json`);
    const e = ch[id];
    return e ? { derivation: e[0], pron: e[1], roots: e[2], derived: e[3] } : null;
  } catch (err) {
    if (err instanceof DataError && /HTTP 404/.test(err.message)) return null;
    throw err;
  }
}
export async function concordance(id) {
  const ch = await load(`concordance/${chunkName(id)}.json`);
  const enc = ch[id];
  if (!enc) return [];
  let x = 0;
  return enc.split('.').map((d) => (x += parseInt(d, 36)));
}
export const grammar = () => load('grammar.json');
export async function crossRefs(key) {
  const [id, c, v] = key.split('.');
  try {
    const data = await load(`xref/${id}.json`);
    return (data[`${c}.${v}`] || []).map((r) => (r.length === 3 ? { from: r[0], to: r[1], votes: r[2] } : { from: r[0], to: null, votes: r[1] }));
  } catch (err) {
    if (err instanceof DataError && /HTTP 404/.test(err.message)) return [];
    throw err;
  }
}
export const searchText = () => load('search.json');
export const lexIndex = () => load('lexicon/index.json');
export const dictIndex = () => load('dictionary/index.json');
export async function dictEntry(key) {
  const idx = await dictIndex();
  const row = idx.find((r) => r[1] === key);
  if (!row) return null;
  const data = await load(`dictionary/${row[2]}.json`);
  const e = data[key];
  return e ? { term: e[0], body: e[1], key } : null;
}
export const corrections = () => load('corrections.json');

// Human-readable grammar for a STEPBible or Robinson code.
export async function describeGrammar(code, lang) {
  if (!code) return [];
  const g = await grammar();
  if (lang === 'G') return code ? [{ code, text: g.G[code] || '' }] : [];
  const parts = code.split('/').filter(Boolean);
  const first = code[0];
  return parts.map((seg, i) => {
    const full = i === 0 ? seg : first + seg;
    return { code: full, text: g.H[full] || '' };
  });
}
