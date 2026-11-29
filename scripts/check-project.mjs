import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {RULES} from '../shared/grammar-check.js';
const json = path => JSON.parse(readFileSync(new URL(`../${path}`,import.meta.url),'utf8'));
const units = json('content/grammar.json');
assert.equal(new Set(units.map(x=>x.id)).size,units.length,'중복 문법 ID');
for(const unit of units){
  assert.ok([1,2,3,4,6,7,8].includes(unit.lesson));
  assert.ok(unit.worksheet.source && unit.worksheet.items.length>=2);
  assert.equal(unit.quiz.length,10,`${unit.id}: 퀴즈 10문항`);
  assert.ok(unit.concept?.formula?.length && unit.concept.examples.length===3,`${unit.id}: 개념 인포그래픽`);
  assert.ok(RULES[unit.id],`${unit.id}: 형태 확인 규칙`);
  for(const question of unit.quiz){
    assert.equal(question.type,'choice',`${question.id}: 객관식`);
    assert.ok(question.explanation && question.prompt);
    assert.ok(question.options.length>=2 && question.options.length<=4);
    assert.equal(new Set(question.options).size,question.options.length);
    assert.ok(Number.isInteger(question.answer) && question.answer>=0 && question.answer<question.options.length);
  }
}
const vercel=json('vercel.json');
assert.equal(vercel.functions['api/index.js'].maxDuration,90);
for(const file of ['api/index.js','server/app.js','server/core.js','server/store.js','server/password-auth.js','server/ai-ticket.js','server/ai.js','server/demo-data.js','shared/grading.js','shared/learning.js','shared/stages.js','shared/presence.js','shared/grammar-check.js','shared/report-csv.js','shared/sample.js','shared/rhyme.js','shared/song.js','src/api.js','src/session.js','src/presence.js','src/exports.js']){
  const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  assert.equal(result.status,0,`${file}: ${result.stderr}`);
}
for(const file of ['.env.example','README.md','배포_설정_안내.md','가상반_체험_안내.md','검증_기록.md','content/sources.md']) assert.ok(existsSync(file),`${file} 누락`);
console.log(`프로젝트 구조 검사 통과 · 문법 ${units.length}개 / 개념 카드 ${units.reduce((n,u)=>n+6+u.concept.notes.length,0)}장 (학습지 정리 ${units.reduce((n,u)=>n+u.concept.notes.length,0)}장 포함) / 객관식 퀴즈 ${units.reduce((n,u)=>n+u.quiz.length,0)}문항 / 종이 활동지 정답 ${units.reduce((n,u)=>n+u.worksheet.items.length,0)}개`);
