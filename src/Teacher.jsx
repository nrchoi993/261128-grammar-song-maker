import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {api, friendlyError} from './api.js';
import {teacherLogin, teacherLogout, getTeacherSession} from './session.js';
import {copyText, downloadCsv, downloadStagePng} from './exports.js';
import {isDemoMode} from './demo.js';
import {makeInvitation} from './local.js';
import {parseSubmissionCsv,submissionCsvRows} from '../shared/submission-csv.js';

const STAGES = ['주제 탐색','한국어 작사','문법 선택','문법 복습','영어 작사','곡 다듬기','제출 파일 준비'];
const count = value => Array.isArray(value) ? value.length : Number(value || 0);
function dateValue(value) {
  if (!value) return null;
  const result = value instanceof Date ? value : new Date(value);
  return Number.isNaN(+result) ? null : result;
}
function formatTime(value) {
  const result = dateValue(value);
  return result ? result.toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';
}
function errorLabel(error) { return friendlyError(error || {message:'요청을 처리하지 못했습니다.'}); }
function DiagnosticError({error}) { return error ? <div role="alert" className="notice error">{errorLabel(error)}</div> : null; }
function safeFilename(value) { return String(value || '학급').replace(/[\\/:*?"<>|]/g,'_'); }
export default function Teacher({notify = ()=>{}}) {
  const demo = isDemoMode();
  const [authReady,setAuthReady] = useState(false);
  const [user,setUser] = useState(null);
  const [password,setPassword] = useState('');
  const [teacher,setTeacher] = useState(null);
  const [initError,setInitError] = useState(null);
  const [initializing,setInitializing] = useState(false);
  const [busy,setBusy] = useState('');
  const [rooms,setRooms] = useState([]);
  const [roomId,setRoomId] = useState('');
  const [roomData,setRoomData] = useState(null);
  const [roomError,setRoomError] = useState(null);
  const [refreshing,setRefreshing] = useState(false);
  const [lastRefresh,setLastRefresh] = useState(null);
  const [roomName,setRoomName] = useState('');
  const [apiKey,setApiKey] = useState('');
  const [model,setModel] = useState('gemini-2.5-flash');
  const [apiResult,setApiResult] = useState(null);
  const [apiError,setApiError] = useState(null);
  const [health,setHealth] = useState(null);
  const [healthError,setHealthError] = useState(null);
  const [search,setSearch] = useState('');
  const [detailId,setDetailId] = useState('');
  const [detailState,setDetailState] = useState(null);
  const [detailRefresh,setDetailRefresh] = useState(0);
  const [exportProgress,setExportProgress] = useState(0);
  const [qrOpen,setQrOpen] = useState(false);
  const [qrData,setQrData] = useState('');
  const [grammarNames,setGrammarNames] = useState({});
  const [importReport,setImportReport] = useState(null);
  const [importErrors,setImportErrors] = useState([]);
  const [storageWarning,setStorageWarning] = useState(false);
  const importRef = useRef(null);
  const dashboardRef = useRef(null);
  const detailRef = useRef(null);
  const currentRoom = useRef('');
  const refreshLocks = useRef(new Set());
  currentRoom.current = roomId;
  const selectedRoom = roomData?.room?.id===roomId ? roomData.room : rooms.find(room=>room.id===roomId);
  const students = roomData?.room?.id===roomId ? roomData.students || [] : [];
  let invitation = '';
  if (selectedRoom && !selectedRoom.isDemo) {
    try {invitation=selectedRoom.invitation || makeInvitation(selectedRoom);} catch {}
  }
  const joinUrl = invitation ? `${window.location.origin}/student?class=${encodeURIComponent(invitation)}` : '';
  const sortedStudents = useMemo(()=>[...students].sort((a,b)=>String(a.number).localeCompare(String(b.number),'ko',{numeric:true}) || a.name.localeCompare(b.name,'ko')),[students]);
  const filteredStudents = sortedStudents.filter(student=>`${student.number} ${student.name}`.toLowerCase().includes(search.toLowerCase()));
  const detailReady = detailState?.roomId===roomId && detailState?.studentId===detailId && Boolean(detailState.student);
  const detail = detailReady ? detailState.student : students.find(student=>student.id===detailId);
  const detailError = detailState?.roomId===roomId && detailState?.studentId===detailId ? detailState.error : null;
  const rememberStorage = result => {if(result?.storagePersistent===false) setStorageWarning(true);};

  useEffect(()=>{
    let active=true;
    getTeacherSession().then(result=>{if(active)setUser(result.teacher);}).catch(error=>{
      if(active && error.code!=='AUTH')setInitError(error);
    }).finally(()=>{if(active)setAuthReady(true);});
    return ()=>{active=false;};
  },[demo]);

  const loadTeacher = useCallback(async()=>{
    const result=await api('me');setTeacher(result.teacher);setModel(result.teacher?.model || 'gemini-2.5-flash');
    if(result.storagePersistent===false)setStorageWarning(true);
    return result.teacher;
  },[]);
  const loadRooms = useCallback(async()=>{
    const result=await api('rooms');setRooms(result.rooms || []);
    setRoomId(previous=>(result.rooms || []).some(room=>room.id===previous)?previous:result.rooms?.[0]?.id || '');
    if(result.storagePersistent===false)setStorageWarning(true);
    return result.rooms || [];
  },[]);
  const initialize = useCallback(async()=>{
    setInitializing(true);setInitError(null);
    try {
      await Promise.all([loadTeacher(),loadRooms()]);
      const result=await api('curriculum');
      setGrammarNames(Object.fromEntries((result.curriculum || []).map(item=>[item.id,item.title])));
    } catch(error) {setInitError(error);if(error.code==='AUTH')setUser(null);}
    finally {setInitializing(false);}
  },[loadTeacher,loadRooms]);
  useEffect(()=>{
    if(!user){setTeacher(null);setRooms([]);setRoomId('');setRoomData(null);return;}
    initialize();
  },[user,initialize]);
  const refreshRoom = useCallback(async()=>{
    const requested=roomId;
    if(!requested || !teacher || refreshLocks.current.has(requested))return;
    refreshLocks.current.add(requested);setRefreshing(true);
    try {
      const result=await api('room',{roomId:requested});
      if(currentRoom.current!==requested)return;
      setRoomData(result);setRoomError(null);setLastRefresh(Date.now());
      setRooms(previous=>previous.map(room=>room.id===requested?result.room:room));
      if(result.storagePersistent===false)setStorageWarning(true);
    } catch(error) {if(currentRoom.current===requested)setRoomError(error);}
    finally {refreshLocks.current.delete(requested);if(currentRoom.current===requested)setRefreshing(false);}
  },[roomId,teacher]);
  useEffect(()=>{refreshRoom();},[refreshRoom]);
  useEffect(()=>{
    if(!user)return;
    const changed=event=>{
      const relevant=demo ? event.key==='gsm-local-demo-v1' : event.key==='gsm-teacher-local-v2';
      if(relevant){loadRooms().then(()=>refreshRoom()).catch(setRoomError);setDetailRefresh(value=>value+1);}
    };
    window.addEventListener('storage',changed);
    const interval=demo ? setInterval(()=>{if(!document.hidden)refreshRoom();},5000) : null;
    return ()=>{window.removeEventListener('storage',changed);if(interval)clearInterval(interval);};
  },[user,demo,loadRooms,refreshRoom]);
  useEffect(()=>{
    const ended=()=>{setUser(null);setTeacher(null);setRooms([]);setRoomId('');setRoomData(null);setDetailId('');setApiKey('');};
    window.addEventListener('gsm-teacher-session-ended',ended);
    return ()=>window.removeEventListener('gsm-teacher-session-ended',ended);
  },[demo]);
  useEffect(()=>{
    if(!user)return;
    const check=()=>{if(!document.hidden)getTeacherSession().catch(error=>{if(error.code==='AUTH'){setUser(null);setTeacher(null);setDetailId('');setInitError(error);}});};
    window.addEventListener('focus',check);
    const interval=setInterval(check,60000);
    return ()=>{window.removeEventListener('focus',check);clearInterval(interval);};
  },[demo,user]);
  useEffect(()=>{
    if(!roomId || !detailId){setDetailState(null);return;}
    let active=true;
    setDetailState({roomId,studentId:detailId,student:null,error:null});
    api('studentDetail',{roomId,studentId:detailId}).then(result=>{if(active)setDetailState({roomId,studentId:detailId,student:result.student,error:null});}).catch(error=>{if(active)setDetailState({roomId,studentId:detailId,error});});
    return ()=>{active=false;};
  },[roomId,detailId,detailRefresh]);
  useEffect(()=>{
    let active=true;setQrData('');
    if(joinUrl)QRCode.toDataURL(joinUrl,{width:420,margin:3,errorCorrectionLevel:'L',color:{dark:'#36215b',light:'#ffffff'}}).then(value=>{if(active)setQrData(value);}).catch(error=>notify(error.message,'error'));
    return ()=>{active=false;};
  },[joinUrl]);
  useEffect(()=>{
    if(!qrOpen && !detailId)return;
    const dialog=document.querySelector('[role="dialog"]');
    const previous=document.activeElement,oldOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const items=()=>Array.from(dialog?.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)') || []);
    items()[0]?.focus();
    const keyboard=event=>{
      if(event.key==='Escape'){setQrOpen(false);setDetailId('');}
      if(event.key!=='Tab')return;
      const all=items(),first=all[0],last=all.at(-1);
      if(!first){event.preventDefault();return;}
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    };
    dialog?.addEventListener('keydown',keyboard);
    return ()=>{dialog?.removeEventListener('keydown',keyboard);document.body.style.overflow=oldOverflow;previous?.focus?.();};
  },[qrOpen,detailId]);

  async function login(event) {
    event.preventDefault();setBusy('login');setInitError(null);
    try {const result=await teacherLogin(password);setPassword('');setUser(result.teacher);}
    catch(error){setInitError(error);}finally{setBusy('');}
  }
  async function logout() {
    try {await teacherLogout();if(demo){window.location.assign('/teacher');return;}setUser(null);setTeacher(null);setApiKey('');setApiResult(null);setDetailId('');setInitError(null);}
    catch(error){notify(errorLabel(error),'error');}
  }
  async function checkHealth() {
    setBusy('health');setHealth(null);setHealthError(null);
    try{setHealth(await api('health'));}catch(error){setHealthError(error);}finally{setBusy('');}
  }
  async function saveKey(event) {
    event.preventDefault();setBusy('key');setApiError(null);setApiResult(null);
    try{const result=await api('saveApiKey',{apiKey:apiKey.trim(),model:model.trim()});rememberStorage(result);setApiKey('');await loadTeacher();await loadRooms();await refreshRoom();notify('암호화한 AI 이용 설정을 이 브라우저에 저장했습니다. 새 초대 링크를 공유하세요.','success');}
    catch(error){setApiError(error);}finally{setBusy('');}
  }
  async function testApi() {
    setBusy('test');setApiError(null);setApiResult(null);
    try{const result=await api('testApi');setApiResult(result);await loadTeacher();notify('AI 연결을 확인했습니다.','success');}
    catch(error){setApiError(error);}finally{setBusy('');}
  }
  async function createRoom(event) {
    event.preventDefault();setBusy('create');
    try{const result=await api('createRoom',{name:roomName.trim()});rememberStorage(result);await loadRooms();setRoomId(result.room.id);setRoomName('');setDetailId('');notify('이 브라우저에 새 반을 만들었습니다. 링크나 QR을 학생에게 공유하세요.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function createDemoClass() {
    setBusy('create-demo');
    try{const result=await api('createDemoRoom');rememberStorage(result);await loadRooms();setRoomId(result.room.id);setDetailId('');notify('가상 반과 예시 학생 3명을 이 브라우저에 준비했습니다.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function resetLocalDemo() {
    if(!window.confirm('가상 반의 체험 기록을 처음 상태로 되돌릴까요?'))return;
    setBusy('reset-demo');
    try{await api('demoReset');setDetailId('');await loadRooms();await refreshRoom();notify('가상학생 1~3을 초기화했습니다.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function changeScenario(studentId,value) {
    setBusy('scenario');
    try{await api('demoSetScenario',{studentId,stage:Number(value)});await refreshRoom();setDetailRefresh(index=>index+1);}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  function demoStudentUrl(student) {const index=sortedStudents.findIndex(item=>item.id===student.id);return `/student?demo=1&student=demo-student-${Math.max(1,index+1)}`;}
  async function importFiles(event) {
    const files=Array.from(event.target.files || []);event.target.value='';
    if(!files.length)return;
    if(files.length>20){notify('학습 파일은 한 번에 20개까지 가져올 수 있습니다.','error');return;}
    setBusy('import');setImportReport(null);setImportErrors([]);
    const errors=[],submissions=[],submissionSources=[];
    try {
      for(const file of files){
        if(file.size>2*1024*1024){errors.push(`${file.name}: 2MB 이하 파일을 선택해 주세요.`);continue;}
        try{const text=await file.text();const parsed=/\.csv$/i.test(file.name)?parseSubmissionCsv(text):[JSON.parse(text)];submissions.push(...parsed);submissionSources.push(...parsed.map(()=>file.name));}catch(error){errors.push(`${file.name}: ${error.message || '학습 파일을 읽지 못했습니다.'}`);}
      }
      if(submissions.length){
        const report={imported:0,updated:0,skipped:0,conflicts:0,errors:[],roomId:'',storagePersistent:true};
        for(let offset=0;offset<submissions.length;offset+=20){
          const result=await api('importSubmissions',{submissions:submissions.slice(offset,offset+20)});
          rememberStorage(result);
          for(const field of ['imported','updated','skipped','conflicts'])report[field]+=count(result[field]);
          if(result.roomId)report.roomId=result.roomId;
          if(result.storagePersistent===false)report.storagePersistent=false;
          for(const issue of result.errors || []){
            const indexed={...issue,index:offset+(Number.isInteger(issue.index)?issue.index:0)};
            report.errors.push(indexed);
            errors.push(`${submissionSources[indexed.index] || '학습 파일'}: ${issue.message || '내용을 확인해 주세요.'}`);
          }
          setImportReport({...report,errors:[...report.errors]});
        }
        const list=await loadRooms();const next=report.roomId || roomId || list[0]?.id || '';
        setRoomId(next);setDetailId('');setDetailRefresh(value=>value+1);
        if(next===currentRoom.current)await refreshRoom();
        notify(`새 기록 ${report.imported}개와 갱신 ${report.updated}개를 반영했습니다.`,report.imported+report.updated>0?'success':'info');
      }
    } catch(error){errors.push(errorLabel(error));}
    finally{setImportErrors(errors);setBusy('');}
  }
  async function copy(value,label='내용') {try{await copyText(value);notify(`${label}을 복사했습니다.`,'success');}catch{notify('복사하지 못했습니다. 표시된 내용을 직접 선택해 주세요.','error');}}
  function downloadQr(){const a=document.createElement('a');a.href=qrData;a.download=`${safeFilename(selectedRoom.name)}_수업QR.png`;a.click();}
  async function exportPng(){try{await downloadStagePng(dashboardRef.current,`${safeFilename(selectedRoom.name)}_학생결과.png`);notify('학생 결과 이미지를 저장했습니다.','success');}catch(error){notify(errorLabel(error),'error');}}
  async function exportStudentPng(){if(!detail)return;try{await downloadStagePng(detailRef.current,`${safeFilename(detail.number)}_${safeFilename(detail.name)}_학생결과.png`);notify('학생 결과 이미지를 저장했습니다.','success');}catch(error){notify(errorLabel(error),'error');}}
  async function exportCsv() {
    if(!selectedRoom||busy)return;
    const room={...selectedRoom};setBusy('export');setExportProgress(0);
    try{
      const all=[],seen=new Set();let cursor;
      do{
        if(currentRoom.current!==room.id)throw new Error('선택한 반이 바뀌었습니다. 현재 반에서 다시 저장해 주세요.');
        const result=await api('exportStudents',{roomId:room.id,...(cursor?{cursor}:{})});all.push(...(result.students||[]));setExportProgress(all.length);cursor=result.nextCursor || null;
        if(cursor&&seen.has(cursor))throw new Error('결과 목록을 읽지 못했습니다. 다시 시도해 주세요.');if(cursor)seen.add(cursor);
      }while(cursor);
      if(currentRoom.current!==room.id)throw new Error('선택한 반이 바뀌었습니다. 현재 반에서 다시 저장해 주세요.');
      const unique=[...new Map(all.map(student=>[student.id,student])).values()].sort((a,b)=>String(a.number).localeCompare(String(b.number),'ko',{numeric:true}));
      if(!unique.length)throw new Error('내려받을 학생 기록이 없습니다.');const blocks=unique.map(student=>submissionCsvRows({format:'grammar-song-maker-submission',version:2,exportedAt:Date.now(),room,student}));downloadCsv([blocks[0][0],...blocks.flatMap(block=>block.slice(1))],`${safeFilename(room.name)}_학생결과.csv`);notify(`${unique.length}명의 결과 CSV를 저장했습니다.`,'success');
    }catch(error){notify(errorLabel(error),'error');}finally{setBusy('');setExportProgress(0);}
  }

  const diagnostics=<div className="stack"><button className="btn ghost" onClick={checkHealth} disabled={Boolean(busy)}>{busy==='health'?'확인 중…':'사이트·서버 설정 진단'}</button>{health&&<div className={`notice ${health.configured?'success':'error'}`} role="status">{health.message || '서버 응답을 확인했습니다.'}</div>}<DiagnosticError error={healthError}/></div>;
  if(!authReady || initializing&&!teacher)return <main className="login-shell"><div className="card stack"><span className="eyebrow">TEACHER WORKSPACE</span><h1>교사 화면을 준비하고 있어요.</h1><p className="muted" role="status">비밀번호 로그인 상태를 확인하고 있습니다.</p></div></main>;
  if(!user || !teacher)return <main className="login-shell"><section className="card login-card stack"><span className="eyebrow">TEACHER WORKSPACE</span><h1>교사 대시보드</h1><p className="muted">교사 비밀번호를 입력하고 수업과 학생 결과를 관리하세요.</p><DiagnosticError error={initError}/>{user?<div className="row"><button className="btn primary" onClick={initialize} disabled={initializing}>다시 불러오기</button><button className="btn ghost" onClick={logout}>로그아웃</button></div>:<form className="stack" onSubmit={login}><label className="field">교사 비밀번호<input type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} maxLength={200} required placeholder="교사 비밀번호"/></label><button className="btn primary" disabled={Boolean(busy)||!password}>{busy==='login'?'확인 중…':'교사 대시보드 열기'}</button></form>}<p className="small muted">초기 비밀번호: <strong>00000000</strong></p><p className="small muted">비밀번호를 바꾸려면 Vercel의 <code>TEACHER_PASSWORD</code> 환경변수를 변경한 뒤 다시 배포하세요.</p><a className="btn ghost demo-preview-link" href="/teacher?demo=1">가상 반 체험하기</a>{!demo&&diagnostics}</section></main>;

  return <div className="teacher-shell"><aside className="sidebar stack" aria-label="교사용 수업 관리"><div><span className="eyebrow">MY CLASSROOM</span><h2>수업 대시보드</h2><p className="muted small">{demo?'가상 반 체험':'비밀번호 로그인 · 이 기기의 기록'}</p></div><div className="sidebar-rooms stack"><span className="field-label">이 기기에 보관한 반</span>{rooms.length===0&&<p className="small muted">새 반을 만들거나 학생 파일을 가져오세요.</p>}{rooms.map(room=><button key={room.id} className={`room-nav ${room.id===roomId?'active':''}`} onClick={()=>{setRoomId(room.id);setSearch('');setDetailId('');}}><span>{room.name}</span><span className="small muted">{room.isDemo?'예시':room.code || '학습 기록'}</span></button>)}</div>{!demo&&<form className="stack create-room-form" onSubmit={createRoom}><h3>새 반 준비</h3><label className="field">반 이름<input required maxLength={60} value={roomName} onChange={event=>setRoomName(event.target.value)} placeholder="예: 3학년 4반"/></label><button className="btn primary" disabled={Boolean(busy)||!roomName.trim()}>+ 새 반 만들기</button></form>}<div className="stack demo-actions">{demo?<><button className="btn ghost" onClick={resetLocalDemo} disabled={Boolean(busy)}>가상 반 초기화</button><a className="btn ghost" href="/teacher">일반 교사 화면으로</a></>:<><a className="btn ghost" href="/teacher?demo=1">가상 반 체험하기</a><button className="btn ghost" onClick={createDemoClass} disabled={Boolean(busy)}>이 기기에 가상 반 만들기</button></>}</div><button className="btn ghost" onClick={logout}>{demo?'체험 종료':'로그아웃'}</button></aside>
  <main className="dashboard-main stack"><header className="row dashboard-heading"><div><span className="eyebrow">GRAMMAR SONG MAKER</span><h1>{selectedRoom?.name || '수업을 준비해 보세요'}</h1><p className="muted">학생의 이야기를 모아, 한 곡의 성장을 확인해요.</p></div><span className="badge">교사 모드</span></header>
    <section className={`notice ${demo?'demo-banner':''}`}><strong>{demo?'가상 반 체험 중':'학생 기록은 각 기기에 저장됩니다.'}</strong><p>{demo?'이 브라우저의 가상학생 3명으로 화면을 둘러봅니다. 실제 AI 요청은 보내지 않습니다.':'실시간 조회 대신 학생이 제출한 CSV·학습 파일(.json)을 가져와 확인합니다. 학생의 휴대전화와 교사 PC 기록은 자동으로 공유되지 않습니다.'}</p>{demo&&<button className="btn ghost" onClick={resetLocalDemo} disabled={Boolean(busy)}>가상 반 처음으로</button>}</section>
    {storageWarning&&<div className="notice error" role="alert">이 브라우저에서 영구 저장을 사용할 수 없습니다. 화면을 닫기 전에 원본 제출 파일과 CSV·PNG를 보관하세요.</div>}
    <DiagnosticError error={initError}/>
    {!demo&&<section className="card stack submission-import"><div className="row section-heading"><div><span className="eyebrow">COLLECT STUDENT WORK</span><h2>학생 학습 파일 가져오기</h2></div><button className="btn primary" onClick={()=>importRef.current?.click()} disabled={Boolean(busy)}>{busy==='import'?'파일 읽는 중…':'학생 CSV·학습 파일 선택'}</button></div><input ref={importRef} className="sr-only" type="file" accept=".json,.csv,application/json,text/csv" multiple onChange={importFiles}/><p className="muted">학생이 저장한 CSV 또는 학습 파일(.json)을 선택하세요. 한 번에 20개까지 가져올 수 있습니다. 같은 기록의 최신 파일을 다시 가져오면 내용을 갱신합니다.</p>{importReport&&<div className="notice success" role="status">새 기록 {count(importReport.imported)}개 · 갱신 {count(importReport.updated)}개 · 건너뜀 {count(importReport.skipped)}개{count(importReport.conflicts)>0?` · 확인 필요 ${count(importReport.conflicts)}개`:''}</div>}{importErrors.length>0&&<div className="notice error" role="alert">{importErrors.map((message,index)=><p key={index}>{message}</p>)}</div>}</section>}
    {!demo&&<details className="card api-settings" open={!teacher.hasApiKey}><summary>AI 연결 설정 <span className="badge">{teacher.hasApiKey?'이용 설정 보관됨':'선택 사항'}</span></summary><div className="stack settings-content"><p className="muted small">Gemini API 키를 등록하면 암호화한 AI 이용 정보가 수업 링크에 포함됩니다. API 키 원문은 학생에게 표시하지 않습니다. 키를 새로 등록한 뒤에는 새 수업 링크를 공유하세요.</p><form className="api-key-form grid" onSubmit={saveKey}><label className="field">Gemini API 키<input type="password" autoComplete="off" spellCheck={false} required value={apiKey} onChange={event=>setApiKey(event.target.value)} placeholder="개인 Gemini API 키"/></label><label className="field">모델 이름<input required spellCheck={false} maxLength={100} value={model} onChange={event=>setModel(event.target.value)}/></label><div className="row"><button className="btn primary" disabled={Boolean(busy)||!apiKey.trim()}>{busy==='key'?'저장 중…':'AI 이용 설정 저장'}</button><button type="button" className="btn ghost" onClick={testApi} disabled={Boolean(busy)||!teacher.hasApiKey}>{busy==='test'?'확인 중…':'API 연결 확인'}</button></div></form>{apiResult&&<div className="notice success" role="status">AI가 응답했습니다. 모델: {apiResult.model || teacher.model}</div>}<DiagnosticError error={apiError}/>{diagnostics}</div></details>}
    {selectedRoom?<>
      {selectedRoom.isDemo?<section className="card stack demo-controls"><div className="row section-heading"><h2>가상 반 · 가상학생 1~3</h2><span className="badge">예시 데이터</span></div><p className="muted">주제 탐색·문법 복습·완성 결과를 확인할 수 있습니다. 실제 학생 파일과 별도로 보관합니다.</p>{!demo&&<a className="btn ghost" href="/teacher?demo=1">가상학생 화면과 단계 변경 체험하기</a>}</section>:<section className="card invite-card split" aria-label="학생 수업 링크"><div className="stack"><div className="row"><h2>학생에게 수업 안내하기</h2><span className="badge">기기별 저장</span></div><p className="muted">수업 정보가 들어 있는 링크·QR로 시작합니다. 학생은 자신의 기기에 기록을 저장하고 학습 파일을 제출합니다.</p><div><span className="small muted">활동 식별 코드</span><div className="invite-code">{selectedRoom.code}</div><small className="muted">이 짧은 코드는 반을 구분하는 표시입니다. 학생 입장에는 아래 링크·QR을 사용하세요.</small></div><label className="field">수업 링크<input readOnly value={joinUrl} onFocus={event=>event.target.select()} aria-label="학생 수업 링크"/></label><div className="row"><button className="btn ghost" onClick={()=>copy(joinUrl,'수업 링크')} disabled={!joinUrl}>링크 복사</button><button className="btn ghost" onClick={()=>copy(invitation,'수업 설정코드')} disabled={!invitation}>설정코드 복사</button><button className="btn ghost" onClick={downloadQr} disabled={!qrData}>QR PNG 저장</button></div></div><button className="qr-button" disabled={!qrData} onClick={()=>setQrOpen(true)} aria-label="수업 QR 코드 크게 보기">{qrData?<img className="qr-code" src={qrData} width="180" height="180" alt={`${selectedRoom.name} 수업 QR 코드`}/>:<span>QR 준비 중…</span>}<span className="small muted">클릭해서 확대</span></button></section>}
      <section className="stack" ref={dashboardRef} aria-label="이 기기에 모은 학생 결과"><div className="stat-grid"><article className="card stat-card"><span>보관한 학생 기록</span><strong>{students.length}<small>명</small></strong></article><article className="card stat-card"><span>완성 단계 기록</span><strong>{students.filter(student=>student.stage===6).length}<small>명</small></strong></article><article className="card stat-card"><span>문법 복습 기록</span><strong>{students.filter(student=>student.stage===3).length}<small>명</small></strong></article><article className="card stat-card"><span>저장 방식</span><strong style={{fontSize:20}}>이 기기</strong></article></div><section className="card stack"><div className="row section-heading"><div><h2>학생별 결과 기록</h2><p className="small muted" role="status">{demo?'가상 반 예시':'이 기기에 가져온 파일 기준'} · 마지막 확인 {formatTime(lastRefresh)}{refreshing?' · 읽는 중…':''}</p></div><div className="row" data-no-export><button className="btn ghost" onClick={refreshRoom} disabled={refreshing}>기록 다시 읽기</button><button className="btn ghost" onClick={exportPng}>결과 PNG</button><button className="btn primary" onClick={exportCsv} disabled={!students.length||Boolean(busy)}>{busy==='export'?`CSV 준비 중 · ${exportProgress}명`:'결과 CSV 다운로드'}</button></div></div><DiagnosticError error={roomError}/><div className="row" data-no-export><label className="field search-field">학생 찾기<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="학번 또는 이름"/></label></div>{!students.length?<div className="empty-state"><h3>아직 가져온 학생 기록이 없어요.</h3><p>학생에게 받은 CSV 또는 학습 파일(.json)을 위에서 가져오세요.</p></div>:<div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">학생</th><th scope="col">파일의 학습 단계</th><th scope="col">문법 복습</th><th scope="col">가져온 시각</th><th scope="col">학생 저장 시각</th><th scope="col">결과</th></tr></thead><tbody>{filteredStudents.map(student=>{const selected=student.selectedGrammar||[],passed=selected.filter(id=>student.quizResults?.[id]?.passed).length;return <tr key={student.id}><td><strong>{student.name}</strong><span className="table-secondary">{student.number}</span></td><td><span className={`badge ${student.stage===6?'success':''}`}>{student.stage+1}. {STAGES[student.stage]}</span></td><td>{selected.length?`${passed} / ${selected.length}개 통과`:'선택 전'}</td><td className="small muted">{selectedRoom.isDemo?'체험 예시':formatTime(student.importedAt)}</td><td className="small muted">{formatTime(student.updatedAt)}</td><td><div className="stack demo-scenario"><button className="btn ghost small" onClick={()=>setDetailId(student.id)}>상세 보기</button>{demo&&<><a className="btn ghost small" href={demoStudentUrl(student)} target="_blank" rel="noopener noreferrer">학생 화면 체험 ↗</a><label className="field small">상황 미리 보기<select value={student.stage} disabled={Boolean(busy)} aria-label={`${student.name} 가상 단계`} onChange={event=>changeScenario(student.id,event.target.value)}>{STAGES.map((stage,index)=><option key={stage} value={index}>{index+1}. {stage}</option>)}</select></label></>}</div></td></tr>;})}</tbody></table>{!filteredStudents.length&&<p className="empty-state">검색 결과가 없습니다.</p>}</div>}<p className="small muted">학생이 새로 작성한 내용은 최신 CSV·학습 파일을 다시 가져온 뒤 반영됩니다. 이 화면은 접속 여부나 실시간 진행 상태를 추적하지 않습니다.</p></section></section>
    </>:<section className="card empty-state"><h2>새 반을 만들거나 학습 파일을 가져오세요.</h2><p className="muted">학생 결과를 모아 확인하고 CSV·PNG로 저장할 수 있습니다.</p></section>}
    <p className="small muted dashboard-footnote">교사 기록도 이 브라우저에 보관됩니다. 원본 제출 파일을 함께 보관하세요. CSV는 한글과 여러 줄 가사를 포함합니다.</p>
  </main>
  {qrOpen&&selectedRoom&&<div className="dialog-overlay" onClick={()=>setQrOpen(false)}><section className="dialog qr-dialog card stack" role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={event=>event.stopPropagation()}><div className="row section-heading"><h2 id="qr-title">{selectedRoom.name} 수업 QR</h2><button className="btn ghost" onClick={()=>setQrOpen(false)}>닫기</button></div><img className="qr-large" src={qrData} alt="수업 QR 코드"/><p className="muted">휴대전화로 스캔하면 이 수업 정보가 담긴 학생 화면이 열립니다.</p><button className="btn primary" onClick={downloadQr}>QR PNG 저장</button></section></div>}
  {detail&&<div className="dialog-overlay" onClick={()=>setDetailId('')}><section ref={detailRef} className="dialog student-detail card stack" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={event=>event.stopPropagation()}><div className="row section-heading"><div><span className="eyebrow">STUDENT WORK</span><h2 id="detail-title">{detail.number} {detail.name}</h2></div><div className="row" data-no-export><button className="btn ghost" onClick={exportStudentPng} disabled={!detailReady}>학생 결과 PNG</button><button className="btn ghost" onClick={()=>setDetailId('')}>닫기</button></div></div><span className="badge">{STAGES[detail.stage]}</span><p className="small muted">이 기기에 보관한 학습 파일 내용입니다.</p><DiagnosticError error={detailError}/>{!detailReady&&!detailError&&<p className="notice" role="status">결과를 읽고 있습니다.</p>}<div><h3>주제</h3><p className="preserve-lines">{detail.theme || '작성한 내용이 없습니다.'}</p></div><div><h3>선택 문법과 퀴즈</h3>{(detail.selectedGrammar||[]).length?<ul className="review-list">{detail.selectedGrammar.map(id=><li key={id}>{grammarNames[id]||id} <span className="badge">{detail.quizResults?.[id]?`${detail.quizResults[id].score}점 · ${detail.quizResults[id].passed?'통과':'복습 필요'} · ${detail.quizResults[id].attempts||1}회`:'응시 전'}</span></li>)}</ul>:<p className="muted">선택한 문법이 없습니다.</p>}</div>{detailReady&&<>{[['한국어 1절',detail.koreanLyrics],['영어 2절',detail.englishLyrics],['곡 제목',detail.songTitle],['음악 스타일',detail.musicStyle],['최종 가사',detail.finalLyrics]].map(([title,value])=><div key={title}><h3>{title}</h3><div className="lyrics-preview preserve-lines">{value || <span className="muted">작성한 내용이 없습니다.</span>}</div></div>)}{detail.sunoUrl&&/^https:\/\/(www\.)?suno\.com\//i.test(detail.sunoUrl)&&<a className="btn ghost" href={detail.sunoUrl} target="_blank" rel="noopener noreferrer">Suno 작품 열기 ↗</a>}{!!detail.chat?.length&&<details><summary>주제 탐색 대화 보기</summary><div className="stack chat-history">{detail.chat.map((entry,index)=><p key={index} className={`chat-bubble ${entry.role==='user'?'user':'assistant'}`}><strong>{entry.role==='user'?'학생':'AI'}</strong><br/>{entry.content}</p>)}</div></details>}</>}{demo&&<a className="btn primary" href={demoStudentUrl(detail)} target="_blank" rel="noopener noreferrer">이 가상학생 화면 체험하기 ↗</a>}</section></div>}
  </div>;
}
