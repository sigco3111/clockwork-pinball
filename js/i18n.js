// i18n.js — KO/EN strings
export const STR = {
  ko: {
    title: '심해 핀볼',
    subtitle: '빛이 닿지 않는 곳의 탄막',
    seedLabel: '시드',
    seedHint: '비우면 무작위',
    start: '시작',
    sample: 'UI 샘플',
    stage: '단계',
    score: '점수',
    balls: '구슬',
    best: '최고',
    freeBall: '보너스 구슬 +1',
    stageClear: '단계 클리어',
    nextStage: '다음 단계',
    gameOver: '게임 오버',
    retry: '다시 하기',
    finalScore: '최종 점수',
    reachStage: '도달 단계',
    combo: '콤보',
    newBest: '신기록!',
    funnelCatch: '조개 포획!',
    jellyCharge: '전기 충전',
    discharge: '방전! 연쇄 감전',
    loading: '잠수 중…',
    langBtn: 'EN',
  },
  en: {
    title: 'ABYSSAL PINBALL',
    subtitle: 'ricochet where light dies',
    seedLabel: 'SEED',
    seedHint: 'blank = random',
    start: 'START',
    sample: 'UI SAMPLE',
    stage: 'STAGE',
    score: 'SCORE',
    balls: 'BALLS',
    best: 'BEST',
    freeBall: 'BONUS BALL +1',
    stageClear: 'STAGE CLEAR',
    nextStage: 'NEXT STAGE',
    gameOver: 'GAME OVER',
    retry: 'RETRY',
    finalScore: 'FINAL SCORE',
    reachStage: 'STAGE REACHED',
    combo: 'COMBO',
    newBest: 'NEW BEST!',
    funnelCatch: 'CLAM CATCH!',
    jellyCharge: 'CHARGE',
    discharge: 'DISCHARGE! chain shock',
    loading: 'Descending…',
    langBtn: '한글',
  },
};

let lang = localStorage.getItem('cp:lang') || 'ko';
export function t(key){ return (STR[lang] && STR[lang][key]) ?? STR.ko[key] ?? key; }
export function getLang(){ return lang; }
export function toggleLang(){
  lang = lang === 'ko' ? 'en' : 'ko';
  localStorage.setItem('cp:lang', lang);
  return lang;
}
