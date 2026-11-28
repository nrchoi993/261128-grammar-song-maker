import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const json = path => JSON.parse(readFileSync(new URL(`../${path}`,import.meta.url),'utf8'));
const units = json('content/grammar.json');
assert.equal(new Set(units.map(x=>x.id)).size,units.length,'중복 문법 ID');
for(const unit of units){
  assert.ok([1,2,3,4,6,7,8].includes(unit.lesson));
  assert.ok(unit.worksheet.source && unit.worksheet.items.length>=2);
  assert.ok(unit.quiz.length>=3);
  for(const question of unit.quiz){
    assert.equal(question.options.length,4);
    assert.equal(new Set(question.options).size,4);
    assert.ok(Number.isInteger(question.answer) && question.answer>=0 && question.answer<4);
    assert.ok(question.explanation);
  }
}
const vercel=json('vercel.json');
assert.equal(vercel.functions['api/index.js'].maxDuration,60);
for(const file of ['api/index.js','server/core.js','server/firebase.js','server/gemini.js','src/api.js','src/firebase.js','src/exports.js']){
  const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  assert.equal(result.status,0,`${file}: ${result.stderr}`);
}
for(const file of ['.env.example','README.md','배포_설정_안내.md','firestore.rules','content/sources.md']) assert.ok(existsSync(file),`${file} 누락`);
console.log(`프로젝트 구조 검사 통과 · 문법 ${units.length}개 / 퀴즈 ${units.reduce((n,u)=>n+u.quiz.length,0)}개 / 활동지 확인 ${units.reduce((n,u)=>n+u.worksheet.items.length,0)}개`);
