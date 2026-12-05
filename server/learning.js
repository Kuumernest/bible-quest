// Learning progress: mastery by Bible book, accuracy by mode, activity, the
// revision queue, and the character encyclopedia.

import { BOOK_IDS, bookName } from './questions.js';
import POOL from './data/quest-pool.json';

const TESTAMENT = new Map(POOL.books.map(([id, , t]) => [id, t]));

// The book a question belongs to, from its id.
export function bookOfQid(qid, waiBooks) {
  const [kind, a] = qid.split(':');
  if (kind === 'wai') return waiBooks.get(qid) || null;
  if (kind === 'mc') return null;
  return a ? a.split('.')[0] : null;
}

const LEVELS = [
  { name: 'Not started', need: 0 },
  { name: 'Learner', need: 1 },
  { name: 'Bronze', need: 3 },
  { name: 'Silver', need: 10 },
  { name: 'Gold', need: 25 },
];

export async function learning(db, user, now) {
  const [byQid, ret, byMode, days, wai] = await Promise.all([
    db.prepare('SELECT qid, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? GROUP BY qid').bind(user.id).all(),
    db.prepare('SELECT qid, box, due FROM retention WHERE user_id = ?').bind(user.id).all(),
    db.prepare('SELECT mode, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? GROUP BY mode').bind(user.id).all(),
    db.prepare("SELECT date(at / 1000, 'unixepoch') AS day, COUNT(*) AS n, SUM(correct) AS c FROM attempts WHERE user_id = ? AND at > ? GROUP BY day ORDER BY day").bind(user.id, now - 14 * 86400000).all(),
    db.prepare("SELECT id, data FROM questions WHERE mode = 'wai'").all(),
  ]);
  const waiBooks = new Map(wai.results.map((r) => [r.id, JSON.parse(r.data).book]));
  const books = new Map(BOOK_IDS.map((id) => [id, { id, name: bookName(id), testament: TESTAMENT.get(id), answered: 0, correct: 0, mastered: 0 }]));
  for (const r of byQid.results) {
    const b = books.get(bookOfQid(r.qid, waiBooks));
    if (b) { b.answered += r.n; b.correct += r.c; }
  }
  const boxes = [0, 0, 0, 0, 0, 0];
  let due = 0;
  for (const r of ret.results) {
    boxes[Math.min(5, r.box)]++;
    if (r.due <= now) due++;
    if (r.box >= 3) { const b = books.get(bookOfQid(r.qid, waiBooks)); if (b) b.mastered++; }
  }
  const list = [...books.values()].map((b) => {
    let level = b.answered ? 'Learner' : 'Not started';
    for (const l of LEVELS.slice(2)) if (b.mastered >= l.need) level = l.name;
    return { ...b, level, accuracy: b.answered ? Math.round((b.correct / b.answered) * 100) : null };
  });
  const tried = list.filter((b) => b.answered >= 3);
  const weakest = [...tried].sort((a, b) => a.accuracy - b.accuracy).slice(0, 3);
  const strongest = [...tried].sort((a, b) => b.accuracy - a.accuracy || b.answered - a.answered).slice(0, 3);
  return {
    books: list, byMode: byMode.results, days: days.results,
    retention: { due, boxes, mastered: boxes[3] + boxes[4] + boxes[5], total: ret.results.length },
    weakest, strongest, levels: LEVELS.slice(1),
  };
}

// Published Who Am I? characters with their clues and verses.
export async function characters(db) {
  const { results } = await db.prepare("SELECT id, data FROM questions WHERE mode = 'wai' AND status = 'published'").all();
  const { results: waiting } = await db.prepare("SELECT COUNT(*) AS n FROM questions WHERE mode = 'wai' AND status != 'published' AND status != 'rejected'").all();
  const list = results.map((r) => {
    const d = JSON.parse(r.data);
    return {
      id: r.id, name: d.answer, book: d.book, bookName: bookName(d.book),
      facts: d.clues.map((c) => ({ text: c.text, key: c.ref, ref: refText(c.ref), kjv: c.kjv })),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { items: list, waiting: waiting[0]?.n || 0 };
}

function refText(key) {
  const [b, c, v] = key.split('.');
  return `${bookName(b) || b} ${c}:${v}`;
}
