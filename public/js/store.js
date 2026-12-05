// Personal study data, kept only in this browser (localStorage).
// One JSON document under one key, with a schema version for future changes.

const KEY = 'kjv-word-explorer:v1';
const listeners = new Set();

const empty = () => ({
  schema: 1,
  settings: { theme: null, fontSize: 18, interlinear: false, hover: true },
  bookmarks: {},      // "Gen.1.1": timestamp
  highlights: {},     // "Gen.1.1": "#fde68a"
  notes: {},          // "Gen.1.1": { text, updated }
  history: [],        // [{ book, chapter, at }], newest first
  studies: [],        // [{ id, ref, word, strongs: [], at }]
  collections: [],    // [{ id, name, items: [{ type: 'verse', ref } | { type: 'study', id }] }]
  compare: [],        // ["Gen.1.1", ...]
  plan: null,         // { id, start: "2026-12-04", done: { "1": true } }
});

let state = empty();
let available = true;

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) state = { ...empty(), ...JSON.parse(raw) };
    state.settings = { ...empty().settings, ...state.settings };
  } catch {
    available = false;
  }
  return state;
}

export const isAvailable = () => available;
export const get = () => state;

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    available = true;
  } catch {
    available = false;
  }
  listeners.forEach((fn) => fn(state));
  return available;
}

export const onChange = (fn) => listeners.add(fn);

export function update(fn) {
  fn(state);
  return save();
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function exportData() {
  return JSON.stringify({ app: 'KJV Word Explorer', exported: new Date().toISOString(), data: state }, null, 1);
}

// Merge or replace from a backup file. Returns a summary or throws.
export function importData(text, mode = 'merge') {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  const data = parsed && parsed.data;
  if (!data || data.schema !== 1) throw new Error('That file is not a KJV Word Explorer backup.');
  if (mode === 'replace') {
    state = { ...empty(), ...data };
  } else {
    state.bookmarks = { ...data.bookmarks, ...state.bookmarks };
    state.highlights = { ...data.highlights, ...state.highlights };
    for (const [k, v] of Object.entries(data.notes || {})) {
      if (!state.notes[k] || (v.updated || 0) > (state.notes[k].updated || 0)) state.notes[k] = v;
    }
    const seen = new Set(state.studies.map((s) => s.id));
    state.studies.push(...(data.studies || []).filter((s) => !seen.has(s.id)));
    const cols = new Set(state.collections.map((c) => c.id));
    state.collections.push(...(data.collections || []).filter((c) => !cols.has(c.id)));
    state.history = [...state.history, ...(data.history || [])].sort((a, b) => b.at - a.at).slice(0, 200);
  }
  save();
  return { bookmarks: Object.keys(state.bookmarks).length, notes: Object.keys(state.notes).length, studies: state.studies.length };
}

export function clearAll() {
  state = empty();
  save();
}
