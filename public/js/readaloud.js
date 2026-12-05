// Reads the Bible aloud, verse by verse, with the browser's own speech voice.
// The verse being read is highlighted and kept in view. It can carry on into
// the next chapter. No audio files and no outside service: voices come from
// the device, so they differ between phones and computers.

import * as store from './store.js';
import { el, $ } from './util.js';

export const speechAvailable = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

let state = { playing: false, paused: false, key: null, index: 0, verses: [], box: null, onEnd: null };
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(state));
export const onChange = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const status = () => state;

const settings = () => store.get().settings;
export function voices() {
  if (!speechAvailable()) return [];
  return speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
}
function chosenVoice() {
  const name = settings().readVoice;
  const list = voices();
  return list.find((v) => v.name === name) || list.find((v) => /en-GB|en-US/i.test(v.lang) && v.localService) || list[0] || null;
}

function utter(text, onend) {
  const u = new SpeechSynthesisUtterance(text);
  const v = chosenVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
  u.rate = settings().readRate || 0.95;
  u.onend = onend;
  u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') stopReading(); };
  speechSynthesis.speak(u);
}

// Words as written in the KJV, tidied for speaking (LORD is read as Lord).
function speakable(text) {
  return text.replace(/\bLORD\b/g, 'Lord').replace(/\bGOD\b/g, 'God').replace(/[¶]/g, '').replace(/\s+/g, ' ').trim();
}

function mark(index) {
  if (!state.box) return;
  state.box.querySelectorAll('.verse.reading').forEach((n) => n.classList.remove('reading'));
  const row = state.box.querySelector(`#v${index + 1}`);
  if (row) {
    row.classList.add('reading');
    row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

function next() {
  if (!state.playing || state.paused) return;
  if (state.index >= state.verses.length) {
    const done = state.onEnd;
    finish();
    if (done && settings().readContinue !== false) done();
    return;
  }
  const i = state.index;
  mark(i);
  utter(state.verses[i], () => { if (state.playing && !state.paused && state.index === i) { state.index++; setTimeout(next, 250); } });
}

function finish() {
  state.box?.querySelectorAll('.verse.reading').forEach((n) => n.classList.remove('reading'));
  state = { ...state, playing: false, paused: false };
  emit();
}

// Starts reading a chapter. verses: texts in order; box: the element holding #v1, #v2...
export function readChapter({ key, title, verses, box, from = 0, onEnd }) {
  if (!speechAvailable()) return;
  speechSynthesis.cancel();
  state = { playing: true, paused: false, moving: false, key, index: from, verses: verses.map(speakable), box, onEnd };
  emit();
  // The chapter name is announced first when reading from the start.
  if (title && from === 0) utter(title, () => { if (state.playing && !state.paused && state.key === key) next(); });
  else next();
}

export function pauseReading() {
  if (!state.playing) return;
  state.paused = true;
  speechSynthesis.cancel(); // pause() is unreliable on some phones; resume restarts the verse
  emit();
}
export function resumeReading() {
  if (!state.playing || !state.paused) return;
  state.paused = false;
  emit();
  next();
}
export function stopReading() {
  if (speechAvailable()) speechSynthesis.cancel();
  finish();
}

// Reads any text once (used for commentary notes).
export function speakText(text) {
  if (!speechAvailable()) return;
  stopReading();
  speechSynthesis.cancel();
  const chunks = text.match(/[^.!?;:]+[.!?;:]*\s*/g) || [text];
  // Long notes are spoken in pieces so phones do not cut them off.
  const pieces = [];
  let buf = '';
  for (const c of chunks) { if ((buf + c).length > 220) { pieces.push(buf); buf = ''; } buf += c; }
  if (buf) pieces.push(buf);
  const go = () => { const p = pieces.shift(); if (p) utter(p, go); };
  go();
}
export const stopSpeaking = () => { if (speechAvailable()) speechSynthesis.cancel(); };

window.addEventListener('hashchange', () => {
  // Leaving the chapter stops reading, unless the reader itself moved on to the next chapter.
  if (state.playing && !state.moving) stopReading();
});
export function markMoving(v) { state.moving = v; }

// The controls shown above a chapter.
export function controls({ key, title, getVerses, box, onEnd }) {
  if (!speechAvailable()) return null;
  const play = el('button', { type: 'button', class: 'btn read-btn' });
  const stop = el('button', { type: 'button', class: 'btn', text: '■', 'aria-label': 'Stop reading', title: 'Stop' });
  const rate = el('select', { 'aria-label': 'Reading speed', title: 'Reading speed' },
    ...[[0.8, 'Slow'], [0.95, 'Normal'], [1.15, 'Quick'], [1.35, 'Fast']].map(([r, t]) => el('option', { value: String(r), text: t, selected: (settings().readRate || 0.95) === r })));
  rate.addEventListener('change', () => store.update((st) => { st.settings.readRate = +rate.value; }));
  const cont = el('label', { class: 'small' }, el('input', { type: 'checkbox', checked: settings().readContinue !== false, onchange: (e) => store.update((st) => { st.settings.readContinue = e.target.checked; }) }), ' Continue to next chapter');
  const voiceSel = el('select', { 'aria-label': 'Voice', title: 'Voice' });
  const fillVoices = () => {
    const list = voices();
    voiceSel.replaceChildren(...list.map((v) => el('option', { value: v.name, text: v.name.replace(/Microsoft |Google /, ''), selected: v.name === chosenVoice()?.name })));
    voiceSel.hidden = list.length < 2;
  };
  fillVoices();
  speechSynthesis.addEventListener?.('voiceschanged', fillVoices);
  voiceSel.addEventListener('change', () => store.update((st) => { st.settings.readVoice = voiceSel.value; }));
  const sync = () => {
    const mine = state.key === key && state.playing;
    play.textContent = mine && !state.paused ? '❚❚ Pause' : mine && state.paused ? '▶ Resume' : '🔊 Read aloud';
    play.setAttribute('aria-label', play.textContent.replace(/^\S+ /, ''));
    stop.hidden = !mine;
  };
  play.addEventListener('click', () => {
    if (state.key === key && state.playing) { if (state.paused) resumeReading(); else pauseReading(); return; }
    const sel = document.querySelector('.verse.target, .verse.selected');
    const from = sel ? Math.max(0, parseInt(sel.id.slice(1), 10) - 1) : 0;
    readChapter({ key, title: from ? null : title, verses: getVerses(), box, from, onEnd });
  });
  stop.addEventListener('click', stopReading);
  const off = onChange(() => { if (!play.isConnected) { off(); return; } sync(); });
  sync();
  return el('div', { class: 'read-controls' }, play, stop, rate, voiceSel, cont);
}
