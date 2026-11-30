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
/** 주제 대화: 최소 3번, 한 묶음 최대 8번. 8번째에 더 이어갈지 묻고, 이어가면 8번씩 더(최대 40번). */
export const CHAT_MIN_TURNS = THEME_AFTER_TURNS;
export const CHAT_TURN_BLOCK = 8;
export const CHAT_MAX_TURNS = 40;
export const chatLimitOf = student => Math.min(CHAT_MAX_TURNS, Math.max(CHAT_TURN_BLOCK, Number(student?.chatLimit) || CHAT_TURN_BLOCK));
export const chatTurnsOf = student => Number.isInteger(student?.chatTurns) ? student.chatTurns : (student?.chat || []).filter(message => message.role === 'user').length;

/** 영어 작사 도움 단계: high 많이 · mid 보통 · low 조금 */
export const HELP_MODES = ['high', 'mid', 'low'];
/** The last stage (index) this learner may open: the room setting, raised for one learner by the teacher. */
export function stageLimitOf(room, student) {
  const roomMax = Number.isInteger(room?.maxStage) ? room.maxStage : LAST_STAGE;
  const own = Number.isInteger(student?.stageUnlock) ? student.stageUnlock : -1;
  return Math.min(LAST_STAGE, Math.max(roomMax, own));
}
