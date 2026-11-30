import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ManagePanel } from './TeacherManage.jsx';
import QRCode from 'qrcode';
import { api, friendlyError } from './api.js';
import { teacherLogin, teacherLogout, getTeacherSession } from './session.js';
import { copyText, downloadCsv, downloadStagePng } from './exports.js';
import { STAGES, STAGE } from '../shared/stages.js';
import { STATUS, REASON } from '../shared/presence.js';
import { grammarCheckState, HELP_LEVELS } from '../shared/grammar-check.js';
import { PROVIDER_INFO, providerInfo } from '../shared/providers.js';
import { reportRows } from '../shared/report-csv.js';

const STATUS_ORDER = ['active', 'suspect', 'away', 'done', 'offline'];
function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(+date) ? '—' : date.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function clock(value) { return value ? new Date(value).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
function span(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
}
function errorLabel(error) { return friendlyError(error || { message: '요청을 처리하지 못했습니다.' }); }
function DiagnosticError({ error }) { return error ? <div role="alert" className="notice error">{errorLabel(error)}</div> : null; }
function safeFilename(value) { return String(value || '학급').replace(/[\\/:*?"<>|]/g, '_'); }
const previewUrl = roomId => `/student?preview=1${roomId ? `&room=${encodeURIComponent(roomId)}` : ''}`;
const EVENT_LABEL = { join: '입장', back: '돌아옴', hidden: '다른 창으로 이동', idle: '입력 없음', left: '나가기', active: '활동' };
const prefKey = 'gsm-teacher-board';
function readPrefs() { try { return { sound: true, poll: 10, ...JSON.parse(localStorage.getItem(prefKey) || '{}') }; } catch { return { sound: true, poll: 10 }; } }

/** Short two-tone alert sound; needs one click on the page first (browser autoplay rules). */
function useBeep() {
  const ctx = useRef(null);
  const unlock = () => { try { ctx.current ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.current.resume?.(); } catch { /* no audio */ } };
  const beep = () => {
    const audio = ctx.current; if (!audio) return;
    [0, 0.18].forEach((delay, i) => {
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.frequency.value = i ? 660 : 880; osc.type = 'sine';
      gain.gain.setValueAtTime(0.0001, audio.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + delay + 0.16);
      osc.connect(gain).connect(audio.destination); osc.start(audio.currentTime + delay); osc.stop(audio.currentTime + delay + 0.18);
    });
  };
  return { unlock, beep };
}

export default function Teacher({ notify = () => {} }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [password, setPassword] = useState('');
  const [teacher, setTeacher] = useState(null);
  const [initError, setInitError] = useState(null);
  const [initializing, setInitializing] = useState(false);
  const [busy, setBusy] = useState('');
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState('');
  const [board, setBoard] = useState(null);
  const [boardError, setBoardError] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [roomName, setRoomName] = useState('');
  const [tab, setTab] = useState('live');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [alerts, setAlerts] = useState([]);
  const [prefs, setPrefs] = useState(readPrefs);
  const [notifyPermission, setNotifyPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [provider, setProvider] = useState('gemini');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(providerInfo('gemini').defaultModel);
  const [apiResult, setApiResult] = useState(null);
  const [apiError, setApiError] = useState(null);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(null);
  const [detailId, setDetailId] = useState('');
  const [detail, setDetail] = useState(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrData, setQrData] = useState('');
  const [grammarNames, setGrammarNames] = useState({});
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState(null);
  const previousStatus = useRef({});
  const currentRoom = useRef('');
  const refreshing = useRef(false);
  const boardRef = useRef(null);
  const detailRef = useRef(null);
  const { unlock, beep } = useBeep();
  currentRoom.current = roomId;

  const selectedRoom = board?.room?.id === roomId ? { ...rooms.find(room => room.id === roomId), ...board.room } : rooms.find(room => room.id === roomId);
  const students = board?.room?.id === roomId ? board.students || [] : [];
  const events = board?.room?.id === roomId ? board.events || [] : [];
  const serverTime = board?.serverTime || Date.now();
  const joinUrl = selectedRoom && !selectedRoom.isDemo ? `${window.location.origin}/student?code=${selectedRoom.code}` : '';
  const counts = useMemo(() => Object.fromEntries(STATUS_ORDER.map(key => [key, students.filter(student => student.status === key).length])), [students]);
  const visible = students.filter(student => (filter === 'all' || student.status === filter) && `${student.number} ${student.name}`.toLowerCase().includes(search.toLowerCase()));
  const info = providerInfo(provider);
  const savePrefs = next => { setPrefs(next); try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { /* ignore */ } };

  useEffect(() => {
    let active = true;
    getTeacherSession().then(result => { if (active) setUser(result.teacher); }).catch(error => { if (active && error.code !== 'AUTH') setInitError(error); }).finally(() => { if (active) setAuthReady(true); });
    return () => { active = false; };
  }, []);
  const loadTeacher = useCallback(async () => {
    const result = await api('me'); setTeacher(result.teacher);
    const saved = result.teacher?.provider || 'gemini';
    setProvider(saved); setModel(result.teacher?.model || providerInfo(saved).defaultModel);
    return result.teacher;
  }, []);
  const loadRooms = useCallback(async () => {
    const result = await api('rooms'); setRooms(result.rooms || []);
    setRoomId(previous => (result.rooms || []).some(room => room.id === previous) ? previous : result.rooms?.find(room => !room.isDemo)?.id || result.rooms?.[0]?.id || '');
    return result.rooms || [];
  }, []);
  const initialize = useCallback(async () => {
    setInitializing(true); setInitError(null);
    try {
      await Promise.all([loadTeacher(), loadRooms()]);
      const result = await api('curriculum');
      setGrammarNames(Object.fromEntries((result.curriculum || []).map(item => [item.id, item.title])));
    } catch (error) { setInitError(error); if (error.code === 'AUTH') setUser(null); }
    finally { setInitializing(false); }
  }, [loadTeacher, loadRooms]);
  useEffect(() => { if (!user) { setTeacher(null); setRooms([]); setRoomId(''); setBoard(null); return; } initialize(); }, [user, initialize]);

  const raiseAlerts = useCallback((room, list) => {
    const before = previousStatus.current;
    const fresh = [];
    for (const student of list) {
      const old = before[student.id];
      if (old && old !== student.status && ['suspect', 'away'].includes(student.status)) fresh.push({ id: `${student.id}-${Date.now()}`, sid: student.id, number: student.number, name: student.name, status: student.status, reason: student.reason, at: Date.now() });
    }
    previousStatus.current = Object.fromEntries(list.map(student => [student.id, student.status]));
    if (!fresh.length || room.isDemo) return;
    setAlerts(previous => [...fresh, ...previous].slice(0, 40));
    const first = fresh[0];
    notify(`⚠️ ${first.number} ${first.name} · ${STATUS[first.status].label}${fresh.length > 1 ? ` 외 ${fresh.length - 1}명` : ''}`, 'error');
    if (prefs.sound) beep();
    if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { new Notification('Grammar Song Maker · 이탈 알림', { body: fresh.map(item => `${item.number} ${item.name} · ${STATUS[item.status].label}`).join('\n'), tag: 'gsm-away' }); } catch { /* ignore */ }
    }
  }, [beep, notify, prefs.sound]);

  const raiseRef = useRef(raiseAlerts);
  raiseRef.current = raiseAlerts;
  const refreshRoom = useCallback(async () => {
    const requested = currentRoom.current;
    if (!requested || refreshing.current) return;
    refreshing.current = true;
    try {
      const result = await api('room', { roomId: requested });
      if (currentRoom.current !== requested) return;
      setBoard(result); setBoardError(null); setLastRefresh(Date.now());
      setRooms(previous => previous.map(room => room.id === requested ? { ...room, ...result.room, studentCount: (result.students || []).length } : room));
      raiseRef.current(result.room, result.students || []);
    } catch (error) { if (currentRoom.current === requested) setBoardError(error); if (error.code === 'AUTH') setUser(null); }
    finally { refreshing.current = false; }
  }, []);
  const ready = Boolean(teacher);
  useEffect(() => { previousStatus.current = {}; setAlerts([]); setBoard(null); if (roomId && ready) refreshRoom(); }, [roomId, ready, refreshRoom]);
  useEffect(() => {
    if (!roomId || !ready) return undefined;
    const timer = setInterval(refreshRoom, Math.max(5, prefs.poll) * 1000);
    return () => clearInterval(timer);
  }, [roomId, ready, prefs.poll, refreshRoom]);
  useEffect(() => {
    const waiting = alerts.filter(item => !item.seen).length;
    document.title = waiting ? `(${waiting}) ⚠️ 이탈 알림 · 교사 대시보드` : 'Grammar Song Maker';
    return () => { document.title = 'Grammar Song Maker'; };
  }, [alerts]);
  useEffect(() => {
    const ended = () => { setUser(null); setTeacher(null); setRooms([]); setRoomId(''); setBoard(null); setDetailId(''); setApiKey(''); };
    window.addEventListener('gsm-teacher-session-ended', ended);
    return () => window.removeEventListener('gsm-teacher-session-ended', ended);
  }, []);
  useEffect(() => {
    let active = true; setQrData('');
    if (joinUrl) QRCode.toDataURL(joinUrl, { width: 480, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#36215b', light: '#ffffff' } }).then(value => { if (active) setQrData(value); }).catch(error => notify(error.message, 'error'));
    return () => { active = false; };
  }, [joinUrl, notify]);
  const loadDetail = useCallback(async () => {
    if (!roomId || !detailId) { setDetail(null); return; }
    try { const result = await api('studentDetail', { roomId, studentId: detailId }); setDetail(result); }
    catch (error) { setDetail({ error }); }
  }, [roomId, detailId]);
  useEffect(() => { setDetail(null); loadDetail(); }, [loadDetail]);
  useEffect(() => {
    if (!qrOpen && !detailId) return undefined;
    const close = event => { if (event.key === 'Escape') { setQrOpen(false); setDetailId(''); } };
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('keydown', close); document.body.style.overflow = overflow; };
  }, [qrOpen, detailId]);

  async function act(label, callback) {
    setBusy(label);
    try { return await callback(); }
    catch (error) { notify(errorLabel(error), 'error'); return null; }
    finally { setBusy(''); }
  }
  async function login(event) {
    event.preventDefault(); setBusy('login'); setInitError(null);
    try { const result = await teacherLogin(password); setPassword(''); setUser(result.teacher); }
    catch (error) { setInitError(error); } finally { setBusy(''); }
  }
  async function logout() {
    try { await teacherLogout(); } catch { /* signed out locally anyway */ }
    setUser(null); setTeacher(null); setApiKey(''); setApiResult(null); setDetailId(''); setInitError(null);
  }
  async function checkHealth() {
    setBusy('health'); setHealth(null); setHealthError(null);
    try { setHealth(await api('health')); } catch (error) { setHealthError(error); } finally { setBusy(''); }
  }
  function chooseProvider(id) { setProvider(id); setApiResult(null); setApiError(null); setModel(teacher?.provider === id && teacher?.model ? teacher.model : providerInfo(id).defaultModel); }
  async function saveKey(event, { skipTest = false } = {}) {
    event?.preventDefault?.(); setBusy('key'); setApiError(null); setApiResult(null);
    const payload = { apiKey: apiKey.trim(), model: model.trim(), provider };
    try {
      const tested = skipTest ? null : await api('testApi', payload);
      await api('saveApiKey', { ...payload, tested: Boolean(tested) });
      setApiKey(''); setShowKey(false); if (tested) setApiResult(tested);
      await loadTeacher();
      notify(`${info.short} 연결을 저장했어요. 모든 반의 학생 화면에 바로 적용돼요.`, 'success');
    } catch (error) { setApiError(error); } finally { setBusy(''); }
  }
  async function testSaved() {
    setBusy('test'); setApiError(null); setApiResult(null);
    try { const result = await api('testApi'); setApiResult(result); await loadTeacher(); notify('저장된 AI 연결이 정상이에요.', 'success'); }
    catch (error) { setApiError(error); } finally { setBusy(''); }
  }
  async function removeKey() {
    if (!window.confirm('AI 연결을 해제할까요? 학생 화면의 AI 도우미가 바로 꺼지고, 문법 점검은 형태만 확인하게 돼요.')) return;
    await act('remove', async () => { await api('removeApiKey'); await loadTeacher(); setApiResult(null); notify('AI 연결을 해제했어요.', 'success'); });
  }
  async function createRoom(event) {
    event.preventDefault();
    await act('create', async () => { const result = await api('createRoom', { name: roomName.trim() }); await loadRooms(); setRoomId(result.room.id); setRoomName(''); setTab('class'); notify(`새 반을 만들었어요. 참여 코드 ${result.room.code}를 학생에게 알려 주세요.`, 'success'); });
  }
  async function createDemoClass() {
    await act('create-demo', async () => { const result = await api('createDemoRoom'); await loadRooms(); setRoomId(result.room.id); setTab('live'); notify('예시 반과 가상학생 4명을 준비했어요. 상태 표시를 둘러보세요.', 'success'); });
  }
  async function toggleRoom() {
    await act('toggle', async () => { await api('toggleRoom', { roomId, open: selectedRoom?.open === false }); await loadRooms(); await refreshRoom(); });
  }
  async function deleteRoom() {
    if (!window.confirm(`‘${selectedRoom?.name}’ 반과 학생 ${students.length}명의 기록을 모두 삭제할까요? 되돌릴 수 없어요. 먼저 CSV를 내려받아 두세요.`)) return;
    await act('delete', async () => { await api('deleteRoom', { roomId }); setRoomId(''); setBoard(null); await loadRooms(); notify('반을 삭제했어요.', 'success'); });
  }
  async function copy(value, label = '내용') { try { await copyText(value); notify(`${label}을(를) 복사했어요.`, 'success'); } catch { notify('복사하지 못했어요. 표시된 내용을 직접 선택해 주세요.', 'error'); } }
  function downloadQr() { const a = document.createElement('a'); a.href = qrData; a.download = `${safeFilename(selectedRoom.name)}_참여QR_${selectedRoom.code}.png`; a.click(); }
  async function exportCsv() {
    if (!selectedRoom) return;
    await act('export', async () => {
      const result = await api('exportStudents', { roomId });
      if (!result.students?.length) throw new Error('내려받을 학생 기록이 없어요.');
      downloadCsv(reportRows(result.room, result.students, grammarNames), `${safeFilename(result.room.name)}_학생결과.csv`);
      notify(`${result.students.length}명의 결과 CSV를 저장했어요.`, 'success');
    });
  }
  async function exportBoardPng() { await act('png', async () => { await downloadStagePng(boardRef.current, `${safeFilename(selectedRoom.name)}_참여현황.png`); notify('참여 현황 이미지를 저장했어요.', 'success'); }); }
  async function exportStudentPng() { if (!detail?.student) return; await act('png', async () => { await downloadStagePng(detailRef.current, `${safeFilename(detail.student.number)}_${safeFilename(detail.student.name)}_학생결과.png`); }); }
  async function studentAction(action, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    await act(action, async () => {
      const result = await api(action, { roomId, studentId: detailId });
      if (action === 'removeStudent') { setDetailId(''); notify('학생 기록을 삭제했어요.', 'success'); }
      else { notify(result.message || '반영했어요.', 'success'); await loadDetail(); }
      await refreshRoom();
    });
  }
  async function askNotification() {
    unlock();
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission(); setNotifyPermission(result);
    if (result === 'granted') notify('다른 탭을 보고 있어도 이탈 알림이 떠요.', 'success');
  }
  async function changePassword(event) {
    event.preventDefault(); setPwError(null);
    await act('password', async () => {
      try { const result = await api('changePassword', pw); setPw({ current: '', next: '', confirm: '' }); await loadTeacher(); notify(result.message, 'success'); }
      catch (error) { setPwError(error); }
    });
  }

  const diagnostics = <div className="stack compact"><button type="button" className="btn ghost small" onClick={checkHealth} disabled={Boolean(busy)}>{busy === 'health' ? '확인 중…' : '사이트·저장소 연결 진단'}</button>{health && <div className={`notice ${health.configured ? 'success' : 'error'}`} role="status">{health.message}</div>}<DiagnosticError error={healthError} /></div>;

  if (!authReady || (initializing && !teacher)) return <main className="login-shell"><div className="card loading-state" role="status"><span className="spinner" aria-hidden="true" />교사 화면을 준비하고 있어요…</div></main>;
  if (!user || !teacher) return <main className="login-shell">
    <section className="card login-card stack">
      <span className="eyebrow">TEACHER WORKSPACE</span><h1>교사 대시보드</h1>
      <p className="muted">교사 비밀번호를 입력하고 수업과 학생 참여 현황을 관리하세요.</p>
      <DiagnosticError error={initError} />
      {user ? <div className="row"><button className="btn primary" onClick={initialize} disabled={initializing}>다시 불러오기</button><button className="btn ghost" onClick={logout}>로그아웃</button></div>
        : <form className="stack" onSubmit={login}><label className="field">교사 비밀번호<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} maxLength={200} required placeholder="교사 비밀번호" autoFocus /></label><button className="btn primary lg" disabled={Boolean(busy) || !password}>{busy === 'login' ? '확인 중…' : '대시보드 열기'}</button></form>}
    </section>
    <div className="login-diagnostics">{diagnostics}</div>
  </main>;

  const aiLabel = teacher.hasApiKey ? `${providerInfo(teacher.provider).short} · ${teacher.model}` : teacher.envAi ? '서버 기본 키' : '연결 안 됨';
  const detailStudent = detail?.student;
  const detailCheck = detailStudent ? grammarCheckState(detailStudent) : null;

  return <div className="teacher-shell" onPointerDown={unlock}>
    <aside className="sidebar" aria-label="반 목록">
      <div className="sidebar-head"><span className="eyebrow">MY CLASSROOM</span><h2>수업 대시보드</h2></div>
      <div className="sidebar-rooms">
        <span className="field-label">반 목록</span>
        {rooms.length === 0 && <p className="small muted">아직 반이 없어요. 아래에서 새 반을 만들어 보세요.</p>}
        {rooms.map(room => <button key={room.id} type="button" className={`room-nav ${room.id === roomId ? 'active' : ''}`} onClick={() => { setRoomId(room.id); setSearch(''); setFilter('all'); setDetailId(''); }}><span className="room-name">{room.name}</span><span className="room-meta">{room.isDemo ? '예시' : `${room.studentCount || 0}명 · ${room.code}`}</span></button>)}
      </div>
      <form className="create-room-form" onSubmit={createRoom}><label className="field">새 반 만들기<input id="new-room-name" required maxLength={60} value={roomName} onChange={event => setRoomName(event.target.value)} placeholder="예: 3학년 4반" /></label><button className="btn primary full" disabled={Boolean(busy) || !roomName.trim() || !teacher.storageReady}>+ 반 만들기</button></form>
      <div className="sidebar-links">
        <button type="button" className="btn ghost small full" onClick={createDemoClass} disabled={Boolean(busy) || !teacher.storageReady}>🧪 예시 반 만들기</button>
        <a className="btn ghost small full" href={previewUrl(selectedRoom && !selectedRoom.isDemo ? roomId : '')} target="_blank" rel="noopener">👀 학생 화면 체험 ↗</a>
        <button type="button" className="btn ghost small full" onClick={logout}>로그아웃</button>
      </div>
    </aside>

    <main className="dashboard-main">
      <header className="dashboard-heading">
        <div><span className="eyebrow">GRAMMAR SONG MAKER</span><h1>{selectedRoom?.name || '수업을 준비해 보세요'}</h1>{selectedRoom && !selectedRoom.isDemo && <p className="muted small">참여 코드 <b className="mono">{selectedRoom.code}</b> · {selectedRoom.open === false ? '새 참여 잠김' : '새 참여 허용'} · {Number.isInteger(selectedRoom.maxStage) ? `${selectedRoom.maxStage + 1}단계까지 열림` : '모든 단계 열림'}</p>}</div>
        <div className="heading-actions"><span className={`badge ${teacher.hasApiKey || teacher.envAi ? 'success' : ''}`} title="AI 연결 상태">AI · {aiLabel}</span>{selectedRoom && !selectedRoom.isDemo && <a className="btn" href={previewUrl(roomId)} target="_blank" rel="noopener">👀 학생 화면 체험 ↗</a>}</div>
      </header>

      {!teacher.storageReady && <div className="notice error" role="alert"><strong>수업 저장소가 연결되지 않았어요.</strong> Vercel 프로젝트 → Storage → <b>Upstash for Redis</b>를 연결한 뒤 다시 배포해 주세요. 연결 전에는 반을 만들 수 없어요. (배포_설정_안내.md 2단계)</div>}
      {teacher.passwordDefault && <div className="notice warning" role="status"><strong>처음 설정된 비밀번호를 쓰고 있어요.</strong> 학생이 알 수 없도록 지금 바꿔 주세요. <button type="button" className="text-button" onClick={() => setTab('settings')}>비밀번호 바꾸기 →</button></div>}
      <DiagnosticError error={initError} />

      <div className="tabs" role="tablist" aria-label="대시보드 메뉴">
        <button type="button" role="tab" aria-selected={tab === 'live'} className={`tab ${tab === 'live' ? 'active' : ''}`} onClick={() => setTab('live')}>실시간 현황 {counts.suspect + counts.away > 0 && <span className="tab-count alert">{counts.suspect + counts.away}</span>}</button>
        <button type="button" role="tab" aria-selected={tab === 'class'} className={`tab ${tab === 'class' ? 'active' : ''}`} onClick={() => setTab('class')}>참여 코드·QR</button>
        <button type="button" role="tab" aria-selected={tab === 'manage'} className={`tab ${tab === 'manage' ? 'active' : ''}`} onClick={() => setTab('manage')}>반·학생 관리</button>
        <button type="button" role="tab" aria-selected={tab === 'ai'} className={`tab ${tab === 'ai' ? 'active' : ''}`} onClick={() => setTab('ai')}>AI 연결 <span className={`dot ${teacher.hasApiKey || teacher.envAi ? 'on' : ''}`} /></button>
        <button type="button" role="tab" aria-selected={tab === 'settings'} className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>설정</button>
      </div>

      {tab === 'live' && (selectedRoom ? <section className="stack" aria-label="실시간 참여 현황">
        <div className="live-toolbar card">
          <div className="live-status"><span className="live-dot" aria-hidden="true" />{prefs.poll}초마다 자동 새로고침 · 마지막 {clock(lastRefresh)}</div>
          <div className="row wrap">
            <label className="inline-field">새로고침<select value={prefs.poll} onChange={event => savePrefs({ ...prefs, poll: Number(event.target.value) })}>{[5, 10, 20, 30].map(value => <option key={value} value={value}>{value}초</option>)}</select></label>
            <button type="button" className={`btn small ${prefs.sound ? 'primary' : 'ghost'}`} onClick={() => { unlock(); savePrefs({ ...prefs, sound: !prefs.sound }); }} aria-pressed={prefs.sound}>{prefs.sound ? '🔔 소리 켜짐' : '🔕 소리 꺼짐'}</button>
            {notifyPermission === 'default' && <button type="button" className="btn small ghost" onClick={askNotification}>브라우저 알림 허용</button>}
            {notifyPermission === 'granted' && <span className="badge success">브라우저 알림 켜짐</span>}
            <button type="button" className="btn small ghost" onClick={refreshRoom}>지금 새로고침</button>
          </div>
        </div>
        <div className="status-cards" ref={boardRef}>
          <button type="button" className={`status-card all ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}><span>전체</span><strong>{students.length}<small>명</small></strong></button>
          {STATUS_ORDER.map(key => <button type="button" key={key} className={`status-card ${STATUS[key].tone} ${filter === key ? 'on' : ''}`} onClick={() => setFilter(filter === key ? 'all' : key)}><span>{STATUS[key].label}</span><strong>{counts[key]}<small>명</small></strong></button>)}
        </div>
        <div className="live-grid">
          <section className="card stack live-table-card">
            <div className="section-heading"><h2>학생별 현황</h2><div className="row wrap" data-no-export><button type="button" className="btn ghost small" onClick={exportBoardPng} disabled={!students.length}>PNG</button><button type="button" className="btn primary small" onClick={exportCsv} disabled={!students.length || Boolean(busy)}>{busy === 'export' ? 'CSV 준비 중…' : '반 전체 CSV ↓'}</button></div></div>
            <DiagnosticError error={boardError} />
            {students.length > 0 && <label className="field search-field" data-no-export><span className="sr-only">학생 찾기</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="🔍 학번 또는 이름으로 찾기" /></label>}
            {!students.length ? <div className="empty-state"><h3>아직 들어온 학생이 없어요.</h3><p className="muted">‘참여 코드·QR’ 탭의 코드나 QR을 학생에게 보여 주세요.</p><button type="button" className="btn" onClick={() => setTab('class')}>참여 코드 보기</button></div>
              : <div className="table-wrap"><table className="data-table live-table"><thead><tr><th scope="col">학생</th><th scope="col">상태</th><th scope="col">단계</th><th scope="col">퀴즈</th><th scope="col">문법 점검</th><th scope="col">도움</th><th scope="col">이탈</th><th scope="col"><span className="sr-only">상세</span></th></tr></thead><tbody>{visible.map(student => {
                const selected = student.selectedGrammar || [];
                const passed = selected.filter(id => student.quizResults?.[id]?.passed).length;
                const since = student.statusSince ? span(serverTime - student.statusSince) : '';
                return <tr key={student.id} className={`row-${student.status}`}>
                  <td><strong>{student.name}</strong><span className="table-secondary">{student.number}</span></td>
                  <td><span className={`status-pill ${STATUS[student.status].tone}`}>{STATUS[student.status].label}</span>{student.reason && student.status !== 'active' && <span className="table-secondary">{REASON[student.reason] || ''}{since && ['suspect', 'away'].includes(student.status) ? ` · ${since}째` : ''}</span>}</td>
                  <td><span className={`badge ${student.stage === STAGE.SUBMIT ? 'success' : ''}`}>{student.stage + 1}. {STAGES[student.stage]}</span></td>
                  <td>{selected.length ? `${passed} / ${selected.length}` : '—'}</td>
                  <td>{student.grammarPassed ? <span className="badge success">통과</span> : student.coachRounds ? <span className="badge warning">{student.coachRounds}회 점검</span> : '—'}</td>
                  <td title="영어 작사 도움 단계">{{ high: '🌱 많이', mid: '🌿 보통', low: '🌳 조금' }[student.helpMode] || '—'}</td>
                  <td>{student.awayCount ? `${student.awayCount}회${student.awayMs ? ` · ${span(student.awayMs)}` : ''}` : '—'}</td>
                  <td><button type="button" className="btn ghost small" onClick={() => setDetailId(student.id)}>상세</button></td>
                </tr>; })}</tbody></table>{!visible.length && <p className="empty-state">조건에 맞는 학생이 없어요.</p>}</div>}
            <p className="small muted">상태 기준 · 30초 미만의 짧은 이동은 표시하지 않아요. 이탈 의심: 다른 창·앱 30초 이상·입력 없음 1분 30초 이상·연결 끊김 70초 이상 / 이탈 중: 다른 창·앱 1분 30초 이상·입력 없음 4분 30초 이상·연결 끊김 2분 30초 이상</p>
          </section>
          <aside className="card stack alert-panel" aria-label="이탈 알림">
            <div className="section-heading"><h2>🔔 알림</h2>{alerts.length > 0 && <button type="button" className="btn ghost small" onClick={() => setAlerts(previous => previous.map(item => ({ ...item, seen: true })))}>모두 확인</button>}</div>
            {alerts.length === 0 ? <p className="muted small">학생이 이탈 의심·이탈 중으로 바뀌면 여기와 화면 아래에 알림이 떠요.</p>
              : <ul className="alert-list">{alerts.map(item => <li key={item.id} className={`${item.status} ${item.seen ? 'seen' : ''}`}><button type="button" onClick={() => { setDetailId(item.sid); setAlerts(previous => previous.map(entry => entry.id === item.id ? { ...entry, seen: true } : entry)); }}><span className={`status-pill ${STATUS[item.status].tone}`}>{STATUS[item.status].label}</span><strong>{item.number} {item.name}</strong><small>{REASON[item.reason] || ''} · {clock(item.at)}</small></button></li>)}</ul>}
            <details className="event-log"><summary>입장·이동 기록 ({events.length})</summary><ul>{events.map((event, index) => <li key={index}><small>{clock(event.at)}</small> {event.number} {event.name} · {EVENT_LABEL[event.type] || event.type}{event.ms ? ` (${span(event.ms)} 만에)` : ''}</li>)}</ul></details>
          </aside>
        </div>
      </section> : <section className="card empty-state"><h2>먼저 반을 만들어 주세요.</h2><p className="muted">왼쪽에서 반 이름을 입력하면 참여 코드와 QR이 만들어져요.</p><div className="row wrap center"><button type="button" className="btn primary" onClick={() => document.getElementById('new-room-name')?.focus()}>반 이름 입력하기</button><button type="button" className="btn ghost" onClick={createDemoClass} disabled={Boolean(busy) || !teacher.storageReady}>예시 반 만들어 보기</button></div></section>)}

      {tab === 'class' && (selectedRoom ? (selectedRoom.isDemo ? <section className="card stack"><h2>예시 반 · 가상학생 4명</h2><p className="muted">상태 표시(활동 중 · 이탈 의심 · 활동 완료 · 이탈 중)를 미리 보는 반이에요. 학생이 실제로 들어올 수는 없어요.</p><div className="row wrap"><button type="button" className="btn primary" onClick={() => setTab('live')}>실시간 현황 보기</button><button type="button" className="btn danger" onClick={deleteRoom}>예시 반 삭제</button></div></section>
        : <section className="card invite-card" aria-label="학생 참여 안내">
          <div className="invite-main stack">
            <div><h2>학생에게 참여 코드 알려 주기</h2><p className="muted">학생은 QR을 찍거나 사이트에서 <b>참여 코드 · 학번(반번호) · 이름</b>을 입력해 들어와요. 같은 기기에서는 ‘나가기’ 전까지 자동으로 이어지고, 다른 기기·브라우저에서도 같은 참여 코드·학번·이름으로 들어오면 그대로 이어서 해요.</p></div>
            <div className="code-display"><span>참여 코드</span><strong className="mono">{selectedRoom.code}</strong><button type="button" className="btn small" onClick={() => copy(selectedRoom.code, '참여 코드')}>복사</button></div>
            <label className="field">참여 링크 (QR과 같아요)<div className="input-action"><input readOnly value={joinUrl} onFocus={event => event.target.select()} aria-label="학생 참여 링크" /><button type="button" className="btn primary" onClick={() => copy(joinUrl, '참여 링크')}>복사</button></div></label>
            <div className="row wrap"><button type="button" className="btn" onClick={() => setQrOpen(true)} disabled={!qrData}>QR 크게 보기 (화면 공유용)</button><button type="button" className="btn ghost" onClick={downloadQr} disabled={!qrData}>QR 저장</button><a className="btn ghost" href={previewUrl(roomId)} target="_blank" rel="noopener">👀 학생 화면 체험 ↗</a></div>
            <div className="room-settings"><label className="switch-row"><input type="checkbox" checked={selectedRoom.open !== false} onChange={toggleRoom} disabled={Boolean(busy)} /><span><b>새 학생 참여 허용</b><small>끄면 처음 오는 학생은 들어올 수 없고, 이미 참여한 학생은 계속 이어서 할 수 있어요.</small></span></label><button type="button" className="text-button" onClick={() => setTab('manage')}>반 이름·삭제·열 단계·학생 관리 →</button></div>
          </div>
          <button type="button" className="qr-button" disabled={!qrData} onClick={() => setQrOpen(true)} aria-label="참여 QR 코드 크게 보기">{qrData ? <img className="qr-code" src={qrData} width="200" height="200" alt={`${selectedRoom.name} 참여 QR 코드`} /> : <span className="small muted">QR 준비 중…</span>}<span className="small muted">눌러서 확대</span></button>
        </section>) : <section className="card empty-state"><h2>먼저 반을 만들어 주세요.</h2></section>)}
      {tab === 'class' && selectedRoom && !selectedRoom.isDemo && <section className="card flow-card"><h3>학생 활동 흐름 (8단계)</h3><ol className="flow-list">{STAGES.map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}</ol><p className="small muted">문법 2개 이상 선택 → 문법마다 개념 카드 → 객관식 10문항 80점 → 영어 2절에 고른 문법을 넣고 문법 점검 통과 → 스타일·제목 → Suno로 노래 완성. 학생은 단계마다 📸 참여 이미지를 저장해 패들렛에 올릴 수 있어요.</p></section>}

      {tab === 'manage' && (selectedRoom ? (selectedRoom.isDemo ? <section className="card stack"><h2>예시 반</h2><p className="muted">예시 반은 관리할 학생이 없어요. 실제 반을 골라 주세요.</p><div><button type="button" className="btn small danger" onClick={deleteRoom}>예시 반 삭제</button></div></section>
        : <ManagePanel room={selectedRoom} students={students} busy={busy} act={act} api={api} notify={notify} onChanged={async () => { await loadRooms(); await refreshRoom(); }} onDeleted={async () => { setRoomId(''); setBoard(null); await loadRooms(); }} onDetail={setDetailId} />) : <section className="card empty-state"><h2>먼저 반을 만들어 주세요.</h2></section>)}

      {tab === 'ai' && <section className="card stack ai-card">
        <div className="section-heading"><div><h2>AI 연결 설정</h2><p className="muted small">주제 대화·문법 추천·문법 점검·가사 다듬기에 쓸 AI를 고르세요. 키는 서버에 암호화해 보관하고 학생에게는 보이지 않아요. 저장하면 모든 반에 바로 적용돼요.</p></div>{teacher.hasApiKey && <span className="badge success">연결됨 · {aiLabel}</span>}</div>
        <div className="provider-grid" role="radiogroup" aria-label="AI 제공사">{PROVIDER_INFO.map(item => <label key={item.id} className={`provider-card ${provider === item.id ? 'selected' : ''}`}><input type="radio" name="provider" value={item.id} checked={provider === item.id} onChange={() => chooseProvider(item.id)} /><strong>{item.label}</strong><small>기본 모델 {item.defaultModel}</small>{item.speedNote && <small className="muted">{item.speedNote}</small>}{teacher.hasApiKey && teacher.provider === item.id && <span className="badge success">사용 중</span>}</label>)}</div>
        <form className="stack" onSubmit={event => saveKey(event)}>
          <div className="form-grid">
            <label className="field">{info.label} API 키<div className="input-action"><input type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} required value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={info.keyPlaceholder} /><button type="button" className="btn ghost" onClick={() => setShowKey(value => !value)} aria-pressed={showKey}>{showKey ? '숨기기' : '보기'}</button></div><small className="muted">키 발급: <a href={info.keyUrl} target="_blank" rel="noreferrer">{info.keyHelp} ↗</a></small></label>
            <label className="field">모델<input list={`models-${provider}`} required spellCheck={false} maxLength={100} value={model} onChange={event => setModel(event.target.value)} /><datalist id={`models-${provider}`}>{info.models.map(item => <option key={item} value={item} />)}</datalist><small className="muted">목록에서 고르거나 계정에서 쓸 수 있는 모델 이름을 직접 입력하세요.</small></label>
          </div>
          <div className="row wrap"><button className="btn primary" disabled={Boolean(busy) || !apiKey.trim() || !model.trim()}>{busy === 'key' ? '연결 확인 중…' : '연결 확인 후 저장'}</button><button type="button" className="btn ghost" disabled={Boolean(busy) || !apiKey.trim() || !model.trim()} onClick={event => saveKey(event, { skipTest: true })}>확인 없이 저장</button>{teacher.hasApiKey && <button type="button" className="btn ghost" onClick={testSaved} disabled={Boolean(busy)}>{busy === 'test' ? '확인 중…' : '저장된 연결 확인 · 응답 속도'}</button>}{teacher.hasApiKey && <button type="button" className="btn danger" onClick={removeKey} disabled={Boolean(busy)}>연결 해제</button>}</div>
        </form>
        {apiResult && <div className="notice success" role="status">AI가 응답했어요 · {providerInfo(apiResult.provider || provider).short} {apiResult.model}{apiResult.latencyMs ? ` · ${(apiResult.latencyMs / 1000).toFixed(1)}초` : ''}</div>}
        <DiagnosticError error={apiError} />
        <details className="help-details" open><summary>답이 느릴 때 확인해요</summary><ul><li>응답 시간은 <b>API 키보다 모델</b>의 영향이 커요. 생각(추론)을 오래 하는 Pro·고급 모델은 느려요.</li><li>주제 대화는 추론 없이 바로 답하도록 설정했어요. 빠른 모델: Gemini <code>gemini-3.5-flash-lite</code>, OpenAI <code>gpt-5.4-mini</code>, Claude <code>claude-haiku-5-5</code>.</li><li>무료 등급 키는 1분당 요청 수가 적어 한 반이 동시에 쓰면 대기·한도 오류가 날 수 있어요. 결제 등급을 쓰면 더 안정적이에요.</li><li>‘저장된 연결 확인’으로 응답 시간을 잴 수 있어요. 학생 이름·학번은 AI로 보내지 않아요.</li></ul></details>
      </section>}

      {tab === 'settings' && <section className="stack">
        <section className="card stack">
          <div><h2>교사 비밀번호 바꾸기</h2><p className="muted small">새 비밀번호는 8자 이상이에요. 바꾸면 다른 기기의 교사 화면은 다시 로그인해야 해요.</p></div>
          <form className="stack narrow-form" onSubmit={changePassword}>
            <label className="field">지금 비밀번호<input type="password" autoComplete="current-password" value={pw.current} onChange={event => setPw({ ...pw, current: event.target.value })} required /></label>
            <div className="form-grid"><label className="field">새 비밀번호<input type="password" autoComplete="new-password" minLength={8} maxLength={64} value={pw.next} onChange={event => setPw({ ...pw, next: event.target.value })} required /></label><label className="field">새 비밀번호 확인<input type="password" autoComplete="new-password" minLength={8} maxLength={64} value={pw.confirm} onChange={event => setPw({ ...pw, confirm: event.target.value })} required /></label></div>
            {pw.confirm && pw.next !== pw.confirm && <small className="error-text">새 비밀번호 두 칸이 서로 달라요.</small>}
            <DiagnosticError error={pwError} />
            <button className="btn primary" disabled={Boolean(busy) || pw.next.length < 8 || pw.next !== pw.confirm || !pw.current || !teacher.storageReady}>{busy === 'password' ? '바꾸는 중…' : '비밀번호 바꾸기'}</button>
          </form>
        </section>
        <section className="card stack"><h2>저장소 · 서버 상태</h2><p className="muted small">현재 저장소: <b>{teacher.storage === 'redis' ? 'Upstash Redis (연결됨)' : '임시 메모리 (로컬 개발용)'}</b></p>{diagnostics}</section>
      </section>}
    </main>

    {qrOpen && selectedRoom && <div className="dialog-overlay" onClick={() => setQrOpen(false)}><section className="dialog qr-dialog stack" role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={event => event.stopPropagation()}><div className="section-heading"><h2 id="qr-title">{selectedRoom.name}</h2><button type="button" className="btn ghost small" onClick={() => setQrOpen(false)}>닫기</button></div><img className="qr-large" src={qrData} alt="참여 QR 코드" /><p className="code-big mono">{selectedRoom.code}</p><p className="muted center">휴대전화 카메라로 QR을 찍거나, 사이트에서 참여 코드를 입력해요.</p><button type="button" className="btn primary" onClick={downloadQr}>QR 이미지 저장</button></section></div>}
    {detailId && <div className="dialog-overlay" onClick={() => setDetailId('')}><section ref={detailRef} className="dialog student-detail stack" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={event => event.stopPropagation()}>
      <div className="section-heading"><div><span className="eyebrow">STUDENT WORK</span><h2 id="detail-title">{detailStudent ? `${detailStudent.number} ${detailStudent.name}` : '학생 기록'}</h2></div><div className="row" data-no-export><button type="button" className="btn ghost small" onClick={exportStudentPng} disabled={!detailStudent}>PNG</button><button type="button" className="btn ghost small" onClick={() => setDetailId('')}>닫기</button></div></div>
      {detail?.error && <DiagnosticError error={detail.error} />}
      {!detail && <p className="notice" role="status">기록을 읽고 있어요.</p>}
      {detailStudent && <>
        <div className="row wrap"><span className={`status-pill ${STATUS[detail.status].tone}`}>{STATUS[detail.status].label}</span><span className="badge">{detailStudent.stage + 1}. {STAGES[detailStudent.stage]}</span><span className="badge">이탈 {detail.presence?.away || 0}회 · {span(detail.presence?.awayMs || 0)}</span>{detailStudent.helpMode && <span className="badge">도움 {{ high: '🌱 많이', mid: '🌿 보통', low: '🌳 조금' }[detailStudent.helpMode]}</span>}{Number.isInteger(detailStudent.stageUnlock) && <span className="badge">개별 {detailStudent.stageUnlock + 1}단계까지 열림</span>}</div>
        <div className="detail-actions" data-no-export>{!detailCheck.passed && detailStudent.stage >= STAGE.ENGLISH && <button type="button" className="btn small" onClick={() => studentAction('approveGrammar', '학생의 영어 가사를 직접 확인했나요? 문법 점검을 통과 처리합니다.')} disabled={Boolean(busy)}>문법 점검 통과 처리</button>}<button type="button" className="btn small danger" onClick={() => studentAction('removeStudent', `${detailStudent.name} 학생의 기록을 삭제할까요? 되돌릴 수 없어요.`)} disabled={Boolean(busy)}>기록 삭제</button></div>
        <div><h3>주제와 분위기</h3><p className="preserve-lines">{detailStudent.theme || '작성한 내용이 없어요.'}</p></div>
        <div><h3>문법 학습</h3>{(detailStudent.selectedGrammar || []).length ? <table className="data-table compact"><thead><tr><th>문법</th><th>개념 카드</th><th>이해 퀴즈</th></tr></thead><tbody>{detailStudent.selectedGrammar.map(id => { const quiz = detailStudent.quizResults?.[id]; return <tr key={id}><td>{grammarNames[id] || id}</td><td>{(detailStudent.conceptSeen || []).includes(id) ? '완료' : '—'}</td><td>{quiz ? `${quiz.score}점 · ${quiz.passed ? '통과' : '재도전'} · ${quiz.attempts}회` : '응시 전'}</td></tr>; })}</tbody></table> : <p className="muted">선택한 문법이 없어요.</p>}</div>
        <div><h3>문법 점검 <small className="muted">{{ none: '점검 전', passed: '통과', retry: '고치는 중', edited: '수정 후 재점검 필요', changed: '문법 변경 후 재점검 필요' }[detailCheck.status]}{detailStudent.grammarCheck?.method === 'teacher' ? ' (교사 확인)' : ''}</small></h3>{(detailStudent.coach || []).length ? <ol className="coach-mini">{detailStudent.coach.map(round => <li key={round.at}><small>{clock(round.at)}{round.question ? ` · 질문: ${round.question}` : ''}</small><div>{round.targets.map(target => <span key={target.id} className={`badge ${target.pass ? 'success' : 'warning'}`}>{grammarNames[target.id] || target.id} {target.pass ? '✓' : `· 도움 ${target.level}단계(${HELP_LEVELS[(target.level || 1) - 1].label})`}</span>)}</div></li>)}</ol> : <p className="muted small">아직 점검 기록이 없어요.</p>}</div>
        {[['한국어 1절', detailStudent.koreanLyrics], ['영어 2절', detailStudent.englishLyrics], ['노래 제목', detailStudent.songTitle], ['음악 스타일', detailStudent.musicStyle], ['최종 가사', detailStudent.finalLyrics]].map(([title, value]) => <div key={title}><h3>{title}</h3><div className="lyrics-preview preserve-lines">{value || <span className="muted">작성한 내용이 없어요.</span>}</div></div>)}
        {detailStudent.sunoUrl && /^https:\/\/(www\.)?suno\.com\//i.test(detailStudent.sunoUrl) && <a className="btn ghost" href={detailStudent.sunoUrl} target="_blank" rel="noopener noreferrer">🎧 Suno 작품 듣기 ↗</a>}
        {detail.events?.length > 0 && <details><summary>입장·이동 기록 ({detail.events.length})</summary><ul className="event-mini">{detail.events.map((event, index) => <li key={index}>{formatTime(event.at)} · {EVENT_LABEL[event.type] || event.type}{event.ms ? ` (${span(event.ms)} 만에)` : ''}</li>)}</ul></details>}
        {!!detailStudent.chat?.length && <details><summary>주제 찾기 대화 보기</summary><div className="stack chat-history">{detailStudent.chat.map((entry, index) => <p key={index} className={`chat-bubble ${entry.role === 'user' ? 'user' : 'assistant'}`}><strong>{entry.role === 'user' ? '학생' : 'AI'}</strong><br />{entry.content}</p>)}</div></details>}
      </>}
    </section></div>}
  </div>;
}
