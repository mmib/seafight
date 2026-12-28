// Тренер говорит вслух голосом, который есть в системе.

import { isMuted } from '../sound.js';

const KEY = 'chess:voice';
const synth = globalThis.speechSynthesis;
let on = true;
try { on = localStorage.getItem(KEY) !== '0'; } catch { /* хранилище недоступно */ }

const voice = () => synth?.getVoices().find((v) => /^ru/i.test(v.lang)) || null;
export const hasVoice = () => !!voice();
export const isVoiceOn = () => on;
export const isSpeaking = () => !!synth?.speaking;

export function toggleVoice() {
  on = !on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* не страшно */ }
  if (!on) hush();
  return on;
}

/** Список голосов приходит не сразу. */
export function onVoices(fn) { synth?.addEventListener?.('voiceschanged', fn); fn(); }

export function hush() { synth?.cancel(); }

/** now — прервать предыдущую фразу, иначе договорить её. */
export function speak(text, now = false) {
  if (now) hush();
  const v = voice();
  if (!on || !v || isMuted() || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v;
  u.lang = v.lang;
  u.rate = 0.95;
  synth.speak(u);
}

// iPhone разрешает голос, только если первая фраза началась по касанию.
if (synth) addEventListener('pointerup', () => {
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  synth.speak(u);
}, { once: true });
