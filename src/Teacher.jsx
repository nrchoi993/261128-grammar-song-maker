import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import QRCode from 'qrcode';
import {api, friendlyError} from './api.js';
import {auth, configured, signInTeacher, signOutUser} from './firebase.js';
import {copyText, downloadCsv, downloadStagePng} from './exports.js';

const STAGES = ['주제 탐색', '한국어 작사', '문법 선택', '문법 복습', '영어 작사', '곡 다듬기', '제출 완료'];
function dateValue(value) {
  if (!value) return null;
  let date;
  if (value instanceof Date) date = new Date(value.getTime());
  else if (typeof value === 'object') {
    const seconds = value.seconds ?? value._seconds;
    if (!Number.isFinite(seconds)) return null;
    date = new Date(seconds * 1000);
  } else date = new Date(value);
  return Number.isNaN(+date) ? null : date;
}

function formatTime(value) {
  const date = dateValue(value);
  return date && !Number.isNaN(+date) ? date.toLocaleString('ko-KR', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '—';
}
function online(student) {
  const date = dateValue(student.lastSeenAt);
  return date && Date.now() - +date < 65000;
}
function errorLabel(error) {
  return friendlyError(error || {message:'요청을 처리하지 못했습니다. 다시 시도해 주세요.',code:'UNKNOWN'});
}
function DiagnosticError({error}) {
  return error ? <div role="alert" className="notice error">{errorLabel(error)}</div> : null;
}
function safeFilename(text) {
  return String(text || '학급').replace(/[\\/:*?"<>|]/g, '_');
}
function csvData(room, students, names) {
  const header = ['반', '참여 코드', '학번', '이름', '현재 단계', '접속 상태', '주제', '선택 문법', '문법 퀴즈 결과', '곡 제목', '한국어 1절', '영어 2절', '최종 가사', '음악 스타일', 'Suno 작품 링크', '마지막 저장', '마지막 접속', '주제 탐색 대화'];
  const data = students.map(student => [
    room.name, room.code, student.number, student.name, STAGES[student.stage] || STAGES[0], online(student) ? '접속 중' : '접속 대기', student.theme || '',
    (student.selectedGrammar || []).map(id => names[id] || id).join(' / '),
    Object.entries(student.quizResults || {}).map(([id,result]) => `${names[id] || id}: ${result.score}점 (${result.passed ? '통과' : '복습 필요'}, ${result.attempts || 1}회)`).join(' / '),
    student.songTitle || '', student.koreanLyrics || '', student.englishLyrics || '', student.finalLyrics || '', student.musicStyle || '', student.sunoUrl || '',
    dateValue(student.updatedAt)?.toISOString() || '', dateValue(student.lastSeenAt)?.toISOString() || '',
    (student.chat || []).map(entry => `${entry.role === 'user' ? '학생' : 'AI'}: ${entry.content}`).join('\n')
  ]);
  return [header,...data];
}

export default function Teacher({notify}) {
  const [user,setUser] = useState(null);
  const [authReady,setAuthReady] = useState(!configured);
  const [teacher,setTeacher] = useState(null);
  const [initError,setInitError] = useState(null);
  const [initializing,setInitializing] = useState(false);
  const [busy,setBusy] = useState('');
  const [rooms,setRooms] = useState([]);
  const [roomId,setRoomId] = useState('');
  const [roomData,setRoomData] = useState(null);
  const [pollError,setPollError] = useState(null);
  const [refreshing,setRefreshing] = useState(false);
  const [lastRefresh,setLastRefresh] = useState(null);
  const [roomName,setRoomName] = useState('');
  const [pollSeconds,setPollSeconds] = useState(10);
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
  const [recovery,setRecovery] = useState(null);
  const [grammarNames,setGrammarNames] = useState({});
  const dashboardRef = useRef(null);
  const refreshLocks = useRef(new Set());
  const currentRoom = useRef('');
  currentRoom.current = roomId;
  const selectedRoom = roomData?.room?.id === roomId ? roomData.room : rooms.find(room => room.id === roomId);
  const students = roomData?.room?.id === roomId ? roomData.students || [] : [];
  const joinUrl = selectedRoom?.code ? `${window.location.origin}/student?code=${encodeURIComponent(selectedRoom.code)}` : '';
  const summaryDetail = students.find(student => student.id === detailId);
  const fullDetailReady = detailState?.roomId === roomId && detailState?.studentId === detailId && Boolean(detailState?.student);
  const detail = fullDetailReady ? detailState.student : summaryDetail;
  const detailError = detailState?.roomId === roomId && detailState?.studentId === detailId ? detailState.error : null;
  const sortedStudents = useMemo(() => [...students].sort((a,b) => String(a.number).localeCompare(String(b.number),'ko',{numeric:true}) || a.name.localeCompare(b.name,'ko')), [students]);
  const filteredStudents = sortedStudents.filter(student => `${student.number} ${student.name}`.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, next => {setUser(next);setAuthReady(true);}, error => {setInitError(error);setAuthReady(true);});
  }, []);

  const loadTeacher = useCallback(async () => {
    const result = await api('me');
    setTeacher(result.teacher);
    setModel(result.teacher?.model || 'gemini-2.5-flash');
    return result.teacher;
  }, []);
  const loadRooms = useCallback(async () => {
    const result = await api('rooms');
    setRooms(result.rooms || []);
    setRoomId(previous => (result.rooms || []).some(room => room.id === previous) ? previous : result.rooms?.[0]?.id || '');
    return result.rooms || [];
  }, []);
  const initialize = useCallback(async () => {
    setInitializing(true);setInitError(null);
    try {
      await Promise.all([loadTeacher(),loadRooms()]);
      api('curriculum').then(result => setGrammarNames(Object.fromEntries((result.curriculum || result.grammar || []).map(item => [item.id,item.title])))).catch(() => {});
    } catch (error) {setInitError(error);}
    finally {setInitializing(false);}
  }, [loadTeacher,loadRooms]);
  useEffect(() => {
    if (!user) {setTeacher(null);setRooms([]);setRoomId('');setRoomData(null);return;}
    initialize();
  }, [user?.uid,initialize]);

  const refreshRoom = useCallback(async () => {
    const requestedId = roomId;
    if (!requestedId || !teacher || refreshLocks.current.has(requestedId)) return;
    refreshLocks.current.add(requestedId);setRefreshing(true);
    try {
      const result = await api('room',{roomId:requestedId});
      if (currentRoom.current !== requestedId) return;
      setRoomData(result);setPollError(null);setLastRefresh(new Date());
      setRooms(previous => previous.map(room => room.id === requestedId ? result.room : room));
    } catch (error) {if(currentRoom.current === requestedId) setPollError(error);}
    finally {refreshLocks.current.delete(requestedId);if(currentRoom.current === requestedId) setRefreshing(false);}
  }, [roomId,teacher]);
  useEffect(() => {
    if (!roomId || !teacher) return;
    refreshRoom();
    const interval = setInterval(() => {if (!document.hidden) refreshRoom();}, Math.max(5,Math.min(60,selectedRoom?.pollSeconds || 10)) * 1000);
    const visible = () => {if (!document.hidden) refreshRoom();};
    document.addEventListener('visibilitychange',visible);
    return () => {clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
  }, [roomId,teacher?.uid,selectedRoom?.pollSeconds,refreshRoom]);
  useEffect(() => {
    if (!detailId || !roomId) {setDetailState(null);return;}
    let active = true;
    const requestRoomId = roomId, requestStudentId = detailId;
    setDetailState({roomId:requestRoomId,studentId:requestStudentId,student:null,error:null});
    api('studentDetail',{roomId:requestRoomId,studentId:requestStudentId}).then(result => {
      if (active) setDetailState({roomId:requestRoomId,studentId:requestStudentId,student:result.student,error:null});
    }).catch(error => {
      if (active) setDetailState({roomId:requestRoomId,studentId:requestStudentId,student:null,error});
    });
    return () => {active=false;};
  }, [roomId,detailId,detailRefresh]);
  useEffect(() => {
    let cancelled = false;
    setQrData('');
    if (joinUrl) QRCode.toDataURL(joinUrl,{width:360,margin:3,color:{dark:'#36215b',light:'#ffffff'}}).then(data => {if(!cancelled) setQrData(data);}).catch(error => notify(error.message,'error'));
    return () => {cancelled = true;};
  }, [joinUrl]);
  useEffect(() => {
    const escape = event => {if (event.key === 'Escape') {setQrOpen(false);setDetailId('');setRecovery(null);}};
    window.addEventListener('keydown',escape);
    return () => window.removeEventListener('keydown',escape);
  }, []);

  useEffect(() => {
    if (!qrOpen && !detailId) return;
    const dialog = document.querySelector('[role="dialog"]');
    const previous = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusables = () => Array.from(dialog?.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex="0"]') || []);
    focusables()[0]?.focus();
    const trap = event => {
      if (event.key !== 'Tab') return;
      const items = focusables();
      const first = items[0], last = items[items.length - 1];
      if (!first) {event.preventDefault();return;}
      if (event.shiftKey && document.activeElement === first) {event.preventDefault();last.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault();first.focus();}
    };
    dialog?.addEventListener('keydown',trap);
    return () => {dialog?.removeEventListener('keydown',trap);document.body.style.overflow=oldOverflow;previous?.focus?.();};
  }, [qrOpen,detailId]);

  async function login() {
    setBusy('login');setInitError(null);
    try {await signInTeacher();} catch(error) {setInitError(error);} finally {setBusy('');}
  }
  async function logout() {
    try {await signOutUser();setTeacher(null);setApiKey('');setApiResult(null);setInitError(null);} catch(error) {notify(errorLabel(error),'error');}
  }
  async function checkHealth() {
    setBusy('health');setHealthError(null);setHealth(null);
    try {setHealth(await api('health'));} catch(error) {setHealthError(error);} finally {setBusy('');}
  }
  async function saveKey(event) {
    event.preventDefault();setBusy('key');setApiError(null);setApiResult(null);
    try {
      await api('saveApiKey',{apiKey:apiKey.trim(),model:model.trim()});
      setApiKey('');await loadTeacher();notify('API 키를 저장했습니다. 연결 확인을 눌러 주세요.','success');
    } catch(error) {setApiError(error);} finally {setBusy('');}
  }
  async function testApi() {
    setBusy('test');setApiError(null);setApiResult(null);
    try {const result = await api('testApi');setApiResult(result);await loadTeacher();notify('AI 연결을 확인했습니다.','success');}
    catch(error) {setApiError(error);} finally {setBusy('');}
  }
  async function createRoom(event) {
    event.preventDefault();setBusy('create');
    try {const result = await api('createRoom',{name:roomName.trim(),pollSeconds:Number(pollSeconds)});await loadRooms();setRoomId(result.room.id);setRoomName('');notify('새 반을 만들었습니다. 학생에게 참여 링크를 공유해 주세요.','success');}
    catch(error) {notify(errorLabel(error),'error');} finally {setBusy('');}
  }
  async function changeInterval(value) {
    setBusy('interval');
    try {
      await api('updateRoom',{roomId,pollSeconds:Number(value)});
      await refreshRoom();notify('현황 갱신 간격을 변경했습니다.','success');
    } catch(error) {notify(errorLabel(error),'error');} finally {setBusy('');}
  }
  async function toggleRoom() {
    if (selectedRoom.open && !window.confirm('수업 활동을 마감할까요? 학생의 신규 참여와 기존 학생의 가사 수정·문법 퀴즈·AI 활동이 모두 중지됩니다. 다시 열면 학습을 이어갈 수 있습니다.')) return;
    setBusy('toggle');
    try {await api('toggleRoom',{roomId,open:!selectedRoom.open});await refreshRoom();notify(selectedRoom.open ? '수업 활동을 마감했습니다. 학생 참여와 수정이 중지됩니다.' : '수업 활동을 다시 열었습니다. 학생이 학습을 이어갈 수 있습니다.','success');}
    catch(error) {notify(errorLabel(error),'error');} finally {setBusy('');}
  }
  async function resetRecovery(student) {
    if(!window.confirm(`${student.name} 학생의 복원 코드를 재발급할까요? 이전 코드는 사용할 수 없습니다. 새 코드는 해당 학생에게만 알려 주세요.`)) return;
    setBusy('recovery');
    try {const result = await api('resetRecovery',{roomId,studentId:student.id});setRecovery({name:student.name,code:result.recoveryCode});}
    catch(error) {notify(errorLabel(error),'error');} finally {setBusy('');}
  }
  async function copy(value,label='내용') {
    try {await copyText(value);notify(`${label}을 복사했습니다.`,'success');} catch(error) {notify('복사하지 못했습니다. 표시된 내용을 직접 선택해 주세요.','error');}
  }
  function downloadQr() {
    const link = document.createElement('a');link.href=qrData;link.download=`${safeFilename(selectedRoom.name)}_참여QR.png`;link.click();
  }
  async function exportPng() {
    try {await downloadStagePng(dashboardRef.current,`${safeFilename(selectedRoom.name)}_학습현황.png`);notify('학습 현황 이미지를 저장했습니다.','success');}
    catch(error) {notify(errorLabel(error),'error');}
  }
  async function exportCsv() {
    if (!selectedRoom || busy) return;
    const exportRoom = {...selectedRoom};
    setBusy('export');setExportProgress(0);
    try {
      const allStudents = [];
      const seenCursors = new Set();
      let cursor;
      do {
        if (currentRoom.current !== exportRoom.id) throw new Error('반이 변경되어 CSV 저장을 중지했습니다. 현재 반에서 다시 다운로드해 주세요.');
        const result = await api('exportStudents',{roomId:exportRoom.id,...(cursor ? {cursor} : {})});
        if (currentRoom.current !== exportRoom.id) throw new Error('반이 변경되어 CSV 저장을 중지했습니다. 현재 반에서 다시 다운로드해 주세요.');
        allStudents.push(...(result.students || []));
        setExportProgress(allStudents.length);
        cursor = result.nextCursor || null;
        if (cursor && seenCursors.has(cursor)) throw new Error('결과 페이지를 불러오지 못했습니다. 다시 다운로드해 주세요.');
        if (cursor) seenCursors.add(cursor);
      } while (cursor);
      const uniqueStudents = [...new Map(allStudents.map(student => [student.id,student])).values()];
      uniqueStudents.sort((a,b) => String(a.number).localeCompare(String(b.number),'ko',{numeric:true}) || a.name.localeCompare(b.name,'ko'));
      downloadCsv(csvData(exportRoom,uniqueStudents,grammarNames),`${safeFilename(exportRoom.name)}_학생결과.csv`);
      notify(`${uniqueStudents.length}명의 학생 결과 CSV를 저장했습니다.`,'success');
    } catch(error) {notify(errorLabel(error),'error');}
    finally {setBusy('');setExportProgress(0);}
  }

  const diagnostics = <div className="stack">
    <button className="btn ghost" onClick={checkHealth} disabled={Boolean(busy)}>{busy === 'health' ? '사이트 연결 확인 중…' : '사이트·서버 설정 진단'}</button>
    {health && <div className={`notice ${health.configured ? 'success' : 'error'}`} role="status">사이트 응답을 받았습니다. {health.message || (health.configured === false ? '서버 환경 변수를 확인해 주세요.' : '아래 API 연결 확인에서 AI 상태를 따로 점검하세요.')}<p className="small">이 진단은 서버 설정을 확인합니다. 실제 저장소 접근은 로그인과 반 조회 결과로 확인할 수 있습니다.</p></div>}
    <DiagnosticError error={healthError}/>
  </div>;

  if (!authReady || initializing && !teacher) return <main className="login-shell"><div className="card stack"><span className="eyebrow">TEACHER WORKSPACE</span><h1>교실을 불러오고 있어요.</h1><p className="muted" role="status">로그인과 수업 정보를 확인하고 있습니다.</p></div></main>;
  if (!user || !teacher) return <main className="login-shell"><section className="card login-card stack">
    <span className="eyebrow">TEACHER WORKSPACE</span><h1>우리 반의 이야기가<br/>노래가 되는 곳.</h1>
    <p className="muted">Google 계정으로 로그인하고 반을 개설하세요.<br/>학생의 작사 과정과 문법 학습을 한눈에 확인할 수 있어요.</p>
    {!configured && <div className="notice error" role="alert">Firebase 연결 설정이 필요합니다. 배포 안내의 웹 앱 환경 변수를 입력한 뒤 다시 배포해 주세요.</div>}
    <DiagnosticError error={initError}/>
    {user ? <div className="row"><button className="btn primary" onClick={initialize} disabled={initializing}>로그인 권한 다시 확인</button><button className="btn ghost" onClick={logout}>현재 계정 로그아웃</button></div> : <button className="btn primary google-login" onClick={login} disabled={!configured || Boolean(busy)}><span className="google-mark" aria-hidden="true">G</span>{busy === 'login' ? 'Google 로그인 중…' : 'Google 계정으로 교사 로그인'}</button>}
    <p className="small muted">교사 계정만 수업 관리 화면에 접근할 수 있습니다.</p>{diagnostics}
  </section></main>;

  return <div className="teacher-shell">
    <aside className="sidebar stack" aria-label="교사용 수업 관리">
      <div><span className="eyebrow">MY CLASSROOM</span><h2>수업 대시보드</h2><p className="muted small account-email">{teacher.email || user.email}</p></div>
      <div className="sidebar-rooms stack"><span className="field-label">내가 만든 반</span>
        {rooms.length === 0 && <p className="small muted">첫 번째 반을 개설해 보세요.</p>}
        {rooms.map(room => <button key={room.id} className={`room-nav ${room.id === roomId ? 'active' : ''}`} onClick={() => {setRoomId(room.id);setSearch('');setDetailId('');setRecovery(null);}}><span>{room.name}</span><span className="small muted">{room.open ? '활동 중' : '활동 마감'} · {room.code}</span></button>)}
      </div>
      <form onSubmit={createRoom} className="stack create-room-form"><h3>새 반 개설</h3>
        <label className="field">반 이름<input required maxLength={60} value={roomName} onChange={event => setRoomName(event.target.value)} placeholder="예: 3학년 4반"/></label>
        <label className="field">현황 갱신 간격<select value={pollSeconds} onChange={event => setPollSeconds(event.target.value)}><option value={5}>5초</option><option value={10}>10초</option><option value={15}>15초</option><option value={30}>30초</option><option value={60}>60초</option></select></label>
        <button className="btn primary" disabled={Boolean(busy) || !roomName.trim()}>{busy === 'create' ? '반 만드는 중…' : '+ 새 반 만들기'}</button>
      </form>
      <button className="btn ghost" onClick={logout}>로그아웃</button>
    </aside>

    <main className="dashboard-main stack">
      <header className="row dashboard-heading"><div><span className="eyebrow">GRAMMAR SONG MAKER</span><h1>{selectedRoom?.name || '첫 수업을 준비해 보세요'}</h1><p className="muted">학생의 생각에서 시작해, 문법을 담은 한 곡으로.</p></div><span className="badge">교사 모드</span></header>
      <DiagnosticError error={initError}/>
      <details className="card api-settings" open={!teacher.hasApiKey}>
        <summary><span>AI 연결 설정</span><span className={`badge ${apiResult ? 'success' : ''}`}>{apiResult ? '연결 확인 완료' : teacher.hasApiKey ? 'API 키 저장됨' : 'API 키 등록 필요'}</span></summary>
        <div className="stack settings-content"><p className="muted small">본인의 Google AI Studio API 키를 등록하세요. 학생의 AI 요청에는 해당 반 교사의 키를 사용하며, 키는 학생 화면에 표시되지 않습니다.</p>
          <form className="api-key-form grid" onSubmit={saveKey}>
            <label className="field">Gemini API 키<input type="password" autoComplete="off" spellCheck="false" required value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={teacher.hasApiKey ? '교체할 새 API 키' : 'API 키를 입력하세요'}/></label>
            <label className="field">모델 이름<input required spellCheck="false" value={model} onChange={event => setModel(event.target.value)} maxLength={100} placeholder="gemini-2.5-flash"/></label>
            <div className="row"><button className="btn primary" disabled={Boolean(busy) || !apiKey.trim()}>{busy === 'key' ? '저장 중…' : '키 저장'}</button><button type="button" className="btn ghost" onClick={testApi} disabled={Boolean(busy) || !teacher.hasApiKey}>{busy === 'test' ? 'AI 응답 확인 중…' : 'API 연결 확인'}</button></div>
          </form>
          {apiResult && <div className="notice success" role="status">AI가 정상 응답했습니다. 모델: {apiResult.model || teacher.model || model}</div>}
          <DiagnosticError error={apiError}/>
          <p className="small muted">키를 저장한 뒤 연결을 확인하세요. 모델을 변경하려면 API 키와 함께 다시 저장하세요. 키·사용량·모델 오류는 사이트 연결 오류와 별도로 표시됩니다.</p>
          {diagnostics}
        </div>
      </details>

      {selectedRoom ? <>
        <section className="card invite-card split" aria-label="학생 초대">
          <div className="stack"><div className="row"><h2>우리 반에 초대하기</h2><span className={`badge ${selectedRoom.open ? 'success' : ''}`}>{selectedRoom.open ? '활동 중' : '수업 활동 마감'}</span></div>
            <p className="muted">학생은 Google 로그인 없이 참여합니다. 새 기기에서는 참여 코드와 개인 복원 코드로 이어서 학습할 수 있어요.</p>{!selectedRoom.open && <p className="notice">수업이 마감되어 학생 참여·수정·퀴즈·AI 활동이 중지되어 있습니다. 수업 활동을 다시 열면 학습을 이어갈 수 있습니다.</p>}
            <div className="row"><span className="invite-code" aria-label={`참여 코드 ${selectedRoom.code}`}>{selectedRoom.code}</span><button className="btn ghost" onClick={() => copy(selectedRoom.code,'참여 코드')}>코드 복사</button></div>
            <label className="field">학생 참여 링크<div className="row"><input readOnly value={joinUrl} onFocus={event => event.target.select()} aria-label="학생 참여 링크"/><button className="btn ghost" onClick={() => copy(joinUrl,'참여 링크')}>링크 복사</button></div></label>
            <div className="row"><button className="btn ghost" onClick={downloadQr} disabled={!qrData}>QR PNG 저장</button><button className="btn ghost" onClick={toggleRoom} disabled={Boolean(busy)}>{selectedRoom.open ? '수업 활동 마감' : '수업 활동 다시 열기'}</button></div>
          </div>
          <button className="qr-button" onClick={() => setQrOpen(true)} disabled={!qrData} aria-label="학생 참여 QR 코드 크게 보기">{qrData ? <img className="qr-code" src={qrData} width="180" height="180" alt={`${selectedRoom.name} 참여 QR 코드`}/> : <span>QR 준비 중…</span>}<span className="small muted">클릭하거나 커서를 올려 확대</span></button>
        </section>

        <section className="stack" ref={dashboardRef} aria-label="학생 학습 현황">
          <div className="stat-grid"><article className="card stat-card"><span className="muted">참여 학생</span><strong>{students.length}<small>명</small></strong></article><article className="card stat-card"><span className="muted">최근 접속</span><strong>{students.filter(online).length}<small>명</small></strong></article><article className="card stat-card"><span className="muted">제출 완료</span><strong>{students.filter(student => student.stage === 6).length}<small>명</small></strong></article><article className="card stat-card"><span className="muted">복습 진행 중</span><strong>{students.filter(student => student.stage === 3).length}<small>명</small></strong></article></div>
          <section className="card stack"><div className="row section-heading"><div><h2>학생별 진행 상황</h2><p className="small muted" role="status">{selectedRoom.pollSeconds || 10}초 간격 갱신 · 마지막 수신 {formatTime(lastRefresh)}{refreshing ? ' · 갱신 중…' : ''}</p></div><div className="row" data-no-export><button className="btn ghost" onClick={refreshRoom} disabled={refreshing}>새로고침</button><button className="btn ghost" onClick={exportPng}>현황 PNG</button><button className="btn primary" onClick={exportCsv} disabled={!students.length || Boolean(busy)}>{busy === 'export' ? `CSV 준비 중 · ${exportProgress}명` : '결과 CSV 다운로드'}</button></div></div>
            <DiagnosticError error={pollError}/>{pollError && <p className="small error-text">갱신에 실패해 마지막으로 받은 현황을 표시하고 있습니다.</p>}
            <div className="row" data-no-export><label className="field search-field">학생 찾기<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="학번 또는 이름"/></label><label className="field">현황 갱신 간격<select value={selectedRoom.pollSeconds || 10} disabled={Boolean(busy)} onChange={event => changeInterval(event.target.value)}>{[5,10,15,30,60].map(value => <option key={value} value={value}>{value}초</option>)}</select></label></div>
            {students.length === 0 ? <div className="empty-state"><h3>아직 참여한 학생이 없어요.</h3><p className="muted">위 QR 코드나 참여 링크를 공유하면 이곳에 학습 현황이 표시됩니다.</p></div> : <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">학생</th><th scope="col">현재 단계</th><th scope="col">문법 복습</th><th scope="col">접속</th><th scope="col">마지막 저장</th><th scope="col">결과</th></tr></thead><tbody>{filteredStudents.map(student => {
              const selected = student.selectedGrammar || [];
              const passed = selected.filter(id => student.quizResults?.[id]?.passed).length;
              return <tr key={student.id}><td><strong>{student.name}</strong><span className="table-secondary">{student.number}</span></td><td><span className={`badge ${student.stage === 6 ? 'success' : ''}`}>{student.stage + 1}. {STAGES[student.stage] || STAGES[0]}</span><div className="progress mini" role="progressbar" aria-label={`${student.name} 학생 진행률`} aria-valuemin={0} aria-valuemax={6} aria-valuenow={student.stage}><span style={{width:`${student.stage / 6 * 100}%`}}/></div></td><td>{selected.length ? `${passed} / ${selected.length}개 통과` : '선택 전'}</td><td><span className={`status-dot ${online(student) ? 'online' : ''}`}/>{online(student) ? '최근 접속' : '접속 대기'}</td><td className="small muted">{formatTime(student.updatedAt)}</td><td><button className="btn ghost small" onClick={() => {setDetailId(student.id);setRecovery(null);}}>상세 보기</button></td></tr>;
            })}</tbody></table>{filteredStudents.length === 0 && <p className="muted empty-state">검색 결과가 없습니다.</p>}</div>}
            <p className="small muted">접속 표시는 최근 65초 안의 학습 신호를 기준으로 합니다. 모바일의 화면 잠금·백그라운드 상태에서는 갱신이 늦을 수 있습니다.</p>
          </section>
        </section>
      </> : <section className="card empty-state"><span className="eyebrow">START A CLASS</span><h2>왼쪽에서 새 반을 개설해 주세요.</h2><p className="muted">API 키를 등록하고 반을 만든 뒤 학생에게 QR 코드를 공유하세요.</p></section>}
      <p className="small muted dashboard-footnote">학생 결과는 UTF-8 CSV로 저장됩니다. Excel에서 한글을 확인할 수 있으며 여러 줄 가사도 하나의 셀로 내보냅니다.</p>
    </main>

    {qrOpen && <div className="dialog-overlay" onClick={() => setQrOpen(false)}><section className="dialog qr-dialog card stack" role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={event => event.stopPropagation()}><div className="row section-heading"><h2 id="qr-title">{selectedRoom.name}에 참여하세요</h2><button className="btn ghost" onClick={() => setQrOpen(false)} aria-label="QR 창 닫기">닫기</button></div><img src={qrData} className="qr-large" alt="학생 참여 QR 코드"/><strong className="invite-code">{selectedRoom.code}</strong><p className="small muted">휴대폰 카메라로 QR 코드를 스캔해 주세요.</p><button className="btn primary" onClick={downloadQr}>QR PNG 저장</button></section></div>}
    {detail && <div className="dialog-overlay" onClick={() => {setDetailId('');setRecovery(null);}}><section className="dialog student-detail card stack" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={event => event.stopPropagation()}><div className="row section-heading"><div><span className="eyebrow">STUDENT WORK</span><h2 id="detail-title">{detail.number} {detail.name}</h2></div><button className="btn ghost" onClick={() => {setDetailId('');setRecovery(null);}}>닫기</button></div><span className="badge">{STAGES[detail.stage]}</span>
      <div className="row"><button className="btn ghost" onClick={() => setDetailRefresh(value => value+1)}>학생 결과 새로고침</button></div>
      <DiagnosticError error={detailError}/>
      {!fullDetailReady && !detailError && <p className="notice" role="status">학생의 가사와 대화를 불러오고 있습니다.</p>}
      <div><h3>주제</h3><p className="preserve-lines">{detail.theme || '아직 작성하지 않았습니다.'}</p></div>
      <div><h3>선택 문법과 퀴즈</h3>{(detail.selectedGrammar || []).length ? <ul className="review-list">{detail.selectedGrammar.map(id => <li key={id}>{grammarNames[id] || id} <span className="badge">{detail.quizResults?.[id] ? `${detail.quizResults[id].score}점 · ${detail.quizResults[id].passed ? '통과' : '복습 필요'} · ${detail.quizResults[id].attempts || 1}회` : '응시 전'}</span></li>)}</ul> : <p className="muted">아직 선택하지 않았습니다.</p>}</div>
      {fullDetailReady && <>{[['한국어 1절',detail.koreanLyrics],['영어 2절',detail.englishLyrics],['곡 제목',detail.songTitle],['음악 스타일',detail.musicStyle],['최종 가사',detail.finalLyrics]].map(([title,value]) => <div key={title}><h3>{title}</h3><div className="lyrics-preview preserve-lines">{value || <span className="muted">아직 작성하지 않았습니다.</span>}</div></div>)}
      {detail.sunoUrl && <a className="btn ghost" href={/^https:\/\/(www\.)?suno\.(com|ai)\//i.test(detail.sunoUrl) ? detail.sunoUrl : undefined} target="_blank" rel="noreferrer">Suno 작품 열기 ↗</a>}
      {!!detail.chat?.length && <details><summary>주제 탐색 대화 보기</summary><div className="stack chat-history">{detail.chat.map((entry,index) => <p key={index} className={`chat-bubble ${entry.role === 'user' ? 'user' : 'assistant'}`}><strong>{entry.role === 'user' ? '학생' : 'AI'}</strong><br/>{entry.content}</p>)}</div></details>}
      </>}
      <div className="notice"><h3>새 기기에서 이어 하기</h3><p className="small">복원 코드를 잃어버린 학생에게만 새 코드를 발급하세요.</p><button className="btn ghost" onClick={() => resetRecovery(detail)} disabled={Boolean(busy)}>{busy === 'recovery' ? '발급 중…' : '개인 복원 코드 재발급'}</button>{recovery && <div className="stack recovery-result"><p>{recovery.name} 학생의 새 복원 코드</p><code className="recovery-code">{recovery.code}</code><button className="btn ghost" onClick={() => copy(recovery.code,'복원 코드')}>복원 코드 복사</button><p className="small">학생에게만 알려 주세요. 이전 코드는 사용할 수 없습니다.</p></div>}</div>
    </section></div>}
  </div>;
}
