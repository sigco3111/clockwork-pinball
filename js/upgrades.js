// upgrades.js — in-run upgrade and relic tables (all upgrades cap at Lv10).
export const UPG_MAX = 10;
export const UPG_IDS = ['pierce', 'volt', 'split', 'magnet', 'blast', 'reflect', 'well', 'reso', 'zone', 'rico'];
export const RELIC_IDS = ['coil', 'tide', 'pearl', 'lens', 'core', 'shell', 'storm', 'anchor', 'mirror', 'eye', 'blackpearl', 'singularity'];
// a relic is only offered once its partner upgrade is owned (when enough other relics remain)
export const RELIC_REQ = { core: 'volt', storm: 'volt', mirror: 'split', blackpearl: 'reso' };

export const VOLT_INT = [0, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2];
export const voltArcs = (n) => 1 + (n >= 4 ? 1 : 0) + (n >= 8 ? 1 : 0);
export const SPLIT_CAP = [1, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5];
export const pierceTier = (n) => (n < 3 ? 1 : n < 5 ? 2 : n < 7 ? 3 : n < 9 ? 4 : 5);
export const pierceCharges = (n) => (n > 0 ? 2 + n : 0);
export const magnetR = (n) => 60 + 14 * n;
export const magnetA = (n) => 600 + 170 * n;
export const blastR = (n) => 50 + 14 * n;
export const floorBounces = (n) => (n > 0 ? 1 + Math.floor((n - 1) / 3) : 0);
export const wellDur = (n) => 1.6 + 0.3 * n;
export const wellR = (n) => 80 + 9 * n;
export const wellStr = (n) => 900 + 160 * n;
export const resoCount = (n) => 1 + Math.floor(n / 3);
export const resoRange = (n) => 110 + 8 * n;
export const zoneW = (n) => 56 + 8 * n;
export const zoneBonus = (n) => 600 * n;
export const zoneRefunds = (n) => Math.floor(n / 5);
export const ricoStep = (n) => 0.03 * n;
export const ricoCap = (n) => 0.15 * n;

const TIER_KO = ['', '청록', '+황금·파랑', '+빨강·진주', '+약점', '전 종류'];
const TIER_EN = ['', 'teal', '+gold, blue', '+red, pearl', '+weak', 'all kinds'];

// one-line numbers for the level being offered
export function upgStat(id, n, ko){
  const f1 = (v) => v.toFixed(1);
  switch (id){
    case 'pierce': return ko ? `관통 ${pierceCharges(n)}회/샷 · ${TIER_KO[pierceTier(n)]}` : `${pierceCharges(n)} pierces/shot · ${TIER_EN[pierceTier(n)]}`;
    case 'volt': return ko ? `${VOLT_INT[n]}타격마다 · 아크 ${voltArcs(n)}연쇄` : `every ${VOLT_INT[n]} hits · ${voltArcs(n)} arcs`;
    case 'split': return ko ? `최대 ${SPLIT_CAP[n]}구` : `up to ${SPLIT_CAP[n]} balls`;
    case 'magnet': return ko ? `범위 ${magnetR(n)} · 세기 ${magnetA(n)}` : `range ${magnetR(n)} · pull ${magnetA(n)}`;
    case 'blast': return ko ? `폭발 반경 ${blastR(n)}` : `blast radius ${blastR(n)}`;
    case 'reflect': return ko ? `샷당 ${floorBounces(n)}회 반사` : `${floorBounces(n)} rebound(s) per shot`;
    case 'well': return ko ? `${f1(wellDur(n))}초 · 반경 ${wellR(n)}` : `${f1(wellDur(n))}s · radius ${wellR(n)}`;
    case 'reso': return ko ? `${resoCount(n)}개 공명 · 거리 ${resoRange(n)}` : `${resoCount(n)} linked · range ${resoRange(n)}`;
    case 'zone': return ko ? `폭 ${zoneW(n)} · 보너스 ${zoneBonus(n)} · 환급 ${zoneRefunds(n)}회/단계` : `width ${zoneW(n)} · bonus ${zoneBonus(n)} · ${zoneRefunds(n)} refund(s)/stage`;
    case 'rico': return ko ? `벽 1회 +${Math.round(ricoStep(n) * 100)}% · 최대 +${Math.round(ricoCap(n) * 100)}%` : `+${Math.round(ricoStep(n) * 100)}% per wall · max +${Math.round(ricoCap(n) * 100)}%`;
  }
  return '';
}

// ---- permanent growth (pearls), Campaign mode only. All Lv10. ----
export const PERM_MAX = 10;
export const PERM_IDS = ['lungs', 'amp', 'hunter', 'vision', 'mine', 'lifeline', 'freeball', 'jelly', 'whale', 'opener', 'funnel', 'depth'];
const PERM_BASE = { lungs: 9, amp: 6, hunter: 4, vision: 6, mine: 5, lifeline: 8, freeball: 4, jelly: 4, whale: 3, opener: 4, funnel: 3, depth: 5 };
// price of the NEXT level (n = current level): base x (1 + 0.4n + 0.1n^2); Lv10 costs ~4.4 coins of base x... total ~56x base
export const permCost = (id, n) => Math.round(PERM_BASE[id] * (1 + 0.4 * n + 0.1 * n * n));
export const LUNG_BONUS = [0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3];
export const pearlGain = (stage, boss, mineLv) => Math.round((stage * 2 + (boss ? 8 : 0)) * (1 + 0.06 * mineLv));
export const permAmp = (n) => 1 + 0.05 * n;
export const permDepth = (n, stage) => 1 + Math.min(0.1 * n, 0.01 * n * Math.max(0, stage - 1));
export const permVisionChoices = (n) => (n >= 5 ? 1 : 0) + (n >= 10 ? 1 : 0);
export const permLifelineBalls = (n) => 1 + Math.ceil(n / 2);
export function permStat(id, n, ko){
  switch (id){
    case 'lungs': return ko ? `시작 구슬 +${LUNG_BONUS[n]}` : `+${LUNG_BONUS[n]} starting balls`;
    case 'amp': return ko ? `점수 +${5 * n}%` : `+${5 * n}% score`;
    case 'hunter': return ko ? `보스 보너스 +${(1000 * n).toLocaleString('en-US')}` : `+${(1000 * n).toLocaleString('en-US')} boss bonus`;
    case 'vision': return ko ? `리롤 ${n}회/판 · 선택지 +${permVisionChoices(n)}` : `${n} rerolls/run · +${permVisionChoices(n)} choices`;
    case 'mine': return ko ? `진주 +${6 * n}%` : `+${6 * n}% pearls`;
    case 'lifeline': return ko ? `게임 오버 시 1회 부활, 구슬 ${permLifelineBalls(n)}개` : `revive once with ${permLifelineBalls(n)} balls`;
    case 'freeball': return ko ? `무료 구슬 문턱 -${3 * n}%` : `free-ball threshold -${3 * n}%`;
    case 'jelly': return ko ? `방전 대상 ${5 + Math.floor(n / 2)}개` : `discharge hits ${5 + Math.floor(n / 2)}`;
    case 'whale': return ko ? `고래 x2 +${(0.5 * n).toFixed(1)}초` : `whale x2 +${(0.5 * n).toFixed(1)}s`;
    case 'opener': return ko ? `샷의 첫 페그 점수 +${30 * n}%` : `first peg of a shot +${30 * n}%`;
    case 'funnel': return ko ? `조개 반경 +${5 * n}% · 포획 +${300 * n}점` : `clam radius +${5 * n}% · catch +${300 * n}`;
    case 'depth': return ko ? `단계당 점수 +${n}% (최대 +${10 * n}%)` : `+${n}% score per stage (max +${10 * n}%)`;
  }
  return '';
}

// ---- pressure (수압): campaign difficulty that rises with the best stage reached ----
export const PRESSURE_MAX = 8;
export const pressureOf = (bestStage) => Math.min(PRESSURE_MAX, Math.floor((bestStage | 0) / 4));
export const pressureHpBonus = (p) => Math.floor(p / 3);
export const pressureBossSpeed = (p) => 1 + 0.06 * p;
export const pressurePearls = (p) => 1 + 0.08 * p;
// from P4, some plain pegs become 2-hit: (P-3) x 8% of them, picked by a stable per-peg hash
export const pressureHardPeg = (p, i) => p >= 4 && ((i * 2654435761) >>> 0) % 100 < (p - 3) * 8;
