import {getTeacherSession,remoteApi} from './session.js';
import {isDemoMode,demoApi} from './demo.js';
import {configureRemote,localApi,previewApi} from './local.js';

configureRemote(remoteApi);
const teacherActions=new Set(['me','rooms','room','studentDetail','exportStudents','createRoom','createDemoRoom','toggleRoom','updateRoom','renameRoom','deleteRoom','importSubmissions','saveApiKey','removeApiKey','testApi','removeImportedStudent']);
const remoteActions=new Set(['health','teacherLogin','teacherLogout','teacherSession']);

export function isPreviewMode() {
  return typeof window !== 'undefined' && window.location.pathname.replace(/\/$/,'') === '/student' && new URLSearchParams(window.location.search).get('preview') === '1';
}
export function friendlyError(error) {
  return `${error?.message || '요청을 처리하지 못했습니다.'}${error?.code ? ` [${error.code}]` : ''}${error?.requestId ? ` · 문의번호 ${error.requestId}` : ''}`;
}
export async function api(action,payload={}) {
  if(isDemoMode()) {
    if(teacherActions.has(action) || ['demoReset','demoSetScenario'].includes(action)) await getTeacherSession();
    return demoApi(action,payload);
  }
  if(remoteActions.has(action)) return remoteApi(action,payload);
  if(teacherActions.has(action)) await getTeacherSession();
  if(isPreviewMode()) return previewApi(action,payload);
  return localApi(action,payload);
}
