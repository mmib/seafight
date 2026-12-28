// Звуки синтезируются на лету, без аудиофайлов.

const KEY = 'seafight:muted';
let ctx = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* хранилище недоступно */ }

// Браузеры разрешают звук только после касания.
addEventListener('pointerup', () => {
  if (!ctx && globalThis.AudioContext) ctx = new AudioContext();
  if (ctx?.state !== 'running') ctx?.resume().catch(() => {});
});

export const isMuted = () => muted;
export function toggleMuted() {
  muted = !muted;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* не страшно */ }
  return muted;
}

function noise(dur, type, from, to, gain) {
  const t = ctx.currentTime;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}

function tone(from, to, start, dur, gain, type = 'sine') {
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SOUNDS = {
  miss() { noise(0.45, 'bandpass', 1800, 350, 0.5); tone(520, 180, 0, 0.18, 0.12); },
  hit() { noise(0.5, 'lowpass', 1600, 90, 0.9); tone(150, 45, 0, 0.35, 0.5); },
  sunk() { noise(1.1, 'lowpass', 2200, 60, 1); tone(120, 30, 0, 0.8, 0.6); tone(300, 70, 0.25, 0.8, 0.15, 'triangle'); },
  place() { tone(260, 200, 0, 0.09, 0.2, 'triangle'); },
  move() { tone(300, 190, 0, 0.08, 0.3, 'triangle'); },
  capture() { noise(0.12, 'lowpass', 1800, 300, 0.5); tone(240, 110, 0, 0.16, 0.35, 'triangle'); },
  check() { tone(587, 587, 0, 0.14, 0.16, 'triangle'); tone(880, 880, 0.12, 0.25, 0.16, 'triangle'); },
  turn() { tone(660, 660, 0, 0.12, 0.12); tone(880, 880, 0.1, 0.18, 0.12); },
  emoji() { tone(500, 900, 0, 0.14, 0.15); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, i * 0.13, 0.4, 0.2, 'triangle')); },
  lose() { [392, 349, 311, 262].forEach((f, i) => tone(f, f, i * 0.2, 0.4, 0.16, 'triangle')); },
};
const BUZZ = { hit: 60, sunk: [80, 50, 140], win: [60, 60, 60, 60, 200] };

export function play(name) {
  if (muted) return;
  if (BUZZ[name]) navigator.vibrate?.(BUZZ[name]);
  if (ctx?.state === 'running') SOUNDS[name]();
}
