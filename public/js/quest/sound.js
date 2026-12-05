// Game sounds, made in the browser with the Web Audio API (no sound files).
// A mute switch is saved on this device.

const KEY = 'bible-quest:sound';
let ctx = null;
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* storage blocked */ }

export const enabled = () => on;
export function setEnabled(v) {
  on = !!v;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  document.querySelectorAll('[data-sound-toggle]').forEach(syncButton);
  if (on) play('tap');
}

export function syncButton(b) {
  b.textContent = on ? '🔊' : '🔇';
  b.setAttribute('aria-label', on ? 'Turn game sounds off' : 'Turn game sounds on');
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function audio() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// One note: frequency (Hz), start offset and length (s), wave shape, volume.
function note(a, freq, start, len, type = 'sine', vol = 0.18, slideTo) {
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}

const C5 = 523.25; const E5 = 659.25; const G5 = 783.99; const C6 = 1046.5; const A4 = 440; const D5 = 587.33;

const SOUNDS = {
  tap: (a) => note(a, 880, 0, 0.05, 'triangle', 0.06),
  pick: (a) => note(a, 660, 0, 0.07, 'triangle', 0.08),
  correct: (a) => { note(a, C5, 0, 0.12, 'triangle'); note(a, E5, 0.09, 0.12, 'triangle'); note(a, G5, 0.18, 0.22, 'triangle'); },
  wrong: (a) => { note(a, 220, 0, 0.18, 'sawtooth', 0.07, 180); note(a, 165, 0.16, 0.25, 'sawtooth', 0.07, 130); },
  life: (a) => note(a, 400, 0, 0.45, 'square', 0.06, 110),
  found: (a) => { note(a, G5, 0, 0.08, 'sine', 0.14); note(a, C6, 0.07, 0.16, 'sine', 0.14); },
  unlock: (a) => { note(a, 300, 0, 0.06, 'square', 0.06); note(a, 450, 0.07, 0.06, 'square', 0.06); note(a, 900, 0.15, 0.25, 'triangle', 0.12); },
  treasure: (a) => [C5, E5, G5, C6, E5 * 2].forEach((f, i) => note(a, f, i * 0.07, 0.35, 'sine', 0.12)),
  complete: (a) => {
    [[C5, 0], [E5, 0.12], [G5, 0.24], [C6, 0.36]].forEach(([f, t]) => note(a, f, t, 0.3, 'triangle', 0.15));
    note(a, G5, 0.36, 0.6, 'sine', 0.08); note(a, E5, 0.36, 0.6, 'sine', 0.08);
  },
  fanfare: (a) => {
    [[C5, 0, 0.15], [C5, 0.16, 0.1], [C5, 0.28, 0.1], [E5, 0.4, 0.3], [D5, 0.72, 0.15], [E5, 0.9, 0.15], [G5, 1.06, 0.6]].forEach(([f, t, l]) => note(a, f, t, l, 'square', 0.07));
    note(a, C5 / 2, 1.06, 0.6, 'triangle', 0.1);
  },
  tick: (a) => note(a, 1200, 0, 0.03, 'square', 0.03),
  fail: (a) => [G5, E5, C5, A4 / 1.5].forEach((f, i) => note(a, f, i * 0.16, 0.3, 'triangle', 0.1)),
};

export function play(name) {
  if (!on) return;
  try {
    const a = audio();
    if (a && SOUNDS[name]) SOUNDS[name](a);
  } catch { /* sound is optional */ }
  if (navigator.vibrate && (name === 'wrong' || name === 'life')) { try { navigator.vibrate(60); } catch { /* ignore */ } }
}
