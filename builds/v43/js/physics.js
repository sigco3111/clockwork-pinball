// physics.js — ball vs pegs/bumpers/walls/funnel. Pure logic, no rendering.
// Board coords: x right, y down, 540x960. Ball launches from top center downward.
import { PEG_STYLE, BOARD_W, BOARD_H, bossAt } from './gen.js?v=43';

const GRAV = 1500;          // px/s^2
const REST_PEG = 0.92;      // peg restitution
const REST_WALL = 0.8;
const REST_BUMPER = 1.18;   // kick
const BALL_R = 8;
const BUMPER_R = 30;
const MAX_SPEED = 2400;
const STEP = 1 / 240;

// pierce levels: Lv1 teal, Lv2 +gold/blue, Lv3 +red/weak points
const PIERCE_KINDS = [[], ['bronze'], ['bronze', 'crit', 'wind'], ['bronze', 'crit', 'wind', 'mult', 'prism'],
  ['bronze', 'crit', 'wind', 'mult', 'prism', 'weak'], ['bronze', 'crit', 'wind', 'mult', 'prism', 'weak', 'bomb']];
function pierces(level, kind){
  if (!level) return false;
  const tier = level < 3 ? 1 : level < 5 ? 2 : level < 7 ? 3 : level < 9 ? 4 : 5;
  return PIERCE_KINDS[tier].includes(kind);
}

export function makeBall(x, y, vx, vy){
  return { x, y, vx, vy, r: BALL_R, caught: 0, windCool: {}, pierceLeft: 0, floorLeft: 0 };
}

function clampSpeed(b){
  const s2 = b.vx * b.vx + b.vy * b.vy;
  if (s2 > MAX_SPEED * MAX_SPEED){
    const s = Math.sqrt(s2);
    b.vx = (b.vx / s) * MAX_SPEED;
    b.vy = (b.vy / s) * MAX_SPEED;
  }
}

function reflect(b, nx, ny, rest, minOut){
  const dot = b.vx * nx + b.vy * ny;
  if (dot < 0){
    b.vx -= (1 + rest) * dot * nx;
    b.vy -= (1 + rest) * dot * ny;
  }
  const out = b.vx * nx + b.vy * ny;
  if (out < minOut){
    b.vx += (minOut - out) * nx;
    b.vy += (minOut - out) * ny;
  }
}

// One shot simulation. Returns list of events; mutates pegs' lit flags.
export function simulateShot(ball, pegs, bumpers, funnel, opts = {}){
  const events = [];
  const maxT = opts.maxT ?? 20;
  let t = 0;
  let alive = true;
  let combo = 0;
  let mult = 1;
  let crit = false;

  const emit = (type, data) => events.push({ t: type, time: t, ...data });

  while (alive && t < maxT){
    t += STEP;
    if (ball.caught > 0){
      // captured: spiral into funnel center then count as drained-and-returned
      ball.caught -= STEP;
      ball.x += (funnel.x - ball.x) * 0.22;
      ball.y += (funnel.y - ball.y) * 0.22;
      if (ball.caught <= 0){ emit('catch', { x: funnel.x, y: funnel.y }); alive = false; }
      continue;
    }

    ball.vy += GRAV * STEP;

    // wind pegs: horizontal force field within radius
    for (const p of pegs){
      if (!p.lit || p.kind !== 'wind') continue;
      const dx = ball.x - p.x, dy = ball.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 90 * 90 && d2 > 4){
        const d = Math.sqrt(d2);
        const key = p.id;
        if (!ball.windCool[key] || t - ball.windCool[key] > 0.35){
          ball.windCool[key] = t;
          const f = 2600 * (1 - d / 90);
          ball.vx += (dx / d) * f * STEP * 8;
          emit('wind', { x: p.x, y: p.y });
        }
      }
    }

    ball.x += ball.vx * STEP;
    ball.y += ball.vy * STEP;
    clampSpeed(ball);

    // walls: side + top, rounded top corners feel
    if (ball.x < ball.r + 6){ ball.x = ball.r + 6; reflect(ball, 1, 0, REST_WALL, 0); emit('wall', {}); }
    if (ball.x > BOARD_W - ball.r - 6){ ball.x = BOARD_W - ball.r - 6; reflect(ball, -1, 0, REST_WALL, 0); emit('wall', {}); }
    if (ball.y < ball.r + 6){ ball.y = ball.r + 6; reflect(ball, 0, 1, REST_WALL, 0); emit('wall', {}); }

    // pegs
    for (const p of pegs){
      if (p.lit) continue;
      const dx = ball.x - p.x, dy = ball.y - p.y;
      const rr = p.r + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      if (pierces(opts.pierce, p.kind)){
        p.hp = 0; p.lit = true;
        combo++;
        const g0 = Math.round(PEG_STYLE[p.kind].score * mult * (crit ? 2 : 1));
        emit('peg', { id: p.id, x: p.x, y: p.y, kind: p.kind, combo, gain: g0, mult });
        continue;
      }
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, ny = dy / d;
      // push out of overlap
      ball.x = p.x + nx * (rr + 0.5);
      ball.y = p.y + ny * (rr + 0.5);
      reflect(ball, nx, ny, REST_PEG, 130);
      p.hp = (p.hp ?? 1) - 1;
      if (p.hp > 0){
        // armored: crack, extra kick, stays on board
        ball.vx += nx * 140; ball.vy += ny * 140;
        emit('crack', { id: p.id, x: p.x, y: p.y, kind: p.kind, hp: p.hp });
        continue;
      }
      p.lit = true;
      combo++;
      let gain = Math.round(PEG_STYLE[p.kind].score * mult * (crit ? 2 : 1));
      if (p.kind === 'mult') mult = Math.min(mult + 1, 6);
      if (p.kind === 'crit') crit = true;
      emit('peg', { id: p.id, x: p.x, y: p.y, kind: p.kind, combo, gain, mult });
      // bomb: light neighbors
      if (p.kind === 'bomb'){
        emit('bomb', { x: p.x, y: p.y });
        ball.vx += nx * 260; ball.vy += ny * 260 - 120;
        for (const q of pegs){
          if (q.lit) continue;
          const qx = q.x - p.x, qy = q.y - p.y;
          if (qx * qx + qy * qy < 95 * 95){
            q.lit = true;
            combo++;
            const g2 = Math.round(PEG_STYLE[q.kind].score * mult * (crit ? 2 : 1));
            emit('peg', { id: q.id, x: q.x, y: q.y, kind: q.kind, combo, gain: g2, mult, bomb: true });
          }
        }
      }
    }

    // bumpers (kick + spin burst)
    for (const bp of bumpers){
      const dx = ball.x - bp.x, dy = ball.y - bp.y;
      const rr = BUMPER_R + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, ny = dy / d;
      ball.x = bp.x + nx * (rr + 0.5);
      ball.y = bp.y + ny * (rr + 0.5);
      reflect(ball, nx, ny, REST_BUMPER, 420);
      emit('bumper', { x: bp.x, y: bp.y, type: bp.type });
    }

    // boss body: hard knockback, no damage (weak pegs are the target)
    const sb = opts.boss;
    if (sb && sb.alive){
      ball.bossCool = Math.max(0, (ball.bossCool || 0) - STEP);
      const bp = bossAt(sb, sb.t + t);
      const dx = ball.x - bp.x, dy = ball.y - bp.y;
      const rr = sb.r + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && ball.bossCool <= 0){
        ball.bossCool = 0.25;
        const d = Math.sqrt(d2) || 0.01;
        const nx = dx / d, ny = dy / d;
        ball.x = bp.x + nx * (rr + 1);
        ball.y = bp.y + ny * (rr + 1);
        reflect(ball, nx, ny, 1.0, 380);
        ball.vx += nx * 160; ball.vy += ny * 160 + 60;
        emit('bossHit', { x: ball.x, y: ball.y });
      }
    }

    // funnel catch
    if (funnel){
      const dx = ball.x - funnel.x, dy = ball.y - funnel.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < funnel.r * funnel.r && ball.vy > -50){
        ball.caught = 0.45;
        emit('funnelIn', { x: funnel.x, y: funnel.y });
        continue;
      }
    }

    // drain
    if (ball.y > BOARD_H + 40){ emit('drain', { x: ball.x }); alive = false; }
  }
  if (t >= maxT && alive) emit('timeout', {});
  return events;
}

// Live stepper for interactive play: same rules, but driven per frame.
export function stepBall(ball, pegs, bumpers, funnel, dt, sink, opts = {}){
  const steps = Math.max(1, Math.ceil(dt / STEP));
  const h = dt / steps;
  for (let s = 0; s < steps; s++){
    if (ball.caught > 0){
      ball.caught -= h;
      ball.x += (funnel.x - ball.x) * 0.22;
      ball.y += (funnel.y - ball.y) * 0.22;
      if (ball.caught <= 0){ sink('catch', { x: funnel.x, y: funnel.y }); return false; }
      continue;
    }
    ball.vy += GRAV * h;
    for (const p of pegs){
      if (!p.lit || p.kind !== 'wind') continue;
      const dx = ball.x - p.x, dy = ball.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 90 * 90 && d2 > 4){
        const d = Math.sqrt(d2);
        const f = 2600 * (1 - d / 90);
        ball.vx += (dx / d) * f * h * 8;
        sink('wind', { x: p.x, y: p.y });
      }
    }
    if (opts.wells){
      for (const w of opts.wells){
        const dx = w.x - ball.x, dy = w.y - ball.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < w.R * w.R && d2 > 25){
          const d = Math.sqrt(d2);
          const a = w.str * (1 - d / w.R);
          ball.vx += (dx / d) * a * h;
          ball.vy += (dy / d) * a * h;
        }
      }
    }
    if (opts.magnet){
      // magnet: pull toward the nearest unlit peg in range
      const R = 60 + 14 * opts.magnet;
      let best = null, bd = R * R;
      for (const p of pegs){
        if (p.lit) continue;
        const dx = p.x - ball.x, dy = p.y - ball.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bd && d2 > 100){ bd = d2; best = p; }
      }
      if (best){
        const d = Math.sqrt(bd);
        const a = (600 + 170 * opts.magnet) * (1 - d / R);
        ball.vx += ((best.x - ball.x) / d) * a * h;
        ball.vy += ((best.y - ball.y) / d) * a * h;
      }
    }
    if (opts.vents){
      for (const v of opts.vents){
        if (ball.y > v.y0 && Math.abs(ball.x - v.x) < v.w){
          ball.vy -= 2700 * h;
          ball.vx += (v.x - ball.x) * 2.0 * h;
          if (!ball.ventT || ball.ventT > 0.12){ ball.ventT = 0; sink('vent', { x: ball.x, y: ball.y }); }
        }
      }
      ball.ventT = (ball.ventT ?? 1) + h;
    }
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    clampSpeed(ball);
    if (opts.rocks){
      for (const rk of opts.rocks){
        const dx = ball.x - rk.x, dy = ball.y - rk.y;
        const rr = rk.r + ball.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr){
          const d = Math.sqrt(d2) || 0.01;
          const nx = dx / d, ny = dy / d;
          ball.x = rk.x + nx * (rr + 0.5); ball.y = rk.y + ny * (rr + 0.5);
          reflect(ball, nx, ny, 0.7, 160);
          sink('rock', { x: rk.x, y: rk.y });
        }
      }
    }
    if (ball.x < ball.r + 6){ ball.x = ball.r + 6; reflect(ball, 1, 0, REST_WALL, 0); sink('wall', {}); }
    if (ball.x > BOARD_W - ball.r - 6){ ball.x = BOARD_W - ball.r - 6; reflect(ball, -1, 0, REST_WALL, 0); sink('wall', {}); }
    if (ball.y < ball.r + 6){ ball.y = ball.r + 6; reflect(ball, 0, 1, REST_WALL, 0); sink('wall', {}); }
    for (const p of pegs){
      if (p.lit) continue;
      const dx = ball.x - p.x, dy = ball.y - p.y;
      const rr = p.r + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      if (ball.pierceLeft > 0 && pierces(opts.pierce, p.kind)){
        ball.pierceLeft--;
        p.hp = 0; p.lit = true;
        sink('peg', { id: p.id, x: p.x, y: p.y, kind: p.kind });
        continue;
      }
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, ny = dy / d;
      ball.x = p.x + nx * (rr + 0.5);
      ball.y = p.y + ny * (rr + 0.5);
      reflect(ball, nx, ny, REST_PEG, 130);
      p.hp = (p.hp ?? 1) - 1;
      if (p.hp > 0){
        ball.vx += nx * 140; ball.vy += ny * 140;
        sink('crack', { id: p.id, x: p.x, y: p.y, kind: p.kind, hp: p.hp });
        continue;
      }
      p.lit = true;
      sink('peg', { id: p.id, x: p.x, y: p.y, kind: p.kind });
      if (p.kind === 'bomb'){
        sink('bomb', { x: p.x, y: p.y });
        ball.vx += nx * 260; ball.vy += ny * 260 - 120;
        for (const q of pegs){
          if (q.lit) continue;
          const qx = q.x - p.x, qy = q.y - p.y;
          if (qx * qx + qy * qy < 95 * 95){ q.lit = true; sink('peg', { id: q.id, x: q.x, y: q.y, kind: q.kind, bomb: true }); }
        }
      }
    }
    for (const bp of bumpers){
      const dx = ball.x - bp.x, dy = ball.y - bp.y;
      const rr = BUMPER_R + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d, ny = dy / d;
      ball.x = bp.x + nx * (rr + 0.5);
      ball.y = bp.y + ny * (rr + 0.5);
      reflect(ball, nx, ny, REST_BUMPER, 420);
      sink('bumper', { x: bp.x, y: bp.y, type: bp.type });
    }
    const lb = opts.boss;
    if (lb && lb.alive){
      ball.bossCool = Math.max(0, (ball.bossCool || 0) - h);
      const dx = ball.x - lb.x, dy = ball.y - lb.y;
      const rr = lb.r + ball.r;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && ball.bossCool <= 0){
        ball.bossCool = 0.25;
        const d = Math.sqrt(d2) || 0.01;
        const nx = dx / d, ny = dy / d;
        ball.x = lb.x + nx * (rr + 1);
        ball.y = lb.y + ny * (rr + 1);
        reflect(ball, nx, ny, 1.0, 380);
        ball.vx += nx * 160; ball.vy += ny * 160 + 60;
        sink('bossHit', { x: ball.x, y: ball.y });
      }
    }
    if (funnel){
      const dx = ball.x - funnel.x, dy = ball.y - funnel.y;
      if (dx * dx + dy * dy < funnel.r * funnel.r && ball.vy > -50){
        ball.caught = 0.45;
        sink('funnelIn', { x: funnel.x, y: funnel.y });
      }
    }
    if (ball.floorLeft > 0 && ball.y > BOARD_H - 12 && ball.vy > 0){
      ball.y = BOARD_H - 12;
      ball.vy = -Math.max(Math.abs(ball.vy) * 0.9, 1100);
      ball.floorLeft--;
      sink('floor', { x: ball.x, y: ball.y });
    }
    if (ball.y > BOARD_H + 40){ sink('drain', { x: ball.x }); return false; }
  }
  return true;
}
