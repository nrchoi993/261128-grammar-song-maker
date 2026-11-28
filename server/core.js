import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export class AppError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
export function encryptionKey(env = process.env) {
  const value = env.API_KEY_ENCRYPTION_KEY || '';
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new AppError('CONFIG', '서버 암호화 키 설정을 확인해 주세요.', 503);
  return key;
}
export function encryptSecret(text, key) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}
export function decryptSecret(data, key) {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(data.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(data.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch { throw new AppError('CONFIG', '저장된 API 키를 열 수 없습니다. 교사가 API 키를 다시 저장해 주세요.', 503); }
}
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode(length = 8) { return Array.from(randomBytes(length), n => ALPHABET[n % ALPHABET.length]).join(''); }
export function newRecoveryCode() { return randomCode(20).match(/.{1,5}/g).join('-'); }
export function normalizeRecovery(code) { return String(code || '').replace(/[\s-]/g, '').toUpperCase(); }
export function hashRecovery(roomId, code, key) { return createHmac('sha256', key).update(`${roomId}:${normalizeRecovery(code)}`).digest('hex'); }
export function hashIdentifier(value, key) { return createHmac('sha256', key).update(String(value)).digest('hex'); }
export function textField(value, label, max, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw new AppError('VALIDATION', `${label} 입력 길이를 확인해 주세요.`);
  return value.trim();
}
export function validateTeacherClaims(claims, allowedEmails = '') {
  if (claims.role === 'student' || claims.firebase?.sign_in_provider !== 'google.com' || !claims.email_verified || !claims.email)
    throw new AppError('FORBIDDEN', '교사용 Google 계정으로 로그인해 주세요.', 403);
  const allowed = allowedEmails.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(claims.email.toLowerCase())) throw new AppError('FORBIDDEN', '교사 계정으로 등록되지 않은 이메일입니다.', 403);
  return claims;
}
export function lyricLines(text) { return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^\[[^\]]+\]$/.test(s)); }
export function lyricReady(text, korean = false) {
  const lines = lyricLines(text);
  return lines.length >= 4 && lines.length <= 16 && text.trim().length >= (korean ? 40 : 20) && text.length <= (korean ? 1000 : 2000);
}
export function progressRevision(current, expectedRevision, changed = true) {
  const revision = current.revision || 0;
  if (!changed) return revision;
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new AppError('PROGRESS_CONFLICT', '저장 기준 정보를 확인할 수 없습니다. 현재 입력을 복사한 뒤 학습 기록을 새로 불러와 주세요.', 409);
  if (expectedRevision !== revision) throw new AppError('PROGRESS_CONFLICT', '다른 기기에서 학습 기록이 변경되었습니다. 현재 입력을 복사한 뒤 최신 기록을 불러와 주세요.', 409);
  return revision + 1;
}
export function studentSummary(student) {
  const fields = ['id','roomId','number','name','stage','selectedGrammar','quizResults','songTitle','updatedAt','lastSeenAt','createdAt','theme'];
  return Object.fromEntries(fields.filter(field => student[field] !== undefined).map(field => [field,student[field]]));
}
export function sanitizeProgress(current, patch, curriculum) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('VALIDATION', '저장할 학습 내용을 확인해 주세요.');
  const allowed = new Set(['stage','theme','chat','koreanLyrics','selectedGrammar','englishLyrics','musicStyle','songTitle','finalLyrics','sunoUrl']);
  for (const field of Object.keys(patch)) if (!allowed.has(field)) throw new AppError('VALIDATION', '변경할 수 없는 학습 정보가 포함되어 있습니다.');
  const out = {};
  const limits = { theme:500, koreanLyrics:1000, englishLyrics:2000, musicStyle:500, songTitle:100, finalLyrics:5000, sunoUrl:500 };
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
    if (!Array.isArray(patch.selectedGrammar) || patch.selectedGrammar.length > 5 || new Set(patch.selectedGrammar).size !== patch.selectedGrammar.length || patch.selectedGrammar.some(id => !curriculum.some(unit => unit.id === id))) throw new AppError('VALIDATION', '문법은 제공된 항목에서 중복 없이 최대 5개 선택해 주세요.');
    out.selectedGrammar = [...patch.selectedGrammar];
  }
  const merged = { ...current, ...out };
  if ('stage' in patch) {
    if (!Number.isInteger(patch.stage) || patch.stage < 0 || patch.stage > 6 || patch.stage > (current.stage ?? 0) + 1) throw new AppError('PREREQUISITE', '현재 학습 단계부터 차례대로 진행해 주세요.');
    out.stage = patch.stage;
  }
  // Editing an earlier prerequisite also moves the learner back to the relevant step.
  let permitted = 0;
  if (merged.theme?.trim()) permitted = 1;
  if (permitted === 1 && lyricReady(merged.koreanLyrics || '', true)) permitted = 2;
  if (permitted === 2 && merged.selectedGrammar?.length >= 3) permitted = 3;
  if (permitted === 3 && merged.selectedGrammar.every(id => current.quizResults?.[id]?.passed === true)) permitted = 4;
  if (permitted === 4 && lyricReady(merged.englishLyrics || '')) permitted = 5;
  if (permitted === 5 && merged.finalLyrics?.trim()) permitted = 6;
  const target = out.stage ?? current.stage ?? 0;
  if ('stage' in patch && target > permitted) throw new AppError('PREREQUISITE', ['주제를 먼저 정해 주세요.','한국어 가사를 4~16줄, 40~1,000자로 작성해 주세요.','문법을 3~5개 선택해 주세요.','선택한 모든 문법 퀴즈에서 80점 이상을 받아 주세요.','영어 가사를 4~16줄 작성해 주세요.','최종 가사를 작성해 주세요.'][permitted] || '이전 단계를 완료해 주세요.');
  if (target > permitted) out.stage = permitted;
  return out;
}
export function gradeQuiz(unit, answers) {
  if (!unit || !Array.isArray(answers) || answers.length !== unit.quiz.length || answers.some((a,i) => !Number.isInteger(a) || a < 0 || a >= unit.quiz[i].options.length)) throw new AppError('VALIDATION', '모든 퀴즈의 답을 선택해 주세요.');
  const results = unit.quiz.map((q,i) => ({correct:q.answer === answers[i], answer:q.answer, explanation:q.explanation}));
  const score = Math.round(results.filter(x=>x.correct).length / results.length * 100);
  return { score, passed:score >= 80, results };
}
export function sanitizeCurriculum(units) {
  return units.map(unit => ({...unit, worksheet:{source:unit.worksheet.source,...(unit.worksheet.coverage?{coverage:unit.worksheet.coverage}:{}),items:unit.worksheet.items.map(({answer,explanation,...item})=>item)},quiz:unit.quiz.map(({answer,explanation,...q})=>q)}));
}
export function classifyUpstream(status) {
  if ([400,401,403].includes(status)) return new AppError('API_KEY', 'Gemini API 키의 유효성·권한·모델 설정을 확인해 주세요.', 502);
  if (status === 404) return new AppError('AI_MODEL', '설정한 AI 모델을 사용할 수 없습니다. 교사가 모델 이름을 확인해 주세요.', 502);
  if (status === 429) return new AppError('AI_QUOTA', 'Gemini API 사용 한도에 도달했습니다. 잠시 뒤 재시도하거나 교사에게 알려 주세요.', 429);
  return new AppError('AI_UNAVAILABLE', 'Google AI 서버가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.', 503);
}
