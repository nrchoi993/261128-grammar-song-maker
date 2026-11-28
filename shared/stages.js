export const STAGES = ['주제 찾기', '한국어 작사', '문법 고르기', '개념 학습지', '이해 퀴즈', '영어 작사', '노래 다듬기', '작품 제출'];
export const LAST_STAGE = STAGES.length - 1;
export const MIN_GRAMMAR = 2;
export const MAX_GRAMMAR = 5;
export const STAGE = Object.freeze({ THEME: 0, KOREAN: 1, GRAMMAR: 2, SHEET: 3, QUIZ: 4, ENGLISH: 5, POLISH: 6, SUBMIT: 7 });

/** Stage indexes of the previous 7-step version (v2) mapped onto the 8-step flow. */
export function migrateLegacyStage(stage) {
  if (!Number.isInteger(stage) || stage < 0) return 0;
  return stage >= 4 ? Math.min(LAST_STAGE, stage + 1) : stage;
}
