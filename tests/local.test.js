import test from 'node:test';
import assert from 'node:assert/strict';
import grammar from '../content/grammar.json' with {type:'json'};
import {createLocalEngine,makeInvitation,parseInvitation,invitationFromLocation,TEACHER_STORAGE_KEY,STUDENT_STORAGE_KEY} from '../src/local.js';
import {createSubmission} from '../shared/submission.js';
import {buildDemoStudent} from '../server/demo-data.js';

function memoryStorage(){const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),values};}
function setup(extra={}){let seq=0;let time=1800000000000;return createLocalEngine({storage:memoryStorage(),now:()=>time++,randomId:()=>`local-id-${++seq}`,context:{search:''},...extra});}
function submission({roomId='class-one',studentId='learner-1',updatedAt=100,name='학생',number='30401'}={}){
  const room={id:roomId,name:'3학년 4반',code:'CLASS001',createdAt:10};
  const student={...buildDemoStudent({id:studentId,roomId,index:3,now:updatedAt}),name,number,isDemo:false};
  return createSubmission({room,student,exportedAt:updatedAt});
}

test('class invitations carry Unicode class settings across devices without a lookup service',async()=>{
  const teacher=setup();
  const {room}=await teacher.api('createRoom',{name:'나래쌤의 3학년 4반'});
  const code=makeInvitation(room);
  assert.ok(code.startsWith('GSM2.'));
  assert.equal(parseInvitation(code).name,room.name);
  assert.equal(parseInvitation(`https://example.com/student?class=${encodeURIComponent(code)}`).id,room.id);
  const location={search:`?class=${encodeURIComponent(code)}`};
  assert.equal(invitationFromLocation(location).id,room.id);
  const student=setup({context:location});
  const joined=await student.api('join',{number:'30401',name:'학생'});
  assert.equal(joined.room.id,room.id);assert.equal(joined.student.name,'학생');
  assert.equal((await teacher.api('room',{roomId:room.id})).students.length,0);
});
test('personal work starts without a classroom and local records survive engine reload',async()=>{
  const storage=memoryStorage(),first=setup({storage});
  await assert.rejects(first.api('studentMe'),{code:'NOT_JOINED'});
  const joined=await first.api('join',{number:'30401',name:'학생'});
  const saved=await first.api('saveProgress',{patch:{theme:'우리 반의 졸업을 노래하기'},expectedRevision:0});
  assert.equal(saved.student.revision,1);
  const reloaded=setup({storage});
  assert.equal((await reloaded.api('studentMe')).student.theme,'우리 반의 졸업을 노래하기');
  assert.equal(joined.room.id,'personal-workspace');
  assert.ok(storage.values.has(STUDENT_STORAGE_KEY));
});
test('unknown short room identifiers cannot pretend to restore another device class',async()=>{
  const engine=setup();
  await assert.rejects(engine.api('join',{code:'ABCD1234',number:'1',name:'학생'}),{code:'INVITATION_REQUIRED'});
  assert.throws(()=>parseInvitation('broken'),{code:'INVITATION_FORMAT'});
});
test('progression and revision checks apply to real browser records',async()=>{
  const engine=setup();await engine.api('join',{number:'1',name:'학생'});
  await assert.rejects(engine.api('saveProgress',{patch:{stage:6},expectedRevision:0}),{code:'PREREQUISITE'});
  const saved=await engine.api('saveProgress',{patch:{theme:'직접 작성한 노래 주제'},expectedRevision:0});
  await assert.rejects(engine.api('saveProgress',{patch:{theme:'이전 탭의 내용'},expectedRevision:0}),{code:'PROGRESS_CONFLICT'});
  assert.equal((await engine.api('studentMe')).student.theme,saved.student.theme);
  await assert.rejects(engine.api('saveProgress',{patch:{name:'다른 이름'},expectedRevision:1}),{code:'VALIDATION'});
});
test('student backup restores identity, quiz results and writing on another device',async()=>{
  const one=setup();await one.api('restoreSubmission',{submission:submission()});
  const exported=(await one.api('exportSubmission')).submission;
  const two=setup();
  const restored=await two.api('restoreSubmission',{submission:exported});
  assert.equal(restored.student.id,exported.student.id);
  assert.equal(restored.student.finalLyrics,exported.student.finalLyrics);
  assert.deepEqual(restored.student.quizResults,exported.student.quizResults);
  assert.ok(restored.student.revision>exported.student.revision);
  assert.equal((await two.api('studentMe')).student.id,restored.student.id);
  await two.api('leaveStudent');await assert.rejects(two.api('studentMe'),{code:'NOT_JOINED'});
});
test('restoring an inconsistent claimed stage cannot skip the prerequisite learning steps',async()=>{
  const file=submission();file.student.theme='';file.student.koreanLyrics='';file.student.quizResults={};
  const engine=setup();const restored=await engine.api('restoreSubmission',{submission:file});
  assert.equal(restored.student.stage,0);
  assert.equal(restored.student.finalLyrics,file.student.finalLyrics);
});
test('teacher imports latest student files only and never auto-reads student device records',async()=>{
  const storage=memoryStorage(),engine=setup({storage});
  await engine.api('join',{number:'2',name:'학생'});
  assert.equal((await engine.api('rooms')).rooms.length,0);
  const first=await engine.api('importSubmissions',{submissions:[submission()]});
  assert.equal(first.imported,1);assert.equal(first.updated,0);
  const duplicate=await engine.api('importSubmissions',{submissions:[submission()]});
  assert.equal(duplicate.skipped,1);
  const later=submission({updatedAt:200});later.student.songTitle='새로운 노래';
  const update=await engine.api('importSubmissions',{submissions:[later]});
  assert.equal(update.updated,1);
  const detail=await engine.api('studentDetail',{roomId:'class-one',studentId:'learner-1'});
  assert.equal(detail.student.songTitle,'새로운 노래');assert.ok(detail.student.importedAt);
  const summary=await engine.api('room',{roomId:'class-one'});
  assert.ok(!('finalLyrics' in summary.students[0]));assert.ok(summary.students[0].importedAt);
  assert.ok(storage.values.has(TEACHER_STORAGE_KEY));
});
test('conflicting student identities and malformed files do not overwrite imported work',async()=>{
  const engine=setup();await engine.api('importSubmissions',{submissions:[submission()]});
  const conflict=await engine.api('importSubmissions',{submissions:[submission({name:'다른 학생',updatedAt:200}),{bad:'file'}]});
  assert.equal(conflict.conflicts,1);assert.equal(conflict.skipped,2);assert.equal(conflict.errors.length,2);
  assert.equal((await engine.api('studentDetail',{roomId:'class-one',studentId:'learner-1'})).student.name,'학생');
});
test('teacher stores encrypted AI tickets and invitations contain no raw provider key',async()=>{
  const storage=memoryStorage(),calls=[];
  const engine=setup({storage,remote:async(action,payload)=>{
    calls.push({action,payload});
    if(action==='saveApiKey')return {ok:true,aiTicket:'opaque-encrypted-token',model:'gemini-2.5-flash'};
    if(action==='me')return {ok:true,teacher:{id:'teacher',authenticated:true}};
    if(action==='testApi')return {ok:true,message:'연결 확인',model:'gemini-2.5-flash'};
    return {ok:true,text:'실제 AI 응답'};
  }});
  const {room}=await engine.api('createRoom',{name:'수업'});
  await engine.api('saveApiKey',{apiKey:'raw-secret-do-not-store',model:'gemini-2.5-flash'});
  const refreshed=(await engine.api('rooms')).rooms[0];
  assert.equal(parseInvitation(refreshed.invitation).aiTicket,'opaque-encrypted-token');
  assert.ok(!storage.values.get(TEACHER_STORAGE_KEY).includes('raw-secret-do-not-store'));
  assert.equal((await engine.api('me')).teacher.hasApiKey,true);
  await engine.api('testApi');assert.equal(calls.at(-1).payload.aiTicket,'opaque-encrypted-token');
  assert.equal(room.id,refreshed.id);
});
test('local demo seeding is idempotent and importing files preserves unrelated storage',async()=>{
  const storage=memoryStorage();storage.setItem('unrelated-work','keep');
  const engine=setup({storage});const created=await engine.api('createDemoRoom');
  assert.equal(created.created,true);assert.equal((await engine.api('room',{roomId:created.room.id})).students.length,3);
  assert.equal((await engine.api('createDemoRoom')).created,false);
  assert.equal((await engine.api('rooms')).rooms.length,1);
  assert.equal(storage.getItem('unrelated-work'),'keep');
});
test('blocked storage is explicitly reported while current writing remains exportable',async()=>{
  const blocked={getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');}};
  const engine=setup({storage:blocked});const joined=await engine.api('join',{number:'1',name:'학생'});
  assert.equal(joined.storagePersistent,false);
  const saved=await engine.api('saveProgress',{patch:{theme:'저장 파일로 내보낼 글'},expectedRevision:0});
  assert.equal(saved.storagePersistent,false);
  assert.equal((await engine.api('exportSubmission')).submission.student.theme,'저장 파일로 내보낼 글');
});

test('worksheet completion unlocks the quiz and every selected quiz unlocks English writing',async()=>{
  const {sheetAnswerValues}=await import('../shared/grading.js');
  const engine=setup();await engine.api('join',{number:'7',name:'학생'});
  let r=await engine.api('saveProgress',{patch:{theme:'친구',stage:1},expectedRevision:0});
  r=await engine.api('saveProgress',{patch:{koreanLyrics:'창가에 모여 앉은 우리\n별것 아닌 얘기에 웃었지\n각자 다른 길로 가도\n오늘을 잊지 않을게',stage:2},expectedRevision:r.student.revision});
  r=await engine.api('saveProgress',{patch:{selectedGrammar:['l1-whether','l2-so-that'],stage:3},expectedRevision:r.student.revision});
  await assert.rejects(engine.api('sheetAnswers',{grammarId:'l1-whether'}),{code:'PREREQUISITE'});
  await assert.rejects(engine.api('submitQuiz',{grammarId:'l1-whether',answers:[]}),{code:'PREREQUISITE'});
  const first=await engine.api('checkSheet',{grammarId:'l1-whether',answers:[]});
  assert.equal(first.completed,false);
  assert.ok((await engine.api('sheetAnswers',{grammarId:'l1-whether'})).answers.length>5);
  for(const id of ['l1-whether','l2-so-that']){const unit=grammar.find(item=>item.id===id);const result=await engine.api('checkSheet',{grammarId:id,answers:sheetAnswerValues(unit)});assert.equal(result.completed,true);assert.equal(result.student.sheetResults[id].score,id==='l1-whether'?first.score:100);}
  r=await engine.api('studentMe');r=await engine.api('saveProgress',{patch:{stage:4},expectedRevision:r.student.revision});assert.equal(r.student.stage,4);
  await assert.rejects(engine.api('worksheetAnswers',{grammarId:'l1-whether'}),{code:'PREREQUISITE'});
  for(const id of ['l1-whether','l2-so-that']){const unit=grammar.find(item=>item.id===id);await engine.api('submitQuiz',{grammarId:id,answers:unit.quiz.map(q=>q.type==='short'?q.answers[0]:q.answer)});}
  assert.ok((await engine.api('worksheetAnswers',{grammarId:'l1-whether'})).items.length>2);
  r=await engine.api('studentMe');r=await engine.api('saveProgress',{patch:{stage:5},expectedRevision:r.student.revision});assert.equal(r.student.stage,5);
  await assert.rejects(engine.api('previewFill',{}),{code:'FORBIDDEN'});
});
test('teacher preview is stored apart from student work, can jump stages and fill sample content',async()=>{
  const storage=memoryStorage();
  const student=setup({storage});await student.api('join',{number:'1',name:'학생'});
  const preview=setup({storage,preview:true});
  const joined=await preview.api('join',{});
  assert.equal(joined.student.name,'교사 미리보기');
  const jumped=await preview.api('saveProgress',{patch:{stage:6},expectedRevision:0});assert.equal(jumped.student.stage,6);
  const filled=await preview.api('previewFill',{stage:7});
  assert.equal(filled.student.stage,7);assert.ok(filled.student.finalLyrics.includes('[Verse 2]'));
  assert.ok(filled.student.selectedGrammar.every(id=>filled.student.quizResults[id].passed&&filled.student.sheetResults[id].completed));
  assert.equal((await student.api('studentMe')).student.stage,0);
  await preview.api('previewReset');await assert.rejects(preview.api('studentMe'),{code:'NOT_JOINED'});
});
test('records saved by the 7-step version keep their earned progress after the upgrade',async()=>{
  const storage=memoryStorage();
  const old={...buildDemoStudent({id:'old-1',roomId:'r1',index:3,now:5}),stage:6,flowVersion:undefined,sheetResults:undefined};
  storage.setItem(STUDENT_STORAGE_KEY,JSON.stringify({version:2,records:[{key:'r1:old-1',room:{id:'r1',name:'반',code:'C',open:true,createdAt:1},student:old}],activeId:'r1:old-1',activeByRoom:{r1:'r1:old-1'}}));
  const engine=setup({storage});
  const {student}=await engine.api('studentMe');
  assert.equal(student.stage,7);
  assert.ok(student.selectedGrammar.every(id=>student.sheetResults[id].completed));
});
test('version 2 submission files are migrated to the eight-step flow',async()=>{
  const value=submission();value.version=2;value.student.stage=6;delete value.student.sheetResults;
  const engine=setup();const restored=await engine.api('restoreSubmission',{submission:value});
  assert.equal(restored.student.stage,7);
  assert.ok(restored.student.selectedGrammar.every(id=>restored.student.sheetResults[id].legacy));
});

test('preview fill is inclusive of the target step and clears every later step',async()=>{
  const preview=setup({preview:true});
  await preview.api('join',{});
  const full=await preview.api('previewFill',{stage:7});
  assert.ok(full.student.finalLyrics && full.student.songTitle && full.student.musicStyle);
  assert.ok(Object.keys(full.quizKeys||{}).length>=2,'quiz keys come back so the quiz form can be prefilled');
  const expectations=[
    [0,s=>s.theme && !s.koreanLyrics && s.selectedGrammar.length===0],
    [1,s=>s.koreanLyrics && s.selectedGrammar.length===0],
    [2,s=>s.selectedGrammar.length>=2 && Object.keys(s.sheetResults).length===0],
    [3,s=>Object.values(s.sheetResults).every(r=>r.completed) && Object.keys(s.sheetResults).length>=2 && Object.keys(s.quizResults).length===0],
    [4,s=>Object.values(s.quizResults).every(r=>r.passed) && Object.keys(s.quizResults).length>=2 && !s.englishLyrics],
    [5,s=>s.englishLyrics && !s.finalLyrics && !s.musicStyle],
    [6,s=>s.finalLyrics && s.musicStyle && s.songTitle],
  ];
  for(const [stage,ok] of expectations){
    const {student}=await preview.api('previewFill',{stage});
    assert.equal(student.stage,stage);
    assert.ok(ok(student),`stage ${stage} fill state`);
  }
});
