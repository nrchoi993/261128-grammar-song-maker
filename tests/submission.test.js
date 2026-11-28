import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDemoClass} from '../server/demo-data.js';
import {SUBMISSION_FORMAT,SUBMISSION_VERSION,MAX_SUBMISSION_BYTES,createSubmission,sanitizeSubmission} from '../shared/submission.js';

function fixture() {
  const {room,students}=buildDemoClass({roomId:'class-1',studentIds:['s-1','s-2','s-3'],now:1000});
  return createSubmission({room,student:students[2],exportedAt:1200});
}
function rejects(value,code='IMPORT_FORMAT') {
  assert.throws(()=>sanitizeSubmission(value),error=>error.code===code);
}
test('submission round-trip preserves Korean lyrics, newlines, identity and quiz results',()=>{
  const original=fixture();
  original.student.songTitle='쉼표, 따옴표 "나의 노래"';
  const restored=sanitizeSubmission(JSON.stringify(original));
  assert.equal(restored.format,SUBMISSION_FORMAT);assert.equal(restored.version,SUBMISSION_VERSION);
  assert.equal(restored.room.id,'class-1');assert.equal(restored.student.id,'s-3');
  assert.equal(restored.student.koreanLyrics,original.student.koreanLyrics);
  assert.equal(restored.student.songTitle,original.student.songTitle);
  assert.deepEqual(restored.student.quizResults,original.student.quizResults);
  assert.ok(restored.student.finalLyrics.includes('\n\n[Verse 2]\n'));
});
test('submission copying excludes raw credentials and prototype-controlled unknown fields',()=>{
  const raw=fixture();
  raw.room.apiKey='must-not-copy';raw.student.password='must-not-copy';raw.apiKey='must-not-copy';
  raw.room.aiTicket='opaque.encrypted.ticket';
  const encoded=JSON.stringify(raw).replace('"room":{','"room":{"__proto__":{"polluted":true},');
  const clean=sanitizeSubmission(encoded);
  assert.equal(clean.room.aiTicket,'opaque.encrypted.ticket');
  assert.equal(clean.room.apiKey,undefined);assert.equal(clean.student.password,undefined);assert.equal(clean.apiKey,undefined);
  assert.equal(Object.hasOwn(clean.room,'__proto__'),false);assert.equal({}.polluted,undefined);
});
test('unsupported versions, truncated JSON and non-object inputs are rejected without content disclosure',()=>{
  for(const value of [null,[],12,'{','[1]']) rejects(value);
  const raw=fixture();raw.version=1;rejects(raw);
  raw.version=SUBMISSION_VERSION;raw.format='other';rejects(raw);
  assert.throws(()=>sanitizeSubmission('{"private":"SECRET'),error=>!error.message.includes('SECRET'));
});
test('submission byte limit includes unknown data and counts UTF8 bytes',()=>{
  const raw=fixture();raw.unused='한'.repeat(Math.ceil(MAX_SUBMISSION_BYTES/3));
  rejects(raw,'IMPORT_SIZE');
  rejects(' '.repeat(MAX_SUBMISSION_BYTES+1),'IMPORT_SIZE');
});
test('identity and stage validation rejects class mismatch and invalid values',()=>{
  const cases=[
    value=>{value.student.roomId='other-class';},
    value=>{value.student.id='../student';},
    value=>{value.student.name='';},
    value=>{value.student.number=null;},
    value=>{value.student.stage=8;},
    value=>{value.student.stage='6';},
    value=>{value.student.revision=-1;},
    value=>{value.student.updatedAt=Infinity;},
  ];
  for(const mutate of cases){const raw=fixture();mutate(raw);rejects(raw);}
});
test('malformed grammar, scores, chat, links and recommendation rows are rejected',()=>{
  const cases=[
    value=>{value.student.selectedGrammar=['unknown'];},
    value=>{value.student.selectedGrammar=['l2-so-that','l2-so-that'];},
    value=>{value.student.quizResults['l2-so-that'].score=101;},
    value=>{value.student.quizResults['l2-so-that'].passed='yes';},
    value=>{value.student.quizResults['l2-so-that'].attempts=0;},
    value=>{value.student.chat=[{role:'system',content:'unsafe'}];},
    value=>{value.student.chat=[{role:'user',content:'x'.repeat(1501)}];},
    value=>{value.student.sunoUrl='javascript:alert(1)';},
    value=>{value.student.recommendations=[{id:'l2-so-that',reason:'설명',priority:0}];},
    value=>{value.student.recommendations=[{id:'unknown',reason:'설명',priority:1}];},
    value=>{value.room.aiTicket='x'.repeat(8001);},
  ];
  for(const mutate of cases){const raw=fixture();mutate(raw);rejects(raw);}
});
test('missing optional draft fields receive safe defaults without mutating input',()=>{
  const raw={format:SUBMISSION_FORMAT,version:SUBMISSION_VERSION,room:{id:'r1',name:'개인 작사활동'},student:{id:'s1',roomId:'r1',number:'30401',name:'나래',stage:0}};
  const clean=sanitizeSubmission(raw,{now:100});
  assert.equal(clean.student.revision,0);assert.equal(clean.student.theme,'');assert.deepEqual(clean.student.chat,[]);
  assert.equal(clean.student.createdAt,100);assert.equal(clean.exportedAt,100);assert.equal(clean.room.code,'');
  assert.equal(raw.student.chat,undefined);
});
