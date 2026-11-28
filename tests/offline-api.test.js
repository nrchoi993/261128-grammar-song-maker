import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHandler} from '../api/index.js';
const env={APP_SECRET:'test-secret-that-is-long-and-unique-123456789',NODE_ENV:'production'};
const now=1800000000000;
const apiKey='test_gemini_key_with_at_least_20_chars';
function request(handler,body,{cookie,origin='https://school.example',headers={},method='POST'}={}){
  const response={headers:{},statusCode:200,setHeader(key,value){this.headers[key.toLowerCase()]=value;},status(code){this.statusCode=code;return this;},json(value){this.body=value;return this;}};
  return handler({method,headers:{host:'school.example','x-forwarded-proto':'https','content-type':'application/json',origin,...(cookie?{cookie}:{}),...headers},body},response).then(()=>response);
}
function fixture(options={}){return createHandler({env,now:()=>now,generateFn:async()=>({text:'OK'}),...options});}
async function login(handler){const response=await request(handler,{action:'teacherLogin',password:'00000000'});assert.equal(response.statusCode,200);return response.headers['set-cookie'].split(';')[0];}

test('public health reports missing configuration while local curriculum remains available',async()=>{
  const handler=fixture({env:{}});
  const health=await request(handler,{action:'health'});assert.equal(health.body.configured,false);assert.equal(health.body.storage,'browser');
  const content=await request(handler,{action:'curriculum'});assert.ok(content.body.curriculum.length>=16);
  assert.ok(content.body.curriculum.every(unit=>unit.quiz.every(q=>!('answer'in q))));
  const attempt=await request(handler,{action:'teacherLogin',password:'00000000'});assert.equal(attempt.body.error.code,'CONFIG');
});
test('teacher dashboard actions require password authentication and session cookies',async()=>{
  const handler=fixture();
  const denied=await request(handler,{action:'me'});assert.equal(denied.statusCode,401);assert.equal(denied.body.error.code,'AUTH');
  const bad=await request(handler,{action:'teacherLogin',password:'wrong'});assert.equal(bad.body.error.code,'AUTH_PASSWORD');assert.ok(!bad.headers['set-cookie']);
  const cookie=await login(handler);
  const me=await request(handler,{action:'teacherSession'},{cookie});assert.equal(me.body.teacher.authenticated,true);
  const logout=await request(handler,{action:'teacherLogout'},{cookie});assert.ok(logout.headers['set-cookie'].includes('Max-Age=0'));
});
test('API key registration and actual connection tests are teacher-only',async()=>{
  let calls=0;
  const handler=fixture({generateFn:async()=>{calls++;return{text:'OK'};}});
  for(const action of ['saveApiKey','testApi']){
    const denied=await request(handler,{action,apiKey});assert.equal(denied.statusCode,401);
  }
  assert.equal(calls,0);
  const cookie=await login(handler);
  const sealed=await request(handler,{action:'saveApiKey',apiKey,model:'gemini-2.5-flash'},{cookie});
  assert.equal(sealed.body.hasApiKey,true);assert.ok(sealed.body.aiTicket);assert.ok(!JSON.stringify(sealed.body).includes(apiKey));
  const checked=await request(handler,{action:'testApi',aiTicket:sealed.body.aiTicket},{cookie});assert.equal(checked.statusCode,200);assert.equal(calls,1);
});
test('student AI uses the opaque ticket, bounds inputs and does not forward identity fields',async()=>{
  let seen;
  const handler=fixture({generateFn:async args=>{seen=args;return{text:'가상 테스트 응답'};}}),cookie=await login(handler);
  const sealed=await request(handler,{action:'saveApiKey',apiKey},{cookie});
  const student={name:'PRIVATE_STUDENT_NAME',number:'PRIVATE_STUDENT_NUMBER',theme:'우리의 꿈',chat:[],selectedGrammar:[],koreanLyrics:'',englishLyrics:'',musicStyle:''};
  const response=await request(handler,{action:'ai',aiTicket:sealed.body.aiTicket,mode:'chat',input:'꿈을 노래하고 싶어요.',student});
  assert.equal(response.statusCode,200);assert.equal(seen.apiKey,apiKey);
  assert.ok(!seen.prompt.includes(student.name));assert.ok(!seen.prompt.includes(student.number));
  const oversized=await request(handler,{action:'ai',aiTicket:sealed.body.aiTicket,mode:'chat',input:'a',student:{...student,theme:'x'.repeat(501)}});
  assert.equal(oversized.body.error.code,'VALIDATION');
});
test('cross-site and non-JSON mutation requests cannot log in or register keys',async()=>{
  const handler=fixture();
  const cross=await request(handler,{action:'teacherLogin',password:'00000000'},{origin:'https://evil.example'});assert.equal(cross.statusCode,403);
  const form=await request(handler,{action:'teacherLogin',password:'00000000'},{headers:{'content-type':'application/x-www-form-urlencoded'}});assert.equal(form.statusCode,415);
});
test('incorrect password attempts are bounded within a running server instance',async()=>{
  const handler=fixture();let response;
  for(let n=0;n<11;n++)response=await request(handler,{action:'teacherLogin',password:'wrong'});
  assert.equal(response.statusCode,429);assert.equal(response.body.error.code,'RATE_LIMIT');
});
test('server entrypoint has no external record store or removed authentication SDK dependency',()=>{
  const source=readFileSync(new URL('../api/index.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/firebase|firestore|\.collection\(/i);
});
