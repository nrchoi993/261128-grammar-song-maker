import grammar from '../content/grammar.json' with { type: 'json' };
import { sanitizeProgress, sanitizeCurriculum, progressRevision, textField, studentSummary } from '../server/core.js';
import { buildDemoClass } from '../server/demo-data.js';
import { createSubmission, sanitizeSubmission } from '../shared/submission.js';
import { checkSheet, revealSheet, checkQuiz, worksheetPracticeItems, findSelectedUnit, quizAnswerKey } from '../shared/learning.js';
import { sheetAnswerValues } from '../shared/grading.js';
import { STAGE, LAST_STAGE, migrateLegacyStage } from '../shared/stages.js';
import { previewSample } from './examples.js';

export const TEACHER_STORAGE_KEY = 'gsm-teacher-local-v2';
export const STUDENT_STORAGE_KEY = 'gsm-student-local-v2';
export const PREVIEW_STORAGE_KEY = 'gsm-teacher-preview-v3';
const STORE_VERSION = 3;
const copy = value => JSON.parse(JSON.stringify(value));
const fail = (code,message) => { throw Object.assign(new Error(message),{code}); };
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const PROVIDERS = ['gemini','openai','anthropic'];
let remoteCall;
export function configureRemote(fn) { remoteCall=fn; }

function browserStorage() { try { return globalThis.localStorage; } catch { return undefined; } }
function defaultId() { return globalThis.crypto?.randomUUID?.() || `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`; }
function basicRoom(room) {
  if (!room || !idPattern.test(room.id || '') || typeof room.name!=='string' || !room.name.trim() || room.name.length>60) fail('INVITATION_FORMAT','수업 링크의 반 정보를 확인해 주세요.');
  if(room.createdAt!==undefined && (typeof room.createdAt!=='number' || !Number.isFinite(room.createdAt) || room.createdAt<0 || room.createdAt>1e15))fail('INVITATION_FORMAT','수업 링크의 생성 정보를 확인해 주세요.');
  const out={id:room.id,name:room.name.trim(),code:typeof room.code==='string'?room.code.slice(0,20):'',open:true,pollSeconds:10,createdAt:Number.isFinite(room.createdAt)?room.createdAt:Date.now(),isDemo:room.isDemo===true};
  if (room.aiTicket !== undefined && room.aiTicket !== '') {
    if (typeof room.aiTicket!=='string' || room.aiTicket.length>8000) fail('INVITATION_FORMAT','수업의 AI 연결 정보가 올바르지 않습니다.');
    out.aiTicket=room.aiTicket;
  }
  if (room.model!==undefined && room.model!=='') out.model=textField(room.model,'모델',100);
  if (room.provider!==undefined && room.provider!=='') {
    if (!PROVIDERS.includes(room.provider)) fail('INVITATION_FORMAT','수업의 AI 제공사 정보가 올바르지 않습니다.');
    out.provider=room.provider;
  }
  return out;
}
function encode(text) {
  const bytes=new TextEncoder().encode(text);
  let binary='';for(const byte of bytes) binary+=String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function decode(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) fail('INVITATION_FORMAT','수업 링크 또는 전체 수업 설정 코드를 다시 붙여 넣어 주세요.');
  const raw=atob(text.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(text.length/4)*4,'='));
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(raw,char=>char.charCodeAt(0)));
}
export function makeInvitation(room) {
  const safe=basicRoom(room);
  const payload={format:'gsm-class',version:2,id:safe.id,name:safe.name,code:safe.code,createdAt:safe.createdAt,...(safe.aiTicket?{aiTicket:safe.aiTicket}:{}),...(safe.model?{model:safe.model}:{}),...(safe.provider?{provider:safe.provider}:{})};
  return `GSM2.${encode(JSON.stringify(payload))}`;
}
export function parseInvitation(value) {
  if (value && typeof value==='object') {
    if (value.format!=='gsm-class' || value.version!==2) fail('INVITATION_FORMAT','이 앱의 수업 설정 정보가 아닙니다.');
    return {...basicRoom(value),invitation:makeInvitation(value)};
  }
  if (typeof value!=='string' || value.length>18000 || !value.trim()) fail('INVITATION_FORMAT','선생님이 공유한 수업 링크 또는 전체 수업 설정 코드를 입력해 주세요.');
  let token=value.trim();
  try {
    if (/^https?:\/\//i.test(token) || token.startsWith('/student?')) {
      token=new URL(token,'https://local.invalid').searchParams.get('class') || '';
    }
    if (token.startsWith('GSM2.')) token=token.slice(5);
    const object=JSON.parse(decode(token));
    if (object.format!=='gsm-class' || object.version!==2) fail('INVITATION_FORMAT','이 앱의 수업 설정 코드가 아닙니다.');
    return {...basicRoom(object),invitation:makeInvitation(object)};
  } catch(error) {
    if (error.code==='INVITATION_FORMAT') throw error;
    fail('INVITATION_FORMAT','수업 링크를 읽지 못했습니다. 링크 전체를 다시 붙여 넣어 주세요.');
  }
}
export function invitationFromLocation(location=globalThis.location) {
  const value=new URLSearchParams(location?.search || '').get('class');
  return value?parseInvitation(value):null;
}
function visibleRoom(room,count) {
  return {...room,studentCount:count ?? room.studentCount ?? 0,...(!room.isDemo?{invitation:makeInvitation(room)}:{})};
}
const personalRoom = () => ({id:'personal-workspace',name:'개인 작사 활동',code:'SELF',open:true,pollSeconds:10,createdAt:0,isDemo:false});
const previewRoom = () => ({id:'teacher-preview',name:'교사 미리보기',code:'PREVIEW',open:true,pollSeconds:10,createdAt:0,isDemo:false});

/** Bring a record from the 7-step browser store (version 2) to the 8-step flow. */
export function migrateStudentRecord(student) {
  if (!student || student.flowVersion === STORE_VERSION) return student;
  const sheetResults={...(student.sheetResults || {})};
  for (const id of student.selectedGrammar || []) if (!sheetResults[id] && student.quizResults?.[id]) sheetResults[id]={score:100,best:100,completed:true,attempts:0,at:student.quizResults[id].at || 0,legacy:true};
  return {...student,stage:migrateLegacyStage(student.stage),sheetResults,sheetAnswers:student.sheetAnswers || {},flowVersion:STORE_VERSION};
}

/** Local records never upload to the server. Only explicit AI actions call remote. */
export function createLocalEngine({storage,now=()=>Date.now(),randomId=defaultId,context=()=>globalThis.location,remote,preview=false}={}) {
  let remoteFn=remote;
  const free=Boolean(preview);
  const timestamp=()=>typeof now==='function'?now():Number(now);
  const getContext=()=>typeof context==='function'?context():context;
  const contextRoom=()=>{
    const value=getContext();
    if (value?.invitation) return parseInvitation(value.invitation);
    return invitationFromLocation(value);
  };
  const makeStore=(key,fresh,migrate=value=>value)=>{
    let memory;let persistent=Boolean(storage);
    return {
      read(){
        if(persistent)try{
          const raw=storage.getItem(key);
          if(raw){
            let value=JSON.parse(raw);
            if(value?.version===2){value=migrate(value);value.version=STORE_VERSION;}
            if(value?.version===STORE_VERSION){memory=value;return copy(value);}
          }
        }catch{persistent=false;}
        if(!memory) memory=fresh();
        return copy(memory);
      },
      write(value){memory=copy(value);if(persistent)try{storage.setItem(key,JSON.stringify(value));}catch{persistent=false;}return value;},
      clear(){memory=fresh();if(persistent)try{storage.setItem(key,JSON.stringify(memory));}catch{persistent=false;}},
      get persistent(){return persistent;},
    };
  };
  const teacherStore=makeStore(TEACHER_STORAGE_KEY,()=>({version:STORE_VERSION,rooms:[],students:[],settings:{},demoRoomId:null}),state=>({...state,students:(state.students || []).map(migrateStudentRecord)}));
  const studentStore=makeStore(preview?PREVIEW_STORAGE_KEY:STUDENT_STORAGE_KEY,()=>({version:STORE_VERSION,records:[],activeId:null,activeByRoom:{}}),state=>({...state,records:(state.records || []).map(record=>({...record,student:migrateStudentRecord(record.student)}))}));
  const response=(data={},kind='student')=>({ok:true,...copy(data),storage:'browser',preview:free,storagePersistent:(kind==='teacher'?teacherStore:studentStore).persistent});
  const getRemote=()=>remoteFn || remoteCall || ((..._args)=>fail('SITE_NETWORK','서버 연결을 사용할 수 없습니다. AI를 사용하려면 배포된 사이트에서 다시 시도해 주세요.'));
  const roomWithCount=(state,room)=>visibleRoom(room,state.students.filter(student=>student.roomId===room.id).length);
  function ownedRoom(state,id){const room=state.rooms.find(item=>item.id===id);if(!room)fail('NOT_FOUND','이 브라우저에 저장된 반을 찾을 수 없습니다.');return room;}
  function getRecord(state){
    let invite=null;
    try {invite=contextRoom();} catch(error) {if(!free)throw error;}
    let key=invite?state.activeByRoom?.[invite.id]:state.activeId;
    const explicit=getContext()?.studentId;
    if(explicit) key=state.records.find(record=>record.student.id===explicit && (!invite || record.room.id===invite.id))?.key;
    let record=state.records.find(item=>item.key===key);
    if(!record && free) record=state.records.find(item=>item.key===state.activeId);
    if(!record)fail('NOT_JOINED','학번과 이름으로 이 기기의 작업을 시작하거나 저장 파일을 불러와 주세요.');
    if(invite && record.room.id===invite.id){record.room={...record.room,...invite};studentStore.write(state);}
    return record;
  }
  function newStudent(room,number,name){
    const id=randomId();if(!idPattern.test(id))fail('LOCAL_ID','작업 식별자를 만들지 못했습니다.');
    const at=timestamp();
    return {id,roomId:room.id,number,name,revision:0,stage:0,theme:'',chat:[],koreanLyrics:'',selectedGrammar:[],quizResults:{},sheetResults:{},sheetAnswers:{},englishLyrics:'',musicStyle:'',songTitle:'',finalLyrics:'',sunoUrl:'',recommendations:[],createdAt:at,updatedAt:at,lastSeenAt:at,flowVersion:STORE_VERSION};
  }
  function activate(state,record){state.activeId=record.key;state.activeByRoom={...state.activeByRoom,[record.room.id]:record.key};studentStore.write(state);return record;}
  function joinRoom(payload,state){
    if(payload.invitation) return parseInvitation(payload.invitation);
    const code=String(payload.code || '').trim();
    if(code && (code.length>30 || /^https?:|^GSM2\.|^\/student\?/.test(code))) return parseInvitation(code);
    let fromUrl=null;
    try {fromUrl=contextRoom();} catch(error) {if(!free)throw error;}
    if(fromUrl)return fromUrl;
    if(free)return previewRoom();
    if(code){
      const cached=state.records.find(record=>record.room.code===code)?.room || teacherStore.read().rooms.find(room=>room.code===code);
      if(cached && !cached.isDemo)return {...cached,invitation:makeInvitation(cached)};
      fail('INVITATION_REQUIRED','짧은 반 식별번호만으로는 다른 기기의 반을 찾을 수 없습니다. 선생님의 수업 링크나 전체 수업 설정 코드를 사용해 주세요.');
    }
    return personalRoom();
  }
  function touch(record,patch){
    const at=timestamp();
    record.student={...record.student,...patch,revision:(record.student.revision || 0)+1,updatedAt:at,lastSeenAt:at};
    return record.student;
  }
  function snapshot(){return {teacher:teacherStore.read(),student:studentStore.read()};}
  async function api(action,payload={}){
    if(action==='curriculum')return response({curriculum:sanitizeCurriculum(grammar),missingLessons:[5]});
    if(action==='me'){
      const result=await getRemote()('me');const state=teacherStore.read();
      return response({teacher:{...result.teacher,...state.settings,hasApiKey:Boolean(state.settings.aiTicket || result.teacher?.hasApiKey),provider:state.settings.provider || 'gemini',model:state.settings.model || result.teacher?.model || 'gemini-2.5-flash'}},'teacher');
    }
    if(action==='saveApiKey'){
      const result=await getRemote()(action,payload);const state=teacherStore.read();
      if(typeof result.aiTicket!=='string' || !result.aiTicket)fail('AI_FORMAT','AI 연결 정보를 받지 못했습니다.');
      const provider=PROVIDERS.includes(result.provider)?result.provider:PROVIDERS.includes(payload.provider)?payload.provider:'gemini';
      state.settings={...state.settings,aiTicket:result.aiTicket,model:result.model || payload.model,provider,expiresAt:result.expiresAt || null,hasApiKey:true,lastApiTest:payload.tested?{ok:true,at:timestamp(),model:result.model || payload.model,provider}:null};
      for(const room of state.rooms)if(!room.isDemo){room.aiTicket=result.aiTicket;room.model=state.settings.model;room.provider=provider;}
      teacherStore.write(state);return response({teacher:copy(state.settings),aiTicket:result.aiTicket,model:state.settings.model,provider},'teacher');
    }
    if(action==='removeApiKey'){
      const state=teacherStore.read();
      state.settings={};
      for(const room of state.rooms){delete room.aiTicket;delete room.model;delete room.provider;}
      teacherStore.write(state);return response({teacher:{hasApiKey:false}},'teacher');
    }
    if(action==='testApi'){
      const state=teacherStore.read();
      const request=payload.apiKey?{apiKey:payload.apiKey,model:payload.model,provider:payload.provider}:{aiTicket:state.settings.aiTicket,model:state.settings.model,provider:state.settings.provider};
      const result=await getRemote()(action,request);
      if(!payload.apiKey){state.settings.lastApiTest={ok:true,at:timestamp(),model:result.model || state.settings.model,provider:result.provider || state.settings.provider};teacherStore.write(state);}
      return response(result,'teacher');
    }
    if(['rooms','createRoom','room','studentDetail','exportStudents','toggleRoom','updateRoom','createDemoRoom','importSubmissions','removeImportedStudent','renameRoom','deleteRoom'].includes(action)){
      const state=teacherStore.read();
      if(action==='rooms')return response({rooms:state.rooms.map(room=>roomWithCount(state,room)).sort((a,b)=>b.createdAt-a.createdAt)},'teacher');
      if(action==='createRoom'){
        const id=randomId();if(!idPattern.test(id) || state.rooms.some(room=>room.id===id))fail('LOCAL_ID','반 식별자를 만들지 못했습니다. 다시 시도해 주세요.');
        const room={id,name:textField(payload.name,'반 이름',60,1),code:id.replace(/[^A-Za-z0-9]/g,'').slice(-8).toUpperCase().padStart(8,'0'),open:true,pollSeconds:10,createdAt:timestamp(),isDemo:false,...(state.settings.aiTicket?{aiTicket:state.settings.aiTicket,model:state.settings.model,provider:state.settings.provider || 'gemini'}:{})};
        state.rooms.push(room);teacherStore.write(state);return response({room:roomWithCount(state,room)},'teacher');
      }
      if(action==='createDemoRoom'){
        let room=state.rooms.find(item=>item.id===state.demoRoomId && item.isDemo);
        if(room)return response({room:roomWithCount(state,room),created:false},'teacher');
        const roomId=`sample-${randomId()}`.slice(0,110);const fixture=buildDemoClass({roomId,ownerId:'local-teacher',code:'EXAMPLE3',now:timestamp(),studentIds:[1,2,3].map(index=>`${roomId}-s${index}`)});
        const {ownerId,...safe}=fixture.room;room=safe;state.rooms.push(room);state.students.push(...fixture.students.map(student=>({...student,flowVersion:STORE_VERSION})));state.demoRoomId=room.id;teacherStore.write(state);return response({room:roomWithCount(state,room),created:true},'teacher');
      }
      if(action==='importSubmissions'){
        if(!Array.isArray(payload.submissions) || payload.submissions.length>20)fail('IMPORT_FORMAT','제출 파일은 한 번에 최대 20개까지 가져올 수 있습니다.');
        let imported=0,updated=0,skipped=0,conflicts=0,roomId='';const errors=[];
        for(let index=0;index<payload.submissions.length;index++)try{
          const item=sanitizeSubmission(payload.submissions[index]);
          const existing=state.students.find(student=>student.roomId===item.room.id && student.id===item.student.id);
          const conflicting=state.students.find(student=>student.roomId===item.room.id && student.number===item.student.number && student.id!==item.student.id);
          if(conflicting || existing && (existing.number!==item.student.number || existing.name!==item.student.name)) {conflicts++;skipped++;errors.push({index,code:'IMPORT_IDENTITY',message:'같은 학번의 서로 다른 작업 기록입니다. 해당 학생의 저장 파일을 확인해 주세요.'});continue;}
          if(existing && item.student.updatedAt<=existing.updatedAt){skipped++;continue;}
          let room=state.rooms.find(entry=>entry.id===item.room.id);
          if(!room){room={...item.room,open:true,pollSeconds:10,createdAt:item.room.createdAt ?? timestamp()};state.rooms.push(room);}
          const student={...item.student,importedAt:timestamp(),flowVersion:STORE_VERSION};
          if(existing){state.students[state.students.indexOf(existing)]=student;updated++;}else{state.students.push(student);imported++;}
          roomId=room.id;
        }catch(error){skipped++;errors.push({index,code:error.code || 'IMPORT_FORMAT',message:error.message});}
        teacherStore.write(state);return response({imported,updated,skipped,conflicts,errors,roomId,rooms:state.rooms.map(room=>roomWithCount(state,room))},'teacher');
      }
      const room=ownedRoom(state,payload.roomId);
      const students=state.students.filter(student=>student.roomId===room.id);
      if(action==='room')return response({room:roomWithCount(state,room),students:students.map(student=>({...studentSummary(student),isDemo:student.isDemo===true,importedAt:student.importedAt || null})),lastImportedAt:students.reduce((at,student)=>Math.max(at,student.importedAt || 0),0)},'teacher');
      if(action==='studentDetail'){const student=students.find(item=>item.id===payload.studentId);if(!student)fail('NOT_FOUND','가져온 학생 기록을 찾을 수 없습니다.');return response({student},'teacher');}
      if(action==='exportStudents')return response({students:payload.cursor?[]:students,nextCursor:null},'teacher');
      if(action==='toggleRoom'){if(typeof payload.open!=='boolean')fail('VALIDATION','반의 상태를 확인해 주세요.');room.open=payload.open;teacherStore.write(state);return response({room:roomWithCount(state,room)},'teacher');}
      if(action==='updateRoom'){const n=Number(payload.pollSeconds);if(!Number.isInteger(n)||n<5||n>60)fail('VALIDATION','화면 갱신 간격은 5~60초입니다.');room.pollSeconds=n;teacherStore.write(state);return response({room:roomWithCount(state,room)},'teacher');}
      if(action==='renameRoom'){room.name=textField(payload.name,'반 이름',60,1);teacherStore.write(state);return response({room:roomWithCount(state,room)},'teacher');}
      if(action==='deleteRoom'){state.rooms=state.rooms.filter(item=>item.id!==room.id);state.students=state.students.filter(student=>student.roomId!==room.id);if(state.demoRoomId===room.id)state.demoRoomId=null;teacherStore.write(state);return response({removed:true},'teacher');}
      if(action==='removeImportedStudent'){state.students=state.students.filter(student=>!(student.roomId===room.id&&student.id===payload.studentId));teacherStore.write(state);return response({removed:true},'teacher');}
    }
    const state=studentStore.read();
    if(action==='join'){
      const room=joinRoom(payload,state);
      const number=free&&!payload.number?'T0000':textField(String(payload.number || ''),'학번',20,1);
      const name=free&&!payload.name?'교사 미리보기':textField(payload.name,'이름',30,1);
      if(!/^[0-9A-Za-z가-힣_-]+$/.test(number))fail('VALIDATION','학번에는 문자와 숫자만 입력해 주세요.');
      let record=state.records.find(item=>item.room.id===room.id&&item.student.number===number);
      if(record && record.student.name!==name)fail('STUDENT_EXISTS','이 기기에 같은 학번의 다른 이름이 저장되어 있습니다. 저장 파일을 확인해 주세요.');
      if(!record){const student=newStudent(room,number,name);record={key:`${room.id}:${student.id}`,room,student};state.records.push(record);}
      else record.room={...record.room,...room};
      activate(state,record);return response({student:record.student,room:visibleRoom(record.room)});
    }
    if(action==='restoreSubmission'){
      const item=sanitizeSubmission(payload.submission);
      const key=`${item.room.id}:${item.student.id}`;const existing=state.records.find(record=>record.key===key);
      const prerequisitePatch=sanitizeProgress(item.student,{},grammar);
      const restored={...item.student,...prerequisitePatch,revision:Math.max(existing?.student.revision || 0,item.student.revision || 0)+1,updatedAt:timestamp(),lastSeenAt:timestamp(),flowVersion:STORE_VERSION};
      let invitation;
      try {invitation=contextRoom();} catch { /* A valid backup can recover from a broken invite URL. */ }
      const compatible=invitation?.id===item.room.id?invitation:existing?.room;
      const restoredRoom={...item.room,open:true,pollSeconds:10};
      if(!restoredRoom.aiTicket && compatible?.aiTicket){restoredRoom.aiTicket=compatible.aiTicket;restoredRoom.model=compatible.model;restoredRoom.provider=compatible.provider;}
      const record={key,room:restoredRoom,student:restored};
      if(existing)state.records[state.records.indexOf(existing)]=record;else state.records.push(record);
      activate(state,record);return response({student:restored,room:visibleRoom(record.room)});
    }
    if(action==='leaveStudent'){
      try{const record=getRecord(state);delete state.activeByRoom[record.room.id];}catch{}
      state.activeId=null;studentStore.write(state);return response({left:true});
    }
    if(action==='previewReset'){
      if(!free)fail('FORBIDDEN','교사 미리보기에서만 사용할 수 있습니다.');
      studentStore.clear();return response({reset:true});
    }
    if(action==='restore')fail('RESTORE_FILE_REQUIRED','외부 저장소를 사용하지 않습니다. 이 기기에 보관한 제출·백업 JSON 파일을 불러와 주세요.');
    const record=getRecord(state);const student=record.student;
    if(action==='studentMe')return response({student,room:visibleRoom(record.room)});
    if(action==='heartbeat'){student.lastSeenAt=timestamp();studentStore.write(state);return response({room:visibleRoom(record.room)});}
    if(action==='exportSubmission')return response({submission:createSubmission({room:record.room,student,exportedAt:timestamp()})});
    if(action==='saveProgress'){
      const patch=sanitizeProgress(student,payload.patch,grammar,{free}),changed=Object.keys(patch).length>0;
      const revision=progressRevision(student,payload.expectedRevision,changed);const at=timestamp();
      record.student={...student,...patch,revision,lastSeenAt:at,...(changed?{updatedAt:at}:{})};studentStore.write(state);return response({student:record.student,room:visibleRoom(record.room)});
    }
    if(['checkSheet','sheetAnswers','submitQuiz','worksheetAnswers','quizAnswers'].includes(action)){
      const unit=findSelectedUnit(grammar,student,payload.grammarId);
      if(action==='checkSheet'){
        const {result,patch}=checkSheet(student,unit,payload.answers,timestamp(),{free});
        const updated=touch(record,patch);studentStore.write(state);
        return response({...result,student:updated});
      }
      if(action==='sheetAnswers')return response({answers:revealSheet(student,unit,{free})});
      if(action==='submitQuiz'){
        const {result,patch}=checkQuiz(student,unit,payload.answers,timestamp(),{free});
        const updated=touch(record,patch);studentStore.write(state);
        return response({...result,student:updated});
      }
      if(action==='quizAnswers'){if(!free)fail('FORBIDDEN','교사 미리보기에서만 정답을 미리 볼 수 있어요.');return response({answers:quizAnswerKey(unit)});}
      return response({items:worksheetPracticeItems(student,unit,{free})});
    }
    if(action==='previewFill'){
      if(!free)fail('FORBIDDEN','교사 미리보기에서만 사용할 수 있습니다.');
      // “N단계까지 채우기” = 0~N단계의 결과물을 모두 채우고 N단계를 연다. 그 뒤 단계는 비워 둔다.
      const target=Number.isInteger(payload.stage)?Math.max(0,Math.min(LAST_STAGE,payload.stage)):LAST_STAGE;
      const sample=previewSample(grammar,student.selectedGrammar?.length>=2?student.selectedGrammar:undefined);
      const ids=sample.selectedGrammar,at=timestamp();
      const has=step=>target>=step;
      const patch={
        stage:target,
        theme:student.theme || sample.theme,
        koreanLyrics:has(STAGE.KOREAN)?(student.koreanLyrics || sample.koreanLyrics):'',
        selectedGrammar:has(STAGE.GRAMMAR)?ids:[],
        sheetAnswers:has(STAGE.SHEET)?Object.fromEntries(ids.map(id=>[id,sheetAnswerValues(grammar.find(item=>item.id===id))])):{},
        sheetResults:has(STAGE.SHEET)?Object.fromEntries(ids.map(id=>[id,{score:100,best:100,completed:true,attempts:1,at}])):{},
        quizResults:has(STAGE.QUIZ)?Object.fromEntries(ids.map(id=>[id,{score:100,passed:true,attempts:1,at}])):{},
        englishLyrics:has(STAGE.ENGLISH)?(student.englishLyrics || sample.englishLyrics):'',
        songTitle:has(STAGE.POLISH)?(student.songTitle || sample.songTitle):'',
        musicStyle:has(STAGE.POLISH)?(student.musicStyle || sample.musicStyle):'',
        recommendations:has(STAGE.GRAMMAR)?student.recommendations || []:[],
      };
      patch.finalLyrics=has(STAGE.POLISH)?(student.finalLyrics || `[Verse 1]\n${patch.koreanLyrics}\n\n[Verse 2]\n${patch.englishLyrics}`):'';
      const updated=touch(record,patch);studentStore.write(state);
      const quizKeys=has(STAGE.QUIZ)?Object.fromEntries(ids.map(id=>[id,quizAnswerKey(grammar.find(item=>item.id===id))])):{};
      return response({student:updated,room:visibleRoom(record.room),quizKeys});
    }
    if(action==='ai'){
      const ticket=record.room.aiTicket || teacherStore.read().settings.aiTicket;
      const learningInput=Object.fromEntries(['theme','chat','koreanLyrics','englishLyrics','musicStyle','selectedGrammar'].map(field=>[field,copy(student[field])]));
      const result=await getRemote()('ai',{aiTicket:ticket,mode:payload.mode,input:payload.input,student:learningInput});
      if(payload.mode==='recommend' && Array.isArray(result.recommendations)){
        record.student={...student,recommendations:result.recommendations,updatedAt:timestamp()};studentStore.write(state);
      }
      return response(result);
    }
    fail('UNKNOWN_ACTION','지원하지 않는 활동입니다.');
  }
  return {api,getState:snapshot,setRemote:fn=>{remoteFn=fn;},getStudent:()=>{try{return copy(getRecord(studentStore.read()).student);}catch{return null;}}};
}

let singleton,previewSingleton;
function engine(){if(!singleton)singleton=createLocalEngine({storage:browserStorage()});return singleton;}
function previewEngine(){if(!previewSingleton)previewSingleton=createLocalEngine({storage:browserStorage(),preview:true});return previewSingleton;}
export async function localApi(action,payload={}){return engine().api(action,payload);}
export async function previewApi(action,payload={}){return previewEngine().api(action,payload);}
export function getLocalStudent(){return engine().getStudent();}
export function getLocalStudentId(){return getLocalStudent()?.id || null;}
