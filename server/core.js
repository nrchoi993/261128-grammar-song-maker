import { parseSheetLine } from '../shared/grading.js';
import { STAGE, LAST_STAGE, MIN_GRAMMAR, MAX_GRAMMAR } from '../shared/stages.js';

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
export function studentSummary(student) {
  const fields = ['id','roomId','number','name','stage','selectedGrammar','quizResults','sheetResults','songTitle','updatedAt','lastSeenAt','createdAt','theme'];
  return Object.fromEntries(fields.filter(field => student[field] !== undefined).map(field => [field,student[field]]));
}

const STAGE_MESSAGES = [
  '주제를 먼저 정해 주세요.',
  '한국어 가사를 4~16줄, 40~1,000자로 작성해 주세요.',
  `문법을 ${MIN_GRAMMAR}~${MAX_GRAMMAR}개 선택해 주세요.`,
  '선택한 모든 문법의 개념 학습지를 완성해 주세요.',
  '선택한 모든 문법 퀴즈에서 80점 이상을 받아 주세요.',
  '영어 가사를 4~16줄 작성해 주세요.',
  '최종 가사와 노래 제목을 작성해 주세요.',
];

/** The furthest stage the record has earned. */
export function permittedStage(student) {
  const selected = student.selectedGrammar || [];
  let permitted = STAGE.THEME;
  if (student.theme?.trim()) permitted = STAGE.KOREAN;
  if (permitted === STAGE.KOREAN && lyricReady(student.koreanLyrics || '', true)) permitted = STAGE.GRAMMAR;
  if (permitted === STAGE.GRAMMAR && selected.length >= MIN_GRAMMAR) permitted = STAGE.SHEET;
  if (permitted === STAGE.SHEET && selected.every(id => student.sheetResults?.[id]?.completed === true)) permitted = STAGE.QUIZ;
  if (permitted === STAGE.QUIZ && selected.every(id => student.quizResults?.[id]?.passed === true)) permitted = STAGE.ENGLISH;
  if (permitted === STAGE.ENGLISH && lyricReady(student.englishLyrics || '')) permitted = STAGE.POLISH;
  if (permitted === STAGE.POLISH && student.finalLyrics?.trim() && student.songTitle?.trim()) permitted = STAGE.SUBMIT;
  return permitted;
}
export function stageMessage(permitted) { return STAGE_MESSAGES[permitted] || '이전 단계를 완료해 주세요.'; }

function sanitizeSheetAnswers(value, curriculum) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 16) throw new AppError('VALIDATION', '학습지 답안 형식을 확인해 주세요.');
  return Object.fromEntries(Object.entries(value).map(([id, answers]) => {
    if (!curriculum.some(unit => unit.id === id) || !Array.isArray(answers) || answers.length > 120) throw new AppError('VALIDATION', '학습지 답안 형식을 확인해 주세요.');
    return [id, answers.map(item => {
      if (item === null || item === undefined) return '';
      if (Number.isInteger(item) && item >= 0 && item < 10) return item;
      if (typeof item === 'string' && item.length <= 300) return item;
      throw new AppError('VALIDATION', '학습지 답안 형식을 확인해 주세요.');
    })];
  }));
}

/**
 * Validate an editable patch. With free=true (teacher preview) learners may jump to any stage.
 */
export function sanitizeProgress(current, patch, curriculum, { free = false } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('VALIDATION', '저장할 학습 내용을 확인해 주세요.');
  const allowed = new Set(['stage','theme','chat','koreanLyrics','selectedGrammar','englishLyrics','musicStyle','songTitle','finalLyrics','sunoUrl','sheetAnswers']);
  for (const field of Object.keys(patch)) if (!allowed.has(field)) throw new AppError('VALIDATION', '변경할 수 없는 학습 정보가 포함되어 있습니다.');
  const out = {};
  const limits = { theme:500, koreanLyrics:1000, englishLyrics:2000, musicStyle:1000, songTitle:100, finalLyrics:5000, sunoUrl:500 };
  for (const [field, max] of Object.entries(limits)) if (field in patch) out[field] = textField(patch[field], field, max);
  if (out.sunoUrl && !/^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(out.sunoUrl)) throw new AppError('VALIDATION', 'Suno 노래 공유 링크(https://suno.com/song/... 또는 /s/...)를 입력해 주세요.');
  if ('chat' in patch) {
    if (!Array.isArray(patch.chat) || patch.chat.length > 40) throw new AppError('VALIDATION', '대화는 최대 40개까지 저장됩니다.');
    out.chat = patch.chat.map(message => {
      if (!message || !['user','assistant'].includes(message.role)) throw new AppError('VALIDATION', '대화 형식을 확인해 주세요.');
      return { role:message.role, content:textField(message.content, '대화', 1500, 1) };
    });
  }
  if ('selectedGrammar' in patch) {
    if (!Array.isArray(patch.selectedGrammar) || patch.selectedGrammar.length > MAX_GRAMMAR || new Set(patch.selectedGrammar).size !== patch.selectedGrammar.length || patch.selectedGrammar.some(id => !curriculum.some(unit => unit.id === id))) throw new AppError('VALIDATION', `문법은 제공된 항목에서 중복 없이 최대 ${MAX_GRAMMAR}개 선택해 주세요.`);
    out.selectedGrammar = [...patch.selectedGrammar];
  }
  if ('sheetAnswers' in patch) out.sheetAnswers = { ...(current.sheetAnswers || {}), ...sanitizeSheetAnswers(patch.sheetAnswers, curriculum) };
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
  return units.map(unit => ({
    ...unit,
    worksheet: { source: unit.worksheet.source, ...(unit.worksheet.coverage ? { coverage: unit.worksheet.coverage } : {}), count: unit.worksheet.items.length },
    sheet: unit.sheet && {
      source: unit.sheet.source,
      sections: unit.sheet.sections.map(section => ({
        title: section.title,
        lines: section.lines.map(line => ({
          id: line.id,
          segments: parseSheetLine(line.text).map(segment => segment.type === 'input' ? { type: 'input', hint: segment.hint, size: Math.max(...segment.answers.map(answer => answer.length)), ko: segment.answers.some(answer => /[가-힣]/.test(answer)) } : segment.type === 'select' ? { type: 'select', options: segment.options } : segment),
        })),
      })),
    },
    quiz: unit.quiz.map(({ answer, answers, explanation, ...question }) => question),
  }));
}

export function classifyUpstream(status, provider = 'AI') {
  if ([401,403].includes(status)) return new AppError('API_KEY', `${provider} API 키의 유효성·권한을 확인해 주세요.`, 502);
  if (status === 400) return new AppError('API_REQUEST', `${provider}가 요청을 거절했습니다. 모델 이름과 계정의 사용 가능 여부를 확인해 주세요.`, 502);
  if (status === 404) return new AppError('AI_MODEL', '설정한 AI 모델을 사용할 수 없습니다. 교사가 모델 이름을 확인해 주세요.', 502);
  if (status === 429) return new AppError('AI_QUOTA', `${provider} API 사용 한도에 도달했습니다. 잠시 뒤 재시도하거나 교사에게 알려 주세요.`, 429);
  return new AppError('AI_UNAVAILABLE', `${provider} 서버가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.`, 503);
}
