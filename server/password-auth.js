import {createHash,createHmac,timingSafeEqual,scryptSync,randomBytes} from 'node:crypto';
import {AppError} from './core.js';
export const COOKIE_NAME='gsm_teacher';
export const SESSION_SECONDS=12*60*60;
export function appSecret(env=process.env) {
  const secret=env.APP_SECRET;
  if(typeof secret!=='string'||Buffer.byteLength(secret,'utf8')<32||secret.length>4096||/^(?:replace-|your-|generate-|change[-_]?me)/i.test(secret)) throw new AppError('CONFIG','Vercel에 직접 생성한 32자 이상의 APP_SECRET을 설정한 뒤 다시 배포해 주세요.',503);
  return secret;
}
export function teacherPassword(env=process.env) {return env.TEACHER_PASSWORD||'00000000';}
export const PASSWORD_MIN=8;
/** stored: {salt,hash,updatedAt} saved in the class store after the teacher changes the password. */
export function passwordMatches(value,env=process.env,stored=null) {
  if(typeof value!=='string'||value.length>200)return false;
  if(stored?.salt&&stored?.hash){
    const expected=Buffer.from(stored.hash,'base64url');
    const actual=scryptSync(value,Buffer.from(stored.salt,'base64url'),expected.length||32);
    return expected.length===actual.length&&timingSafeEqual(expected,actual);
  }
  const digest=item=>createHash('sha256').update(item).digest();
  return timingSafeEqual(digest(value),digest(teacherPassword(env)));
}
export function hashPassword(value,now=Date.now()) {
  if(typeof value!=='string'||value.length<PASSWORD_MIN||value.length>64||!/\S/.test(value))throw new AppError('VALIDATION',`새 비밀번호는 ${PASSWORD_MIN}~64자로 입력해 주세요.`);
  const salt=randomBytes(16);
  return {salt:salt.toString('base64url'),hash:scryptSync(value,salt,32).toString('base64url'),updatedAt:now};
}
function signingKey(env){return createHmac('sha256',appSecret(env)).update('grammar-song-maker:teacher-session:v2').digest();}
function signature(value,env){return createHmac('sha256',signingKey(env)).update(value).digest('base64url');}
export function passwordVersion(env,stored=null){return createHmac('sha256',signingKey(env)).update(stored?.hash?`stored:${stored.hash}:${stored.updatedAt}`:`password:${teacherPassword(env)}`).digest('base64url');}
function safeEqual(one,two){const a=Buffer.from(one),b=Buffer.from(two);return a.length===b.length&&timingSafeEqual(a,b);}
export function createTeacherSession(env=process.env,now=Date.now(),stored=null) {
  const payload=Buffer.from(JSON.stringify({v:2,role:'teacher',iat:now,exp:now+SESSION_SECONDS*1000,passwordVersion:passwordVersion(env,stored)})).toString('base64url');
  return `${payload}.${signature(payload,env)}`;
}
export function verifyTeacherSession(token,env=process.env,now=Date.now(),stored=null) {
  appSecret(env);
  try {
    if(typeof token!=='string'||token.length>2000)throw new Error();
    const parts=token.split('.');
    if(parts.length!==2||!safeEqual(parts[1],signature(parts[0],env)))throw new Error();
    const claims=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
    if(claims.v!==2||claims.role!=='teacher'||!Number.isFinite(claims.exp)||!Number.isFinite(claims.iat)||claims.iat>now+60000||claims.exp<=now||claims.exp-claims.iat>SESSION_SECONDS*1000||claims.passwordVersion!==passwordVersion(env,stored))throw new Error();
    return {id:'teacher',uid:'teacher',authenticated:true,expiresAt:claims.exp};
  } catch {throw new AppError('AUTH','교사 비밀번호를 입력해 로그인해 주세요.',401);}
}
export function readCookie(req,name=COOKIE_NAME) {
  const pair=String(req.headers?.cookie||'').split(';').map(part=>part.trim()).find(part=>part.startsWith(`${name}=`));
  if(!pair)return '';
  try{return decodeURIComponent(pair.slice(name.length+1));}catch{return '';}
}
export function requireTeacher(req,env=process.env,now=Date.now(),stored=null){return verifyTeacherSession(readCookie(req),env,now,stored);}
export function teacherCookie(token,env=process.env,clear=false) {
  const secure=env.NODE_ENV==='production'||Boolean(env.VERCEL);
  return `${COOKIE_NAME}=${clear?'':encodeURIComponent(token)}; Path=/; Max-Age=${clear?0:SESSION_SECONDS}; HttpOnly; SameSite=Strict${secure?'; Secure':''}${clear?'; Expires=Thu, 01 Jan 1970 00:00:00 GMT':''}`;
}
export function assertSameOrigin(req,env=process.env) {
  if(String(req.headers?.['sec-fetch-site']||'').toLowerCase()==='cross-site')throw new AppError('ORIGIN','이 사이트에서 다시 요청해 주세요.',403);
  const origin=req.headers?.origin;
  if(!origin)return;
  const host=String(req.headers?.host||'').toLowerCase();
  const proto=String(req.headers?.['x-forwarded-proto']||(env.VERCEL?'https':'http')).split(',')[0].trim();
  let expected,received;
  try{expected=new URL(env.APP_ORIGIN||`${proto}://${host}`).origin;received=new URL(origin).origin;}catch{throw new AppError('ORIGIN','요청한 사이트 주소를 확인할 수 없습니다.',403);}
  if(received!==expected)throw new AppError('ORIGIN','다른 사이트에서의 요청은 허용하지 않습니다.',403);
}
// This short-lived process-local limiter does not persist any learning records.
/** Signed device token that keeps a learner signed in on the same browser until they press ‘나가기’. */
function studentKey(env){return createHmac('sha256',appSecret(env)).update('grammar-song-maker:student-token:v4').digest();}
export function createStudentToken({sid,rid},env=process.env,now=Date.now()) {
  const payload=Buffer.from(JSON.stringify({v:4,sid,rid,iat:now})).toString('base64url');
  return `${payload}.${createHmac('sha256',studentKey(env)).update(payload).digest('base64url')}`;
}
export function readStudentToken(token,env=process.env) {
  try {
    if(typeof token!=='string'||token.length>600)throw new Error();
    const [payload,sig,...rest]=token.split('.');
    if(rest.length||!payload||!sig||!safeEqual(sig,createHmac('sha256',studentKey(env)).update(payload).digest('base64url')))throw new Error();
    const claims=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    if(claims.v!==4||typeof claims.sid!=='string'||typeof claims.rid!=='string')throw new Error();
    return {sid:claims.sid,rid:claims.rid};
  } catch {throw new AppError('NOT_JOINED','작업실 정보가 만료되었어요. 참여 코드나 식별 번호로 다시 들어와 주세요.',401);}
}
export function createMemoryLimiter() {
  const entries=new Map();
  return (key,maximum,windowMs,now=Date.now())=>{
    if(entries.size>=2000)for(const [id,entry]of entries)if(entry.resetAt<=now)entries.delete(id);
    if(entries.size>=4000&&!entries.has(key))throw new AppError('RATE_LIMIT','요청이 많습니다. 잠시 후 다시 시도해 주세요.',429);
    let entry=entries.get(key);
    if(!entry||entry.resetAt<=now){entry={count:0,resetAt:now+windowMs};entries.set(key,entry);}
    if(entry.count>=maximum)throw new AppError('RATE_LIMIT','요청이 많습니다. 잠시 후 다시 시도해 주세요.',429);
    entry.count++;
  };
}
