import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {appSecret} from './password-auth.js';
import {AppError,textField} from './core.js';
import {DEFAULT_MODEL,validateModel} from './gemini.js';
const PURPOSE='grammar-song-maker:class-ai:v2';
function key(env){return createHash('sha256').update(PURPOSE).update('\0').update(appSecret(env)).digest();}
function checkedApiKey(value){const apiKey=textField(value,'Gemini API 키',200,20);if(!/^[A-Za-z0-9_-]+$/.test(apiKey))throw new AppError('VALIDATION','Gemini API 키 형식을 확인해 주세요.');return apiKey;}
export function createAiTicket({apiKey,model=DEFAULT_MODEL},env=process.env,now=Date.now()) {
  const days=Number(env.AI_TICKET_DAYS||30),lifetime=Number.isInteger(days)&&days>=1&&days<=90?days:30;
  const expiresAt=now+lifetime*86400000;
  const payload=JSON.stringify({v:2,purpose:PURPOSE,apiKey:checkedApiKey(apiKey),model:validateModel(model),iat:now,exp:expiresAt});
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(env),iv);cipher.setAAD(Buffer.from(PURPOSE));
  const ciphertext=Buffer.concat([cipher.update(payload,'utf8'),cipher.final()]);
  return {aiTicket:`v2.${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`,model:validateModel(model),expiresAt,hasApiKey:true};
}
export function readAiTicket(ticket,env=process.env,now=Date.now()) {
  const encryptionKey=key(env);let payload;
  try {
    if(typeof ticket!=='string'||ticket.length>3000)throw new Error();
    const [version,ivText,ciphertextText,tagText,...extra]=ticket.split('.');
    if(version!=='v2'||extra.length||!ivText||!ciphertextText||!tagText)throw new Error();
    const iv=Buffer.from(ivText,'base64url'),tag=Buffer.from(tagText,'base64url');
    if(iv.length!==12||tag.length!==16)throw new Error();
    const decipher=createDecipheriv('aes-256-gcm',encryptionKey,iv);decipher.setAAD(Buffer.from(PURPOSE));decipher.setAuthTag(tag);
    payload=JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertextText,'base64url')),decipher.final()]).toString('utf8'));
    if(payload.v!==2||payload.purpose!==PURPOSE||!Number.isFinite(payload.exp)||!Number.isFinite(payload.iat)||payload.iat>now+60000)throw new Error();
    checkedApiKey(payload.apiKey);validateModel(payload.model);
  } catch {throw new AppError('AI_TICKET_INVALID','AI 수업 설정을 확인할 수 없습니다. 교사에게 새 수업 링크를 요청해 주세요.',401);}
  if(payload.exp<=now)throw new AppError('AI_TICKET_EXPIRED','AI 수업 설정의 사용 기간이 지났습니다. 교사가 API 키를 다시 등록하고 새 링크를 공유해 주세요.',409);
  return {apiKey:payload.apiKey,model:payload.model};
}
export function aiCredential(ticket,env=process.env,now=Date.now()) {
  if(ticket)return readAiTicket(ticket,env,now);
  if(env.GEMINI_API_KEY)return {apiKey:checkedApiKey(env.GEMINI_API_KEY),model:validateModel(env.GEMINI_DEFAULT_MODEL||DEFAULT_MODEL)};
  throw new AppError('API_KEY_MISSING','AI 설정이 없는 수업입니다. 교사에게 API 키를 등록한 수업 링크를 요청해 주세요.',409);
}
