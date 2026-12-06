// audio.js — ZzFX-based SFX. window.zzfx comes from js/vendor/zzfx.js (MIT).
let muted = localStorage.getItem('cp:muted') === '1';
let ctx = null;

export function isMuted(){ return muted; }
export function toggleMute(){
  muted = !muted;
  localStorage.setItem('cp:muted', muted ? '1' : '0');
  if (bgm) bgm.muted = muted;
  return muted;
}

// ambient BGM from our asset library (Cleyton RX "Underwater", CC0)
let bgm = null;
export function startBgm(){
  if (bgm) { bgm.play().catch(() => {}); return; }
  try {
    bgm = new Audio('assets/audio/underwater.mp3');
    bgm.loop = true;
    bgm.volume = 0.2;
    bgm.muted = muted;
    bgm.play().catch(() => {});
  } catch (e) { /* no bgm — game stays playable */ }
}

// Call on first user gesture so the AudioContext can start.
export function unlock(){
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { /* no audio — game stays playable */ }
}

function play(params){
  if (muted || !window.zzfx) return;
  try { window.zzfx(...params); } catch (e) { /* ignore */ }
}

// Peggle-style rising pitch per combo within one shot.
export function pegPing(combo){
  // sonar ping: pure tone, quick decay, pitch climbs with combo
  const f = Math.min(340 * Math.pow(2, combo * 0.08), 2200);
  play([0.55, 0.04, f, 0, 0.05, 0.3, 0, 0.6, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.4, 0]);
}
export function launchSnd(){ play([0.7, 0.05, 320, 0.01, 0.12, 0.3, 1, 1.6, 4, 0, 0, 0, 0, 0, 0, 0, 0.5, 0]); }
export function bumperSnd(){ play([0.8, 0.05, 180, 0, 0.1, 0.3, 0, 0.8, 6, 0, 0, 0, 0.3, 0, 0, 0, 0.45, 0]); } // jelly wobble
export function crackSnd(){ play([0.5, 0.08, 480, 0.005, 0.04, 0.08, 2, 1.6, 2, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.3, 0]); } // stone crack tick
export function zapSnd(){ play([0.7, 0.1, 1600, 0.005, 0.07, 0.18, 1, 0.8, -6, 0, 0, 0, 0, 0.6, 0, 0.3, 0, 0.4, 0]); } // electric discharge
export function bombSnd(){ play([1.2, 0.05, 90, 0, 0.25, 0.5, 4, 1.8, 2, 3, 0, 0, 0, 0.4, 6, 0, 0.6, 0]); }
export function windSnd(){ play([0.2, 0.04, 900, 0, 0.15, 0.4, 0, 0.4, 10, 0, 0, 0, 0, 0, 0, 0, 0.25, 0]); } // current whoosh
export function catchJingle(){
  play([0.8, 0.05, 660, 0, 0.1, 0.15, 0, 1.4, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.4, 0]);
  setTimeout(() => play([0.8, 0.05, 880, 0, 0.12, 0.2, 0, 1.4, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.4, 0]), 90);
  setTimeout(() => play([0.9, 0.05, 1320, 0, 0.18, 0.3, 0, 1.4, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.5, 0]), 190);
}
export function drainSnd(){ play([0.5, 0.05, 90, 0, 0.4, 0.5, 3, 0.8, 0, 0, 0, 0, 0, 0, 0, 0, 0.35, 0]); } // deep thud
export function clearFanfare(){
  [523, 659, 784, 1046].forEach((f, i) =>
    setTimeout(() => play([0.9, 0.05, f, 0, 0.15, 0.35, 0, 1.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.5, 0]), i * 110));
}
export function gameOverSnd(){
  [392, 330, 262, 196].forEach((f, i) =>
    setTimeout(() => play([0.7, 0.05, f, 0, 0.2, 0.4, 0, 0.9, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.4, 0]), i * 140));
}
export function uiClick(){ play([0.4, 0.05, 900, 0, 0.03, 0.06, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0]); }
