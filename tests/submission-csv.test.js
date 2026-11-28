import test from 'node:test';
import assert from 'node:assert/strict';
import {submissionCsvRows,parseSubmissionCsv,parseCsv} from '../shared/submission-csv.js';
import {createSubmission} from '../shared/submission.js';
import {buildDemoClass} from '../server/demo-data.js';
import {csvText} from '../src/export-data.js';

test('student CSV imports preserve Korean, quotations, multiline lyrics and quiz results',()=>{
  const {room,students}=buildDemoClass({now:1800000000000});
  students[2].koreanLyrics='별, 하나를 골라\n"너를 위해" 노래해\n다시 만나는 날에도\n함께 꿈을 기억해';
  const source=createSubmission({room,student:students[2]});
  const parsed=parseSubmissionCsv(csvText(submissionCsvRows(source)));
  assert.equal(parsed.length,1);
  for(const field of ['id','number','name','koreanLyrics','englishLyrics','finalLyrics','stage']) assert.deepEqual(parsed[0].student[field],source.student[field]);
  assert.deepEqual(parsed[0].student.quizResults,source.student.quizResults);
});
test('CSV formula neutralization is reversible without stripping genuine apostrophes',()=>{
  const {room,students}=buildDemoClass();
  for(const theme of ['=SUM(1,2)',' +1',"'=a",'@a','-a']){
    students[0].theme=theme;
    const source=createSubmission({room,student:students[0]});
    assert.equal(parseSubmissionCsv(csvText(submissionCsvRows(source)))[0].student.theme,theme);
  }
});
test('CSV parser rejects malformed and unrelated files',()=>{
  assert.throws(()=>parseCsv('"unfinished'),{code:'IMPORT_CSV'});
  assert.throws(()=>parseCsv('"done"bad,next'),{code:'IMPORT_CSV'});
  assert.throws(()=>parseSubmissionCsv('이름,가사\n학생,노래'),{code:'IMPORT_CSV'});
  assert.deepEqual(parseCsv('\uFEFF"a","b"\r\n"x\ny","say ""hi"""'),[['a','b'],['x\ny','say "hi"']]);
});
