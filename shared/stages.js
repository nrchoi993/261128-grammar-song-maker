export const STAGES = ['주제 찾기', '한국어 작사', '문법 고르기', '개념 익히기', '이해 퀴즈', '영어 작사', '노래 다듬기', '노래 완성'];
export const LAST_STAGE = STAGES.length - 1;
export const MIN_GRAMMAR = 2;
export const MAX_GRAMMAR = 5;
export const STAGE = Object.freeze({ THEME: 0, KOREAN: 1, GRAMMAR: 2, SHEET: 3, QUIZ: 4, ENGLISH: 5, POLISH: 6, SUBMIT: 7 });
/** 주제 대화가 이만큼 오가면 AI가 ‘내 노래의 주제와 분위기’를 채워 줘요. */
export const THEME_AFTER_TURNS = 3;

/** Stage indexes of the previous 7-step version (v2) mapped onto the 8-step flow. */
export function migrateLegacyStage(stage) {
  if (!Number.isInteger(stage) || stage < 0) return 0;
  return stage >= 4 ? Math.min(LAST_STAGE, stage + 1) : stage;
}
