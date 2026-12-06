// gen.js — seeded stage composition. Same (seed, stage) => same layout.
import { hash32, mulberry32, pick, irand, frand } from './rng.js?v=36';

export const BOARD_W = 540;
export const BOARD_H = 960;
const X_MIN = 52, X_MAX = 488, Y_MIN = 150, Y_MAX = 690;
const PEG_R = 14, MIN_GAP = 40;

export const KINDS = ['bronze', 'crit', 'mult', 'bomb', 'wind', 'prism'];
export const PEG_STYLE = {
  bronze: { score: 100, color: 0x59f2d8, hp: 1 }, // bioluminescent anemone
  crit:   { score: 200, color: 0xffd66b, hp: 1 }, // anglerfish lure
  mult:   { score: 150, color: 0xff5544, hp: 2 }, // red plankton bloom — 2 hits
  bomb:   { score: 150, color: 0xff8a3c, hp: 1 }, // hydrothermal vent
  wind:   { score: 150, color: 0x6bb8ff, hp: 1 }, // deep current
  prism:  { score: 120, color: 0xf2ead8, hp: 3 }, // pearl shard — 3 hits
  weak:   { score: 300, color: 0xaef7ff, hp: 1 }, // boss weak point
};

// Boss (anglerfish) drift: deterministic position from its own clock
export function bossAt(boss, t){
  const tt = t ?? boss.t;
  return {
    x: boss.cx + Math.sin(tt * boss.speed + boss.phase) * boss.amp,
    y: boss.cy + Math.sin(tt * boss.speed * 0.63 + boss.phase * 1.7) * 16,
  };
}
const ARCHETYPES = ['ring', 'funnel', 'twin', 'wave', 'scatter', 'fortress'];

function farEnough(list, x, y, gap){
  for (const p of list){
    const dx = p.x - x, dy = p.y - y;
    if (dx * dx + dy * dy < gap * gap) return false;
  }
  return true;
}

function pushIf(list, x, y){
  x = Math.max(X_MIN, Math.min(X_MAX, x));
  y = Math.max(Y_MIN, Math.min(Y_MAX, y));
  if (farEnough(list, x, y, MIN_GAP)){ list.push({ x, y }); return true; }
  return false;
}

function ringLayout(rng, list){
  const cx = frand(rng, 220, 320), cy = frand(rng, 330, 470);
  const rings = irand(rng, 2, 3);
  for (let r = 0; r < rings; r++){
    const rad = 62 + r * 58;
    const n = 8 + r * 4;
    const off = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++){
      const a = off + (i / n) * Math.PI * 2;
      pushIf(list, cx + Math.cos(a) * rad + frand(rng, -8, 8), cy + Math.sin(a) * rad * 0.82 + frand(rng, -8, 8));
    }
  }
}

function funnelLayout(rng, list){
  const cx = frand(rng, 230, 310);
  const rows = irand(rng, 4, 5);
  for (let r = 0; r < rows; r++){
    const y = 230 + r * 92;
    const half = 190 - r * 34;
    const n = Math.max(3, 7 - r);
    for (let i = 0; i < n; i++){
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = cx + (t * 2 - 1) * half;
      pushIf(list, x + frand(rng, -6, 6), y + frand(rng, -6, 6));
    }
  }
}

function twinLayout(rng, list){
  const cy1 = frand(rng, 260, 340), cy2 = frand(rng, 480, 580);
  for (const [cx, cy] of [[170, cy1], [370, cy2]]){
    const rad = frand(rng, 78, 105);
    const n = irand(rng, 8, 11);
    const off = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++){
      const a = off + (i / n) * Math.PI * 2;
      pushIf(list, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad * 0.9);
    }
    pushIf(list, cx, cy);
  }
}

function waveLayout(rng, list){
  const rows = irand(rng, 5, 6);
  const amp = frand(rng, 26, 44);
  const phase = rng() * Math.PI * 2;
  for (let r = 0; r < rows; r++){
    const y = 210 + r * 92;
    const n = irand(rng, 5, 7);
    for (let i = 0; i < n; i++){
      const x = X_MIN + 20 + (i / (n - 1)) * (X_MAX - X_MIN - 40);
      pushIf(list, x, y + Math.sin(phase + i * 1.15 + r * 0.6) * amp);
    }
  }
}

function scatterLayout(rng, list){
  const n = irand(rng, 24, 30);
  let guard = 0;
  while (list.length < n && guard++ < 400){
    // golden-angle spiral from a random center keeps it organic but even
    const i = list.length;
    const cx = frand(rng, 230, 310), cy = frand(rng, 330, 430);
    const a = i * 2.39996 + rng() * 0.4;
    const rad = 30 + i * 9.2;
    pushIf(list, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad * 0.8);
  }
}

function fortressLayout(rng, list){
  const cx = frand(rng, 235, 305), cy = frand(rng, 350, 430);
  // outer square-ish ring + inner core + corner guards
  const n = irand(rng, 14, 18);
  const rad = frand(rng, 150, 185);
  for (let i = 0; i < n; i++){
    const a = (i / n) * Math.PI * 2;
    pushIf(list, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad * 0.85);
  }
  const inner = irand(rng, 5, 7);
  for (let i = 0; i < inner; i++){
    const a = (i / inner) * Math.PI * 2 + 0.3;
    pushIf(list, cx + Math.cos(a) * 62, cy + Math.sin(a) * 56);
  }
  pushIf(list, cx, cy);
}

const BUILDERS = { ring: ringLayout, funnel: funnelLayout, twin: twinLayout, wave: waveLayout, scatter: scatterLayout, fortress: fortressLayout };

// Bumper placement: keep the central launch lane and the very bottom clear.
function placeBumpers(rng, pegs){
  const spots = [
    [130, 760], [410, 760], [270, 820], [120, 560], [420, 560], [270, 620],
  ];
  const n = irand(rng, 2, 3);
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < 60){
    const [sx, sy] = pick(rng, spots);
    const x = sx + frand(rng, -18, 18), y = sy + frand(rng, -12, 12);
    if (!farEnough(pegs, x, y, 66)) continue;
    if (out.some(b => Math.abs(b.x - x) < 110 && Math.abs(b.y - y) < 90)) continue;
    out.push({ x, y, type: pick(rng, ['cog', 'fan']), phase: rng() * Math.PI * 2 });
  }
  return out;
}

function assignKinds(rng, points, stage){
  // kind mix grows slightly with stage; red mult count mirrors original pacing
  const total = points.length;
  const plan = [
    ['crit',  Math.max(1, Math.round(total * 0.12))],
    ['mult',  Math.min(1 + Math.floor(stage / 3), Math.max(1, Math.round(total * 0.08)))],
    ['bomb',  stage >= 2 ? Math.max(1, Math.round(total * 0.07)) : 0],
    ['wind',  stage >= 3 ? Math.max(1, Math.round(total * 0.07)) : 0],
    ['prism', stage >= 4 ? Math.max(1, Math.round(total * 0.08)) : 0],
  ];
  const idx = points.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--){ const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const kinds = new Array(total).fill('bronze');
  let cursor = 0;
  for (const [kind, count] of plan){
    for (let k = 0; k < count && cursor < idx.length; k++) kinds[idx[cursor++]] = kind;
  }
  return kinds;
}

function bossLayout(rng, stage, seedStr){
  const cx = 270, cy = 225;
  const boss = {
    cx, cy, r: 82,
    amp: frand(rng, 60, 90),
    speed: 0.55 + stage * 0.015,
    phase: rng() * Math.PI * 2,
    t: 0, x: cx, y: cy, alive: true,
  };
  const pegs = [];
  const n = 5;
  for (let i = 0; i < n; i++){
    const a = Math.PI * (0.25 + 0.5 * (i / (n - 1))); // arc below the boss (y-down)
    const rad = 172 + frand(rng, -10, 10);
    pegs.push({
      id: `s${stage}w${i}`,
      x: Math.max(X_MIN, Math.min(X_MAX, cx + Math.cos(a) * rad)),
      y: cy + Math.sin(a) * rad,
      r: PEG_R + 2, kind: 'weak', lit: false, hp: 1,
    });
  }
  const bumpers = placeBumpers(rng, pegs);
  return { seed: seedStr, stage, arche: 'boss', pegs, bumpers, funnel: null, boss, theme: (stage - 1) % 3 };
}

export const BIOMES = ['shallows', 'vent', 'wreck', 'abyss'];
const BIOME_THEME = { shallows: 3, vent: 2, wreck: 4, abyss: 0 };
export function generateStage(seedStr, stage){
  const d = baseStage(seedStr, stage);
  const biome = BIOMES[Math.floor((stage - 1) / 3) % BIOMES.length];
  const rng = mulberry32(hash32(seedStr + '#biome') ^ (stage * 40503));
  d.biome = biome;
  d.theme = BIOME_THEME[biome];
  d.vents = []; d.rocks = [];
  if (biome === 'vent'){
    const n = irand(rng, 2, 3);
    const xs = [110, 270, 430].sort(() => rng() - 0.5).slice(0, n);
    for (const x of xs) d.vents.push({ x: x + frand(rng, -20, 20), w: 34, y0: 560 });
  } else if (biome === 'wreck'){
    let guard = 0;
    while (d.rocks.length < 3 && guard++ < 80){
      const x = frand(rng, 90, 450), y = frand(rng, 380, 650), r = frand(rng, 18, 26);
      if (!farEnough(d.pegs, x, y, r + 30)) continue;
      if (!farEnough(d.bumpers, x, y, r + 60)) continue;
      if (!farEnough(d.rocks, x, y, 90)) continue;
      d.rocks.push({ x, y, r });
    }
  }
  return d;
}

function baseStage(seedStr, stage){
  const rng = mulberry32(hash32(seedStr) ^ (stage * 2654435761));
  if (stage % 3 === 0) return bossLayout(rng, stage, seedStr);
  const arche = pick(rng, ARCHETYPES);
  const points = [];
  BUILDERS[arche](rng, points);
  const kinds = assignKinds(rng, points, stage);
  const pegs = points.map((p, i) => ({
    id: `s${stage}p${i}`, x: p.x, y: p.y, r: PEG_R, kind: kinds[i], lit: false, hp: PEG_STYLE[kinds[i]].hp,
  }));
  const bumpers = placeBumpers(rng, points);
  return { seed: seedStr, stage, arche, pegs, bumpers, funnel: null, boss: null, theme: (stage - 1) % 3 };
}
