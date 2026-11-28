import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildDemoClass,buildDemoStudent,DEMO_GRAMMAR_IDS} from '../server/demo-data.js';
import {sanitizeProgress,lyricReady} from '../server/core.js';

const units = JSON.parse(readFileSync(new URL('../content/grammar.json',import.meta.url),'utf8'));

test('sample class contains exactly three labeled students at complementary stages',()=>{
  const {room,students} = buildDemoClass({now:12345});
  assert.equal(room.isDemo,true);assert.equal(room.studentCount,3);
  assert.deepEqual(students.map(s=>s.name),['가상학생 1','가상학생 2','가상학생 3']);
  assert.deepEqual(students.map(s=>s.stage),[0,4,7]);
  assert.equal(new Set(students.map(s=>s.id)).size,3);
  assert.ok(students.every(s=>s.isDemo && s.roomId===room.id && s.sunoUrl===''));
});
test('sample vocabulary IDs exist and review scenario requires one more pass',()=>{
  assert.ok(DEMO_GRAMMAR_IDS.every(id=>units.some(u=>u.id===id)));
  const student = buildDemoClass().students[1];
  assert.ok(lyricReady(student.koreanLyrics,true));
  assert.ok(student.selectedGrammar.every(id=>student.sheetResults[id].completed));
  assert.equal(Object.values(student.quizResults).filter(x=>x.passed).length,1);
  assert.throws(()=>sanitizeProgress(student,{stage:5},units),error=>error.code==='PREREQUISITE');
});
test('every sample scenario has consistent prerequisites under production progression checks',()=>{
  for(let stage=0;stage<=7;stage++) {
    const student = buildDemoStudent({index:3,stage,now:456});
    assert.doesNotThrow(()=>sanitizeProgress(student,{stage},units),`stage ${stage}`);
    if(stage>=5) assert.ok(student.selectedGrammar.every(id=>student.quizResults[id].passed));
  }
});
test('sample fixture calls produce isolated mutable records',()=>{
  const first=buildDemoClass(),second=buildDemoClass();
  first.students[1].selectedGrammar.push('bad');first.students[1].quizResults[DEMO_GRAMMAR_IDS[0]].score=0;
  assert.equal(second.students[1].selectedGrammar.length,2);
  assert.equal(second.students[1].quizResults[DEMO_GRAMMAR_IDS[0]].score,90);
});
