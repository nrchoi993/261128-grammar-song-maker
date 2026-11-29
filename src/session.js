let cachedSession = null;
let sessionPromise;
let sessionCheckedAt = 0;
let sessionGeneration = 0;
const SESSION_CACHE_MS = 60000;

function clearSession() {
  sessionGeneration++;cachedSession=null;sessionCheckedAt=0;
  if(typeof window!=='undefined') window.dispatchEvent(new Event('gsm-teacher-session-ended'));
}
export async function remoteApi(action,payload={},{keepalive=false}={}) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),['ai','testApi'].includes(action)?58000:22000);
  try {
    const response=await fetch('/api',{
      method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
      body:JSON.stringify({...payload,action}),cache:'no-store',signal:controller.signal,keepalive,
    });
    let body;
    try {body=await response.json();} catch {
      throw Object.assign(new Error('사이트 서버가 올바른 응답을 보내지 않았습니다. Vercel의 API 배포 상태를 확인해 주세요.'),{code:'SITE_RESPONSE'});
    }
    if(!response.ok || !body.ok) {
      if(body.error?.code==='AUTH') clearSession();
      throw Object.assign(new Error(body.error?.message || '요청을 처리하지 못했습니다.'),{code:body.error?.code || 'SITE_SERVER',requestId:body.error?.requestId});
    }
    return body;
  } catch(error) {
    if(error.name==='AbortError') throw Object.assign(new Error('서버 응답 시간이 초과되었습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.'),{code:'NETWORK_TIMEOUT'});
    if(error instanceof TypeError) throw Object.assign(new Error('사이트 서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.'),{code:'SITE_NETWORK'});
    throw error;
  } finally {clearTimeout(timer);}
}
export async function teacherLogin(password) {
  const generation=++sessionGeneration;
  sessionPromise=undefined;
  const result=await remoteApi('teacherLogin',{password});
  if(generation!==sessionGeneration) throw Object.assign(new Error('로그인 상태가 변경되었습니다. 비밀번호를 다시 입력해 주세요.'),{code:'AUTH'});
  cachedSession=result;sessionCheckedAt=Date.now();
  return result;
}
export async function teacherLogout() {
  clearSession();sessionPromise=undefined;
  try {return await remoteApi('teacherLogout');}
  finally {clearSession();sessionPromise=undefined;}
}
export async function getTeacherSession({fresh=false}={}) {
  if(!fresh && cachedSession && Date.now()-sessionCheckedAt<SESSION_CACHE_MS) return cachedSession;
  if(sessionPromise) return sessionPromise;
  const generation=sessionGeneration;
  const pending=remoteApi('teacherSession').then(result=>{
    if(generation!==sessionGeneration)throw Object.assign(new Error('로그아웃한 세션입니다. 교사 비밀번호를 다시 입력해 주세요.'),{code:'AUTH'});
    cachedSession=result;sessionCheckedAt=Date.now();return result;
  }).finally(()=>{if(sessionPromise===pending)sessionPromise=undefined;});
  sessionPromise=pending;
  return pending;
}
