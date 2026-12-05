// Story narration: the browser's own speech voice reads the journey aloud as a
// storyteller, slow and low, over a quiet music bed made with Web Audio.
// No audio files and no outside service. Voices depend on the device.

import { enabled as soundOn } from './sound.js';

const KEY = 'bible-quest:narrate';
const listeners = new Set();
let speaking = false;
let bed = null;
let queue = [];

export const supported = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
export function autoOn() { try { return localStorage.getItem(KEY) === 'auto'; } catch { return false; } }
export function setAuto(v) { try { localStorage.setItem(KEY, v ? 'auto' : 'off'); } catch { /* ignore */ } }
export const isSpeaking = () => speaking;
export const onChange = (f) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f(speaking));

// A deep, unhurried English voice where the device has one.
function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  const wanted = ['Daniel', 'Google UK English Male', 'Microsoft Ryan', 'Microsoft George', 'Microsoft Guy', 'Microsoft David', 'Arthur', 'Fred', 'Alex', 'Google US English'];
  for (const name of wanted) {
    const v = voices.find((x) => x.name.includes(name));
    if (v) return v;
  }
  return voices.find((v) => /en-GB/i.test(v.lang)) || voices[0] || null;
}
if (supported()) speechSynthesis.onvoiceschanged = () => {};

// Soft drone: two low notes a fifth apart, slowly breathing.
function startBed() {
  if (!soundOn() || bed) return;
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    const ctx = new C();
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 2.5);
    master.connect(ctx.destination);
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.08;
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(master.gain);
    lfo.start();
    const oscs = [73.42, 110, 146.83].map((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.detune.value = i * 4;
      g.gain.value = i === 2 ? 0.25 : 0.5;
      o.connect(g).connect(master);
      o.start();
      return o;
    });
    bed = { ctx, master, oscs: [...oscs, lfo] };
  } catch { bed = null; }
}
function stopBed() {
  if (!bed) return;
  const { ctx, master, oscs } = bed;
  bed = null;
  try {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.5);
    setTimeout(() => { oscs.forEach((o) => { try { o.stop(); } catch { /* ignore */ } }); ctx.close(); }, 1700);
  } catch { /* ignore */ }
}

// Reads the given paragraphs in order, with a short pause between them.
export function narrate(paragraphs) {
  if (!supported()) return false;
  stop();
  queue = paragraphs.filter(Boolean).map((t) => t.replace(/[“”"]/g, ''));
  if (!queue.length) return false;
  speaking = true;
  emit();
  startBed();
  const voice = pickVoice();
  const next = () => {
    if (!speaking) return;
    const text = queue.shift();
    if (!text) { speaking = false; stopBed(); emit(); return; }
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang || 'en-GB';
    u.rate = 0.86;
    u.pitch = 0.82;
    u.volume = 1;
    u.onend = () => setTimeout(next, 450);
    u.onerror = () => { speaking = false; stopBed(); emit(); };
    speechSynthesis.speak(u);
  };
  // Let the music rise a moment before the first words.
  setTimeout(next, bed ? 900 : 0);
  return true;
}

export function stop() {
  queue = [];
  if (supported()) speechSynthesis.cancel();
  if (speaking) { speaking = false; emit(); }
  stopBed();
}

window.addEventListener('hashchange', stop);

// A button that reads the paragraphs, or stops when pressed again.
export function listenButton(el, getParagraphs, label = 'Listen') {
  if (!supported()) return null;
  const b = el('button', { type: 'button', class: 'btn listen-btn', 'aria-pressed': 'false' });
  const sync = () => {
    b.textContent = speaking ? '■ Stop' : `🔊 ${label}`;
    b.setAttribute('aria-pressed', speaking ? 'true' : 'false');
  };
  b.onclick = () => { if (speaking) stop(); else narrate(getParagraphs()); sync(); };
  const off = onChange(() => { if (!b.isConnected) { off(); return; } sync(); });
  sync();
  return b;
}
