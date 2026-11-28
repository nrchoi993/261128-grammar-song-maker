import test from 'node:test';
import assert from 'node:assert/strict';
import grammar from '../content/grammar.json' with {type:'json'};
import {createDemoEngine,DEMO_STORAGE_KEY,isDemoMode,getDemoStudentId} from '../src/demo.js';

function memoryStorage() {
  const data = new Map();
  return {getItem:key=>data.get(key) ?? null,setItem:(key,value)=>data.set(key,value),data};
}
const fixture = options => createDemoEngine({storage:memoryStorage(),now:()=>1800000000000,...options});

test('demo starts with exactly one marked room and three marked students in distinct stages',async()=>{
  const engine=fixture();
  const {rooms}=await engine.api('rooms');
  assert.equal(rooms.length,1);assert.equal(rooms[0].id,'demo-room');assert.equal(rooms[0].isDemo,true);
  const state=engine.getState();
  assert.deepEqual(state.students.map(item=>item.name),['가상학생 1','가상학생 2','가상학생 3']);
  assert.deepEqual(state.students.map(item=>item.stage),[0,4,7]);
  assert.ok(state.students.every(item=>item.isDemo===true));
  assert.ok(state.students.every(item=>item.sunoUrl===''));
  await assert.rejects(engine.api('join',{code:'DEMO2026',number:'90002'}),{code:'DEMO_ONLY'});
  const joined=await engine.api('join',{code:'DEMO2026',number:'90001'});
  assert.equal(joined.student.id,(await engine.api('studentMe')).student.id);
});
test('demo persistence uses its own key and reset restores only sample students',async()=>{
  const storage=memoryStorage();storage.setItem('unrelated-real-session','unchanged');
  const one=fixture({storage});
  const result=await one.api('studentMe');
  await one.api('saveProgress',{patch:{theme:'수정한 가상 주제'},expectedRevision:result.student.revision});
  const two=fixture({storage});
  assert.equal((await two.api('studentMe')).student.theme,'수정한 가상 주제');
  two.reset();assert.equal(two.getState().students.length,3);
  assert.notEqual(two.getState().students[0].theme,'수정한 가상 주제');
  assert.equal(storage.getItem('unrelated-real-session'),'unchanged');
  assert.ok(storage.getItem(DEMO_STORAGE_KEY));
});
test('demo room polling returns small summaries and keeps writing in student detail',async()=>{
  const engine=fixture();
  const {students}=await engine.api('room',{roomId:'demo-room'});
  assert.ok(students.every(student=>!('koreanLyrics'in student)&&!('chat'in student)&&!('finalLyrics'in student)));
  const {student}=await engine.api('studentDetail',{roomId:'demo-room',studentId:'demo-student-3'});
  assert.ok(student.koreanLyrics && student.finalLyrics);assert.ok(Array.isArray(student.chat));
  await assert.rejects(engine.api('room',{roomId:'real-room'}),{code:'FORBIDDEN'});
});
test('demo saves enforce immutable identity, ordered stages and optimistic revisions',async()=>{
  const engine=fixture();
  const current=(await engine.api('studentMe')).student;
  await assert.rejects(engine.api('saveProgress',{patch:{name:'변경'},expectedRevision:current.revision}),{code:'VALIDATION'});
  await assert.rejects(engine.api('saveProgress',{patch:{stage:7},expectedRevision:current.revision}),{code:'PREREQUISITE'});
  const saved=await engine.api('saveProgress',{patch:{theme:'나의 꿈을 향한 작은 발걸음'},expectedRevision:current.revision});
  assert.equal(saved.student.revision,current.revision+1);
  await assert.rejects(engine.api('saveProgress',{patch:{theme:'오래된 다른 화면'},expectedRevision:current.revision}),{code:'PROGRESS_CONFLICT'});
  const heartbeat=await engine.api('heartbeat');assert.equal(heartbeat.room.id,'demo-room');
  assert.equal((await engine.api('studentMe')).student.revision,saved.student.revision);
});
test('selected demo grammar requires quiz passing and grading preserves highest score',async()=>{
  const engine=fixture({studentId:'demo-student-2'});
  const current=(await engine.api('studentMe')).student;
  assert.equal(current.stage,4);
  await assert.rejects(engine.api('saveProgress',{patch:{stage:5},expectedRevision:current.revision}),{code:'PREREQUISITE'});
  const remaining=current.selectedGrammar.find(id=>!current.quizResults[id].passed);
  const unit=grammar.find(item=>item.id===remaining);
  const result=await engine.api('submitQuiz',{grammarId:remaining,answers:unit.quiz.map(question=>question.type==='short'?question.answers[0]:question.answer)});
  assert.equal(result.score,100);assert.equal(result.passed,true);
  const saved=await engine.api('saveProgress',{patch:{stage:5},expectedRevision:result.student.revision});
  assert.equal(saved.student.stage,5);
  const retry=await engine.api('submitQuiz',{grammarId:remaining,answers:unit.quiz.map(question=>question.type==='short'?'zzz':(question.answer+1)%question.options.length)});
  assert.equal(retry.score,0);assert.equal(retry.student.quizResults[remaining].score,100);assert.equal(retry.student.quizResults[remaining].passed,true);
});
test('demo curriculum withholds answers until explicit selected-unit review',async()=>{
  const engine=fixture({studentId:'demo-student-2'});
  const {curriculum}=await engine.api('curriculum');
  assert.ok(curriculum.every(unit=>unit.quiz.every(question=>!('answer'in question)&&!('answers'in question)&&!('explanation'in question))));
  assert.ok(curriculum.every(unit=>!unit.worksheet.items&&unit.sheet.sections.every(section=>section.lines.every(line=>!('text'in line)&&line.segments.every(segment=>!('answers'in segment)&&!('answer'in segment))))));
  const state=engine.getState().students[1];
  const id=state.selectedGrammar.find(item=>state.quizResults[item].passed);
  await assert.rejects(engine.api('worksheetAnswers',{grammarId:state.selectedGrammar.find(item=>!state.quizResults[item].passed)}),{code:'PREREQUISITE'});
  const {items}=await engine.api('worksheetAnswers',{grammarId:id});
  assert.ok(items[0].answer);
  await assert.rejects(engine.api('worksheetAnswers',{grammarId:'unknown'}),{code:'PREREQUISITE'});
});
test('demo scenario changes supply consistent prerequisites and revisions',async()=>{
  const engine=fixture();
  const original=(await engine.api('studentMe')).student;
  const result=await engine.api('demoSetScenario',{studentId:original.id,stage:6});
  assert.equal(result.student.revision,original.revision+1);
  assert.equal(result.student.stage,6);assert.ok(result.student.englishLyrics);
  assert.ok(result.student.selectedGrammar.every(id=>result.student.quizResults[id].passed));
  const final=await engine.api('saveProgress',{patch:{finalLyrics:'[Verse 1]\n가상 최종 가사',songTitle:'가상 제목',stage:7},expectedRevision:result.student.revision});
  assert.equal(final.student.stage,7);
  await engine.api('demoReset');assert.deepEqual(engine.getState().students.map(student=>student.stage),[0,4,7]);
});
test('demo AI never contacts a network and cannot report real API connection success',async()=>{
  const savedFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw new Error('unexpected network call');};
  try {
    const engine=fixture({studentId:'demo-student-3'});
    for(const mode of ['chat','recommend','feedback','polish','rhyme']) {
      const data=await engine.api('ai',{mode,input:'꿈'});
      assert.equal(data.simulated,true);
      if(mode==='recommend') assert.ok(data.recommendations.length>=2 && data.recommendations.length<=5);
      else assert.match(data.text,/가상/);
    }
    await assert.rejects(engine.api('testApi'),{code:'DEMO_ONLY'});
    await assert.rejects(engine.api('saveApiKey',{apiKey:'should-not-save'}),{code:'DEMO_ONLY'});
    assert.ok(!JSON.stringify(engine.getState()).includes('should-not-save'));
  } finally {globalThis.fetch=savedFetch;}
});
test('blocked browser storage falls back to memory and keeps local changes',async()=>{
  const storage={getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');}};
  const engine=fixture({storage});
  const current=(await engine.api('studentMe')).student;
  await engine.api('saveProgress',{patch:{theme:'메모리로 보관하는 체험 주제'},expectedRevision:current.revision});
  assert.equal((await engine.api('studentMe')).student.theme,'메모리로 보관하는 체험 주제');
  engine.reset();assert.equal(engine.getState().students.length,3);
});
test('demo mode detection is safe without a browser and closed class prevents content mutation',async()=>{
  assert.equal(isDemoMode(),false);assert.equal(getDemoStudentId(),'demo-student-1');
  const engine=fixture();const current=(await engine.api('studentMe')).student;
  await engine.api('toggleRoom',{roomId:'demo-room',open:false});
  await assert.rejects(engine.api('saveProgress',{patch:{theme:'저장 금지'},expectedRevision:current.revision}),{code:'ROOM_CLOSED'});
  assert.equal((await engine.api('studentMe')).room.open,false);
});
