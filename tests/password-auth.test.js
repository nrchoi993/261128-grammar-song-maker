import test from 'node:test';
import assert from 'node:assert/strict';
import {appSecret,passwordMatches,createTeacherSession,verifyTeacherSession,teacherCookie,assertSameOrigin,createMemoryLimiter,readCookie,SESSION_SECONDS} from '../server/password-auth.js';
import {createAiTicket,readAiTicket} from '../server/ai-ticket.js';
const env={APP_SECRET:'test-secret-that-is-long-and-unique-123456789',NODE_ENV:'production'};
const now=1800000000000;
const apiKey='test_gemini_key_with_at_least_20_chars';

test('initial teacher password is exactly 00000000 and environment can replace it',()=>{
  assert.equal(passwordMatches('00000000',env),true);
  assert.equal(passwordMatches('0000000',env),false);
  assert.equal(passwordMatches(' 00000000',env),false);
  assert.equal(passwordMatches('00000000',{...env,TEACHER_PASSWORD:'new-password'}),false);
  assert.equal(passwordMatches('new-password',{...env,TEACHER_PASSWORD:'new-password'}),true);
});
test('session requires a real stable server secret instead of missing or example values',()=>{
  for(const value of ['',undefined,'short','replace-with-a-long-random-secret-of-at-least-32-characters'])assert.throws(()=>appSecret({APP_SECRET:value}),{code:'CONFIG'});
  assert.equal(appSecret(env),env.APP_SECRET);
});
test('teacher session expires and rejects tampering, wrong secret and changed teacher password',()=>{
  const token=createTeacherSession(env,now);
  assert.equal(verifyTeacherSession(token,env,now+1).authenticated,true);
  assert.throws(()=>verifyTeacherSession(token,env,now+SESSION_SECONDS*1000),{code:'AUTH'});
  assert.throws(()=>verifyTeacherSession(token+'x',env,now),{code:'AUTH'});
  assert.throws(()=>verifyTeacherSession(token,{...env,APP_SECRET:'another-long-server-secret-1234567890123456'},now),{code:'AUTH'});
  assert.throws(()=>verifyTeacherSession(token,{...env,TEACHER_PASSWORD:'changed-password'},now),{code:'AUTH'});
  const decoded=JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString());
  assert.equal(decoded.password,undefined);assert.notEqual(decoded.passwordVersion,'00000000');
});
test('login cookies are HttpOnly, Secure in production, same-site and removable',()=>{
  const cookie=teacherCookie('abc.def',env);
  for(const required of ['HttpOnly','Secure','SameSite=Strict','Path=/'])assert.ok(cookie.includes(required));
  assert.equal(readCookie({headers:{cookie:'other=1; gsm_teacher=abc.def; last=2'}}),'abc.def');
  assert.ok(teacherCookie('',env,true).includes('Max-Age=0'));
});
test('same-origin mutation checks reject browser cross-site requests',()=>{
  assert.doesNotThrow(()=>assertSameOrigin({headers:{host:'school.example',origin:'https://school.example','x-forwarded-proto':'https'}},env));
  assert.throws(()=>assertSameOrigin({headers:{host:'school.example',origin:'https://evil.example','x-forwarded-proto':'https'}},env),{code:'ORIGIN'});
  assert.throws(()=>assertSameOrigin({headers:{'sec-fetch-site':'cross-site'}},env),{code:'ORIGIN'});
});
test('process-local rate limits expire without writing a datastore',()=>{
  const limit=createMemoryLimiter();
  limit('ip',2,1000,now);limit('ip',2,1000,now);
  assert.throws(()=>limit('ip',2,1000,now),{code:'RATE_LIMIT'});
  assert.doesNotThrow(()=>limit('ip',2,1000,now+1001));
});
test('opaque AI tickets do not expose the key and fail after expiry or modification',()=>{
  const sealed=createAiTicket({apiKey,model:'gemini-2.5-flash'},env,now);
  assert.ok(!sealed.aiTicket.includes(apiKey));
  assert.ok(!JSON.stringify(sealed).includes(apiKey));
  assert.deepEqual(readAiTicket(sealed.aiTicket,env,now+1),{apiKey,model:'gemini-2.5-flash',provider:'gemini'});
  const parts=sealed.aiTicket.split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);
  assert.throws(()=>readAiTicket(parts.join('.'),env,now),{code:'AI_TICKET_INVALID'});
  assert.throws(()=>readAiTicket(sealed.aiTicket,{...env,APP_SECRET:'another-long-server-secret-1234567890123456'},now),{code:'AI_TICKET_INVALID'});
  assert.throws(()=>readAiTicket(sealed.aiTicket,env,sealed.expiresAt),{code:'AI_TICKET_EXPIRED'});
});
