import grammar from '../content/grammar.json' with {type:'json'};
import {LAST_STAGE,MAX_GRAMMAR,migrateLegacyStage} from './stages.js';

export const SUBMISSION_FORMAT = 'grammar-song-maker-submission';
export const SUBMISSION_VERSION = 3;
export const LEGACY_SUBMISSION_VERSION = 2;
export const MAX_SUBMISSION_BYTES = 2 * 1024 * 1024;

const DEFAULT_GRAMMAR_IDS = grammar.map(unit=>unit.id);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function invalid(message='제출 파일 형식을 확인해 주세요.',code='IMPORT_FORMAT') {
  throw Object.assign(new Error(message),{code});
}
function text(value,maximum,{required=false,trim=false}={}) {
  if(value === undefined && !required) return '';
  if(typeof value !== 'string' || value.length > maximum) invalid();
  const result=trim?value.trim():value;
  if(required && !result.trim()) invalid();
  return result;
}
function id(value) {
  if(typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) invalid('파일의 학생·학급 식별 정보가 올바르지 않습니다.');
  return value;
}
function integer(value,minimum,maximum,fallback) {
  if(value === undefined && fallback !== undefined) return fallback;
  if(!Number.isInteger(value) || value < minimum || value > maximum) invalid();
  return value;
}
function timestamp(value,fallback) {
  if(value === undefined) return fallback;
  if(typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e15) invalid();
  return value;
}
function boolean(value,fallback=false) {
  if(value === undefined) return fallback;
  if(typeof value !== 'boolean') invalid();
  return value;
}
function list(value,maximum,fallback=[]) {
  if(value === undefined) return fallback;
  if(!Array.isArray(value) || value.length > maximum) invalid();
  return value;
}
function inputObject(value) {
  let encoded;
  try {encoded=typeof value === 'string'?value:JSON.stringify(value);} catch {invalid();}
  if(typeof encoded !== 'string') invalid();
  if(new TextEncoder().encode(encoded).byteLength > MAX_SUBMISSION_BYTES) invalid('제출 파일은 2MB 이하만 가져올 수 있습니다.','IMPORT_SIZE');
  if(typeof value === 'string') {
    try {value=JSON.parse(value.replace(/^\uFEFF/,''));} catch {invalid('JSON 제출 파일을 읽지 못했습니다. 파일이 잘리지 않았는지 확인해 주세요.');}
  }
  if(!record(value)) invalid();
  return value;
}

/** Validate a student-controlled file and copy only the fields used by the app. */
export function sanitizeSubmission(value,{grammarIds=DEFAULT_GRAMMAR_IDS,now=Date.now()}={}) {
  const currentTime=timestamp(typeof now === 'function'?now():now,Date.now());
  const allowedIds=new Set(grammarIds);
  const source=inputObject(value);
  if(source.format !== SUBMISSION_FORMAT || ![SUBMISSION_VERSION,LEGACY_SUBMISSION_VERSION].includes(source.version)) invalid('이 앱의 제출용 JSON 파일을 선택해 주세요.');
  const legacy=source.version===LEGACY_SUBMISSION_VERSION;
  if(!record(source.room) || !record(source.student)) invalid();
  const inputRoom=source.room,inputStudent=source.student;
  const room={
    id:id(inputRoom.id),
    name:text(inputRoom.name,60,{required:true,trim:true}),
    code:text(inputRoom.code,20,{trim:true}),
    createdAt:timestamp(inputRoom.createdAt,currentTime),
  };
  if(inputRoom.aiTicket !== undefined && inputRoom.aiTicket !== '') room.aiTicket=text(inputRoom.aiTicket,8000);
  if(inputRoom.model !== undefined && inputRoom.model !== '') room.model=text(inputRoom.model,100,{trim:true});
  if(inputRoom.provider !== undefined && inputRoom.provider !== '') room.provider=text(inputRoom.provider,20,{trim:true});
  if(inputRoom.isDemo !== undefined) room.isDemo=boolean(inputRoom.isDemo);
  const studentId=id(inputStudent.id),roomId=id(inputStudent.roomId);
  if(roomId !== room.id) invalid('학생 기록과 학급 정보가 일치하지 않습니다.');
  const selectedGrammar=list(inputStudent.selectedGrammar,MAX_GRAMMAR).map(value=>{
    if(typeof value !== 'string' || !allowedIds.has(value)) invalid('제공된 문법 목록과 맞지 않는 학습 기록입니다.');
    return value;
  });
  if(new Set(selectedGrammar).size !== selectedGrammar.length) invalid();
  const inputResults=inputStudent.quizResults === undefined?{}:inputStudent.quizResults;
  if(!record(inputResults) || Object.keys(inputResults).length > 16) invalid();
  const quizResults=Object.fromEntries(Object.entries(inputResults).map(([grammarId,result])=>{
    if(!allowedIds.has(grammarId) || !record(result)) invalid();
    return [grammarId,{
      score:integer(result.score,0,100),
      passed:boolean(result.passed),
      attempts:integer(result.attempts,1,10000,1),
      at:timestamp(result.at,currentTime),
    }];
  }));
  const inputSheets=inputStudent.sheetResults === undefined?{}:inputStudent.sheetResults;
  if(!record(inputSheets) || Object.keys(inputSheets).length > 16) invalid();
  const sheetResults=Object.fromEntries(Object.entries(inputSheets).map(([grammarId,result])=>{
    if(!allowedIds.has(grammarId) || !record(result)) invalid();
    return [grammarId,{
      score:integer(result.score,0,100),
      best:integer(result.best,0,100,result.score),
      completed:boolean(result.completed),
      attempts:integer(result.attempts,0,10000,1),
      at:timestamp(result.at,currentTime),
      ...(result.legacy===true?{legacy:true}:{}),
    }];
  }));
  // Files from the 7-step version had no concept worksheet: keep their earned progress.
  if(legacy) for(const grammarId of selectedGrammar) if(!sheetResults[grammarId] && quizResults[grammarId]) sheetResults[grammarId]={score:100,best:100,completed:true,attempts:0,at:quizResults[grammarId].at,legacy:true};
  const inputDrafts=inputStudent.sheetAnswers === undefined?{}:inputStudent.sheetAnswers;
  if(!record(inputDrafts) || Object.keys(inputDrafts).length > 16) invalid();
  const sheetAnswers=Object.fromEntries(Object.entries(inputDrafts).map(([grammarId,answers])=>{
    if(!allowedIds.has(grammarId) || !Array.isArray(answers) || answers.length > 120) invalid();
    return [grammarId,answers.map(item=>{
      if(item===null || item===undefined) return '';
      if(Number.isInteger(item) && item>=0 && item<10) return item;
      if(typeof item==='string' && item.length<=300) return item;
      invalid();
    })];
  }));
  const chat=list(inputStudent.chat,40).map(message=>{
    if(!record(message) || !['user','assistant'].includes(message.role)) invalid();
    return {role:message.role,content:text(message.content,1500,{required:true})};
  });
  const recommendations=list(inputStudent.recommendations,5).map((recommendation,index)=>{
    if(!record(recommendation) || !allowedIds.has(recommendation.id)) invalid();
    return {id:recommendation.id,priority:integer(recommendation.priority,1,5,index+1),reason:text(recommendation.reason,1000,{required:true})};
  });
  if(new Set(recommendations.map(item=>item.id)).size !== recommendations.length) invalid();
  const student={
    id:studentId,roomId,
    number:text(inputStudent.number,20,{required:true,trim:true}),
    name:text(inputStudent.name,30,{required:true,trim:true}),
    revision:integer(inputStudent.revision,0,Number.MAX_SAFE_INTEGER,0),
    stage:legacy?migrateLegacyStage(integer(inputStudent.stage,0,6)):integer(inputStudent.stage,0,LAST_STAGE),
    theme:text(inputStudent.theme,500),
    chat,koreanLyrics:text(inputStudent.koreanLyrics,1000),
    selectedGrammar,quizResults,sheetResults,sheetAnswers,
    englishLyrics:text(inputStudent.englishLyrics,2000),
    musicStyle:text(inputStudent.musicStyle,1000),
    songTitle:text(inputStudent.songTitle,100),
    finalLyrics:text(inputStudent.finalLyrics,5000),
    sunoUrl:text(inputStudent.sunoUrl,500,{trim:true}),
    recommendations,
    createdAt:timestamp(inputStudent.createdAt,currentTime),
    updatedAt:timestamp(inputStudent.updatedAt,currentTime),
    lastSeenAt:timestamp(inputStudent.lastSeenAt,currentTime),
  };
  if(student.sunoUrl && !/^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(student.sunoUrl)) invalid('제출 파일의 Suno 링크를 확인해 주세요.');
  if(inputStudent.isDemo !== undefined) student.isDemo=boolean(inputStudent.isDemo);
  return {format:SUBMISSION_FORMAT,version:SUBMISSION_VERSION,exportedAt:timestamp(source.exportedAt,currentTime),room,student};
}

export function createSubmission({room,student,exportedAt=Date.now()},options={}) {
  return sanitizeSubmission({format:SUBMISSION_FORMAT,version:SUBMISSION_VERSION,exportedAt,room,student},options);
}
