import {getTeacherSession,remoteApi} from './session.js';
import {isDemoMode,demoApi} from './demo.js';
import {configureRemote,localApi} from './local.js';

configureRemote(remoteApi);
const teacherActions=new Set(['me','rooms','room','studentDetail','exportStudents','createRoom','createDemoRoom','toggleRoom','updateRoom','importSubmissions','saveApiKey','testApi','removeImportedStudent']);
const remoteActions=new Set(['health','teacherLogin','teacherLogout','teacherSession']);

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
  return localApi(action,payload);
}
