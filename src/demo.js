import grammar from '../content/grammar.json' with { type: 'json' };
import { buildDemoClass, buildDemoStudent, DEMO_GRAMMAR_IDS } from '../server/demo-data.js';
import { createSubmission } from '../shared/submission.js';

export const DEMO_STORAGE_KEY = 'gsm-local-demo-v1';
const ROOM_ID = 'demo-room';
const STUDENT_IDS = ['demo-student-1', 'demo-student-2', 'demo-student-3'];
const OWNER_ID = 'demo-teacher';
const copy = value => JSON.parse(JSON.stringify(value));
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const normalizeCode = value => String(value || '').replace(/[\s-]/g, '').toUpperCase();

export function isDemoMode() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';
}
export function getDemoStudentId() {
  if (typeof window === 'undefined') return STUDENT_IDS[0];
  const id = new URLSearchParams(window.location.search).get('student');
  return STUDENT_IDS.includes(id) ? id : STUDENT_IDS[0];
}
function browserStorage() {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; }
  catch { return undefined; }
}
function visibleRoom(room) { const {ownerId, ...visible} = room; return visible; }
function summary(student) {
  const fields = ['id','roomId','number','name','stage','selectedGrammar','quizResults','songTitle','updatedAt','lastSeenAt','createdAt','theme','isDemo'];
  return Object.fromEntries(fields.filter(field => student[field] !== undefined).map(field => [field, student[field]]));
}
function publicGrammar() {
  return grammar.map(unit => ({
    ...unit,
    worksheet: { ...unit.worksheet, items: unit.worksheet.items.map(({ answer, explanation, ...item }) => item) },
    quiz: unit.quiz.map(({ answer, explanation, ...question }) => question),
  }));
}
function lines(text) { return String(text || '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^\[[^\]]+\]$/.test(line)); }
function lyricReady(value, korean = false) {
  const text = String(value || '');
  return lines(text).length >= 4 && lines(text).length <= 16 && text.trim().length >= (korean ? 40 : 20) && text.length <= (korean ? 1000 : 2000);
}
function stringField(value, label, maximum, minimum = 0) {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > maximum) fail('VALIDATION', `${label} 입력 길이를 확인해 주세요.`);
  return value.trim();
}
function checkedPatch(current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('VALIDATION', '저장할 학습 내용을 확인해 주세요.');
  const allowed = ['stage','theme','chat','koreanLyrics','selectedGrammar','englishLyrics','musicStyle','songTitle','finalLyrics','sunoUrl'];
  for (const key of Object.keys(patch)) if (!allowed.includes(key)) fail('VALIDATION', '변경할 수 없는 학습 정보가 포함되어 있습니다.');
  const out = {};
  const limits = {theme:500,koreanLyrics:1000,englishLyrics:2000,musicStyle:500,songTitle:100,finalLyrics:5000,sunoUrl:500};
  for (const [key, maximum] of Object.entries(limits)) if (key in patch) out[key] = stringField(patch[key], key, maximum);
  if (out.sunoUrl && !/^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(out.sunoUrl)) fail('VALIDATION', 'Suno 노래 공유 링크를 입력해 주세요.');
  if ('selectedGrammar' in patch) {
    if (!Array.isArray(patch.selectedGrammar) || patch.selectedGrammar.length > 5 || new Set(patch.selectedGrammar).size !== patch.selectedGrammar.length || patch.selectedGrammar.some(id => !grammar.some(unit => unit.id === id))) fail('VALIDATION', '제공된 문법에서 중복 없이 최대 5개를 선택해 주세요.');
    out.selectedGrammar = [...patch.selectedGrammar];
  }
  if ('chat' in patch) {
    if (!Array.isArray(patch.chat) || patch.chat.length > 40) fail('VALIDATION', '대화는 최대 40개까지 저장됩니다.');
    out.chat = patch.chat.map(message => {
      if (!message || !['user','assistant'].includes(message.role)) fail('VALIDATION', '대화 형식을 확인해 주세요.');
      return {role:message.role,content:stringField(message.content,'대화',1500,1)};
    });
  }
  if ('stage' in patch) {
    if (!Number.isInteger(patch.stage) || patch.stage < 0 || patch.stage > 6 || patch.stage > current.stage + 1) fail('PREREQUISITE', '현재 학습 단계부터 차례대로 진행해 주세요.');
    out.stage = patch.stage;
  }
  const merged = {...current, ...out};
  let permitted = 0;
  if (merged.theme?.trim()) permitted = 1;
  if (permitted === 1 && lyricReady(merged.koreanLyrics, true)) permitted = 2;
  if (permitted === 2 && merged.selectedGrammar.length >= 3) permitted = 3;
  if (permitted === 3 && merged.selectedGrammar.every(id => current.quizResults?.[id]?.passed === true)) permitted = 4;
  if (permitted === 4 && lyricReady(merged.englishLyrics)) permitted = 5;
  if (permitted === 5 && merged.finalLyrics?.trim()) permitted = 6;
  const target = out.stage ?? current.stage;
  if ('stage' in patch && target > permitted) fail('PREREQUISITE', ['주제를 먼저 정해 주세요.','한국어 가사를 4~16줄, 40~1,000자로 작성해 주세요.','문법을 3~5개 선택해 주세요.','선택한 모든 문법 퀴즈에서 80점 이상을 받아 주세요.','영어 가사를 4~16줄 작성해 주세요.','최종 가사를 작성해 주세요.'][permitted] || '이전 단계를 완료해 주세요.');
  if (target > permitted) out.stage = permitted;
  return out;
}
function localRecommendations(student) {
  const text = `${student.theme}\n${student.koreanLyrics}`;
  const ranked = grammar.map((unit,index) => ({unit,index,hits:(unit.keywords || []).filter(word => text.includes(word))}));
  ranked.sort((a,b) => b.hits.length - a.hits.length || a.index - b.index);
  const selected = ranked[0]?.hits.length ? ranked.slice(0,4) : DEMO_GRAMMAR_IDS.map(id => ranked.find(row => row.unit.id === id)).filter(Boolean);
  return selected.map(({unit,hits},index) => ({id:unit.id,priority:index+1,reason:`가상 추천 · ${hits.length ? `가사에 있는 “${hits[0]}” 표현을 바탕으로 ` : '이야기를 영어로 풀어 볼 때 '}${unit.title}의 형태를 연습해 보세요. 실제 수업에서는 AI가 가사 맥락을 분석합니다.`}));
}
function wrapLines(value, count) {
  return lines(value).flatMap(line => {
    const words = line.split(/\s+/);
    if (words.length <= count) return [line];
    const splitAt = Math.min(count, Math.ceil(words.length / 2));
    return [words.slice(0,splitAt).join(' '), words.slice(splitAt).join(' ')];
  }).join('\n');
}

/** Browser-local classroom rehearsal. This module never signs in or calls a network API. */
export function createDemoEngine({storage, now = () => Date.now(), studentId = getDemoStudentId} = {}) {
  let memory;
  let storageAvailable = Boolean(storage);
  const timestamp = () => typeof now === 'function' ? now() : Number(now);
  const currentId = () => {
    const id = typeof studentId === 'function' ? studentId() : studentId;
    return STUDENT_IDS.includes(id) ? id : STUDENT_IDS[0];
  };
  function fresh() {
    const fixture = buildDemoClass({roomId:ROOM_ID,ownerId:OWNER_ID,code:'DEMO2026',now:timestamp(),studentIds:STUDENT_IDS});
    return {version:1,...fixture,recoveryCodes:Object.fromEntries(STUDENT_IDS.map((id,index) => [id,`DEMO-STUDENT-${index+1}`]))};
  }
  function persist(state) {
    memory = copy(state);
    if (storageAvailable) {
      try { storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state)); }
      catch { storageAvailable = false; }
    }
    return state;
  }
  function read() {
    if (storageAvailable) {
      try {
        const raw = storage.getItem(DEMO_STORAGE_KEY);
        if (raw) {
          const value = JSON.parse(raw);
          if (value.version === 1 && value.room?.id === ROOM_ID && value.room?.isDemo === true && value.students?.length === 3 && STUDENT_IDS.every(id => value.students.some(student => student.id === id && student.roomId === ROOM_ID && student.isDemo === true))) {
            memory = value;
            return copy(value);
          }
        }
      } catch { storageAvailable = false; }
    }
    return memory ? copy(memory) : persist(fresh());
  }
  const reset = () => copy(persist(fresh()));
  const getState = () => copy(read());
  function roomFor(state, id) {
    if (id && id !== state.room.id) fail('FORBIDDEN', '해당 가상 반을 열람할 수 없습니다.');
    return visibleRoom(state.room);
  }
  function findStudent(state, id = currentId()) {
    const student = state.students.find(item => item.id === id);
    if (!student) fail('NOT_FOUND', '가상 학생을 찾을 수 없습니다.');
    return student;
  }
  function requireOpen(state) { if (!state.room.open) fail('ROOM_CLOSED', '가상 반의 수업 활동이 마감되었습니다. 교사 화면에서 다시 열어 주세요.'); }
  function touch(student, withRevision = false) {
    const at = timestamp();
    student.lastSeenAt = at;
    if (withRevision) { student.revision = (student.revision || 0) + 1; student.updatedAt = at; }
  }
  async function api(action, payload = {}) {
    if (action === 'saveApiKey' || action === 'testApi') fail('DEMO_ONLY', '가상 교실에서는 API 키를 저장하거나 실제 연결을 검사하지 않습니다. 실제 교사 화면에서 진행해 주세요.');
    if (action === 'createRoom' || action === 'createDemoRoom') fail('DEMO_ONLY', '체험에서는 준비된 가상 반 한 개를 사용합니다. 실제 교사 화면에서 반을 개설해 주세요.');
    if (action === 'health') return {ok:true,simulated:true,configured:false,checks:{sessionSecret:false},storage:'browser',message:'가상 교실 체험 중입니다. 실제 교사 로그인·AI 연결 진단은 일반 교사 화면에서 진행해 주세요.',serverTime:timestamp()};
    if (action === 'curriculum') return {ok:true,curriculum:publicGrammar(),missingLessons:[5],isDemo:true};
    if (action === 'me') return {ok:true,teacher:{uid:OWNER_ID,email:'demo@example.invalid',hasApiKey:false,model:'demo-offline',lastApiTest:null,isDemo:true}};
    if (action === 'demoReset') { const state = reset(); return {ok:true,room:visibleRoom(state.room),students:copy(state.students),isDemo:true}; }
    const state = read();
    const response = data => ({ok:true,...copy(data),isDemo:true});
    if (action === 'rooms') return response({rooms:[visibleRoom(state.room)]});
    if (action === 'room') return response({room:roomFor(state,payload.roomId),students:state.students.map(summary)});
    if (action === 'studentDetail') { roomFor(state,payload.roomId); return response({student:findStudent(state,payload.studentId)}); }
    if (action === 'exportStudents') {
      roomFor(state,payload.roomId);
      return response({students:payload.cursor ? [] : state.students,nextCursor:null});
    }
    if (action === 'toggleRoom') {
      roomFor(state,payload.roomId);
      if (typeof payload.open !== 'boolean') fail('VALIDATION','활동 상태를 확인해 주세요.');
      state.room.open=payload.open; persist(state); return response({room:visibleRoom(state.room)});
    }
    if (action === 'updateRoom') {
      roomFor(state,payload.roomId);
      const value=Number(payload.pollSeconds);
      if (!Number.isInteger(value) || value<5 || value>60) fail('VALIDATION','갱신 간격은 5~60초로 설정해 주세요.');
      state.room.pollSeconds=value;persist(state);return response({room:visibleRoom(state.room)});
    }
    if (action === 'demoSetScenario') {
      const original = findStudent(state,payload.studentId);
      if (!Number.isInteger(payload.stage) || payload.stage<0 || payload.stage>6) fail('VALIDATION','0~6 단계 중에서 선택해 주세요.');
      const index=STUDENT_IDS.indexOf(original.id)+1;
      const student=buildDemoStudent({id:original.id,roomId:ROOM_ID,index,stage:payload.stage,now:timestamp()});
      student.revision=(original.revision || 0)+1;
      state.students[state.students.findIndex(item=>item.id===student.id)]=student;
      persist(state);return response({student,room:visibleRoom(state.room)});
    }
    if (action === 'resetRecovery') {
      roomFor(state,payload.roomId);
      const student=findStudent(state,payload.studentId);
      state.recoveryCodes[student.id]=`DEMO-STUDENT-${STUDENT_IDS.indexOf(student.id)+1}-${timestamp()}`;
      persist(state);return response({recoveryCode:state.recoveryCodes[student.id],studentId:student.id});
    }
    if (action === 'join' || action === 'restore') {
      requireOpen(state);
      if (normalizeCode(payload.code)!==normalizeCode(state.room.code)) fail('ROOM_NOT_FOUND','가상 반 참여 코드는 DEMO2026입니다.');
      let student;
      if (action === 'restore') student=state.students.find(item => normalizeCode(state.recoveryCodes[item.id])===normalizeCode(payload.recoveryCode));
      else student=state.students.find((item,index) => item.number===String(payload.number) || String(index+1)===String(payload.number));
      if (!student) fail(action==='restore'?'RECOVERY_INVALID':'DEMO_ONLY','가상학생 1~3 중에서 선택해 체험해 주세요.');
      if (student.id !== currentId()) fail('DEMO_ONLY','가상 반 대시보드에서 해당 학생의 ‘학생 화면 체험’을 열어 주세요.');
      touch(student);persist(state);
      return response({student,room:visibleRoom(state.room),recoveryCode:state.recoveryCodes[student.id]});
    }
    const student=findStudent(state);
    if (action === 'studentMe') return response({student,room:visibleRoom(state.room)});
    if (action === 'exportSubmission') return response({submission:createSubmission({room:state.room,student,exportedAt:timestamp()})});
    if (action === 'heartbeat') {touch(student);persist(state);return response({room:visibleRoom(state.room)});}
    requireOpen(state);
    if (action === 'saveProgress') {
      const patch=checkedPatch(student,payload.patch);
      if (Object.keys(patch).length) {
        if (!Number.isInteger(payload.expectedRevision) || payload.expectedRevision!==(student.revision || 0)) fail('PROGRESS_CONFLICT','다른 화면에서 가상 학생의 기록이 변경되었습니다. 현재 입력을 복사한 뒤 최신 기록을 불러와 주세요.');
        Object.assign(student,patch);touch(student,true);
      } else touch(student);
      persist(state);return response({student,room:visibleRoom(state.room)});
    }
    if (action === 'worksheetAnswers' || action === 'submitQuiz') {
      const unit=grammar.find(item=>item.id===payload.grammarId);
      if (!unit || !student.selectedGrammar.includes(unit.id)) fail('PREREQUISITE','먼저 복습할 문법을 선택해 주세요.');
      if (action === 'worksheetAnswers') return response({items:unit.worksheet.items});
      if (student.stage<3) fail('PREREQUISITE','먼저 문법 복습 단계로 이동해 주세요.');
      if (!Array.isArray(payload.answers) || payload.answers.length!==unit.quiz.length || payload.answers.some((answer,index)=>!Number.isInteger(answer)||answer<0||answer>=unit.quiz[index].options.length)) fail('VALIDATION','모든 퀴즈의 답을 선택해 주세요.');
      const results=unit.quiz.map((question,index)=>({correct:question.answer===payload.answers[index],answer:question.answer,explanation:question.explanation}));
      const score=Math.round(results.filter(item=>item.correct).length/results.length*100),passed=score>=80,old=student.quizResults[unit.id];
      student.quizResults[unit.id]={score:Math.max(score,old?.score || 0),passed:Boolean(passed || old?.passed),attempts:(old?.attempts || 0)+1,at:timestamp()};
      touch(student,true);persist(state);return response({score,passed,results,student});
    }
    if (action === 'ai') {
      let text;
      if (payload.mode==='chat') {
        stringField(payload.input,'메시지',1000,1);
        text='가상 도우미의 체험 응답입니다. 그 장면을 떠올리면 어떤 마음이 드나요? 설렘·고마움·아쉬움 중 가까운 감정을 골라 보고, 아래에 내 노래의 주제를 정리해 보세요.';
      } else if (payload.mode==='recommend') {
        if (!student.koreanLyrics.trim()) fail('PREREQUISITE','한국어 가사를 먼저 작성해 주세요.');
        const recommendations=localRecommendations(student);
        student.recommendations=recommendations;student.updatedAt=timestamp();persist(state);
        return response({recommendations,simulated:true});
      } else if (['feedback','polish'].includes(payload.mode)) {
        if (student.stage<4 || !student.selectedGrammar.every(id=>student.quizResults[id]?.passed)) fail('PREREQUISITE','선택한 문법의 복습 퀴즈를 먼저 통과해 주세요.');
        if (!student.englishLyrics.trim()) fail('PREREQUISITE','직접 작성한 영어 가사를 먼저 입력해 주세요.');
        if (payload.mode==='feedback') text=`가상 도우미의 체험 피드백입니다. 실제 AI 분석은 수행하지 않았어요.\n\n[구조] 한국어 ${lines(student.koreanLyrics).length}줄, 영어 ${lines(student.englishLyrics).length}줄을 작성했어요.\n[길이] 영어 한 줄에 4~8단어가 들어가는지 소리 내어 읽어 보세요.\n[라임] 각 줄 끝에서 비슷하게 들리는 소리를 찾아보세요.\n[문법] 선택한 표현 ${student.selectedGrammar.length}개를 하나씩 밑줄 그어 보세요.\n[다음 수정 한 가지] 가장 길게 느껴지는 한 문장을 골라 줄을 나누어 보세요.`;
        else {
          if (!student.koreanLyrics.trim()) fail('PREREQUISITE','한국어와 영어 가사를 모두 입력해 주세요.');
          const versions=[['원문 흐름 유지',student.koreanLyrics,student.englishLyrics],['짧은 줄로 나누기',wrapLines(student.koreanLyrics,3),wrapLines(student.englishLyrics,6)],['호흡을 더 짧게',wrapLines(student.koreanLyrics,2),wrapLines(student.englishLyrics,4)]];
          text='가상 도우미의 체험 결과입니다. 실제 AI 요청 없이 작성한 단어의 줄바꿈만 바꾸었어요.\n\n'+versions.map(([title,korean,english],index)=>`버전 ${index+1} · ${title}\n[Verse 1]\n${korean}\n\n[Verse 2]\n${english}`).join('\n\n');
        }
      } else if (payload.mode==='rhyme') {
        const word=stringField(payload.input,'라임 단어',100,1);
        text=`가상 라임 도구 · “${word}”를 입력했어요.\n아래는 기능을 둘러보기 위한 고정 예시이며 입력 단어를 실제 분석한 결과는 아닙니다.\n\n한국어 비슷한 소리 예시: 꿈 · 춤 · 숨 · 품 · 봄\n영어 각운 예시: light · night · bright · flight · sight\n실제 수업에서는 교사의 AI 연결을 통해 입력한 단어에 맞는 설명을 받습니다.`;
      } else fail('VALIDATION','지원하지 않는 AI 기능입니다.');
      return response({text,simulated:true});
    }
    fail('UNKNOWN_ACTION','지원하지 않는 가상 교실 기능입니다.');
  }
  return {api,reset,getState};
}

let singleton;
function engine() {
  if (!singleton) singleton=createDemoEngine({storage:browserStorage()});
  return singleton;
}
export async function demoApi(action,payload={}) { return engine().api(action,payload); }
export function resetDemo() { return engine().reset(); }
export function getDemoState() { return engine().getState(); }
