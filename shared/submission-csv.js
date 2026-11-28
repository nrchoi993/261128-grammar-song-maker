import {sanitizeSubmission,SUBMISSION_FORMAT,SUBMISSION_VERSION,LEGACY_SUBMISSION_VERSION,MAX_SUBMISSION_BYTES} from './submission.js';
import {STAGES} from './stages.js';
import grammar from '../content/grammar.json' with {type:'json'};

const FORMAT='Grammar Song Maker CSV v3';
const LEGACY_FORMAT='Grammar Song Maker CSV v2';
const HEADERS=['파일 형식','학급 ID','반','활동 코드','학생 ID','학번','이름','학습 단계','주제','선택 문법 ID','문법 퀴즈 결과','곡 제목','한국어 1절','영어 2절','최종 가사','음악 스타일','Suno 작품 링크','마지막 저장','학생 기록 생성 시각','가져오기 정보','선택 문법','개념 학습지 결과','문법별 점수 요약'];
const LEGACY_HEADERS=HEADERS.slice(0,21);
const FORMULA=/^[\s﻿]*[=+@-]/;
const PROTECTABLE=19;
function invalid(message='이 앱에서 저장한 학생 CSV 파일을 선택해 주세요.') {
  throw Object.assign(new Error(message),{code:'IMPORT_CSV'});
}
const title=id=>grammar.find(unit=>unit.id===id)?.title || id;

export function submissionCsvRows(value) {
  const {room,student:s}=sanitizeSubmission(value);
  const row=[FORMAT,room.id,room.name,room.code,s.id,s.number,s.name,`${s.stage+1}. ${STAGES[s.stage]}`,s.theme,JSON.stringify(s.selectedGrammar),JSON.stringify(s.quizResults),s.songTitle,s.koreanLyrics,s.englishLyrics,s.finalLyrics,s.musicStyle,s.sunoUrl,String(s.updatedAt),String(s.createdAt)];
  // csvText adds a protective apostrophe; remember exactly where so imports can undo it without changing genuine apostrophes.
  row.push(JSON.stringify({protectedColumns:row.flatMap((cell,index)=>FORMULA.test(String(cell))?[index]:[]),isDemo:Boolean(room.isDemo||s.isDemo)}));
  row.push(s.selectedGrammar.map(title).join(' / '));
  row.push(JSON.stringify(s.sheetResults));
  row.push(s.selectedGrammar.map(id=>`${title(id)}: 학습지 ${s.sheetResults[id]?.completed?'완료':'미완료'} · 퀴즈 ${s.quizResults[id]?`${s.quizResults[id].score}점`:'응시 전'}`).join(' / '));
  return [[...HEADERS],row];
}

export function parseCsv(text) {
  if(typeof text!=='string' || new TextEncoder().encode(text).byteLength>MAX_SUBMISSION_BYTES) invalid('CSV 파일은 2MB 이하만 가져올 수 있습니다.');
  text=text.replace(/^﻿/,'');
  const rows=[];let row=[],field='',quoted=false,closed=false;
  const cell=()=>{row.push(field);field='';closed=false;};
  const line=()=>{cell();rows.push(row);row=[];if(rows.length>501) invalid('CSV는 한 번에 500명 이하만 가져올 수 있습니다.');};
  for(let i=0;i<text.length;i++) {
    const ch=text[i];
    if(quoted) {
      if(ch==='"') {if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
      else field+=ch;
      continue;
    }
    if(ch===','){cell();continue;}
    if(ch==='\n' || ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;line();continue;}
    if(closed) invalid('CSV의 따옴표 뒤 문자를 읽지 못했습니다. 앱에서 내려받은 원본 파일을 사용해 주세요.');
    if(ch==='"'){if(field) invalid('CSV 따옴표 형식이 올바르지 않습니다.');quoted=true;}else field+=ch;
  }
  if(quoted) invalid('CSV 파일이 중간에 잘렸습니다. 원본 파일을 다시 받아 주세요.');
  if(field || row.length || closed) line();
  return rows;
}

export function parseSubmissionCsv(text) {
  const rows=parseCsv(text);
  if(rows.length<2) invalid();
  const header=rows[0];
  const legacy=header.length===LEGACY_HEADERS.length && header.every((v,i)=>v===LEGACY_HEADERS[i]);
  const current=header.length===HEADERS.length && header.every((v,i)=>v===HEADERS[i]);
  if(!legacy && !current) invalid();
  const expected=legacy?LEGACY_HEADERS:HEADERS;
  return rows.slice(1).filter(row=>row.some(Boolean)).map((input,index)=>{
    const row=[...input];
    if(row.length!==expected.length || row[0]!==(legacy?LEGACY_FORMAT:FORMAT)) invalid(`${index+2}행의 CSV 형식을 확인해 주세요.`);
    let metadata,selectedGrammar,quizResults,sheetResults={};
    try {metadata=JSON.parse(row[19]);}catch{invalid();}
    const protectedColumns=metadata?.protectedColumns;
    if(!Array.isArray(protectedColumns) || protectedColumns.some(i=>!Number.isInteger(i)||i<0||i>=PROTECTABLE)) invalid();
    for(const i of protectedColumns){if(row[i].startsWith("'")&&FORMULA.test(row[i].slice(1)))row[i]=row[i].slice(1);}
    try {selectedGrammar=JSON.parse(row[9]);quizResults=JSON.parse(row[10]);if(!legacy)sheetResults=JSON.parse(row[21]);}catch{invalid('선택 문법·학습지·퀴즈 기록을 읽지 못했습니다. 원본 CSV를 사용해 주세요.');}
    const stage=Number(/^([1-8])\./.exec(row[7])?.[1])-1;
    const updatedAt=Number(row[17]),createdAt=Number(row[18]);
    if(!row[17] || !row[18] || !Number.isFinite(updatedAt) || !Number.isFinite(createdAt)) invalid();
    return sanitizeSubmission({format:SUBMISSION_FORMAT,version:legacy?LEGACY_SUBMISSION_VERSION:SUBMISSION_VERSION,exportedAt:updatedAt,
      room:{id:row[1],name:row[2],code:row[3],createdAt,isDemo:metadata.isDemo===true},
      student:{id:row[4],roomId:row[1],number:row[5],name:row[6],stage,theme:row[8],selectedGrammar,quizResults,sheetResults,songTitle:row[11],koreanLyrics:row[12],englishLyrics:row[13],finalLyrics:row[14],musicStyle:row[15],sunoUrl:row[16],updatedAt,createdAt,lastSeenAt:updatedAt,chat:[],recommendations:[],revision:0,isDemo:metadata.isDemo===true},
    });
  });
}
