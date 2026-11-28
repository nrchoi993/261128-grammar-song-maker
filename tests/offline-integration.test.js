import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalEngine,makeInvitation} from '../src/local.js';
import {buildDemoClass} from '../server/demo-data.js';
import {createSubmission} from '../shared/submission.js';
import {submissionCsvRows,parseSubmissionCsv} from '../shared/submission-csv.js';
import {csvText} from '../src/export-data.js';
import {readFileSync} from 'node:fs';
const memory=()=>{const data=new Map();return{getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};};
const at=1800000000000;

test('actual teacher CSV import function batches a full 30-student class and preserves all records',async()=>{
  const {room,students}=buildDemoClass({roomId:'class-30',now:at});
  const source=Array.from({length:30},(_,i)=>createSubmission({room,student:{...students[2],id:`s-${i+1}`,number:String(30001+i),name:`학생 ${i+1}`},exportedAt:at}));
  const packs=source.map(submissionCsvRows);
  const content=csvText([packs[0][0],...packs.map(pack=>pack[1])]);
  const engine=createLocalEngine({storage:memory(),now:()=>at});
  const calls=[];let report,selected,importErrors;
  const api=async(action,payload)=>{if(action==='importSubmissions')calls.push(payload.submissions.length);return engine.api(action,payload);};
  const text=readFileSync(new URL('../src/Teacher.jsx',import.meta.url),'utf8');
  const begin=text.indexOf('  async function importFiles('),end=text.indexOf('\n  async function ',begin+25);
  assert.ok(begin>=0&&end>begin);
  const sourceFunction=text.slice(begin,end);
  const run=new Function('api','parseSubmissionCsv','setBusy','setImportReport','setImportErrors','rememberStorage','loadRooms','setRoomId','setDetailId','setDetailRefresh','refreshRoom','notify','errorLabel','count','roomId','currentRoom',`${sourceFunction};return importFiles;`)(
    api,parseSubmissionCsv,()=>{},value=>{report=value;},value=>{importErrors=value;},()=>{},async()=>[],value=>{selected=value;},()=>{},()=>{},async()=>{},()=>{},error=>error.message,value=>Number(value)||0,'',{current:''},
  );
  await run({target:{files:[{name:'class.csv',size:new TextEncoder().encode(content).byteLength,text:async()=>content}],value:'chosen'}});
  assert.deepEqual(calls,[20,10]);
  assert.equal(report.imported,30);assert.equal(report.skipped,0);assert.equal(selected,room.id);
  assert.deepEqual(importErrors,[]);
  assert.equal((await engine.api('exportStudents',{roomId:room.id})).students.length,30);
});

test('CSV restoration keeps a matching class AI invitation and AI requests omit student identity',async()=>{
  const {room,students}=buildDemoClass({now:at});room.aiTicket='opaque-class-ticket';room.model='gemini-2.5-flash';
  const value=createSubmission({room,student:students[2],exportedAt:at});
  const [csv]=parseSubmissionCsv(csvText(submissionCsvRows(value)));
  assert.equal(csv.room.aiTicket,undefined);
  let request;
  const engine=createLocalEngine({storage:memory(),now:()=>at,context:{invitation:makeInvitation(room)},remote:async(action,payload)=>{request={action,payload};return{text:'점검'};}});
  const restored=await engine.api('restoreSubmission',{submission:csv});
  assert.equal(restored.room.aiTicket,'opaque-class-ticket');
  await engine.api('ai',{mode:'chat',input:'나의 꿈'});
  assert.equal(request.payload.aiTicket,'opaque-class-ticket');
  for(const field of ['id','number','name','roomId','quizResults'])assert.ok(!(field in request.payload.student));
  assert.equal(request.payload.student.englishLyrics,students[2].englishLyrics);
  assert.throws(()=>makeInvitation({...room,createdAt:-1}),{code:'INVITATION_FORMAT'});
});

test('a delayed session check cannot restore teacher login after logout',async()=>{
  const original=globalThis.fetch;let release,checks=0;
  const response=body=>({ok:true,json:async()=>({ok:true,...body})});
  const session=await import(`../src/session.js?race=${Date.now()}`);
  globalThis.fetch=async(_url,options)=>{
    const {action}=JSON.parse(options.body);
    assert.equal(options.credentials,'same-origin');
    if(action==='teacherSession'){checks++;if(checks===1)return new Promise(resolve=>{release=resolve;});return response({teacher:{authenticated:true}});}
    return response({message:'logged out'});
  };
  try{
    const checking=session.getTeacherSession();
    const rejected=assert.rejects(checking,{code:'AUTH'});
    await session.teacherLogout();release(response({teacher:{authenticated:true}}));await rejected;
    await session.getTeacherSession();assert.equal(checks,2);
  }finally{globalThis.fetch=original;}
});
