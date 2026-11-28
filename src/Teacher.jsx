import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {api, friendlyError} from './api.js';
import {teacherLogin, teacherLogout, getTeacherSession} from './session.js';
import {copyText, downloadCsv, downloadStagePng} from './exports.js';
import {isDemoMode} from './demo.js';
import {makeInvitation} from './local.js';
import {parseSubmissionCsv,submissionCsvRows} from '../shared/submission-csv.js';
import {STAGES, LAST_STAGE} from '../shared/stages.js';
import {PROVIDER_INFO, providerInfo} from '../shared/providers.js';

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
const flagKey = 'gsm-teacher-guide';
function readFlags() { try { return JSON.parse(localStorage.getItem(flagKey) || '{}'); } catch { return {}; } }
const previewUrl = invitation => `/student?preview=1${invitation ? `&class=${encodeURIComponent(invitation)}` : ''}`;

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
  const [tab,setTab] = useState('class');
  const [provider,setProvider] = useState('gemini');
  const [apiKey,setApiKey] = useState('');
  const [showKey,setShowKey] = useState(false);
  const [model,setModel] = useState(providerInfo('gemini').defaultModel);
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
  const [dragging,setDragging] = useState(false);
  const [flags,setFlags] = useState(readFlags);
  const mark = name => setFlags(previous => { const next={...previous,[name]:true}; try{localStorage.setItem(flagKey,JSON.stringify(next));}catch{} return next; });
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
  const info = providerInfo(provider);

  useEffect(()=>{
    let active=true;
    getTeacherSession().then(result=>{if(active)setUser(result.teacher);}).catch(error=>{
      if(active && error.code!=='AUTH')setInitError(error);
    }).finally(()=>{if(active)setAuthReady(true);});
    return ()=>{active=false;};
  },[demo]);

  const loadTeacher = useCallback(async()=>{
    const result=await api('me');setTeacher(result.teacher);
    const savedProvider=result.teacher?.provider || 'gemini';
    setProvider(savedProvider);setModel(result.teacher?.model || providerInfo(savedProvider).defaultModel);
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
    if(!user)return undefined;
    const changed=event=>{
      const relevant=demo ? event.key==='gsm-local-demo-v2' : event.key==='gsm-teacher-local-v2';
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
    if(!user)return undefined;
    const check=()=>{if(!document.hidden)getTeacherSession().catch(error=>{if(error.code==='AUTH'){setUser(null);setTeacher(null);setDetailId('');setInitError(error);}});};
    window.addEventListener('focus',check);
    const interval=setInterval(check,60000);
    return ()=>{window.removeEventListener('focus',check);clearInterval(interval);};
  },[demo,user]);
  useEffect(()=>{
    if(!roomId || !detailId){setDetailState(null);return undefined;}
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
    if(!qrOpen && !detailId)return undefined;
    const dialog=document.querySelector('[role="dialog"]');
    const previous=document.activeElement,oldOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const items=()=>Array.from(dialog?.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary') || []);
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
  function chooseProvider(id) {
    setProvider(id);setApiResult(null);setApiError(null);
    setModel(teacher?.provider===id && teacher?.model ? teacher.model : providerInfo(id).defaultModel);
  }
  async function saveKey(event, {skipTest=false}={}) {
    event?.preventDefault?.();setBusy('key');setApiError(null);setApiResult(null);
    const payload={apiKey:apiKey.trim(),model:model.trim(),provider};
    try{
      let tested=null;
      if(!skipTest){tested=await api('testApi',payload);}
      const result=await api('saveApiKey',{...payload,tested:Boolean(tested)});rememberStorage(result);
      setApiKey('');setShowKey(false);
      if(tested)setApiResult(tested);
      await loadTeacher();await loadRooms();await refreshRoom();
      notify(`${info.short} 연결을 저장했어요. 이제 수업 링크에 AI가 포함돼요.`,'success');
    }
    catch(error){setApiError(error);}finally{setBusy('');}
  }
  async function testSaved() {
    setBusy('test');setApiError(null);setApiResult(null);
    try{const result=await api('testApi');setApiResult(result);await loadTeacher();notify('저장된 AI 연결이 정상이에요.','success');}
    catch(error){setApiError(error);}finally{setBusy('');}
  }
  async function removeKey() {
    if(!window.confirm('AI 연결을 해제할까요? 이미 공유한 수업 링크는 30일 동안 계속 작동할 수 있어요. 완전히 막으려면 제공사 콘솔에서 키를 삭제하세요.'))return;
    setBusy('remove');
    try{await api('removeApiKey');await loadTeacher();await loadRooms();await refreshRoom();setApiResult(null);notify('이 브라우저의 AI 연결을 해제했어요.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function createRoom(event) {
    event.preventDefault();setBusy('create');
    try{const result=await api('createRoom',{name:roomName.trim()});rememberStorage(result);await loadRooms();setRoomId(result.room.id);setRoomName('');setDetailId('');setTab('class');notify('새 반을 만들었어요. 링크나 QR을 학생에게 공유하세요.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function renameRoom() {
    const next=window.prompt('새 반 이름을 입력하세요.',selectedRoom?.name || '');
    if(!next || !next.trim() || next.trim()===selectedRoom?.name)return;
    try{await api('renameRoom',{roomId,name:next.trim()});await loadRooms();await refreshRoom();notify('반 이름을 바꿨어요. 새 링크를 다시 공유해 주세요.','success');}
    catch(error){notify(errorLabel(error),'error');}
  }
  async function deleteRoom() {
    if(!window.confirm(`‘${selectedRoom?.name}’ 반과 이 브라우저에 가져온 학생 기록을 삭제할까요? 학생 기기의 기록은 지워지지 않아요.`))return;
    try{await api('deleteRoom',{roomId});setRoomId('');setRoomData(null);await loadRooms();notify('반을 삭제했어요.','success');}
    catch(error){notify(errorLabel(error),'error');}
  }
  async function createDemoClass() {
    setBusy('create-demo');
    try{const result=await api('createDemoRoom');rememberStorage(result);await loadRooms();setRoomId(result.room.id);setDetailId('');setTab('results');notify('가상 반과 예시 학생 3명을 준비했어요.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function resetLocalDemo() {
    if(!window.confirm('가상 반의 체험 기록을 처음 상태로 되돌릴까요?'))return;
    setBusy('reset-demo');
    try{await api('demoReset');setDetailId('');await loadRooms();await refreshRoom();notify('가상학생 1~3을 초기화했어요.','success');}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  async function changeScenario(studentId,value) {
    setBusy('scenario');
    try{await api('demoSetScenario',{studentId,stage:Number(value)});await refreshRoom();setDetailRefresh(index=>index+1);}
    catch(error){notify(errorLabel(error),'error');}finally{setBusy('');}
  }
  function demoStudentUrl(student) {const index=sortedStudents.findIndex(item=>item.id===student.id);return `/student?demo=1&student=demo-student-${Math.max(1,index+1)}`;}
  async function importFileList(fileList) {
    const files=Array.from(fileList || []);
    if(!files.length)return;
    if(files.length>20){notify('학습 파일은 한 번에 20개까지 가져올 수 있어요.','error');return;}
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
          for(const issue of result.errors || []){
            const indexed={...issue,index:offset+(Number.isInteger(issue.index)?issue.index:0)};
            report.errors.push(indexed);
            errors.push(`${submissionSources[indexed.index] || '학습 파일'}: ${issue.message || '내용을 확인해 주세요.'}`);
          }
          setImportReport({...report,errors:[...report.errors]});
        }
        const list=await loadRooms();const next=report.roomId || roomId || list[0]?.id || '';
        setRoomId(next);setDetailId('');setDetailRefresh(value=>value+1);setTab('results');
        if(next===currentRoom.current)await refreshRoom();
        notify(`새 기록 ${report.imported}개, 갱신 ${report.updated}개를 반영했어요.`,report.imported+report.updated>0?'success':'info');
      }
    } catch(error){errors.push(errorLabel(error));}
    finally{setImportErrors(errors);setBusy('');}
  }
  async function copy(value,label='내용') {try{await copyText(value);mark('shared');notify(`${label}을(를) 복사했어요.`,'success');}catch{notify('복사하지 못했어요. 표시된 내용을 직접 선택해 주세요.','error');}}
  function downloadQr(){mark('shared');const a=document.createElement('a');a.href=qrData;a.download=`${safeFilename(selectedRoom.name)}_수업QR.png`;a.click();}
  async function exportPng(){try{await downloadStagePng(dashboardRef.current,`${safeFilename(selectedRoom.name)}_학생결과.png`);notify('학생 결과 이미지를 저장했어요.','success');}catch(error){notify(errorLabel(error),'error');}}
  async function exportStudentPng(){if(!detail)return;try{await downloadStagePng(detailRef.current,`${safeFilename(detail.number)}_${safeFilename(detail.name)}_학생결과.png`);notify('학생 결과 이미지를 저장했어요.','success');}catch(error){notify(errorLabel(error),'error');}}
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
      const unique=[...new Map(all.map(student=>[student.id,student])).values()].sort((a,b)=>String(a.number).localeCompare(String(b.number),'ko',{numeric:true}));
      if(!unique.length)throw new Error('내려받을 학생 기록이 없습니다.');const blocks=unique.map(student=>submissionCsvRows({format:'grammar-song-maker-submission',version:3,exportedAt:Date.now(),room,student}));downloadCsv([blocks[0][0],...blocks.flatMap(block=>block.slice(1))],`${safeFilename(room.name)}_학생결과.csv`);notify(`${unique.length}명의 결과 CSV를 저장했어요.`,'success');
    }catch(error){notify(errorLabel(error),'error');}finally{setBusy('');setExportProgress(0);}
  }

  const diagnostics=<div className="stack compact"><button type="button" className="btn ghost small" onClick={checkHealth} disabled={Boolean(busy)}>{busy==='health'?'확인 중…':'사이트·서버 설정 진단'}</button>{health&&<div className={`notice ${health.configured?'success':'error'}`} role="status">{health.message || '서버 응답을 확인했습니다.'}</div>}<DiagnosticError error={healthError}/></div>;

  if(!authReady || initializing&&!teacher)return <main className="login-shell"><div className="card loading-state" role="status"><span className="spinner" aria-hidden="true"/>교사 화면을 준비하고 있어요…</div></main>;
  if(!user || !teacher)return <main className="login-shell">
    <section className="card login-card stack">
      <span className="eyebrow">TEACHER WORKSPACE</span><h1>교사 대시보드</h1>
      <p className="muted">교사 비밀번호를 입력하고 수업과 학생 결과를 관리하세요.</p>
      <DiagnosticError error={initError}/>
      {user?<div className="row"><button className="btn primary" onClick={initialize} disabled={initializing}>다시 불러오기</button><button className="btn ghost" onClick={logout}>로그아웃</button></div>
      :<form className="stack" onSubmit={login}><label className="field">교사 비밀번호<input type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} maxLength={200} required placeholder="교사 비밀번호" autoFocus/></label><button className="btn primary lg" disabled={Boolean(busy)||!password}>{busy==='login'?'확인 중…':'대시보드 열기'}</button></form>}
      <p className="small muted">초기 비밀번호는 <strong>00000000</strong>이에요. 바꾸려면 Vercel의 <code>TEACHER_PASSWORD</code> 환경변수를 변경한 뒤 다시 배포하세요.</p>
    </section>
    <div className="login-extras">
      <a className="extra-card" href="/teacher?demo=1"><span aria-hidden="true">🧪</span><strong>가상 반 체험</strong><small>예시 학생 3명으로 대시보드·결과 화면을 둘러봐요.</small></a>
      <div className="extra-card static"><span aria-hidden="true">👀</span><strong>학생 화면 미리보기</strong><small>로그인 후 반마다 ‘학생 화면 체험’ 버튼으로 모든 단계를 자유롭게 볼 수 있어요.</small></div>
    </div>
    {!demo&&<div className="login-diagnostics">{diagnostics}</div>}
  </main>;

  const aiLabel=teacher.hasApiKey?`${providerInfo(teacher.provider).short} · ${teacher.model}`:'연결 안 됨';
  const steps=[
    {done:Boolean(teacher.hasApiKey),label:'AI 연결 (선택)',action:()=>setTab('ai')},
    {done:rooms.some(room=>!room.isDemo),label:'반 만들기',action:()=>document.getElementById('new-room-name')?.focus()},
    {done:Boolean(flags.previewed),label:'학생 화면 미리 체험하기',action:()=>setTab('class')},
    {done:Boolean(flags.shared),label:'링크·QR 공유',action:()=>setTab('class')},
    {done:rooms.some(room=>room.studentCount>0&&!room.isDemo),label:'제출 파일 가져오기',action:()=>setTab('results')},
  ];
  const showSteps=!demo&&steps.some(step=>!step.done);

  return <div className="teacher-shell">
    <aside className="sidebar" aria-label="반 목록">
      <div className="sidebar-head"><span className="eyebrow">MY CLASSROOM</span><h2>{demo?'가상 반 체험':'수업 대시보드'}</h2></div>
      <div className="sidebar-rooms">
        <span className="field-label">반 목록</span>
        {rooms.length===0&&<p className="small muted">아직 반이 없어요. 아래에서 새 반을 만들어 보세요.</p>}
        {rooms.map(room=><button key={room.id} type="button" className={`room-nav ${room.id===roomId?'active':''}`} onClick={()=>{setRoomId(room.id);setSearch('');setDetailId('');}}><span className="room-name">{room.name}</span><span className="room-meta">{room.isDemo?'예시':`${room.studentCount||0}명`}</span></button>)}
      </div>
      {!demo&&<form className="create-room-form" onSubmit={createRoom}><label className="field">새 반 만들기<input id="new-room-name" required maxLength={60} value={roomName} onChange={event=>setRoomName(event.target.value)} placeholder="예: 3학년 4반"/></label><button className="btn primary full" disabled={Boolean(busy)||!roomName.trim()}>+ 반 만들기</button></form>}
      <div className="sidebar-links">
        {demo?<><button type="button" className="btn ghost small full" onClick={resetLocalDemo} disabled={Boolean(busy)}>가상 반 초기화</button><a className="btn ghost small full" href="/teacher">실제 교사 화면으로</a></>:<><a className="btn ghost small full" href="/teacher?demo=1">가상 반 체험하기</a><a className="btn ghost small full" href={previewUrl('')} target="_blank" rel="noopener" onClick={()=>mark('previewed')}>반 없이 학생 화면 체험 ↗</a></>}
        <button type="button" className="btn ghost small full" onClick={logout}>{demo?'체험 종료':'로그아웃'}</button>
      </div>
    </aside>

    <main className="dashboard-main">
      <header className="dashboard-heading">
        <div><span className="eyebrow">GRAMMAR SONG MAKER</span><h1>{selectedRoom?.name || '수업을 준비해 보세요'}</h1><p className="muted small">{demo?'가상학생 3명으로 화면을 둘러봐요. 실제 AI는 호출하지 않아요.':'학생 기록은 각 학생 기기에 저장되고, 제출 파일을 가져와 확인해요.'}</p></div>
        <div className="heading-actions">{!demo&&<span className={`badge ${teacher.hasApiKey?'success':''}`} title="AI 연결 상태">AI · {aiLabel}</span>}{selectedRoom&&!selectedRoom.isDemo&&<a className="btn primary" href={previewUrl(invitation)} target="_blank" rel="noopener" onClick={()=>mark('previewed')}>👀 학생 화면 체험 ↗</a>}</div>
      </header>

      {showSteps&&<section className="card start-steps" aria-label="수업 준비 순서"><span className="eyebrow">시작 가이드</span><ol>{steps.map((step,index)=><li key={step.label} className={step.done?'done':''}><button type="button" onClick={step.action}><span>{step.done?'✓':index+1}</span>{step.label}</button></li>)}</ol></section>}
      {storageWarning&&<div className="notice error" role="alert">이 브라우저에서 영구 저장을 사용할 수 없어요. 화면을 닫기 전에 원본 제출 파일과 CSV·PNG를 보관하세요.</div>}
      <DiagnosticError error={initError}/>

      <div className="tabs" role="tablist" aria-label="대시보드 메뉴">
        <button type="button" role="tab" aria-selected={tab==='class'} className={`tab ${tab==='class'?'active':''}`} onClick={()=>setTab('class')}>수업 안내</button>
        <button type="button" role="tab" aria-selected={tab==='results'} className={`tab ${tab==='results'?'active':''}`} onClick={()=>setTab('results')}>학생 결과 <span className="tab-count">{students.length}</span></button>
        {!demo&&<button type="button" role="tab" aria-selected={tab==='ai'} className={`tab ${tab==='ai'?'active':''}`} onClick={()=>setTab('ai')}>AI 연결 <span className={`dot ${teacher.hasApiKey?'on':''}`}/></button>}
      </div>

      {tab==='class'&&(selectedRoom?(selectedRoom.isDemo?<section className="card stack"><div className="section-heading"><h2>가상 반 · 가상학생 1~3</h2><span className="badge">예시 데이터</span></div><p className="muted">가상학생 1은 주제 찾기, 2는 이해 퀴즈, 3은 작품 제출 단계예요. ‘학생 결과’ 탭에서 단계 바꾸기와 학생 화면 체험을 할 수 있어요.</p><div className="row wrap"><button type="button" className="btn primary" onClick={()=>setTab('results')}>학생 결과 보기</button>{!demo&&<a className="btn ghost" href="/teacher?demo=1">가상 반 체험 화면 열기</a>}</div></section>
        :<section className="card invite-card" aria-label="학생 수업 링크">
          <div className="invite-main stack">
            <div><h2>학생에게 수업 안내하기</h2><p className="muted">아래 링크나 QR로 들어오면 학생은 학번·이름만 입력하고 시작해요. {teacher.hasApiKey?'링크에 AI 연결이 포함되어 있어요.':'AI 없이 진행돼요. AI를 쓰려면 ‘AI 연결’ 탭에서 키를 등록한 뒤 새 링크를 공유하세요.'}</p></div>
            <label className="field">수업 링크<div className="input-action"><input readOnly value={joinUrl} onFocus={event=>event.target.select()} aria-label="학생 수업 링크"/><button type="button" className="btn primary" onClick={()=>copy(joinUrl,'수업 링크')} disabled={!joinUrl}>복사</button></div></label>
            <div className="row wrap"><a className="btn" href={previewUrl(invitation)} target="_blank" rel="noopener" onClick={()=>mark('previewed')}>👀 학생 화면 체험 ↗</a><button type="button" className="btn ghost" onClick={()=>{mark('shared');setQrOpen(true);}} disabled={!qrData}>QR 크게 보기</button><button type="button" className="btn ghost" onClick={downloadQr} disabled={!qrData}>QR 저장</button><button type="button" className="btn ghost" onClick={()=>copy(invitation,'수업 설정 코드')} disabled={!invitation}>설정 코드 복사</button></div>
            <details className="room-settings"><summary>반 관리</summary><div className="row wrap"><span className="small muted">활동 식별 코드 <b className="mono">{selectedRoom.code}</b> — 반을 구분하는 표시예요. 입장에는 링크·QR을 써요.</span></div><div className="row wrap"><button type="button" className="btn small ghost" onClick={renameRoom}>반 이름 바꾸기</button><button type="button" className="btn small danger" onClick={deleteRoom}>반 삭제</button></div></details>
          </div>
          <button type="button" className="qr-button" disabled={!qrData} onClick={()=>setQrOpen(true)} aria-label="수업 QR 코드 크게 보기">{qrData?<img className="qr-code" src={qrData} width="180" height="180" alt={`${selectedRoom.name} 수업 QR 코드`}/>:<span className="small muted">QR 준비 중…</span>}<span className="small muted">눌러서 확대</span></button>
        </section>)
        :<section className="card empty-state"><h2>먼저 반을 만들어 주세요.</h2><p className="muted">왼쪽에서 반 이름을 입력하면 학생용 링크와 QR이 만들어져요.</p>{!demo&&<div className="row wrap center"><button type="button" className="btn primary" onClick={()=>document.getElementById('new-room-name')?.focus()}>반 이름 입력하기</button><button type="button" className="btn ghost" onClick={createDemoClass} disabled={Boolean(busy)}>예시 반 만들어 보기</button></div>}</section>)}

      {tab==='class'&&selectedRoom&&!selectedRoom.isDemo&&<section className="card flow-card"><h3>학생 활동 흐름 (8단계)</h3><ol className="flow-list">{STAGES.map((label,index)=><li key={label}><span>{index+1}</span>{label}</li>)}</ol><p className="small muted">문법은 2~5개 선택 → 문법마다 PPT 기반 개념 학습지 완성 → 객관식·단답형 10문항 퀴즈 80점 이상 통과 → 영어 작사로 이어져요.</p></section>}

      {tab==='results'&&<>
        {!demo&&<section className={`card import-card ${dragging?'dragging':''}`} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);importFileList(event.dataTransfer.files);}}>
          <div><h2>학생 제출 파일 가져오기</h2><p className="muted small">학생이 저장한 결과 CSV 또는 JSON 학습 파일을 여기에 끌어다 놓거나 선택하세요. 한 번에 20개까지, 최신 파일은 자동으로 갱신돼요.</p></div>
          <button type="button" className="btn primary" onClick={()=>importRef.current?.click()} disabled={Boolean(busy)}>{busy==='import'?'파일 읽는 중…':'📂 파일 선택'}</button>
          <input ref={importRef} className="sr-only" type="file" accept=".json,.csv,application/json,text/csv" multiple onChange={event=>{const files=event.target.files;importFileList(files);event.target.value='';}}/>
          {importReport&&<div className="notice success" role="status">새 기록 {count(importReport.imported)}개 · 갱신 {count(importReport.updated)}개 · 건너뜀 {count(importReport.skipped)}개{count(importReport.conflicts)>0?` · 확인 필요 ${count(importReport.conflicts)}개`:''}</div>}
          {importErrors.length>0&&<div className="notice error" role="alert">{importErrors.map((message,index)=><p key={index}>{message}</p>)}</div>}
        </section>}
        {selectedRoom?<section className="stack" ref={dashboardRef} aria-label="학생 결과">
          <div className="stat-grid">
            <article className="stat-card"><span>가져온 학생</span><strong>{students.length}<small>명</small></strong></article>
            <article className="stat-card"><span>작품 제출 단계</span><strong>{students.filter(student=>student.stage===LAST_STAGE).length}<small>명</small></strong></article>
            <article className="stat-card"><span>학습지·퀴즈 진행 중</span><strong>{students.filter(student=>student.stage===3||student.stage===4).length}<small>명</small></strong></article>
            <article className="stat-card"><span>마지막 확인</span><strong className="small-strong">{formatTime(lastRefresh)}</strong></article>
          </div>
          <section className="card stack">
            <div className="section-heading"><h2>학생별 결과</h2><div className="row wrap" data-no-export><button type="button" className="btn ghost small" onClick={refreshRoom} disabled={refreshing}>{refreshing?'읽는 중…':'새로고침'}</button><button type="button" className="btn ghost small" onClick={exportPng} disabled={!students.length}>PNG</button><button type="button" className="btn primary small" onClick={exportCsv} disabled={!students.length||Boolean(busy)}>{busy==='export'?`CSV 준비 중 · ${exportProgress}명`:'반 전체 CSV ↓'}</button></div></div>
            <DiagnosticError error={roomError}/>
            {students.length>0&&<label className="field search-field" data-no-export><span className="sr-only">학생 찾기</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="🔍 학번 또는 이름으로 찾기"/></label>}
            {!students.length?<div className="empty-state"><h3>아직 가져온 학생 기록이 없어요.</h3><p className="muted">학생에게 받은 CSV 또는 JSON 파일을 위에서 가져오세요.</p></div>
            :<div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">학생</th><th scope="col">학습 단계</th><th scope="col">학습지</th><th scope="col">퀴즈</th><th scope="col">학생 저장 시각</th><th scope="col"><span className="sr-only">결과</span></th></tr></thead><tbody>{filteredStudents.map(student=>{const selected=student.selectedGrammar||[];const sheets=selected.filter(id=>student.sheetResults?.[id]?.completed).length;const passed=selected.filter(id=>student.quizResults?.[id]?.passed).length;return <tr key={student.id}>
              <td><strong>{student.name}</strong><span className="table-secondary">{student.number}</span></td>
              <td><span className={`badge ${student.stage===LAST_STAGE?'success':''}`}>{student.stage+1}. {STAGES[student.stage]}</span></td>
              <td>{selected.length?`${sheets} / ${selected.length}`:'—'}</td>
              <td>{selected.length?`${passed} / ${selected.length} 통과`:'—'}</td>
              <td className="small muted">{formatTime(student.updatedAt)}</td>
              <td><div className="row-actions"><button type="button" className="btn ghost small" onClick={()=>setDetailId(student.id)}>상세</button>{demo&&<><a className="btn ghost small" href={demoStudentUrl(student)} target="_blank" rel="noopener noreferrer">학생 화면 ↗</a><select className="mini-select" value={student.stage} disabled={Boolean(busy)} aria-label={`${student.name} 가상 단계`} onChange={event=>changeScenario(student.id,event.target.value)}>{STAGES.map((stage,index)=><option key={stage} value={index}>{index+1}. {stage}</option>)}</select></>}</div></td>
            </tr>;})}</tbody></table>{!filteredStudents.length&&<p className="empty-state">검색 결과가 없어요.</p>}</div>}
            <p className="small muted">학생이 내용을 고친 뒤에는 새 파일을 다시 가져와야 반영돼요. 이 화면은 실시간 접속 상태를 추적하지 않아요.</p>
          </section>
        </section>:<section className="card empty-state"><h2>반을 선택하거나 파일을 가져오세요.</h2></section>}
      </>}

      {tab==='ai'&&!demo&&<section className="card stack ai-card">
        <div className="section-heading"><div><h2>AI 연결 설정</h2><p className="muted small">학생의 주제 대화·문법 추천·가사 점검에 사용할 AI를 고르세요. 키 원문은 학생에게 보이지 않고, 암호화된 형태로만 수업 링크에 들어가요.</p></div>{teacher.hasApiKey&&<span className="badge success">연결됨 · {aiLabel}</span>}</div>
        <div className="provider-grid" role="radiogroup" aria-label="AI 제공사">{PROVIDER_INFO.map(item=><label key={item.id} className={`provider-card ${provider===item.id?'selected':''}`}><input type="radio" name="provider" value={item.id} checked={provider===item.id} onChange={()=>chooseProvider(item.id)}/><strong>{item.label}</strong><small>기본 모델 {item.defaultModel}</small>{teacher.hasApiKey&&teacher.provider===item.id&&<span className="badge success">사용 중</span>}</label>)}</div>
        <form className="stack" onSubmit={event=>saveKey(event)}>
          <div className="form-grid">
            <label className="field">{info.label} API 키<div className="input-action"><input type={showKey?'text':'password'} autoComplete="off" spellCheck={false} required value={apiKey} onChange={event=>setApiKey(event.target.value)} placeholder={info.keyPlaceholder}/><button type="button" className="btn ghost" onClick={()=>setShowKey(value=>!value)} aria-pressed={showKey}>{showKey?'숨기기':'보기'}</button></div><small className="muted">키 발급: <a href={info.keyUrl} target="_blank" rel="noreferrer">{info.keyHelp} ↗</a></small></label>
            <label className="field">모델<input list={`models-${provider}`} required spellCheck={false} maxLength={100} value={model} onChange={event=>setModel(event.target.value)}/><datalist id={`models-${provider}`}>{info.models.map(item=><option key={item} value={item}/>)}</datalist><small className="muted">목록에서 고르거나 계정에서 쓸 수 있는 모델 이름을 직접 입력하세요.</small></label>
          </div>
          <div className="row wrap"><button className="btn primary" disabled={Boolean(busy)||!apiKey.trim()||!model.trim()}>{busy==='key'?'연결 확인 중…':'연결 확인 후 저장'}</button><button type="button" className="btn ghost" disabled={Boolean(busy)||!apiKey.trim()||!model.trim()} onClick={event=>saveKey(event,{skipTest:true})}>확인 없이 저장</button>{teacher.hasApiKey&&<button type="button" className="btn ghost" onClick={testSaved} disabled={Boolean(busy)}>{busy==='test'?'확인 중…':'저장된 연결 확인'}</button>}{teacher.hasApiKey&&<button type="button" className="btn danger" onClick={removeKey} disabled={Boolean(busy)}>연결 해제</button>}</div>
        </form>
        {apiResult&&<div className="notice success" role="status">AI가 응답했어요 · {providerInfo(apiResult.provider||provider).short} {apiResult.model}{apiResult.latencyMs?` · ${(apiResult.latencyMs/1000).toFixed(1)}초`:''}</div>}
        <DiagnosticError error={apiError}/>
        <details className="help-details"><summary>알아 두면 좋아요</summary><ul><li>키를 저장하거나 바꾼 뒤에는 <strong>새 수업 링크</strong>를 다시 공유하세요. 이전 링크는 이전 설정을 계속 사용해요.</li><li>AI 이용 설정은 기본 30일 동안 유효해요. 만료되면 다시 저장해 주세요.</li><li>학생 이름·학번은 AI로 보내지 않아요. 사용 요금은 각 제공사 계정에 청구돼요.</li></ul></details>
        {diagnostics}
      </section>}
      <p className="small muted dashboard-footnote">교사 기록은 이 브라우저에 보관돼요. 원본 제출 파일도 함께 보관하세요.</p>
    </main>

    {qrOpen&&selectedRoom&&<div className="dialog-overlay" onClick={()=>setQrOpen(false)}><section className="dialog qr-dialog stack" role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={event=>event.stopPropagation()}><div className="section-heading"><h2 id="qr-title">{selectedRoom.name} 수업 QR</h2><button type="button" className="btn ghost small" onClick={()=>setQrOpen(false)}>닫기</button></div><img className="qr-large" src={qrData} alt="수업 QR 코드"/><p className="muted center">휴대전화 카메라로 스캔하면 학생 화면이 열려요.</p><button type="button" className="btn primary" onClick={downloadQr}>QR 이미지 저장</button></section></div>}
    {detail&&<div className="dialog-overlay" onClick={()=>setDetailId('')}><section ref={detailRef} className="dialog student-detail stack" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={event=>event.stopPropagation()}>
      <div className="section-heading"><div><span className="eyebrow">STUDENT WORK</span><h2 id="detail-title">{detail.number} {detail.name}</h2></div><div className="row" data-no-export><button type="button" className="btn ghost small" onClick={exportStudentPng} disabled={!detailReady}>PNG</button><button type="button" className="btn ghost small" onClick={()=>setDetailId('')}>닫기</button></div></div>
      <span className="badge">{detail.stage+1}. {STAGES[detail.stage]}</span>
      <DiagnosticError error={detailError}/>{!detailReady&&!detailError&&<p className="notice" role="status">결과를 읽고 있어요.</p>}
      <div><h3>주제</h3><p className="preserve-lines">{detail.theme || '작성한 내용이 없어요.'}</p></div>
      <div><h3>문법 학습 결과</h3>{(detail.selectedGrammar||[]).length?<table className="data-table compact"><thead><tr><th>문법</th><th>개념 학습지</th><th>이해 퀴즈</th></tr></thead><tbody>{detail.selectedGrammar.map(id=>{const sheet=detail.sheetResults?.[id],quiz=detail.quizResults?.[id];return <tr key={id}><td>{grammarNames[id]||id}</td><td>{sheet?`${sheet.completed?'완료':'진행 중'} · 첫 채점 ${sheet.score}% · ${sheet.attempts}회${sheet.legacy?' (이전 버전)':''}`:'시작 전'}</td><td>{quiz?`${quiz.score}점 · ${quiz.passed?'통과':'재도전'} · ${quiz.attempts}회`:'응시 전'}</td></tr>;})}</tbody></table>:<p className="muted">선택한 문법이 없어요.</p>}</div>
      {detailReady&&<>{[['한국어 1절',detail.koreanLyrics],['영어 2절',detail.englishLyrics],['곡 제목',detail.songTitle],['음악 스타일',detail.musicStyle],['최종 가사',detail.finalLyrics]].map(([title,value])=><div key={title}><h3>{title}</h3><div className="lyrics-preview preserve-lines">{value || <span className="muted">작성한 내용이 없어요.</span>}</div></div>)}{detail.sunoUrl&&/^https:\/\/(www\.)?suno\.com\//i.test(detail.sunoUrl)&&<a className="btn ghost" href={detail.sunoUrl} target="_blank" rel="noopener noreferrer">Suno 작품 열기 ↗</a>}{!!detail.chat?.length&&<details><summary>주제 탐색 대화 보기</summary><div className="stack chat-history">{detail.chat.map((entry,index)=><p key={index} className={`chat-bubble ${entry.role==='user'?'user':'assistant'}`}><strong>{entry.role==='user'?'학생':'AI'}</strong><br/>{entry.content}</p>)}</div></details>}</>}
      {demo&&<a className="btn primary" href={demoStudentUrl(detail)} target="_blank" rel="noopener noreferrer">이 가상학생 화면 체험하기 ↗</a>}
    </section></div>}
  </div>;
}
