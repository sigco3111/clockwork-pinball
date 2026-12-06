// main.js — Clockwork Pinball game orchestration.
import { generateStage, PEG_STYLE, BOARD_W, BOARD_H, bossAt } from './gen.js?v=45';
import { makeBall, stepBall, simulateShot } from './physics.js?v=45';
import { createScene } from './scene.js?v=45';
import * as SND from './audio.js?v=45';
import { hash32 } from './rng.js?v=45';
import { t, getLang, toggleLang } from './i18n.js?v=45';
import * as U from './upgrades.js?v=45';

const qs = new URLSearchParams(location.search);
const AUTOPLAY = qs.get('autoplay') === '1';
const TIMESCALE = Math.min(Math.max(parseFloat(qs.get('sim') || '1'), 0.25), 16);

const canvas = document.getElementById('game');
const el = (id) => document.getElementById(id);
const ui = {
  stage: el('hud-stage'), score: el('hud-score'), best: el('hud-best'),
  balls: el('hud-balls'), seed: el('hud-seed'),
  title: el('panel-title'), clear: el('panel-clear'), over: el('panel-over'),
  seedInput: el('seed-input'), startBtn: el('btn-start'), randBtn: el('btn-random'),
  nextBtn: el('btn-next'), retryBtn: el('btn-retry'),
  clearStats: el('clear-stats'), overStats: el('over-stats'),
  muteBtn: el('btn-mute'), langBtn: el('btn-lang'), pauseBtn: el('btn-pause'),
  popups: el('popups'), toast: el('toast'), loading: el('loading'),
  eco: el('eco-badge'),
};

const LAUNCH_X = BOARD_W / 2, LAUNCH_Y = 64;
const MIN_ANG = Math.PI * 0.14, MAX_ANG = Math.PI * 0.86; // downward cone (y-down coords)
const START_BALLS = 9, MAX_BALLS = 12;
const FREE_BALL_SCORE = 20000;

const S = createScene(canvas);

// ---- campaign save (separate key; existing cp:best / cp:lang untouched) ----
const CAMP_KEY = 'cp:camp';
const UPG_IDS = U.UPG_IDS;
function emptyUpg(){ const o = {}; for (const id of U.UPG_IDS) o[id] = 0; return o; }
function loadCamp(){
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CAMP_KEY) || '{}') || {}; } catch (e) { c = {}; }
  return {
    runs: c.runs | 0, pearls: c.pearls | 0, bestStage: c.bestStage | 0,
    upg: Object.assign(emptyUpg(), c.upg || {}),
    relics: Array.isArray(c.relics) ? c.relics : [],
    tree: Object.assign(Object.fromEntries(U.PERM_IDS.map(k => [k, 0])), c.tree || {}),
  };
}
const camp = loadCamp();
function saveCamp(){
  if (G.mode === 'camp'){ camp.upg = Object.assign(emptyUpg(), G.upg); camp.relics = [...G.relics]; }
  try { localStorage.setItem(CAMP_KEY, JSON.stringify(camp)); } catch (e) { /* storage full: ignore */ }
}
function campSeed(){ return String(100000 + ((camp.runs * 7919 + 104729) % 900000)); }

const G = {
  state: 'title',       // title | aim | fly | clear | over | paused
  mode: localStorage.getItem('cp:mode') === 'free' ? 'free' : 'camp',
  seed: normSeed(qs.get('seed')) || randomSeed(),
  stageNum: 1,
  stageData: null,
  live: [],           // live balls in flight (split upgrade adds more)
  upg: emptyUpg(),
  relics: [],
  pressure: 0, revived: false, rerolls: 0,
  wells: [], zone: { x: 270, w: 0 }, zoneUsed: 0, wallBonus: 0, wallCool: 0,
  pegCount: 0,
  lastDeath: 'drain',
  score: 0,
  best: parseInt(localStorage.getItem('cp:best') || '0', 10),
  balls: START_BALLS,
  aimAngle: Math.PI / 2,
  combo: 0, mult: 1, crit: false, shotScore: 0, maxCombo: 0,
  flyTime: 0,
  jellyCharge: 0,
  ecoMult: 1,
  _ecoOn: false,
  _schoolOn: false,
  hitstop: 0,
  slowmo: 0,
  paused: false,
};

function randomSeed(){
  return String(Math.floor(100000 + Math.random() * 900000));
}
// seeds are digits only; any other text (test hooks) is hashed to a number
function normSeed(s){
  s = (s || '').trim();
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (d && d.length === s.length) return d.slice(0, 9);
  return String(100000 + (hash32(s) % 900000));
}

function fmt(n){ return n.toLocaleString('en-US'); }

function applyI18n(){
  document.querySelectorAll('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
  ui.langBtn.textContent = t('langBtn');
  document.documentElement.lang = getLang();
}

function hud(){
  ui.stage.textContent = G.stageNum;
  ui.score.textContent = fmt(G.score);
  ui.best.textContent = 'BEST ' + fmt(G.best);
  ui.seed.textContent = 'SEED · ' + G.seed + ' · ' + t(G.mode === 'camp' ? 'modeCamp' : 'modeFree') + (G.pressure > 0 ? ' · ' + t('pressure') + ' ' + G.pressure : '');
  ui.balls.innerHTML = '';
  for (let i = 0; i < G.balls; i++){
    const d = document.createElement('i');
    ui.balls.appendChild(d);
  }
}

function popup(x, y, text, cls){
  const scale = canvas.clientHeight / BOARD_H;
  const offX = (canvas.clientWidth - BOARD_W * scale) / 2;
  const d = document.createElement('div');
  d.className = 'pop' + (cls ? ' ' + cls : '');
  d.textContent = text;
  d.style.left = (offX + x * scale) + 'px';
  d.style.top = (y * scale) + 'px';
  ui.popups.appendChild(d);
  setTimeout(() => d.remove(), 950);
}

let toastTimer = 0;
function toast(msg){
  ui.toast.textContent = msg;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1600);
}

function showPanel(name){
  for (const p of [ui.title, ui.clear, ui.over]) p.classList.remove('show');
  if (name) ui[name].classList.add('show');
}

function newStage(n){
  G.stageNum = n;
  G.stageData = generateStage(G.seed, n);
  G.wells = []; G.zoneUsed = 0;
  if (G.pressure > 0){
    const hb = U.pressureHpBonus(G.pressure);
    G.stageData.pegs.forEach((p, i) => {
      if (p.kind === 'weak') return;
      if ((p.hp || 1) > 1) p.hp += hb;
      else if (U.pressureHardPeg(G.pressure, i)) p.hp = 2;
    });
  }
  if (G.stageData.funnel && permLv('funnel')) G.stageData.funnel.r *= 1 + 0.05 * permLv('funnel');
  S.setStage(G.stageData);
  S.setDepth(Math.min(1, (G.stageNum - 1) / 9));
  if (G.stageData.boss) toast(t('bossAppear'));
  else if (n > 1 && (n - 1) % 3 === 0) toast(t('biome_' + G.stageData.biome));
  G.state = 'aim';
  G.aimAngle = Math.PI / 2;
  updateAimTarget();
  hud();
}

function startGame(seed){
  const isCamp = G.mode === 'camp';
  G.seed = isCamp ? campSeed() : (normSeed(seed) || randomSeed());
  G.score = 0;
  G.balls = START_BALLS;
  G.maxCombo = 0;
  G.live = [];
  G.upg = isCamp ? Object.assign(emptyUpg(), camp.upg) : emptyUpg();
  G.relics = isCamp ? [...camp.relics] : [];
  if (isCamp){
    G.balls = Math.min(MAX_BALLS, START_BALLS + U.LUNG_BONUS[camp.tree.lungs] + (has('pearl') ? 2 : 0));
    G.rerolls = camp.tree.vision;
  }
  G.revived = false; if (!isCamp) G.rerolls = 0;
  G.pressure = isCamp ? U.pressureOf(camp.bestStage) : 0;
  S.setWhaleDur(whaleDur());
  renderRelics();
  G.pegCount = 0;
  showPanel(null);
  newStage(1);
}

const permLv = (k) => (G.mode === 'camp' ? camp.tree[k] : 0);
function whaleDur(){ return (has('tide') ? 11 : 7) + 0.5 * permLv('whale'); }

function launch(){
  if (G.state === 'aim' && G.balls <= 0){ gameOver(); return; }
  if (G.state !== 'aim' || G.balls <= 0) return;
  G.balls--;
  G.combo = 0; G.mult = 1; G.crit = false; G.shotScore = 0; G.flyTime = 0;
  const speed = 1000;
  G.pegCount = 0; G.wallBonus = 0;
  const b0 = makeBall(LAUNCH_X, LAUNCH_Y, Math.cos(G.aimAngle) * speed, Math.sin(G.aimAngle) * speed);
  b0.pierceLeft = U.pierceCharges(G.upg.pierce);
  b0.floorLeft = U.floorBounces(G.upg.reflect) + (has('anchor') ? 1 : 0);
  G.live = [b0];
  G.state = 'fly';
  S.setAim(0, 0, null);
  S.muzzleFlash();
  S.setHeat(0);
  SND.launchSnd();
  hud();
}

function endShot(kind){
  S.setBall(0, 0, false);
  S.setExtraBalls([]);
  S.hideBallLight();
  G.live = [];
  const left = G.stageData.pegs.filter(p => !p.lit).length;
  if (G.shotScore >= FREE_BALL_SCORE * (1 - 0.03 * permLv('freeball')) && kind !== 'catch' && G.balls < MAX_BALLS){
    G.balls++;
    toast(t('freeBall'));
  }
  if (left === 0){
    stageClear();
    return;
  }
  if (G.balls <= 0){
    gameOver();
    return;
  }
  G.state = 'aim';
  hud();
}

function draftUpgrades(){
  const pool = UPG_IDS.filter(id => G.upg[id] < U.UPG_MAX);
  for (let i = pool.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, 3 + U.permVisionChoices(permLv('vision')));
}
const RELIC_POOL = U.RELIC_IDS;
const has = (id) => G.relics.includes(id);
function renderRelics(){
  const r = el('relic-list');
  if (r) r.textContent = G.relics.map(id => t('rel_' + id)).join(' · ');
}
function applyRelic(id){
  G.relics.push(id);
  if (id === 'tide') S.setWhaleDur(whaleDur());
  if (id === 'pearl') G.balls = Math.min(MAX_BALLS, G.balls + 2);
  renderRelics();
  saveCamp();
}
function buildRelicDraft(){
  const box = el('draft');
  box.innerHTML = '';
  const h = document.createElement('div');
  h.className = 'draft-title';
  h.textContent = t('relTitle');
  box.appendChild(h);
  const rowEl = document.createElement('div');
  rowEl.className = 'draft-row';
  let relPool = RELIC_POOL.filter(x => !has(x));
  const ready = relPool.filter(x => !U.RELIC_REQ[x] || G.upg[U.RELIC_REQ[x]] > 0);
  if (ready.length >= 3) relPool = ready;
  for (let i = relPool.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [relPool[i], relPool[j]] = [relPool[j], relPool[i]]; }
  for (const id of relPool.slice(0, 3 + U.permVisionChoices(permLv('vision')))){
    const b = document.createElement('button');
    b.className = 'draft-card relic';
    b.innerHTML = '<b>' + t('rel_' + id) + '</b><span>' + t('rel_' + id + '_d') + '</span>';
    b.addEventListener('click', () => { SND.uiClick(); applyRelic(id); hud(); buildDraft(); });
    rowEl.appendChild(b);
  }
  box.appendChild(rowEl);
  addReroll(box, buildRelicDraft);
}
function addReroll(box, fn){
  if (!(G.rerolls > 0)) return;
  const b = document.createElement('button');
  b.className = 'sq-btn';
  b.style.marginTop = '8px';
  b.textContent = t('reroll') + ' (' + G.rerolls + ')';
  b.addEventListener('click', () => { SND.uiClick(); G.rerolls--; fn(); });
  box.appendChild(b);
}
function buildUpgDraft(){
  const box = el('draft');
  box.innerHTML = '';
  const h = document.createElement('div');
  h.className = 'draft-title';
  h.textContent = t('upgTitle');
  box.appendChild(h);
  const rowEl = document.createElement('div');
  rowEl.className = 'draft-row';
  for (const id of draftUpgrades()){
    const lv = G.upg[id] + 1;
    const b = document.createElement('button');
    b.className = 'draft-card';
    b.innerHTML = '<b>' + t('upg_' + id) + ' Lv' + lv + '</b><span>' + t('upg_' + id + '_d') + '<br><i style="color:#b8fff2;font-style:normal">' + U.upgStat(id, lv, getLang() === 'ko') + '</i></span>';
    b.addEventListener('click', () => {
      SND.uiClick();
      G.upg[id]++;
      saveCamp();
      showPanel(null);
      newStage(G.stageNum + 1);
    });
    rowEl.appendChild(b);
  }
  box.appendChild(rowEl);
  addReroll(box, buildUpgDraft);
}
function buildDraft(){
  if (G.stageData.boss && !G.relicTaken?.[G.stageNum] && RELIC_POOL.some(x => !has(x))){
    (G.relicTaken = G.relicTaken || {})[G.stageNum] = true;
    buildRelicDraft();
    return;
  }
  buildUpgDraft();
}

function stageClear(){
  G.state = 'clear';
  const pearlGain = G.mode === 'camp' ? Math.round(U.pearlGain(G.stageNum, !!G.stageData.boss, camp.tree.mine) * U.pressurePearls(G.pressure || 0)) : 0;
  if (pearlGain){ camp.pearls += pearlGain; camp.bestStage = Math.max(camp.bestStage, G.stageNum); saveCamp(); }
  SND.clearFanfare();
  buildDraft();
  const stageBonus = G.stageNum * 1000;
  const ballBonus = G.balls * 500;
  G.score += stageBonus + ballBonus;
  saveBest();
  ui.clearStats.innerHTML =
    row(t('stage') + ' ' + G.stageNum, '+' + fmt(stageBonus)) +
    row(t('balls') + ' × 500', '+' + fmt(ballBonus)) +
    row(t('combo'), G.maxCombo) +
    (pearlGain ? row(t('pearls'), '+' + pearlGain) : '') +
    row(t('score'), fmt(G.score));
  showPanel('clear');
  hud();
}

function gameOver(){
  if (G.mode === 'camp' && camp.tree.lifeline > 0 && !G.revived){
    G.revived = true;
    G.balls = U.permLifelineBalls(camp.tree.lifeline);
    toast(t('revive'));
    S.shockwave(LAUNCH_X, LAUNCH_Y, 0x59f2d8, 260);
    G.state = 'aim';
    hud();
    return;
  }
  G.state = 'over';
  if (G.mode === 'camp'){ camp.runs++; camp.bestStage = Math.max(camp.bestStage, G.stageNum - 1); saveCamp(); }
  SND.gameOverSnd();
  const isBest = saveBest();
  ui.overStats.innerHTML =
    row(t('finalScore'), fmt(G.score)) +
    row(t('reachStage'), G.stageNum) +
    (isBest ? `<div class="newbest">${t('newBest')}</div>` : '');
  showPanel('over');
  hud();
}

function saveBest(){
  if (G.score > G.best){
    G.best = G.score;
    localStorage.setItem('cp:best', String(G.best));
    return true;
  }
  return false;
}

const row = (k, v) => `<div class="srow"><span>${k}</span><b>${v}</b></div>`;

// live physics sink: FX + scoring per event
function scorePegHit(e){
  G.combo++;
  G.maxCombo = Math.max(G.maxCombo, G.combo);
  let gain = Math.round(PEG_STYLE[e.kind].score * G.mult * (G.crit ? 2 : 1) * G.ecoMult * (has('lens') ? 1.25 : 1) * (1 + G.wallBonus) * U.permAmp(permLv('amp')) * U.permDepth(permLv('depth'), G.stageNum) * (G.combo === 1 && !e.chained ? 1 + 0.3 * permLv('opener') : 1));
  if (e.kind === 'mult') G.mult = Math.min(G.mult + 1, 6);
  if (e.kind === 'crit') G.crit = true;
  G.score += gain;
  G.shotScore += gain;
  S.lightPeg(e.id);
  const kc = PEG_STYLE[e.kind].color;
  S.burst(e.x, e.y, kc, e.kind === 'crit' ? 22 : 12, e.kind === 'crit' ? 340 : 240);
  S.shardBurst(e.x, e.y, kc, e.kind === 'bronze' ? 4 : 9);
  // kind-specific death flourish (all from pooled systems)
  if (e.kind === 'bronze'){ S.bubbleBurst(e.x, e.y, 6); }
  else if (e.kind === 'crit'){ S.shockwave(e.x, e.y, kc, 90); S.addTrauma(0.15); }
  else if (e.kind === 'mult'){ S.shardBurst(e.x, e.y, kc, 6); S.shockwave(e.x, e.y, kc, 70); }
  else if (e.kind === 'wind'){ S.bubbleBurst(e.x, e.y, 9); S.shockwave(e.x, e.y, kc, 80); }
  else if (e.kind === 'prism'){ S.shardBurst(e.x, e.y, 0xffffff, 8); S.burst(e.x, e.y, 0xffffff, 8, 300); }
  else if (e.kind === 'weak'){ S.shockwave(e.x, e.y, kc, 100); S.burst(e.x, e.y, kc, 8, 320); }
  SND.pegPing(G.combo);
  S.setHeat(Math.min(G.combo / 15, 1));
  if (e.kind === 'crit'){ G.hitstop = Math.max(G.hitstop, 0.05); S.addTrauma(0.3); }
  popup(e.x, e.y - 18, '+' + fmt(gain), e.kind === 'crit' ? 'crit' : '');
  if (G.combo > 1 && G.combo % 5 === 0) toast(t('combo') + ' ' + G.combo);
  // boss: last weak point down = kill
  if (e.kind === 'weak' && G.stageData.boss && G.stageData.boss.alive){
    const anyLeft = G.stageData.pegs.some(p => p.kind === 'weak' && !p.lit);
    if (!anyLeft){
      G.stageData.boss.alive = false;
      if (has('shell') && G.balls < MAX_BALLS){ G.balls++; hud(); }
      const bonus = 2000 * G.mult + 1000 * permLv('hunter');
      G.score += bonus;
      G.shotScore += bonus;
      toast(t('bossDown'));
      S.bossDie();
      S.burst(G.stageData.boss.x, G.stageData.boss.y, 0xaef7ff, 40, 520);
      S.shockwave(G.stageData.boss.x, G.stageData.boss.y, 0xaef7ff, 220);
      S.addTrauma(0.7);
      G.hitstop = Math.max(G.hitstop, 0.1);
      SND.bombSnd();
      popup(G.stageData.boss.x, G.stageData.boss.y, '+' + fmt(bonus), 'crit');
    }
  }
  if (!e.chained && G.upg.volt > 0){
    G.pegCount++;
    const interval = Math.max(2, U.VOLT_INT[G.upg.volt] - (has('core') ? 1 : 0));
    if (G.pegCount % interval === 0){
      let cx = e.x, cy = e.y;
      for (let k = 0; k < U.voltArcs(G.upg.volt); k++){
        const next = G.stageData.pegs.filter(p => !p.lit)
          .map(p => ({ p, d: (p.x - cx) ** 2 + (p.y - cy) ** 2 }))
          .sort((a, b) => a.d - b.d)[0];
        if (!next) break;
        S.lightning(cx, cy, next.p.x, next.p.y);
        S.burst(next.p.x, next.p.y, 0x9fd8ff, 7, 220);
        SND.zapSnd();
        next.p.hp = 0; next.p.lit = true;
        if (has('storm')) stormBlast(next.p.x, next.p.y);
        scorePegHit({ id: next.p.id, x: next.p.x, y: next.p.y, kind: next.p.kind, chained: true });
        cx = next.p.x; cy = next.p.y;
      }
    }
  }
  // blast: the first peg of a shot detonates and chain-lights neighbors
  if (!e.chained && G.combo === 1 && G.upg.blast > 0){
    const R = U.blastR(G.upg.blast);
    S.shockwave(e.x, e.y, 0xff8a3c, R * 1.4);
    S.addTrauma(0.2);
    for (const p of G.stageData.pegs){
      if (p.lit) continue;
      if ((p.x - e.x) ** 2 + (p.y - e.y) ** 2 < R * R){
        p.hp = 0; p.lit = true;
        scorePegHit({ id: p.id, x: p.x, y: p.y, kind: p.kind, chained: true });
      }
    }
  }
  if (G.upg.reso > 0 && (!e.reso || (has('blackpearl') && (e.depth || 0) < 2))) resonate(e);
  if (has('singularity') && !e.chained && G.combo % 5 === 0) spawnWell(e.x, e.y);
  hud();
}

// resonance: lighting a peg lights the nearest pegs of the same kind
function resonate(e){
  const n = U.resoCount(G.upg.reso) + (has('blackpearl') ? 2 : 0);
  const range = U.resoRange(G.upg.reso);
  const near = G.stageData.pegs.filter(p => !p.lit && p.kind === e.kind)
    .map(p => ({ p, d: (p.x - e.x) ** 2 + (p.y - e.y) ** 2 }))
    .filter(o => o.d < range * range).sort((a, b) => a.d - b.d).slice(0, n);
  for (const { p } of near){
    S.lightning(e.x, e.y, p.x, p.y);
    p.hp = 0; p.lit = true;
    scorePegHit({ id: p.id, x: p.x, y: p.y, kind: p.kind, chained: true, reso: true, depth: (e.depth || 0) + 1 });
  }
}

// storm core: a small blast around a volt-struck peg
function stormBlast(x, y){
  S.shockwave(x, y, 0x9fd8ff, 110);
  let k = 0;
  for (const p of G.stageData.pegs){
    if (p.lit || k >= 4) continue;
    if ((p.x - x) ** 2 + (p.y - y) ** 2 < 70 * 70){
      p.hp = 0; p.lit = true; k++;
      scorePegHit({ id: p.id, x: p.x, y: p.y, kind: p.kind, chained: true });
    }
  }
}

// maelstrom: a whirlpool that pulls balls for a short time
function spawnWell(x, y){
  if (!G.upg.well && !has('singularity')) return;
  const lv = Math.max(1, G.upg.well);
  G.wells.push({ x, y, R: U.wellR(lv), str: U.wellStr(lv), t: U.wellDur(lv) * (has('singularity') ? 1.5 : 1), pulse: 0 });
  if (G.wells.length > 3) G.wells.shift();
  S.shockwave(x, y, 0x7fb8ff, U.wellR(lv) * 1.2);
}
const zoneLv = () => G.upg.zone || (has('eye') ? 3 : 0);

// split upgrade: clone the live ball on bumper/bomb hits
function maybeSplit(x, y){
  if (G.upg.split <= 0 || G.state !== 'fly') return;
  const cap = U.SPLIT_CAP[G.upg.split] + (has('mirror') ? 1 : 0);
  if (G.live.length >= cap || !G.live.length) return;
  const src = G.live[0];
  const nb = makeBall(x, y, -src.vx * 0.9, src.vy * 0.5 - 160);
  if (has('mirror')){ nb.pierceLeft = src.pierceLeft; nb.floorLeft = src.floorLeft; }
  G.live.push(nb);
  S.burst(x, y, 0x9af2e0, 10, 260);
  SND.uiClick();
}

// jellyfish discharge: chain lightning arcs to the nearest unlit pegs
function chainLightning(x, y){
  const targets = G.stageData.pegs.filter(p => !p.lit)
    .map(p => ({ p, d: (p.x - x) ** 2 + (p.y - y) ** 2 }))
    .sort((a, b) => a.d - b.d).slice(0, 5 + Math.floor(permLv('jelly') / 2));
  if (!targets.length) return;
  toast(t('discharge'));
  S.shockwave(x, y, 0x9fd8ff, 170);
  S.addTrauma(0.4);
  G.hitstop = Math.max(G.hitstop, 0.06);
  SND.zapSnd();
  let cx = x, cy = y;
  for (const { p } of targets){
    S.lightning(cx, cy, p.x, p.y);
    S.burst(p.x, p.y, 0x9fd8ff, 6, 200);
    cx = p.x; cy = p.y;
    p.hp = 0; p.lit = true;
    scorePegHit({ id: p.id, x: p.x, y: p.y, kind: p.kind, chained: true });
  }
}

function sink(type, e){
  const d = G.stageData;
  if (type === 'peg'){
    scorePegHit(e);
  } else if (type === 'crack'){
    const gain = Math.round(40 * G.mult * (G.crit ? 2 : 1) * G.ecoMult);
    G.score += gain;
    G.shotScore += gain;
    S.crackPeg(e.id);
    S.burst(e.x, e.y, PEG_STYLE[e.kind].color, 5, 140);
    SND.crackSnd();
    popup(e.x, e.y - 14, '+' + fmt(gain), '');
    hud();
  } else if (type === 'bumper'){
    S.bumperPulseAt(e.x, e.y);
    S.burst(e.x, e.y, 0x59f2d8, 8, 200);
    S.addTrauma(0.1);
    SND.bumperSnd();
    maybeSplit(e.x, e.y);
    spawnWell(e.x, e.y);
    S.bubbleBurst(e.x, e.y, 4);
    const gain = Math.round(250 * G.mult * (G.crit ? 2 : 1) * G.ecoMult);
    G.score += gain;
    G.shotScore += gain;
    popup(e.x, e.y - 34, '+' + fmt(gain), '');
    G.jellyCharge++;
    if (G.jellyCharge >= (has('coil') ? 2 : 3)){
      G.jellyCharge = 0;
      chainLightning(e.x, e.y);
    } else {
      toast(t('jellyCharge') + ' ' + G.jellyCharge + '/' + (has('coil') ? 2 : 3));
    }
    hud();
  } else if (type === 'bomb'){
    S.bubbleBurst(e.x, e.y, 12);
    S.burst(e.x, e.y, 0xff8a3c, 30, 420);
    S.shardBurst(e.x, e.y, 0xff8a3c, 16);
    S.shockwave(e.x, e.y, 0xff8a3c, 150);
    S.addTrauma(0.55);
    G.hitstop = Math.max(G.hitstop, 0.07);
    SND.bombSnd();
    maybeSplit(e.x, e.y);
  } else if (type === 'bossHit'){
    const gain = Math.round(150 * G.mult * (G.crit ? 2 : 1) * G.ecoMult);
    G.score += gain;
    G.shotScore += gain;
    S.bossPulse(e.x, e.y);
    S.burst(e.x, e.y, 0xaef7ff, 8, 220);
    S.addTrauma(0.18);
    SND.crackSnd();
    popup(e.x, e.y - 20, '+' + fmt(gain), '');
    hud();
  } else if (type === 'vent'){
    S.bubbleBurst(e.x, e.y + 8, 1);
  } else if (type === 'rock'){
    S.burst(e.x, e.y, 0xc8b88a, 6, 160);
    SND.crackSnd();
  } else if (type === 'wind'){
    S.burst(e.x, e.y, 0x3fd9c0, 4, 120);
    SND.windSnd();
  } else if (type === 'funnelIn'){
    if (permLv('funnel')){ const fb = 300 * permLv('funnel'); G.score += fb; G.shotScore += fb; popup(e.x, e.y - 30, '+' + fmt(fb), ''); }
    S.bubbleBurst(e.x, e.y, 14);
    SND.catchJingle();
    toast(t('funnelCatch'));
    G.slowmo = 0.7;
    S.shockwave(e.x, e.y, 0x59f2d8, 110);
    S.addTrauma(0.35);
  } else if (type === 'catch'){
    if (G.balls < MAX_BALLS) G.balls++;
    toast(t('freeBall'));
    G.lastDeath = 'catch';
  } else if (type === 'wall'){
    if (G.upg.rico > 0 && performance.now() - G.wallCool > 90){
      G.wallCool = performance.now();
      G.wallBonus = Math.min(U.ricoCap(G.upg.rico), G.wallBonus + U.ricoStep(G.upg.rico));
      const b = G.live[0];
      if (b) popup(b.x, b.y, '×' + (1 + G.wallBonus).toFixed(2), '');
    }
  } else if (type === 'floor'){
    S.burst(e.x, BOARD_H - 14, 0x59f2d8, 14, 300);
    S.shockwave(e.x, BOARD_H - 14, 0x59f2d8, 90);
    SND.bumperSnd();
    toast(t('rebound'));
  } else if (type === 'drain'){
    const zl = zoneLv();
    if (zl && G.state === 'fly' && Math.abs(e.x - G.zone.x) < G.zone.w / 2){
      const zb = Math.round(U.zoneBonus(zl) * (has('eye') ? 1.5 : 1));
      G.score += zb; G.shotScore += zb;
      popup(e.x, BOARD_H - 60, '+' + fmt(zb), 'crit');
      S.burst(e.x, BOARD_H - 10, 0xffd66b, 26, 420);
      S.shockwave(e.x, BOARD_H - 10, 0xffd66b, 160);
      const refunds = U.zoneRefunds(G.upg.zone) + (has('eye') ? 1 : 0);
      if (G.zoneUsed < refunds && G.balls < MAX_BALLS){
        G.zoneUsed++; G.balls++; G.lastDeath = 'zone';
        toast(t('zoneHit') + ' ' + t('refund'));
      } else toast(t('zoneHit'));
      hud();
    }
    S.bubbleBurst(e.x, BOARD_H - 8, 10);
    SND.drainSnd();
    G.lastDeath = 'drain';
  }
}

// input
function pointerAngle(ev){
  const rect = canvas.getBoundingClientRect();
  const scale = rect.height / BOARD_H;
  const offX = (rect.width - BOARD_W * scale) / 2;
  const bx = (ev.clientX - rect.left - offX) / scale;
  const by = (ev.clientY - rect.top) / scale;
  let a = Math.atan2(by - LAUNCH_Y, bx - LAUNCH_X);
  if (a < 0) a = by < LAUNCH_Y ? MIN_ANG : a; // above launcher: clamp
  return Math.max(MIN_ANG, Math.min(MAX_ANG, a));
}

// aim prediction: march the ballistic path, find first peg it would touch
function predictPeg(angle){
  if (!G.stageData) return null;
  const speed = 1000;
  let x = LAUNCH_X, y = LAUNCH_Y;
  let vx = Math.cos(angle) * speed, vy = Math.sin(angle) * speed;
  const h = 1 / 120;
  for (let i = 0; i < 170; i++){
    vy += 1500 * h;
    x += vx * h; y += vy * h;
    if (x < 14 || x > BOARD_W - 14) vx = -vx * 0.8;
    for (const p of G.stageData.pegs){
      if (p.lit) continue;
      const dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy < (p.r + 8) * (p.r + 8)) return p.id;
    }
  }
  return null;
}

function updateAimTarget(){
  S.setAimTarget(predictPeg(G.aimAngle));
}

canvas.addEventListener('pointermove', (ev) => {
  if (G.state !== 'aim') return;
  G.aimAngle = pointerAngle(ev);
  updateAimTarget();
});
canvas.addEventListener('pointerdown', (ev) => {
  SND.startBgm();
  SND.unlock();
  if (G.state !== 'aim') return;
  G.aimAngle = pointerAngle(ev);
});
canvas.addEventListener('pointerup', (ev) => {
  if (G.state !== 'aim') return;
  G.aimAngle = pointerAngle(ev);
  launch();
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowLeft' && G.state === 'aim') G.aimAngle = Math.max(MIN_ANG, G.aimAngle - 0.06);
  if (ev.key === 'ArrowRight' && G.state === 'aim') G.aimAngle = Math.min(MAX_ANG, G.aimAngle + 0.06);
  if ((ev.key === ' ' || ev.key === 'Enter') && G.state === 'aim'){ SND.unlock(); launch(); }
});

// buttons
ui.startBtn.addEventListener('click', () => { SND.unlock(); SND.uiClick(); startGame(ui.seedInput.value); });
ui.randBtn.addEventListener('click', () => { SND.uiClick(); ui.seedInput.value = randomSeed(); });
ui.nextBtn.addEventListener('click', () => { SND.uiClick(); showPanel(null); newStage(G.stageNum + 1); });
ui.retryBtn.addEventListener('click', () => { SND.uiClick(); startGame(G.mode === 'camp' ? null : G.seed); });
ui.muteBtn.addEventListener('click', () => {
  const m = SND.toggleMute();
  ui.muteBtn.textContent = m ? '♪̸' : '♪';
  ui.muteBtn.classList.toggle('off', m);
});
ui.langBtn.addEventListener('click', () => { toggleLang(); applyI18n(); hud(); renderTitle(); });
ui.pauseBtn.addEventListener('click', () => {
  G.paused = !G.paused;
  ui.pauseBtn.textContent = G.paused ? '▶' : 'Ⅱ';
});

// autoplay for verification
let autoTimer = 0;
const SMART = qs.get('smart') === '1';
function autoplayStep(dt){
  if (!AUTOPLAY || G.state !== 'aim') return;
  autoTimer += dt;
  if (autoTimer > 0.35){
    autoTimer = 0;
    if (SMART) aimBest();
    else G.aimAngle = MIN_ANG + Math.random() * (MAX_ANG - MIN_ANG);
    launch();
  }
}

// main loop — one bad frame must never kill the game (softlock guard)
let last = performance.now(), elapsed = 0;
function frame(now){
  try {
    frameBody(now);
  } catch (e){
    console.error('frame error', e);
  }
  requestAnimationFrame(frame);
}
function frameBody(now){
  const rawDt = Math.min((now - last) / 1000, 0.05);
  last = now;
  let dt = rawDt * TIMESCALE;
  if (G.slowmo > 0){ G.slowmo -= rawDt; dt *= 0.3; }
  elapsed += dt;
  if (!G.paused){
    // eco events: whale = score x2 while crossing; school = occlusion toast
    const wa = S.whaleActive();
    if (wa && !G._ecoOn){ G.ecoMult = 2; toast(t('whale')); ui.eco.classList.add('show'); }
    if (!wa && G._ecoOn){ G.ecoMult = 1; ui.eco.classList.remove('show'); }
    G._ecoOn = wa;
    const sc = S.schoolActive();
    if (sc && !G._schoolOn) toast(t('school'));
    G._schoolOn = sc;
    // boss drift runs during aim + flight so it feels alive
    const bs = G.stageData && G.stageData.boss;
    if (bs && bs.alive && (G.state === 'aim' || G.state === 'fly')){
      bs.t += dt * U.pressureBossSpeed(G.pressure || 0);
      const bp = bossAt(bs);
      bs.x = bp.x; bs.y = bp.y;
      S.setBoss(bs);
    }
    if (G.state === 'aim'){
      S.setAim(LAUNCH_X, LAUNCH_Y, G.aimAngle, 190);
    }
    if (G.state === 'fly' && G.live.length){
      if (G.hitstop > 0){
        G.hitstop -= rawDt; // freeze the struck ball only; effects keep running
      } else {
        G.flyTime += dt;
        if (G.flyTime > 20){ for (const b of G.live) sink('drain', { x: b.x }); G.live = []; }
        for (let i = G.live.length - 1; i >= 0; i--){
          const alive = stepBall(G.live[i], G.stageData.pegs, G.stageData.bumpers, G.stageData.funnel, dt, sink, { pierce: G.upg.pierce, magnet: G.upg.magnet, wells: G.wells, boss: G.stageData.boss, vents: G.stageData.vents, rocks: G.stageData.rocks });
          if (!alive) G.live.splice(i, 1);
        }
        if (G.live.length === 0){
          endShot(G.lastDeath);
        } else {
          S.setBall(G.live[0].x, G.live[0].y, true);
          S.setExtraBalls(G.live.slice(1).map(b => ({ x: b.x, y: b.y })));
        }
      }
    }
    // wells + bonus zone upkeep
    for (let i = G.wells.length - 1; i >= 0; i--){
      const w = G.wells[i];
      w.t -= dt; w.pulse += dt;
      if (w.pulse > 0.5){ w.pulse = 0; S.shockwave(w.x, w.y, 0x7fb8ff, w.R); }
      if (w.t <= 0) G.wells.splice(i, 1);
    }
    const zl = zoneLv();
    if (zl && (G.state === 'aim' || G.state === 'fly')){
      G.zone.w = U.zoneW(zl) * (has('eye') ? 1.5 : 1);
      G.zone.x = BOARD_W / 2 + Math.sin(elapsed * 0.9) * (BOARD_W / 2 - G.zone.w / 2 - 14);
      S.setZone(G.zone.x, G.zone.w, true);
    } else S.setZone(0, 0, false);
    G.ball = G.live[0] || null; // compat for verification hooks
    autoplayStep(dt);
  }
  S.update(dt, elapsed);
}

// ---- title: mode select + campaign tree ----
function renderTitle(){
  const isCamp = G.mode === 'camp';
  el('mode-camp').classList.toggle('on', isCamp);
  el('mode-free').classList.toggle('on', !isCamp);
  el('mode-camp').textContent = t('modeCamp');
  el('mode-free').textContent = t('modeFree');
  el('mode-desc').textContent = t(isCamp ? 'descCamp' : 'descFree');
  el('seed-row').style.display = isCamp ? 'none' : 'flex';
  const box = el('camp-box');
  box.classList.toggle('show', isCamp);
  if (!isCamp){ box.innerHTML = ''; return; }
  const owned = UPG_IDS.filter(id => camp.upg[id] > 0).map(id => t('upg_' + id) + ' Lv' + camp.upg[id])
    .concat(camp.relics.map(id => t('rel_' + id)));
  let html = '<div class="camp-row"><span>' + t('campSeed') + '</span><b>' + campSeed() + '</b></div>' +
    '<div class="camp-row"><span>' + t('campPressure') + '</span><b>' + U.pressureOf(camp.bestStage) + ' / ' + U.PRESSURE_MAX + (U.pressureOf(camp.bestStage) < U.PRESSURE_MAX ? '  (' + t('pressureNext') + ' ' + ((U.pressureOf(camp.bestStage) + 1) * 4) + ')' : '') + '</b></div>' +
    '<div class="camp-row"><span>' + t('campRuns') + ' / ' + t('campBest') + '</span><b>' + camp.runs + ' / ' + camp.bestStage + '</b></div>' +
    '<div class="camp-row"><span>' + t('campOwned') + '</span><b>' + (owned.length ? owned.join(' · ') : t('noneYet')) + '</b></div>' +
    '<div class="camp-row"><span>' + t('pearls') + '</span><b>' + camp.pearls + '</b></div><div class="tree-grid">';
  const ko = getLang() === 'ko';
  for (const k of U.PERM_IDS){
    const lv = camp.tree[k], maxed = lv >= U.PERM_MAX;
    const cost = U.permCost(k, lv);
    html += '<button class="tree-btn" data-k="' + k + '"' + ((maxed || camp.pearls < cost) ? ' disabled' : '') + '><b>' + t('tree_' + k) +
      ' ' + lv + '/' + U.PERM_MAX + '</b><span>' + (maxed ? U.permStat(k, lv, ko) : 'Lv' + (lv + 1) + ' ' + U.permStat(k, lv + 1, ko)) + '<br>' + (maxed ? t('maxed') : cost + ' ' + t('pearls')) + '</span></button>';
  }
  box.innerHTML = html + '</div>';
  box.querySelectorAll('.tree-btn').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.k, lv = camp.tree[k];
    const cost = U.permCost(k, lv);
    if (lv >= U.PERM_MAX || camp.pearls < cost) return;
    camp.pearls -= cost; camp.tree[k]++;
    SND.uiClick(); saveCamp(); renderTitle();
  }));
}
function setMode(m){
  G.mode = m;
  localStorage.setItem('cp:mode', m);
  renderTitle(); hud();
}
el('mode-camp').addEventListener('click', () => { SND.uiClick(); setMode('camp'); });
el('mode-free').addEventListener('click', () => { SND.uiClick(); setMode('free'); });

// boot
applyI18n();
ui.seedInput.setAttribute('inputmode', 'numeric');
ui.seedInput.addEventListener('input', () => { ui.seedInput.value = ui.seedInput.value.replace(/\D/g, '').slice(0, 9); });
ui.seedInput.value = G.seed;
ui.seedInput.placeholder = t('seedHint');
hud();
renderTitle();
ui.loading.classList.add('hide');
showPanel('title');
S.setStage(generateStage(G.seed, 1)); // attract-mode backdrop behind title
requestAnimationFrame(frame);

// verification hooks
// test-only: pick the angle that lights the most pegs (simulated on a cloned state)
function aimBest(){
  if (G.state !== 'aim' || !G.stageData) return null;
  let bestAngle = null, bestHits = -1;
  for (let deg = 26; deg <= 154; deg += 2){
    const ang = deg * Math.PI / 180;
    const clones = G.stageData.pegs.map(p => ({ ...p }));
    const ball = makeBall(LAUNCH_X, LAUNCH_Y, Math.cos(ang) * 1000, Math.sin(ang) * 1000);
    const ev = simulateShot(ball, clones, G.stageData.bumpers, G.stageData.funnel, { maxT: 12, boss: G.stageData.boss });
    const hits = ev.filter(e => e.t === 'peg').length;
    const caught = ev.some(e => e.t === 'catch') ? 3 : 0;
    if (hits + caught > bestHits){ bestHits = hits + caught; bestAngle = ang; }
  }
  if (bestAngle !== null){ G.aimAngle = bestAngle; updateAimTarget(); }
  return bestHits;
}

window.__cp = {
  G, camp, saveCamp, applyRelic, buildDraft, renderTitle, launch, sink, spawnWell, resonate, scorePegHit, FX: S.FX, debug: S.debug, aimBest, clearTrail: S.clearTrail,
  setAimDeg(deg){ G.aimAngle = Math.max(MIN_ANG, Math.min(MAX_ANG, deg * Math.PI / 180)); updateAimTarget(); },
  start(seed){ startGame(seed); },
  pegsLeft(){ return G.stageData ? G.stageData.pegs.filter(p => !p.lit).length : -1; },
};
