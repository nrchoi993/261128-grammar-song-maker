import { remoteApi } from './session.js';

const TOKEN_KEY = 'gsm-student-v4';
let memoryToken = '';
/** The learner's device token. Kept in localStorage so the same browser reopens the same studio. */
export const studentToken = {
  get() { try { return window.localStorage.getItem(TOKEN_KEY) || memoryToken; } catch { return memoryToken; } },
  set(value) { memoryToken = value || ''; try { if (value) window.localStorage.setItem(TOKEN_KEY, value); else window.localStorage.removeItem(TOKEN_KEY); } catch { /* memory only */ } },
  clear() { this.set(''); },
};
const LEARNER = new Set(['heartbeat', 'studentMe', 'saveProgress', 'changePin', 'submitQuiz', 'quizAnswers', 'worksheetAnswers', 'ai', 'previewFill', 'previewReset']);

export function isPreviewMode() {
  return typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/student' && new URLSearchParams(window.location.search).get('preview') === '1';
}
export function previewRoomId() {
  return typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('room') || '';
}
export function friendlyError(error) {
  return `${error?.message || '요청을 처리하지 못했습니다.'}${error?.code ? ` [${error.code}]` : ''}${error?.requestId ? ` · 문의번호 ${error.requestId}` : ''}`;
}
export async function api(action, payload = {}, options = {}) {
  if (!LEARNER.has(action)) return remoteApi(action, payload, options);
  if (isPreviewMode()) return remoteApi(action, { ...payload, preview: true, roomId: previewRoomId() }, options);
  const token = studentToken.get();
  if (!token) throw Object.assign(new Error('참여 코드로 입장해 주세요.'), { code: 'NOT_JOINED' });
  try { return await remoteApi(action, { ...payload, token }, options); }
  catch (error) { if (error.code === 'NOT_JOINED') studentToken.clear(); throw error; }
}
