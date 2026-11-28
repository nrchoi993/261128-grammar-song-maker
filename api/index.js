import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FieldPath } from 'firebase-admin/firestore';
import { services, firebaseReady } from '../server/firebase.js';
import { AppError, encryptionKey, encryptSecret, decryptSecret, newRecoveryCode, normalizeRecovery, hashRecovery, hashIdentifier, randomCode, textField, validateTeacherClaims, sanitizeProgress, gradeQuiz, sanitizeCurriculum, progressRevision, studentSummary } from '../server/core.js';
import { DEFAULT_MODEL, validateModel, generate, promptFor, validateRecommendations } from '../server/gemini.js';

let unitsCache;
function units() {
  if (!unitsCache) unitsCache = JSON.parse(readFileSync(new URL('../content/grammar.json', import.meta.url),'utf8'));
  return unitsCache;
}
function safeId(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new AppError('VALIDATION','항목 ID를 확인해 주세요.'); return value; }
function roomCode(value) { const code = String(value || '').toUpperCase().replace(/[\s-]/g,''); if (!/^[A-Z2-9]{8}$/.test(code)) throw new AppError('VALIDATION','8자리 참여 코드를 확인해 주세요.'); return code; }
function pollSeconds(value) { const n = Number(value); if (!Number.isInteger(n) || n < 5 || n > 60) throw new AppError('VALIDATION','갱신 간격은 5~60초로 설정해 주세요.'); return n; }
function visibleRoom(room) { const {ownerId,...visible} = room; return visible; }
function teacherView(claims, data = {}) { return {uid:claims.uid,email:claims.email,hasApiKey:Boolean(data.encryptedApiKey),model:data.model || DEFAULT_MODEL,lastApiTest:data.lastApiTest || null}; }
async function identify(req, auth) {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!match) throw new AppError('AUTH','로그인이 필요합니다.',401);
  try { return await auth.verifyIdToken(match[1],true); }
  catch { throw new AppError('AUTH','로그인이 만료되었습니다. 다시 접속해 주세요.',401); }
}
async function ownedRoom(db, roomId, ownerId) {
  const ref = db.collection('rooms').doc(safeId(roomId)), snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== ownerId) throw new AppError('FORBIDDEN','이 반을 열람할 권한이 없습니다.',403);
  return {ref,data:{id:snap.id,...snap.data()}};
}
async function studentContext(db, claims, {requireOpen = false} = {}) {
  if (claims.role !== 'student' || claims.uid !== `s_${claims.studentId}` || !claims.roomId || !claims.studentId) throw new AppError('FORBIDDEN','학생 계정으로 참여해 주세요.',403);
  const roomRef = db.collection('rooms').doc(safeId(claims.roomId));
  const studentRef = roomRef.collection('students').doc(safeId(claims.studentId));
  const [roomSnap,studentSnap] = await Promise.all([roomRef.get(),studentRef.get()]);
  if (!roomSnap.exists || !studentSnap.exists) throw new AppError('NOT_FOUND','학습 기록을 찾을 수 없습니다. 교사에게 문의해 주세요.',404);
  const room = {id:roomSnap.id,...roomSnap.data()}, student = {id:studentSnap.id,...studentSnap.data()};
  if (student.roomId !== room.id) throw new AppError('FORBIDDEN','참여 정보가 일치하지 않습니다.',403);
  if (requireOpen && !room.open) throw new AppError('ROOM_CLOSED','교사가 이 반의 활동을 마감했습니다.',403);
  return {roomRef,studentRef,room,student};
}
async function limit(db, scope, identity, maximum, seconds = 60) {
  const period = Math.floor(Date.now()/(seconds*1000));
  const id = hashIdentifier(`${scope}:${identity}:${period}`,encryptionKey());
  const ref = db.collection('rateLimits').doc(id);
  await db.runTransaction(async tx=>{
    const snapshot = await tx.get(ref), count = snapshot.data()?.count || 0;
    if (count >= maximum) throw new AppError('RATE_LIMIT','요청이 잠시 많습니다. 잠시 후 다시 시도해 주세요.',429);
    tx.set(ref,{count:count+1,expiresAt:new Date((period+2)*seconds*1000)});
  });
}
async function aiLimits(db, uid, teacherId) {
  await limit(db,'ai-student-minute',uid,6);
  await limit(db,'ai-teacher-minute',teacherId,Number(process.env.AI_TEACHER_PER_MINUTE) || 60);
  await limit(db,'ai-teacher-day',teacherId,Number(process.env.AI_TEACHER_PER_DAY) || 2000,86400);
}
function ipOf(req) { return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim(); }
async function tokenFor(auth, student) { return auth.createCustomToken(`s_${student.id}`,{role:'student',roomId:student.roomId,studentId:student.id}); }
function initialStudent(id,roomId,number,name) {
  const now = Date.now();
  return {id,roomId,number,name,revision:0,stage:0,theme:'',chat:[],koreanLyrics:'',selectedGrammar:[],quizResults:{},englishLyrics:'',musicStyle:'',songTitle:'',finalLyrics:'',sunoUrl:'',recommendations:[],createdAt:now,updatedAt:now,lastSeenAt:now};
}
async function credentialFor(db,ownerId) {
  const data = (await db.collection('teachers').doc(ownerId).get()).data();
  if (!data?.encryptedApiKey) throw new AppError('API_KEY_MISSING','교사가 Gemini API 키를 등록해야 AI를 사용할 수 있습니다.',409);
  return {apiKey:decryptSecret(data.encryptedApiKey,encryptionKey()),model:data.model || DEFAULT_MODEL};
}
async function publicAction(action,body,req,db,auth) {
  await limit(db,`public-${action}`,ipOf(req),action === 'restore' ? (Number(process.env.PUBLIC_RESTORE_PER_MINUTE) || 60) : (Number(process.env.PUBLIC_JOIN_PER_MINUTE) || 120));
  const code = roomCode(body.code), codeSnap = await db.collection('roomCodes').doc(code).get();
  if (!codeSnap.exists) throw new AppError('ROOM_NOT_FOUND','참여 코드에 해당하는 반을 찾을 수 없습니다.',404);
  const roomRef = db.collection('rooms').doc(codeSnap.data().roomId), roomSnap = await roomRef.get();
  if (!roomSnap.exists) throw new AppError('ROOM_NOT_FOUND','반을 찾을 수 없습니다.',404);
  const room = {id:roomSnap.id,...roomSnap.data()};
  if (!room.open) throw new AppError('ROOM_CLOSED','교사가 이 반의 활동을 마감했습니다.',403);
  if (action === 'restore') {
    const code = normalizeRecovery(body.recoveryCode);
    if (!/^[A-Z2-9]{20}$/.test(code)) throw new AppError('RECOVERY_INVALID','복구 코드가 일치하지 않습니다.',401);
    const record = await db.collection('studentRecovery').doc(hashRecovery(room.id,code,encryptionKey())).get();
    if (!record.exists || record.data().roomId !== room.id) throw new AppError('RECOVERY_INVALID','복구 코드가 일치하지 않습니다.',401);
    const studentRef = roomRef.collection('students').doc(record.data().studentId), snap = await studentRef.get();
    if (!snap.exists) throw new AppError('RECOVERY_INVALID','복구할 학습 기록이 없습니다.',401);
    await studentRef.update({lastSeenAt:Date.now()});
    const student = {id:snap.id,...snap.data(),lastSeenAt:Date.now()};
    return {student,room:visibleRoom(room),customToken:await tokenFor(auth,student)};
  }
  const name = textField(body.name,'이름',30,1), number = textField(String(body.number || ''),'학번',20,1);
  if (!/^[0-9A-Za-z가-힣_-]+$/.test(number)) throw new AppError('VALIDATION','학번에는 문자와 숫자만 입력해 주세요.');
  const studentRef = roomRef.collection('students').doc(), student = initialStudent(studentRef.id,room.id,number,name);
  const recoveryCode = newRecoveryCode(), recoveryHash = hashRecovery(room.id,recoveryCode,encryptionKey());
  const numberRef = roomRef.collection('numbers').doc(hashIdentifier(number,encryptionKey()));
  // Fail signing before creating a registration, so a setup error cannot strand the learner.
  const customToken = await tokenFor(auth,student);
  await db.runTransaction(async tx=>{
    const [numberSnap,freshRoom] = await Promise.all([tx.get(numberRef),tx.get(roomRef)]);
    if (!freshRoom.exists || !freshRoom.data().open) throw new AppError('ROOM_CLOSED','이 반의 활동이 마감되었습니다.',403);
    if (numberSnap.exists) throw new AppError('STUDENT_EXISTS','이미 등록된 학번입니다. 복구 코드로 이어 하거나 교사에게 복구 코드 재발급을 요청해 주세요.',409);
    if ((freshRoom.data().studentCount || 0) >= 200) throw new AppError('ROOM_FULL','반의 학생 수가 200명을 초과했습니다.',409);
    tx.set(studentRef,student); tx.set(numberRef,{studentId:student.id});
    tx.set(db.collection('studentRecovery').doc(recoveryHash),{studentId:student.id,roomId:room.id});
    tx.set(db.collection('studentSecrets').doc(student.id),{roomId:room.id,recoveryHash});
    tx.update(roomRef,{studentCount:(freshRoom.data().studentCount || 0)+1});
  });
  return {student,room:visibleRoom(room),recoveryCode,customToken};
}
async function teacherAction(action,body,claims,db,auth) {
  validateTeacherClaims(claims,process.env.TEACHER_ALLOWED_EMAILS || '');
  const teacherRef = db.collection('teachers').doc(claims.uid);
  if (action === 'me') return {teacher:teacherView(claims,(await teacherRef.get()).data())};
  if (action === 'saveApiKey') {
    const apiKey = textField(body.apiKey,'API 키',200,20), model = validateModel(body.model || DEFAULT_MODEL);
    if (!/^[A-Za-z0-9_-]+$/.test(apiKey)) throw new AppError('VALIDATION','API 키 형식을 확인해 주세요.');
    await teacherRef.set({email:claims.email,encryptedApiKey:encryptSecret(apiKey,encryptionKey()),model,lastApiTest:null,updatedAt:Date.now()},{merge:true});
    return {teacher:teacherView(claims,(await teacherRef.get()).data()),message:'API 키를 암호화해 저장했습니다. 연결 확인을 눌러 주세요.'};
  }
  if (action === 'testApi') {
    await limit(db,'teacher-test-minute',claims.uid,5);
    const credential = await credentialFor(db,claims.uid), started = Date.now();
    try {
      await generate({...credential,prompt:'연결 확인입니다. OK 한 단어로 답하세요.',test:true});
      const lastApiTest = {ok:true,at:Date.now(),model:credential.model,latencyMs:Date.now()-started};
      await teacherRef.set({lastApiTest},{merge:true});
      return {message:'Gemini 응답을 확인했습니다.',model:credential.model,latencyMs:lastApiTest.latencyMs,lastApiTest};
    } catch (error) { await teacherRef.set({lastApiTest:{ok:false,at:Date.now(),code:error.code || 'AI_NETWORK',model:credential.model}},{merge:true}); throw error; }
  }
  if (action === 'rooms') {
    const snapshot = await db.collection('rooms').where('ownerId','==',claims.uid).limit(100).get();
    return {rooms:snapshot.docs.map(doc=>visibleRoom({id:doc.id,...doc.data()})).sort((a,b)=>b.createdAt-a.createdAt)};
  }
  if (action === 'createRoom') {
    const name = textField(body.name,'반 이름',60,1), seconds = pollSeconds(body.pollSeconds ?? 10);
    await limit(db,'teacher-create-hour',claims.uid,20,3600);
    const roomRef = db.collection('rooms').doc();
    let room;
    for (let attempt=0;attempt<5;attempt++) {
      const code = randomCode(8), codeRef = db.collection('roomCodes').doc(code);
      room = {id:roomRef.id,ownerId:claims.uid,name,code,pollSeconds:seconds,open:true,studentCount:0,createdAt:Date.now()};
      try { await db.runTransaction(async tx=>{ const existing = await tx.get(codeRef); if (existing.exists) throw new AppError('CODE_COLLISION','코드를 다시 만들고 있습니다.',409); tx.set(roomRef,room); tx.set(codeRef,{roomId:room.id}); }); break; }
      catch(error) { if (error.code !== 'CODE_COLLISION' || attempt === 4) throw error; }
    }
    return {room:visibleRoom(room)};
  }
  if (['room','studentDetail','exportStudents','toggleRoom','updateRoom','resetRecovery'].includes(action)) {
    const {ref,data:room} = await ownedRoom(db,body.roomId,claims.uid);
    if (action === 'room') {
      const fields = ['roomId','number','name','stage','selectedGrammar','quizResults','songTitle','updatedAt','lastSeenAt','createdAt','theme'];
      const students = await ref.collection('students').select(...fields).get();
      return {room:visibleRoom(room),students:students.docs.map(doc=>studentSummary({id:doc.id,...doc.data()})).sort((a,b)=>a.number.localeCompare(b.number,'ko',{numeric:true}))};
    }
    if (action === 'studentDetail') {
      const snapshot = await ref.collection('students').doc(safeId(body.studentId)).get();
      if (!snapshot.exists) throw new AppError('NOT_FOUND','학생 기록이 없습니다.',404);
      return {student:{id:snapshot.id,...snapshot.data()}};
    }
    if (action === 'exportStudents') {
      // Bound each response below serverless response-size limits even for long chat histories.
      let query = ref.collection('students').orderBy(FieldPath.documentId()).limit(10);
      if (body.cursor !== undefined && body.cursor !== null) query = query.startAfter(safeId(body.cursor));
      const snapshot = await query.get();
      return {students:snapshot.docs.map(doc=>({id:doc.id,...doc.data()})),nextCursor:snapshot.size === 10 ? snapshot.docs.at(-1).id : null};
    }
    if (action === 'toggleRoom') { if (typeof body.open !== 'boolean') throw new AppError('VALIDATION','활동 상태를 확인해 주세요.'); await ref.update({open:body.open}); return {room:visibleRoom({...room,open:body.open})}; }
    if (action === 'updateRoom') { const seconds = pollSeconds(body.pollSeconds); await ref.update({pollSeconds:seconds}); return {room:visibleRoom({...room,pollSeconds:seconds})}; }
    const sid = safeId(body.studentId), studentSnap = await ref.collection('students').doc(sid).get();
    if (!studentSnap.exists) throw new AppError('NOT_FOUND','학생 기록이 없습니다.',404);
    const recoveryCode = newRecoveryCode(), recoveryHash = hashRecovery(room.id,recoveryCode,encryptionKey()), secretRef = db.collection('studentSecrets').doc(sid);
    try { await auth.revokeRefreshTokens(`s_${sid}`); } catch(error) { if (error.code !== 'auth/user-not-found') throw error; }
    await db.runTransaction(async tx=>{
      const secret = await tx.get(secretRef);
      if (secret.exists && secret.data().roomId !== room.id) throw new AppError('FORBIDDEN','학생 정보가 일치하지 않습니다.',403);
      if (secret.data()?.recoveryHash) tx.delete(db.collection('studentRecovery').doc(secret.data().recoveryHash));
      tx.set(secretRef,{roomId:room.id,recoveryHash}); tx.set(db.collection('studentRecovery').doc(recoveryHash),{roomId:room.id,studentId:sid});
    });
    return {recoveryCode,studentId:sid};
  }
  throw new AppError('UNKNOWN_ACTION','지원하지 않는 교사 기능입니다.',404);
}
async function studentAction(action,body,claims,db) {
  const ctx = await studentContext(db,claims,{requireOpen:!['studentMe','heartbeat'].includes(action)});
  if (action === 'studentMe') return {student:ctx.student,room:visibleRoom(ctx.room)};
  if (action === 'heartbeat') { await ctx.studentRef.update({lastSeenAt:Date.now()}); return {room:visibleRoom(ctx.room)}; }
  if (action === 'saveProgress') {
    await limit(db,'save-student-minute',claims.uid,120);
    let student;
    await db.runTransaction(async tx=>{
      const [snap,roomSnap] = await Promise.all([tx.get(ctx.studentRef),tx.get(ctx.roomRef)]);
      if (!snap.exists || !roomSnap.data()?.open) throw new AppError('ROOM_CLOSED','이 반의 활동이 마감되었습니다.',403);
      const patch = sanitizeProgress(snap.data(),body.patch,units());
      const changed = Object.keys(patch).length > 0;
      const revision = progressRevision(snap.data(),body.expectedRevision,changed);
      const now = Date.now(), update = changed ? {...patch,revision,updatedAt:now,lastSeenAt:now} : {lastSeenAt:now};
      student = {...snap.data(),...update};
      tx.update(ctx.studentRef,update);
    });
    return {student,room:visibleRoom(ctx.room)};
  }
  if (action === 'worksheetAnswers') {
    if (!ctx.student.selectedGrammar.includes(body.grammarId)) throw new AppError('PREREQUISITE','선택한 문법의 활동지 정답을 확인해 주세요.');
    const unit = units().find(u=>u.id===body.grammarId);
    return {items:unit.worksheet.items};
  }
  if (action === 'submitQuiz') {
    await limit(db,'quiz-student-minute',claims.uid,12);
    let result,student;
    await db.runTransaction(async tx=>{
      const [snap,roomSnap] = await Promise.all([tx.get(ctx.studentRef),tx.get(ctx.roomRef)]), current = snap.data();
      if (!current || !roomSnap.data()?.open) throw new AppError('ROOM_CLOSED','이 반의 활동이 마감되었습니다.',403);
      if (current.stage < 3 || !current.selectedGrammar.includes(body.grammarId)) throw new AppError('PREREQUISITE','먼저 문법을 선택하고 복습 단계로 이동해 주세요.');
      const unit = units().find(u=>u.id===body.grammarId);
      result = gradeQuiz(unit,body.answers);
      const old = current.quizResults?.[unit.id], at = Date.now();
      const quizResults = {...current.quizResults,[unit.id]:{score:Math.max(old?.score || 0,result.score),passed:Boolean(old?.passed || result.passed),attempts:(old?.attempts || 0)+1,at}};
      const revision = (current.revision || 0) + 1;
      student = {...current,quizResults,revision,updatedAt:at,lastSeenAt:at}; tx.update(ctx.studentRef,{quizResults,revision,updatedAt:at,lastSeenAt:at});
    });
    return {...result,student};
  }
  if (action === 'ai') {
    const modes = ['chat','recommend','feedback','polish','rhyme'];
    if (!modes.includes(body.mode)) throw new AppError('VALIDATION','AI 기능을 확인해 주세요.');
    if (['feedback','polish'].includes(body.mode) && (ctx.student.stage < 4 || !ctx.student.selectedGrammar.every(id=>ctx.student.quizResults[id]?.passed))) throw new AppError('PREREQUISITE','문법 복습 퀴즈를 먼저 통과해 주세요.');
    await aiLimits(db,claims.uid,ctx.room.ownerId);
    const request = promptFor(body.mode,ctx.student,body.input,units()), credential = await credentialFor(db,ctx.room.ownerId);
    const response = await generate({...credential,...request});
    if (body.mode === 'recommend') {
      const recommendations = validateRecommendations(response.text,units());
      await ctx.studentRef.update({recommendations,updatedAt:Date.now()});
      return {recommendations};
    }
    return {text:response.text};
  }
  throw new AppError('UNKNOWN_ACTION','지원하지 않는 학생 기능입니다.',404);
}
export async function dispatch(body, req) {
  const {action} = body || {};
  if (action === 'health') {
    let encryption = false; try { encryptionKey(); encryption = true; } catch {}
    const checks = {firebaseAdmin:firebaseReady(),encryption};
    return {configured:Object.values(checks).every(Boolean),checks,message:Object.values(checks).every(Boolean)?'서버 환경 설정이 준비되었습니다. 로그인 후 데이터베이스·AI 연결을 각각 확인하세요.':'서버 환경변수 설정이 필요합니다.',serverTime:Date.now()};
  }
  if (action === 'curriculum') return {curriculum:sanitizeCurriculum(units()),missingLessons:[5]};
  const {db,auth} = services(); encryptionKey();
  if (['join','restore'].includes(action)) return publicAction(action,body,req,db,auth);
  const claims = await identify(req,auth);
  if (['me','saveApiKey','testApi','rooms','createRoom','room','studentDetail','exportStudents','toggleRoom','updateRoom','resetRecovery'].includes(action)) return teacherAction(action,body,claims,db,auth);
  return studentAction(action,body,claims,db);
}
export default async function handler(req,res) {
  const requestId = randomUUID();
  res.setHeader('Cache-Control','no-store'); res.setHeader('X-Request-Id',requestId);
  res.setHeader('Content-Type','application/json; charset=utf-8'); res.setHeader('X-Content-Type-Options','nosniff');
  if (req.method !== 'POST') { res.setHeader('Allow','POST'); return res.status(405).json({ok:false,error:{code:'METHOD',message:'POST 요청을 사용해 주세요.',requestId}}); }
  try {
    if (Number(req.headers['content-length'] || 0) > 100000) throw new AppError('VALIDATION','요청 내용이 너무 깁니다.',413);
    let body = req.body;
    if (typeof body === 'string') { try { body=JSON.parse(body); } catch { throw new AppError('VALIDATION','요청 형식이 올바르지 않습니다.'); } }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string' || JSON.stringify(body).length > 100000) throw new AppError('VALIDATION','요청 형식을 확인해 주세요.');
    const result = await dispatch(body,req);
    return res.status(200).json({ok:true,...result});
  } catch(error) {
    const known = error instanceof AppError;
    // Only a request ID and stable error code are logged. Do not log inputs, token, key or lyrics.
    const code = known ? error.code : 'FIREBASE';
    console.error(JSON.stringify({requestId,code}));
    return res.status(known ? error.status : 503).json({ok:false,error:{code,message:known?error.message:'데이터베이스 연결을 확인하지 못했습니다. Firebase 서비스 계정·Firestore 설정을 확인해 주세요.',requestId}});
  }
}
