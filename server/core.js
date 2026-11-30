import { STAGE, LAST_STAGE, MIN_GRAMMAR, MAX_GRAMMAR, CHAT_TURN_BLOCK, CHAT_MAX_TURNS, chatTurnsOf } from '../shared/stages.js';
import { grammarCheckPassed } from '../shared/grammar-check.js';

export class AppError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
export function textField(value, label, max, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw new AppError('VALIDATION', `${label} 입력 길이를 확인해 주세요.`);
  return value.trim();
}
export function lyricLines(text) { return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^\[[^\]]+\]$/.test(s)); }
export function lyricReady(text, korean = false) {
  const lines = lyricLines(text);
  const value = String(text || '');
  return lines.length >= 4 && lines.length <= 16 && value.trim().length >= (korean ? 40 : 20) && value.length <= (korean ? 1000 : 2000);
}
export function progressRevision(current, expectedRevision, changed = true) {
  const revision = current.revision || 0;
  if (!changed) return revision;
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new AppError('PROGRESS_CONFLICT', '저장 기준 정보를 확인할 수 없습니다. 현재 입력을 복사한 뒤 학습 기록을 새로 불러와 주세요.', 409);
  if (expectedRevision !== revision) throw new AppError('PROGRESS_CONFLICT', '다른 창에서 학습 기록이 변경되었습니다. 현재 입력을 복사한 뒤 최신 기록을 불러와 주세요.', 409);
  return revision + 1;
}
/** Small per-student row for the teacher's live board. */
export function studentSummary(student) {
  const fields = ['id','roomId','number','name','stage','selectedGrammar','conceptSeen','quizResults','songTitle','sunoUrl','updatedAt','createdAt','isDemo','helpMode','stageUnlock'];
  const out = Object.fromEntries(fields.filter(field => student[field] !== undefined).map(field => [field, student[field]]));
  out.grammarPassed = grammarCheckPassed(student);
  out.coachRounds = (student.coach || []).length;
  out.grammarMethod = student.grammarCheck?.method || '';
  out.ready = permittedStage(student);
  return out;
}
/** Learner view of the record (the PIN hash never leaves the server). */
export function publicStudent(student) {
  if (!student) return student;
  const { pinHash, pinChanged, lineChecks, ...rest } = student;
  return rest;
}

const STAGE_MESSAGES = [
  '주제를 먼저 정해 주세요.',
  '한국어 가사를 4~16줄, 40~1,000자로 작성해 주세요.',
  `문법을 ${MIN_GRAMMAR}~${MAX_GRAMMAR}개 선택해 주세요.`,
  '고른 문법의 개념 슬라이드를 끝까지 넘겨 보세요.',
  '선택한 모든 문법 퀴즈에서 80점 이상을 받아 주세요.',
  '영어 가사에 고른 문법을 바르게 넣고 문법 점검을 통과해 주세요.',
  '노래 제목과 최종 가사를 작성해 주세요.',
];

/** The furthest stage the record has earned. */
export function permittedStage(student) {
  const selected = student.selectedGrammar || [];
  let permitted = STAGE.THEME;
  if (student.theme?.trim()) permitted = STAGE.KOREAN;
  if (permitted === STAGE.KOREAN && lyricReady(student.koreanLyrics || '', true)) permitted = STAGE.GRAMMAR;
  if (permitted === STAGE.GRAMMAR && selected.length >= MIN_GRAMMAR) permitted = STAGE.SHEET;
  if (permitted === STAGE.SHEET && selected.every(id => (student.conceptSeen || []).includes(id))) permitted = STAGE.QUIZ;
  if (permitted === STAGE.QUIZ && selected.every(id => student.quizResults?.[id]?.passed === true)) permitted = STAGE.ENGLISH;
  if (permitted === STAGE.ENGLISH && lyricReady(student.englishLyrics || '') && grammarCheckPassed(student)) permitted = STAGE.POLISH;
  if (permitted === STAGE.POLISH && student.finalLyrics?.trim() && student.songTitle?.trim()) permitted = STAGE.SUBMIT;
  return permitted;
}
export function stageMessage(permitted) { return STAGE_MESSAGES[permitted] || '이전 단계를 완료해 주세요.'; }

/**
 * Validate an editable patch. With free=true (teacher preview) learners may jump to any stage.
 */
export function sanitizeProgress(current, patch, curriculum, { free = false } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('VALIDATION', '저장할 학습 내용을 확인해 주세요.');
  const allowed = new Set(['stage','theme','themeAuto','chatMode','chat','chatOptions','chatTurns','chatLimit','koreanLyrics','selectedGrammar','conceptSeen','englishLyrics','musicStyle','songTitle','finalLyrics','sunoUrl','chorus','bridge','songParts','helpMode']);
  for (const field of Object.keys(patch)) if (!allowed.has(field)) throw new AppError('VALIDATION', '변경할 수 없는 학습 정보가 포함되어 있습니다.');
  const out = {};
  const limits = { theme:500, koreanLyrics:1000, englishLyrics:2000, musicStyle:1000, songTitle:100, finalLyrics:5000, sunoUrl:500, chorus:600, bridge:600 };
  for (const [field, max] of Object.entries(limits)) if (field in patch) out[field] = textField(patch[field], field, max);
  if ('themeAuto' in patch) out.themeAuto = patch.themeAuto === true;
  if ('helpMode' in patch) {
    if (!['', 'high', 'mid', 'low'].includes(patch.helpMode)) throw new AppError('VALIDATION', '도움 단계를 확인해 주세요.');
    out.helpMode = patch.helpMode;
  }
  if ('songParts' in patch) {
    const parts = patch.songParts;
    if (!parts || typeof parts !== 'object' || Array.isArray(parts)) throw new AppError('VALIDATION', '노래 구성을 확인해 주세요.');
    out.songParts = { intro: parts.intro === true, outro: parts.outro === true };
  }
  if ('chatMode' in patch) {
    if (!['', 'friend', 'kind', 'producer'].includes(patch.chatMode)) throw new AppError('VALIDATION', '대화 모드를 다시 골라 주세요.');
    out.chatMode = patch.chatMode;
  }
  if ('chatTurns' in patch) {
    if (patch.chatTurns !== 0) throw new AppError('VALIDATION', '대화 횟수는 처음부터 다시 시작할 때만 바꿀 수 있어요.');
    out.chatTurns = 0;
  }
  if ('chatLimit' in patch) {
    const value = patch.chatLimit;
    const turns = 'chatTurns' in out ? 0 : chatTurnsOf(current);
    if (!Number.isInteger(value) || value % CHAT_TURN_BLOCK || value < CHAT_TURN_BLOCK || value > CHAT_MAX_TURNS || value > turns + CHAT_TURN_BLOCK) throw new AppError('VALIDATION', '대화는 8번씩 이어갈 수 있어요.');
    out.chatLimit = value;
  }
  if ('chatOptions' in patch) {
    if (!Array.isArray(patch.chatOptions) || patch.chatOptions.length > 3) throw new AppError('VALIDATION', '대화 선택지 형식을 확인해 주세요.');
    out.chatOptions = patch.chatOptions.map(option => textField(option, '선택지', 60, 1));
  }
  if (out.sunoUrl && !/^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(out.sunoUrl)) throw new AppError('VALIDATION', 'Suno 노래 공유 링크(https://suno.com/song/... 또는 /s/...)를 입력해 주세요.');
  if ('chat' in patch) {
    if (!Array.isArray(patch.chat) || patch.chat.length > 40) throw new AppError('VALIDATION', '대화는 최대 40개까지 저장됩니다.');
    out.chat = patch.chat.map(message => {
      if (!message || !['user','assistant'].includes(message.role)) throw new AppError('VALIDATION', '대화 형식을 확인해 주세요.');
      return { role:message.role, content:textField(message.content, '대화', 1500, 1) };
    });
  }
  const ids = (field, max) => {
    const value = patch[field];
    if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length || value.some(id => !curriculum.some(unit => unit.id === id))) throw new AppError('VALIDATION', `문법은 제공된 항목에서 중복 없이 최대 ${MAX_GRAMMAR}개 선택해 주세요.`);
    return [...value];
  };
  if ('selectedGrammar' in patch) out.selectedGrammar = ids('selectedGrammar', MAX_GRAMMAR);
  if ('conceptSeen' in patch) out.conceptSeen = ids('conceptSeen', curriculum.length);
  if ('stage' in patch) {
    if (!Number.isInteger(patch.stage) || patch.stage < 0 || patch.stage > LAST_STAGE) throw new AppError('PREREQUISITE', '현재 학습 단계부터 차례대로 진행해 주세요.');
    if (!free && patch.stage > (current.stage ?? 0) + 1) throw new AppError('PREREQUISITE', '현재 학습 단계부터 차례대로 진행해 주세요.');
    out.stage = patch.stage;
  }
  if (free) return out;
  // Editing an earlier prerequisite also moves the learner back to the relevant step.
  const permitted = permittedStage({ ...current, ...out });
  const target = out.stage ?? current.stage ?? 0;
  if ('stage' in patch && target > permitted) throw new AppError('PREREQUISITE', stageMessage(permitted));
  if (target > permitted) out.stage = permitted;
  return out;
}

/** Public view of the curriculum: answers and explanations stay out until a learner submits. */
export function sanitizeCurriculum(units) {
  return units.map(({ worksheet, quiz, ...unit }) => ({
    ...unit,
    worksheet: { source: worksheet.source, ...(worksheet.coverage ? { coverage: worksheet.coverage } : {}), count: worksheet.items.length },
    quiz: quiz.map(({ answer, explanation, ...question }) => question),
  }));
}

export function classifyUpstream(status, provider = 'AI') {
  if ([401,403].includes(status)) return new AppError('API_KEY', `${provider} API 키의 유효성·권한을 확인해 주세요.`, 502);
  if (status === 400) return new AppError('API_REQUEST', `${provider}가 요청을 거절했습니다. 모델 이름과 계정의 사용 가능 여부를 확인해 주세요.`, 502);
  if (status === 404) return new AppError('AI_MODEL', '설정한 AI 모델을 사용할 수 없습니다. 교사가 모델 이름을 확인해 주세요.', 502);
  if (status === 429) return new AppError('AI_QUOTA', `${provider} API 사용 한도에 도달했습니다. 잠시 뒤 재시도하거나 교사에게 알려 주세요.`, 429);
  return new AppError('AI_UNAVAILABLE', `${provider} 서버가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.`, 503);
}
