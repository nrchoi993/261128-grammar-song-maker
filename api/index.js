import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {AppError,textField,sanitizeCurriculum} from '../server/core.js';
import {PROVIDERS,generate,promptFor,validateRecommendations,validateProvider,defaultModelFor} from '../server/ai.js';
import {MIN_GRAMMAR,MAX_GRAMMAR} from '../shared/stages.js';
import {appSecret,passwordMatches,createTeacherSession,requireTeacher,teacherCookie,assertSameOrigin,createMemoryLimiter} from '../server/password-auth.js';
import {createAiTicket,aiCredential} from '../server/ai-ticket.js';
let curriculum;
function units(){return curriculum||=JSON.parse(readFileSync(new URL('../content/grammar.json',import.meta.url),'utf8'));}
function ipOf(req){return String(req.headers?.['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim().slice(0,150);}
function studentInput(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError('VALIDATION','학습 내용을 확인해 주세요.');
  const student={};
  for(const [field,maximum]of Object.entries({theme:500,koreanLyrics:1000,englishLyrics:2000,musicStyle:1000}))student[field]=textField(value[field]??'',field,maximum);
  const selected=value.selectedGrammar??[];
  if(!Array.isArray(selected)||selected.length>MAX_GRAMMAR||new Set(selected).size!==selected.length||selected.some(id=>!units().some(unit=>unit.id===id)))throw new AppError('VALIDATION','선택한 문법 목록을 확인해 주세요.');
  student.selectedGrammar=[...selected];
  const chat=value.chat??[];
  if(!Array.isArray(chat)||chat.length>40)throw new AppError('VALIDATION','대화는 최대 40개까지 요청할 수 있습니다.');
  student.chat=chat.map(message=>{if(!message||!['user','assistant'].includes(message.role))throw new AppError('VALIDATION','대화 형식을 확인해 주세요.');return {role:message.role,content:textField(message.content,'대화',1500,1)};});
  return student;
}
export function createDispatcher({env=process.env,now=()=>Date.now(),generateFn=generate}={}) {
  const limit=createMemoryLimiter();
  return async function dispatch(body,req,res) {
    const {action}=body,time=now();
    if(action==='health'){
      let sessionSecret=false;try{appSecret(env);sessionSecret=true;}catch{}
      return {configured:sessionSecret,checks:{sessionSecret},storage:'browser',message:sessionSecret?'비밀번호 로그인 서버가 준비되었습니다. 학습 기록은 학생 기기에 저장합니다.':'APP_SECRET 서버 환경변수 설정이 필요합니다. 학생 기록은 외부 저장소를 사용하지 않습니다.',serverTime:time};
    }
    if(action==='curriculum')return {curriculum:sanitizeCurriculum(units()),missingLessons:[5]};
    assertSameOrigin(req,env);
    if(action==='teacherLogin'){
      appSecret(env);limit(`login:${ipOf(req)}`,10,10*60000,time);
      if(!passwordMatches(body.password,env))throw new AppError('AUTH_PASSWORD','교사 비밀번호가 올바르지 않습니다.',401);
      const token=createTeacherSession(env,time);res.setHeader('Set-Cookie',teacherCookie(token,env));
      return {teacher:requireTeacher({headers:{cookie:`gsm_teacher=${token}`}},env,time),storage:'browser'};
    }
    if(action==='teacherLogout'){res.setHeader('Set-Cookie',teacherCookie('',env,true));return {message:'교사 화면에서 로그아웃했습니다.'};}
    if(action==='teacherSession'||action==='me')return {teacher:requireTeacher(req,env,time),storage:'browser'};
    if(action==='providers'){return {providers:Object.entries(PROVIDERS).map(([id,item])=>({id,label:item.label,defaultModel:defaultModelFor(id)}))};}
    if(action==='saveApiKey'){requireTeacher(req,env,time);const provider=validateProvider(body.provider||'gemini');return createAiTicket({apiKey:body.apiKey,model:body.model||defaultModelFor(provider),provider},env,time);}
    if(action==='testApi'){
      requireTeacher(req,env,time);limit(`test:${ipOf(req)}`,5,60000,time);
      const provider=validateProvider(body.provider||'gemini');
      const credential=body.apiKey?aiCredential(createAiTicket({apiKey:body.apiKey,model:body.model||defaultModelFor(provider),provider},env,time).aiTicket,env,time):aiCredential(body.aiTicket,env,time);
      const started=Date.now();await generateFn({...credential,prompt:'연결 확인입니다. OK 한 단어로 답하세요.',test:true});
      return {message:`${PROVIDERS[credential.provider].label} 응답을 확인했습니다.`,provider:credential.provider,model:credential.model,latencyMs:Date.now()-started,checkedAt:time};
    }
    if(action==='ai'){
      limit(`ai:${ipOf(req)}`,120,60000,time);
      const credential=aiCredential(body.aiTicket,env,time),student=studentInput(body.student);
      if(!['chat','recommend','feedback','polish','rhyme'].includes(body.mode))throw new AppError('VALIDATION','AI 기능을 확인해 주세요.');
      if(['feedback','polish'].includes(body.mode)&&student.selectedGrammar.length<MIN_GRAMMAR)throw new AppError('PREREQUISITE',`먼저 문법을 ${MIN_GRAMMAR}가지 이상 선택하고 복습해 주세요.`);
      const request=promptFor(body.mode,student,body.input,units()),response=await generateFn({...credential,...request});
      return body.mode==='recommend'?{recommendations:validateRecommendations(response.text,units())}:{text:response.text};
    }
    throw new AppError('UNKNOWN_ACTION','지원하지 않는 서버 기능입니다.',404);
  };
}
export function createHandler(options={}) {
  const dispatch=createDispatcher(options);
  return async function handler(req,res) {
    const requestId=randomUUID();
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Request-Id',requestId);res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({ok:false,error:{code:'METHOD',message:'POST 요청을 사용해 주세요.',requestId}});}
    try {
      if(!/^application\/json(?:;|$)/i.test(String(req.headers?.['content-type']||'')))throw new AppError('CONTENT_TYPE','JSON 요청을 사용해 주세요.',415);
      if(Number(req.headers?.['content-length']||0)>100000)throw new AppError('VALIDATION','요청 내용이 너무 깁니다.',413);
      let body=req.body;
      if(typeof body==='string'){try{body=JSON.parse(body);}catch{throw new AppError('VALIDATION','요청 형식이 올바르지 않습니다.');}}
      if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.action!=='string'||JSON.stringify(body).length>100000)throw new AppError('VALIDATION','요청 형식을 확인해 주세요.');
      const result=await dispatch(body,req,res);return res.status(200).json({ok:true,...result});
    } catch(error){
      const known=error instanceof AppError,code=known?error.code:'SERVER';
      if(!known)console.error(JSON.stringify({requestId,code}));
      return res.status(known?error.status:503).json({ok:false,error:{code,message:known?error.message:'사이트 서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',requestId}});
    }
  };
}
export default createHandler();
