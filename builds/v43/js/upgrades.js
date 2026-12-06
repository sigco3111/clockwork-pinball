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
