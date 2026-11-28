import { auth } from './firebase.js';

const messages = {
  'auth/popup-blocked': '로그인 팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 눌러 주세요.',
  'auth/popup-closed-by-user': '로그인 창이 닫혔습니다. 다시 로그인할 수 있습니다.',
  'auth/unauthorized-domain': 'Firebase Authentication의 승인된 도메인에 이 사이트 주소를 추가해 주세요.',
  'auth/network-request-failed': '로그인 서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.',
};
export function friendlyError(error) {
  return `${messages[error.code] || error.message || '요청을 처리하지 못했습니다.'}${error.code ? ` [${error.code}]` : ''}${error.requestId ? ` · 문의번호 ${error.requestId}` : ''}`;
}
export async function api(action, payload = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), action === 'ai' || action === 'testApi' ? 57000 : 22000);
  try {
    const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
    const response = await fetch('/api', {
      method: 'POST',
      headers: {'Content-Type':'application/json', ...(token ? {Authorization:`Bearer ${token}`} : {})},
      body: JSON.stringify({ ...payload, action }), signal: controller.signal,
      cache: 'no-store',
    });
    let body;
    try { body = await response.json(); } catch {
      throw Object.assign(new Error('사이트 서버가 올바른 응답을 보내지 않았습니다. Vercel Functions 배포 상태를 확인해 주세요.'), {code:'SITE_RESPONSE'});
    }
    if (!response.ok || !body.ok) {
      throw Object.assign(new Error(body.error?.message || '요청 처리에 실패했습니다.'), {code:body.error?.code || 'SITE_SERVER',requestId:body.error?.requestId});
    }
    return body;
  } catch(error) {
    if(error.name === 'AbortError') throw Object.assign(new Error('요청 시간이 초과되었습니다. 저장 상태를 확인한 뒤 다시 시도해 주세요.'),{code:'NETWORK_TIMEOUT'});
    if(error instanceof TypeError) throw Object.assign(new Error('사이트에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.'),{code:'SITE_NETWORK'});
    throw error;
  } finally { clearTimeout(timeout); }
}
