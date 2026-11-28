import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { copyText, downloadStagePng, downloadCsv, downloadJson } from './exports.js';
import { isDemoMode } from './demo.js';
import { submissionCsvRows, parseSubmissionCsv } from '../shared/submission-csv.js';

const STEPS = ['주제 찾기', '한국어 작사', '문법 고르기', '문법 연습', '영어 작사', '노래 다듬기', '작품 제출'];
const tidy = value => String(value || '').trim();
const lyricLines = value => tidy(value).split(/\n/).map(line => line.trim()).filter(line => line && !/^\[[^\]]+\]$/.test(line));
const timeLabel = value => value ? new Date(value).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
const songText = student => `[Verse 1]\n${tidy(student.koreanLyrics)}\n\n[Verse 2]\n${tidy(student.englishLyrics)}`;
const initialCode = () => new URLSearchParams(window.location.search).get('class') ? '' : new URLSearchParams(window.location.search).get('code') || '';
const failure = error => ({ message: error?.message || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: error?.code, requestId: error?.requestId });
const conflictMessage = '다른 탭에서 저장된 내용이 있습니다. 새로 불러오기 전에 현재 내용을 복사하세요.';
const draftText = student => `Grammar Song Maker · 현재 기기의 작업\n${student?.number || ''} ${student?.name || ''}\n\n[주제]\n${student?.theme || ''}\n\n[1절 · 한국어]\n${student?.koreanLyrics || ''}\n\n[2절 · 영어]\n${student?.englishLyrics || ''}\n\n[제목]\n${student?.songTitle || ''}\n\n[음악 스타일]\n${student?.musicStyle || ''}\n\n[최종 가사]\n${student?.finalLyrics || ''}\n\n[노래 링크]\n${student?.sunoUrl || ''}\n\n[주제 대화]\n${(student?.chat || []).map(message => `${message.role === 'user' ? '나' : '도우미'}: ${message.content}`).join('\n\n')}`;

function ErrorMessage({ error }) {
  if (!error) return null;
  return <div className="notice error" role="alert"><strong>{error.message}</strong>{error.code && <small className="error-detail">진단 코드: {error.code}{error.requestId ? ` · 문의 번호: ${error.requestId}` : ''}</small>}</div>;
}

function LengthMeter({ text, language }) {
  const lines = lyricLines(text);
  const count = tidy(text).length;
  const valid = lines.length >= 4 && lines.length <= 16 && (language === 'ko' ? count >= 40 && count <= 1000 : count >= 20);
  const message = !lines.length ? '한 줄에 하나의 장면이나 생각을 적어 보세요.' : lines.length < 4 ? '생각을 조금 더 펼쳐서 4줄 이상 써 주세요.' : lines.length > 16 ? '비슷한 생각을 묶어서 16줄 이내로 다듬어 주세요.' : language === 'ko' && count < 40 ? '장면이나 감정을 조금 더 구체적으로 적어 주세요. (40자 이상)' : language === 'ko' && count > 1000 ? '핵심 장면을 골라 1,000자 이내로 줄여 주세요.' : language === 'en' && count < 20 ? '전하고 싶은 생각이 드러나도록 조금 더 구체적으로 써 주세요.' : lines.length > 8 ? '분량은 통과했어요. 노래로 부르기 좋게 4~8줄로 다듬어도 좋아요.' : '노래 한 절에 어울리는 분량이에요.';
  return <div className={`length-meter ${valid ? 'valid' : ''}`}><div className="row spread"><span>{lines.length}줄 <span className="muted">/ 권장 4~8줄</span></span><span>{count.toLocaleString()}자</span></div><progress max="16" value={Math.min(lines.length, 16)} /><small>{message}</small></div>;
}

export default function Student({ notify = () => {} }) {
  const demo = isDemoMode();
  const [student, setStudent] = useState(null);
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joinMode, setJoinMode] = useState('join');
  const [code, setCode] = useState(initialCode);
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [showFiles, setShowFiles] = useState(false);
  const [storagePersistent, setStoragePersistent] = useState(true);
  const [view, setView] = useState(0);
  const [curriculum, setCurriculum] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');
  const [saveStatus, setSaveStatus] = useState('saved');
  const [savedAt, setSavedAt] = useState(null);
  const [editVersion, setEditVersion] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [recommendations, setRecommendations] = useState([]);
  const [reviewId, setReviewId] = useState('');
  const [worksheetAnswers, setWorksheetAnswers] = useState({});
  const [worksheetInputs, setWorksheetInputs] = useState({});
  const [worksheetSearch, setWorksheetSearch] = useState('');
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizFeedback, setQuizFeedback] = useState({});
  const [aiResult, setAiResult] = useState({});
  const [rhymeWord, setRhymeWord] = useState('');
  const [sunoDraft, setSunoDraft] = useState(null);
  const [conflicted, setConflicted] = useState(false);
  const conflictRef = useRef(false);
  const studentRef = useRef(null);
  const pendingRef = useRef({});
  const queueRef = useRef(Promise.resolve());
  const aliveRef = useRef(true);
  const stageRef = useRef(null);
  const restoreInputRef = useRef(null);
  const chatEndRef = useRef(null);

  const installStudent = useCallback((next, nextRoom, options = {}) => {
    if (!next || !aliveRef.current) return;
    const merged = { ...next, ...pendingRef.current };
    studentRef.current = merged;
    setStudent(merged);
    if (Array.isArray(next.recommendations)) setRecommendations(next.recommendations);
    if (nextRoom) setRoom(nextRoom);
    if (typeof options.storagePersistent === 'boolean') setStoragePersistent(options.storagePersistent);
    if (options.navigate) setView(next.stage || 0);
    else setView(current => Math.min(current, next.stage || 0));
  }, []);

  const save = useCallback((extra = {}) => {
    const snapshot = { ...pendingRef.current, ...extra };
    const operation = async () => {
      if (!studentRef.current) return null;
      if (conflictRef.current) throw Object.assign(new Error(conflictMessage), { code: 'PROGRESS_CONFLICT' });
      if (Object.keys(snapshot).length) setSaveStatus('saving');
      try {
        const result = await api('saveProgress', { patch: snapshot, ...(Object.keys(snapshot).length ? { expectedRevision: studentRef.current.revision || 0 } : {}) });
        for (const key of Object.keys(snapshot)) {
          if (pendingRef.current[key] === snapshot[key]) delete pendingRef.current[key];
        }
        installStudent(result.student, result.room, {storagePersistent:result.storagePersistent});
        setSaveStatus(Object.keys(pendingRef.current).length ? 'unsaved' : 'saved');
        setSavedAt(Date.now());
        return result;
      } catch (caught) {
        setSaveStatus('error');
        if (caught.code === 'PROGRESS_CONFLICT') {
          conflictRef.current = true;
          setConflicted(true);
          throw Object.assign(new Error(conflictMessage), { code: caught.code, requestId: caught.requestId });
        }
        throw caught;
      }
    };
    const result = queueRef.current.catch(() => {}).then(operation);
    queueRef.current = result.catch(() => {});
    return result;
  }, [installStudent]);

  const edit = useCallback(patch => {
    pendingRef.current = { ...pendingRef.current, ...patch };
    studentRef.current = { ...studentRef.current, ...patch };
    setStudent(studentRef.current);
    setSaveStatus('unsaved');
    setEditVersion(version => version + 1);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    api('studentMe').then(data => {
      if (!aliveRef.current) return;
      installStudent(data.student, data.room, {navigate:true,storagePersistent:data.storagePersistent});
      setSavedAt(Date.now());
    }).catch(caught => {
      if (aliveRef.current && !['NOT_JOINED','NOT_FOUND'].includes(caught.code)) setError(failure(caught));
    }).finally(() => {if (aliveRef.current) setLoading(false);});
    return () => {aliveRef.current=false;};
  }, [installStudent]);

  useEffect(() => {
    if (!student?.id) return;
    let active = true;
    api('curriculum').then(data => { if (active) setCurriculum(data.curriculum || data.grammar || []); }).catch(caught => { if (active) setError(failure(caught)); });
    return () => { active = false; };
  }, [student?.id]);

  useEffect(() => {
    if (!student?.id || room?.open === false || conflicted || !Object.keys(pendingRef.current).length) return;
    const timer = setTimeout(() => { save().catch(caught => setError(failure(caught))); }, 1200);
    return () => clearTimeout(timer);
  }, [editVersion, student?.id, room?.open, conflicted, save]);

  useEffect(() => {
    const warnBeforeLeave = event => {
      if (Object.keys(pendingRef.current).length) {event.preventDefault();event.returnValue='';}
    };
    window.addEventListener('beforeunload',warnBeforeLeave);
    return () => window.removeEventListener('beforeunload',warnBeforeLeave);
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [student?.chat?.length]);

  async function run(label, callback) {
    setBusy(label); setError(null);
    try { return await callback(); }
    catch (caught) { setError(failure(caught)); return null; }
    finally { setBusy(''); }
  }

  async function enter(event) {
    event.preventDefault();
    await run('enter', async () => {
      const data = await api('join', {code:tidy(code),number:tidy(number),name:tidy(name)});
      if(data.room?.invitation){const url=new URL(window.location.href);url.searchParams.set('class',data.room.invitation);url.searchParams.delete('code');window.history.replaceState(null,'',url);}
      pendingRef.current={};conflictRef.current=false;setConflicted(false);
      installStudent(data.student,data.room,{navigate:true,storagePersistent:data.storagePersistent});
      setSavedAt(Date.now());setSaveStatus('saved');
      notify('이 기기에 나의 작업실을 만들었어요. 제출할 때 결과 CSV를 저장해 주세요.','success');
    });
  }

  async function exportStudyFile() {
    if (demo) {notify('가상 체험에서는 CSV·PNG로 예시 결과를 저장할 수 있어요.','info');return;}
    await run('export-file',async()=>{
      if (Object.keys(pendingRef.current).length) await save();
      const data=await api('exportSubmission');
      downloadJson(data.submission,`${studentRef.current.number}_${studentRef.current.name}_학습파일.json`);
      notify('학습 파일을 저장했어요. 선생님이 안내한 방법으로 제출하세요.','success');
    });
  }

  async function exportCsv() {
    await run('csv',async()=>{
      if (Object.keys(pendingRef.current).length) await save();
      const value=studentRef.current;
      const data=await api('exportSubmission');
      downloadCsv(submissionCsvRows(data.submission),`${value.number}_${value.name}_작사결과.csv`);
      notify('나의 결과를 CSV로 저장했어요.','success');
    });
  }

  async function restoreFile(event) {
    const file=event.target.files?.[0];event.target.value='';
    if (!file) return;
    if (demo) {notify('학습 파일 불러오기는 실제 학생 화면에서 사용할 수 있어요.','info');return;}
    if (file.size>2*1024*1024 || !/\.(json|csv)$/i.test(file.name)) {setError(failure({message:'2MB 이하의 학습 파일(.json) 또는 결과 CSV를 선택해 주세요.',code:'SUBMISSION_FILE'}));return;}
    if (studentRef.current && !window.confirm('현재 작업 대신 선택한 학습 파일을 불러올까요? 현재 글을 남기려면 먼저 학습 파일을 저장하세요.')) return;
    await run('restore-file',async()=>{
      let submission;
      const content=await file.text();
      if (/\.csv$/i.test(file.name)) {
        const submissions=parseSubmissionCsv(content);
        if (submissions.length!==1) throw Object.assign(new Error('내 기록 한 명만 들어 있는 결과 CSV를 선택해 주세요.'),{code:'SUBMISSION_FILE'});
        [submission]=submissions;
      } else {
        try {submission=JSON.parse(content.replace(/^\uFEFF/,''));}
        catch {throw Object.assign(new Error('올바른 JSON 학습 파일을 읽을 수 없습니다.'),{code:'SUBMISSION_FILE'});}
      }
      await queueRef.current;
      const data=await api('restoreSubmission',{submission});
      if (data.room?.invitation) {
        const url=new URL(window.location.href);
        url.searchParams.set('class',data.room.invitation);
        url.searchParams.delete('code');
        window.history.replaceState(null,'',url);
      }
      pendingRef.current={};conflictRef.current=false;setConflicted(false);
      setQuizAnswers({});setQuizFeedback({});setWorksheetInputs({});setAiResult({});setSunoDraft(null);
      installStudent(data.student,data.room,{navigate:true,storagePersistent:data.storagePersistent});
      setSaveStatus('saved');setSavedAt(Date.now());setShowFiles(false);setCode('');
      notify('학습 파일을 불러왔어요. 이 기기에서 이어서 작성할 수 있어요.','success');
    });
  }

  async function advance(next) {
    await run('advance', async () => {
      const result = await save({ stage: next });
      if (result) { setView(result.student.stage); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    });
  }

  async function ai(mode, input) {
    return run(mode, async () => {
      await save();
      const data = await api('ai', { mode, ...(input ? { input } : {}) });
      if (mode === 'recommend') setRecommendations(data.recommendations || []);
      else setAiResult(previous => ({ ...previous, [mode]: data.text }));
      return data;
    });
  }

  async function sendChat(event) {
    event.preventDefault();
    const message = tidy(chatInput);
    if (!message || busy) return;
    setChatInput('');
    await run('chat', async () => {
      const chat = [...(studentRef.current.chat || []).slice(-38), { role: 'user', content: message }];
      edit({ chat });
      await save();
      const data = await api('ai', { mode: 'chat', input: message });
      edit({ chat: [...chat, { role: 'assistant', content: data.text.slice(0, 1500) }] });
      await save();
    });
  }

  async function png(element = stageRef.current, label = `단계${view + 1}_${STEPS[view]}`) {
    await run('png', async () => { await downloadStagePng(element, `${student.number}_${student.name}_${label}.png`); notify('이미지를 저장했어요.', 'success'); });
  }

  async function copy(value) {
    try { await copyText(value); notify('복사했어요.', 'success'); }
    catch { notify('복사하지 못했어요. 텍스트를 길게 눌러 직접 복사해 주세요.', 'error'); }
  }

  async function logout() {
    await run('logout',async()=>{
      if (studentRef.current && Object.keys(pendingRef.current).length) {
        try {await save();}
        catch (caught) {if(!window.confirm('아직 저장하지 못한 내용이 있어요. 현재 화면을 나갈까요?'))throw caught;}
      }
      if (demo) {window.location.assign('/teacher?demo=1');return;}
      await api('leaveStudent');
      studentRef.current=null;pendingRef.current={};conflictRef.current=false;
      setStudent(null);setRoom(null);setShowFiles(false);setError(null);setSunoDraft(null);setConflicted(false);
    });
  }

  async function reloadLatest() {
    if (!window.confirm('이 기기의 미저장 입력을 최신 기록으로 바꿉니다. 현재 내용을 복사해 두었나요?')) return;
    await run('reload', async () => {
      await queueRef.current;
      const data = await api('studentMe');
      pendingRef.current = {};
      conflictRef.current = false;
      setConflicted(false);
      setSunoDraft(null);
      installStudent(data.student, data.room, {navigate:true,storagePersistent:data.storagePersistent});
      setSaveStatus('saved');
      setSavedAt(Date.now());
      notify('가장 최근에 저장한 기록을 불러왔어요.', 'success');
    });
  }

  if (loading) return <div className="student-shell"><div className="card loading-state" role="status">저장한 작업실을 열고 있어요…</div></div>;

  if (!student) return <main className="student-shell join-shell">
    <div className="join-intro"><span className="eyebrow">MY WORDS, MY SONG</span><h1>나의 이야기가<br/><span className="text-purple">노래가 되는 시간.</span></h1><p className="muted">한국어로 마음을 담고, 배운 문법으로 영어 가사를 써 보세요.</p><div className="join-chips"><span className="pill">나만의 가사</span><span className="pill">문법 3가지 이상</span><span className="pill">파일로 제출</span></div></div>
    <section className="card join-card"><span className="eyebrow">STUDENT STUDIO</span><h2>나의 작사 작업실</h2>
      <div className="notice">학습 내용은 이 브라우저에 저장됩니다. 선생님께 자동 전송되지 않으며, 완성 후 결과 CSV를 내려받아 제출해요.</div>
      <div className="segmented" aria-label="시작 방식"><button className={`tab ${joinMode==='join'?'active':''}`} onClick={()=>{setJoinMode('join');setError(null);}}>처음 시작해요</button><button className={`tab ${joinMode==='restore'?'active':''}`} onClick={()=>{setJoinMode('restore');setError(null);}}>학습 파일 불러오기</button></div>
      {joinMode==='join'?<form className="stack" onSubmit={enter}>
        <label className="field">수업 링크·설정코드 · 선택<textarea rows="2" value={code} maxLength={16000} onChange={event=>setCode(event.target.value)} placeholder="선생님의 초대 링크로 들어왔다면 비워 두세요. 링크가 없어도 개인 작사를 시작할 수 있어요."/></label>
        <div className="grid two"><label className="field">학번<input inputMode="numeric" autoComplete="off" value={number} onChange={event=>setNumber(event.target.value)} maxLength={20} placeholder="예: 30401" required/></label><label className="field">이름<input autoComplete="name" value={name} onChange={event=>setName(event.target.value)} maxLength={30} placeholder="내 이름" required/></label></div>
        <button className="btn primary full" disabled={!!busy}>{busy==='enter'?'작업실 여는 중…':'나의 노래 시작하기 →'}</button>
      </form>:<div className="stack"><p className="muted">이전에 저장한 학습 파일(.json) 또는 이 앱에서 저장한 내 결과 CSV를 선택하면 가사와 문법 퀴즈 기록을 이어서 불러와요.</p><label className="field">학습 파일 선택<input type="file" accept=".json,.csv,application/json,text/csv" disabled={!!busy} onChange={restoreFile}/></label><p className="small muted">기기나 브라우저를 바꿀 때도 이 파일을 사용하세요. 이어서 작성할 때는 JSON 학습 파일 또는 복원 정보가 포함된 이 앱의 결과 CSV를 사용하세요. PNG는 결과 확인용이에요.</p></div>}
      <ErrorMessage error={error}/>
    </section>
  </main>;

  const selected = curriculum.filter(unit => (student.selectedGrammar || []).includes(unit.id));
  const reviewed = selected.filter(unit => student.quizResults?.[unit.id]?.passed);
  const unit = selected.find(item => item.id === reviewId) || selected[0];
  const koValid = lyricLines(student.koreanLyrics).length >= 4 && lyricLines(student.koreanLyrics).length <= 16 && tidy(student.koreanLyrics).length >= 40 && tidy(student.koreanLyrics).length <= 1000;
  const enValid = lyricLines(student.englishLyrics).length >= 4 && lyricLines(student.englishLyrics).length <= 16 && tidy(student.englishLyrics).length >= 20;
  const currentAnswers = unit ? quizAnswers[unit.id] || [] : [];
  const matchingWorksheetItems = (unit?.worksheet?.items || []).map((item, index) => ({ item, index })).filter(({ item }) => !tidy(worksheetSearch) || item.prompt.toLowerCase().includes(tidy(worksheetSearch).toLowerCase()));
  const sunoValue = sunoDraft ?? student.sunoUrl ?? '';
  const sunoValid = !tidy(sunoValue) || /^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(tidy(sunoValue));

  return <main className="student-shell">
    {demo && <section className="notice demo-banner"><strong>가상학생 화면 체험</strong><p>현재는 예시 데이터입니다. 이 브라우저에만 저장되며 실제 AI를 호출하지 않습니다. CSV·PNG로 예시 결과를 저장해 볼 수 있어요.</p><a className="demo-preview-link" href="/teacher?demo=1">가상 반 대시보드로 돌아가기 →</a></section>}
    <div className="student-topline"><div><span className="eyebrow">{room?.name || '나의 작업실'}</span><p><strong>{student.name}</strong> <span className="muted">{student.number}</span></p></div><div className="row compact"><button className="btn small ghost" onClick={()=>setShowFiles(value=>!value)}>저장·불러오기</button><button className="btn small ghost" onClick={logout} disabled={!!busy}>나가기</button></div></div>
    <div className={`save-bar ${saveStatus}`} role="status"><span className={`status-dot ${saveStatus==='saved'?'online':''}`}/>{saveStatus==='saving'?'이 기기에 저장 중…':saveStatus==='unsaved'?'변경 내용을 저장할게요…':saveStatus==='error'?'저장하지 못했어요. 학습 파일로 현재 내용을 보관해 주세요.':`이 기기에 자동 저장됨${savedAt?` · ${timeLabel(savedAt)}`:''}`}<button className="text-button" onClick={()=>run('save',()=>save())} disabled={!!busy}>지금 저장</button></div>
    <div className="notice">이 기록은 선생님께 자동 전송되지 않아요. 수업을 마칠 때 <strong>결과 CSV</strong>를 저장해 학교에서 안내한 방법으로 제출하세요. JSON 학습 파일로도 보관·제출할 수 있어요.</div>
    {!storagePersistent && <div className="notice error" role="alert">브라우저의 저장 공간을 사용할 수 없어 현재 화면에만 임시 보관 중입니다. 화면을 닫기 전에 학습 파일을 꼭 내려받아 주세요.</div>}
    {room?.open===false && <div className="notice">불러온 활동 설정이 읽기 전용입니다. 저장된 결과를 확인하거나 파일로 보관할 수 있어요.</div>}
    <div className="row wrap export-toolbar"><button className="btn primary" onClick={exportCsv} disabled={!!busy}>결과 CSV 저장 · 제출용</button><button className="btn" onClick={exportStudyFile} disabled={!!busy || demo}>학습 파일 저장 · JSON</button><button className="btn" onClick={()=>png()} disabled={!!busy}>현재 단계 PNG</button></div>
    {showFiles && <section className="card recovery-card"><span className="eyebrow">SAVE & CONTINUE</span><h2>내 기록을 파일로 보관해요.</h2><p>학습 파일(.json)에는 가사와 문법 학습 기록이 들어 있어요. 선생님께 제출하거나 다른 기기에서 이어 쓸 때 사용하세요.</p><div className="row wrap"><button className="btn primary" onClick={exportStudyFile} disabled={!!busy || demo}>학습 파일 내려받기</button><button className="btn" onClick={exportCsv} disabled={!!busy}>결과 CSV 저장</button></div><label className="field">이전에 저장한 학습 파일 불러오기<input ref={restoreInputRef} type="file" accept=".json,.csv,application/json,text/csv" disabled={!!busy || demo} onChange={restoreFile}/></label><small className="muted">다른 기기로 바꾸기 전에 최신 학습 파일을 저장하세요. 브라우저 저장 데이터를 삭제하면 이 기기의 기록도 지워집니다.</small></section>}
    <nav className="student-steps" aria-label="작사 활동 단계">{STEPS.map((label, index) => <button key={label} className={`step-item ${view === index ? 'active' : ''} ${index < student.stage ? 'complete' : ''}`} disabled={index > student.stage || !!busy} aria-current={view === index ? 'step' : undefined} onClick={() => { setView(index); setError(null); }}><span>{index < student.stage ? '✓' : index + 1}</span><small>{label}</small></button>)}</nav>
    <ErrorMessage error={error} />
    {conflicted && <section className="card recovery-card"><h2>현재 기기의 내용을 먼저 보관하세요.</h2><p>{conflictMessage} 복사한 뒤 최신 기록을 열면, 필요한 부분을 다시 붙여 넣을 수 있어요.</p><label className="field">현재 기기의 미저장 작업<textarea rows="8" readOnly value={draftText(student)} /></label><div className="row wrap"><button className="btn" onClick={() => copy(draftText(student))}>현재 내용 모두 복사</button><button className="btn primary" disabled={!!busy} onClick={reloadLatest}>최신 기록 불러오기</button></div><small className="muted">최신 기록을 불러오기 전까지 자동 저장을 멈췄어요.</small></section>}
    <section className="card stage-card" ref={stageRef}>
      <div className="stage-heading"><div><span className="eyebrow">STEP {String(view + 1).padStart(2, '0')} / 07</span><h1>{STEPS[view]}</h1></div><button className="btn small" data-no-export="true" disabled={!!busy} onClick={() => png()}>{busy === 'png' ? '저장 중…' : 'PNG 저장 ↓'}</button></div>
      <fieldset disabled={room?.open === false || busy === 'reload' || busy === 'restore-file'} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>

      {view === 0 && <div className="stack"><p className="section-lead">어떤 순간을 노래로 남기고 싶나요?</p><p className="muted">친구, 꿈, 소중한 기억, 요즘의 고민… 정답은 없어요. 도우미와 이야기하며 장면과 분위기를 골라 보세요.</p><div className="chat-thread" aria-live="polite"><div className="chat-bubble assistant">가사에 담고 싶은 장면 하나를 알려 주세요. 그때의 기분이나 전하고 싶은 말도 좋아요.</div>{(student.chat || []).map((message, index) => <div key={index} className={`chat-bubble ${message.role === 'user' ? 'user' : 'assistant'}`}><small>{message.role === 'user' ? '나' : '작사 도우미'}</small><p className="pre-wrap">{message.content}</p></div>)}{busy === 'chat' && <div className="chat-bubble assistant" role="status">이야기를 생각하고 있어요…</div>}<span ref={chatEndRef} /></div><form className="chat-composer" onSubmit={sendChat}><label className="sr-only" htmlFor="theme-chat">도우미에게 할 말</label><input id="theme-chat" value={chatInput} onChange={event => setChatInput(event.target.value)} placeholder="예: 졸업을 앞둔 우리 반에게 하고 싶은 말" maxLength={1000} disabled={!!busy} /><button className="btn primary" disabled={!!busy || !tidy(chatInput)}>보내기</button></form><div className="notice subtle">AI 연결이 잠시 어려워도 주제를 직접 정하고 다음 단계로 갈 수 있어요.</div><label className="field">내 노래의 주제와 분위기<textarea rows="3" value={student.theme || ''} onChange={event => edit({ theme: event.target.value })} maxLength={500} placeholder="누구에게, 어떤 장면과 마음을 전하고 싶은지 한두 문장으로 정리해요." /></label><div className="step-actions"><button className="btn primary" disabled={!!busy || !tidy(student.theme)} onClick={() => advance(1)}>이 주제로 한국어 가사 쓰기 →</button></div></div>}

      {view === 1 && <div className="stack"><p className="section-lead">첫 번째 절은 내 말로 써요.</p><div className="notice subtle"><strong>작사 전에, 이렇게 시작해 보세요.</strong><ol><li>주제에 어울리는 장면 하나와 감정 하나를 고르세요.</li><li>4~8줄을 목표로, 한 줄에 하나의 생각을 담아요.</li><li>구체적인 말과 짧은 표현을 써 보세요. 예: ‘행복하다’ → ‘너와 웃던 쉬는 시간’</li><li>소리 내어 읽으며 길게 느껴지는 문장을 나눠 보세요.</li></ol><small>처음부터 라임을 완벽하게 맞출 필요는 없어요. 다음 단계에서 문법과 리듬을 다듬어요.</small></div><p className="theme-summary"><span className="badge">내 주제</span> {student.theme}</p><label className="field">1절 · 한국어 가사<textarea className="lyric-editor" rows="10" value={student.koreanLyrics || ''} maxLength={1000} onChange={event => edit({ koreanLyrics: event.target.value })} placeholder={'전하고 싶은 이야기를 한 줄씩 적어 보세요.\n\n장면 → 감정 → 하고 싶은 말의 흐름도 좋아요.'} /></label><LengthMeter text={student.koreanLyrics} language="ko" /><div className="step-actions"><button className="btn ghost" onClick={() => setView(0)} disabled={!!busy}>← 주제 보기</button><button className="btn primary" disabled={!!busy || !koValid} onClick={() => advance(2)}>가사에 어울리는 문법 찾기 →</button></div></div>}

      {view === 2 && <div className="stack"><p className="section-lead">내 이야기를 영어로 표현할 도구를 골라요.</p><p className="muted">영어 가사에 써 보고 싶은 문법을 <strong>3~5가지</strong> 골라 주세요. 선택한 문법은 모두 복습하고 퀴즈를 통과해요.</p><div className="notice subtle">5과 자료 미첨부 · 제공된 1·2·3·4·6·7·8과에서 추천합니다.</div><div className="row spread wrap"><span className="badge purple">{(student.selectedGrammar || []).length} / 최소 3가지 선택</span><button className="btn" disabled={!!busy} onClick={() => ai('recommend')}>{busy === 'recommend' ? '가사와 문법을 연결하는 중…' : '내 가사로 AI 우선순위 추천'}</button></div>{recommendations.length > 0 && <div className="recommendation-list"><h3>내 가사에 먼저 써 보면 좋은 표현</h3>{recommendations.map((recommendation, index) => { const recommended = curriculum.find(item => item.id === recommendation.id); return recommended ? <div className="recommendation" key={recommendation.id}><span className="recommendation-rank">{index + 1}</span><div><strong>{recommended.title}</strong><p>{recommendation.reason}</p></div></div> : null; })}</div>}
        {!curriculum.length && <div className="notice">문법 자료를 불러오고 있어요. 연결 오류가 보이면 새로고침 후 다시 확인해 주세요.</div>}
        <div className="grammar-grid">{curriculum.map(item => { const checked = (student.selectedGrammar || []).includes(item.id); const rank = recommendations.findIndex(rec => rec.id === item.id); return <label className={`grammar-card ${checked ? 'selected' : ''}`} key={item.id}><div className="row spread"><span className="eyebrow">LESSON {item.lesson}{rank >= 0 ? ` · 추천 ${rank + 1}` : ''}</span><input type="checkbox" checked={checked} disabled={!!busy || (!checked && (student.selectedGrammar || []).length >= 5)} onChange={() => edit({ selectedGrammar: checked ? student.selectedGrammar.filter(id => id !== item.id) : [...(student.selectedGrammar || []), item.id] })} /></div><strong>{item.title}</strong><p>{item.short || item.description}</p><code>{item.form}</code></label>; })}</div><div className="step-actions"><button className="btn ghost" onClick={() => setView(1)} disabled={!!busy}>← 한국어 가사 보기</button><button className="btn primary" disabled={!!busy || (student.selectedGrammar || []).length < 3} onClick={() => advance(3)}>선택한 문법 복습하기 →</button></div></div>}

      {view === 3 && <div className="stack"><p className="section-lead">기억을 깨우고, 직접 확인해요.</p><p className="muted">활동지 빈칸을 먼저 풀어 본 뒤 정답을 확인하세요. 각 문법의 확인 퀴즈에서 <strong>80점 이상</strong>을 받으면 다음 단계가 열려요.</p><div className="row spread"><span className="badge purple">{reviewed.length} / {selected.length} 문법 통과</span><small className="muted">3문항 퀴즈는 모두 맞혀야 통과해요.</small></div><div className="review-tabs" role="tablist" aria-label="복습할 문법">{selected.map(item => <button type="button" role="tab" aria-selected={unit?.id === item.id} key={item.id} className={`tab ${unit?.id === item.id ? 'active' : ''}`} onClick={() => { setReviewId(item.id); setWorksheetSearch(''); }}>{student.quizResults?.[item.id]?.passed ? '✓ ' : ''}{item.title}</button>)}</div>
        {unit && <article className="review-unit" key={unit.id}><div className="unit-heading"><span className="eyebrow">LESSON {unit.lesson}</span><h2>{unit.title}</h2><p>{unit.description}</p></div><div className="grammar-form"><code>{unit.form}</code></div><ul className="learning-points">{unit.points?.map((point, index) => <li key={index}>{point}</li>)}</ul><div className="example-list">{unit.examples?.map((example, index) => <div className="example" key={index}><p lang="en">{example.en}</p><small>{example.ko}</small></div>)}</div>
          <section className="worksheet-section"><h3>01 · 활동지와 함께 빈칸 복습</h3><p className="small muted">{unit.worksheet?.source}</p><p className="small muted">{Array.isArray(unit.worksheet?.coverage) ? unit.worksheet.coverage.join(' / ') : unit.worksheet?.coverage}</p><p className="small muted">총 {unit.worksheet?.items?.length || 0}문항 · 문항을 누르면 입력 칸이 열려요. 앞의 두 문항은 핵심 개념 복습이에요.</p><label className="field">활동지 번호·문항 찾기<input type="search" value={worksheetSearch} onChange={event => setWorksheetSearch(event.target.value)} placeholder="예: NO.7, 3번, 평서문" /></label><div className="stack">{matchingWorksheetItems.map(({ item, index }) => <details className="worksheet-item worksheet-problem" key={`${unit.id}-${index}`} open={index < 2 || !!tidy(worksheetSearch)}><summary><span className="badge">{index < 2 ? '핵심 개념' : `복습 ${index + 1}`}</span> {item.prompt}</summary><label className="field"><span className="sr-only">{item.prompt}에 대한 나의 답</span><input value={worksheetInputs[unit.id]?.[index] || ''} placeholder="내가 생각한 답" onChange={event => setWorksheetInputs(previous => ({ ...previous, [unit.id]: { ...previous[unit.id], [index]: event.target.value } }))} />{worksheetAnswers[unit.id]?.[index] && <span className="answer-reveal"><strong>정답: {worksheetAnswers[unit.id][index].answer}</strong><small>{worksheetAnswers[unit.id][index].explanation}</small></span>}</label></details>)}</div>{matchingWorksheetItems.length === 0 && <p className="muted" role="status">찾는 문항이 없어요. 번호나 짧은 낱말로 다시 찾아보세요.</p>}<button className="btn" disabled={!!busy} onClick={() => run('worksheet', async () => { const data = await api('worksheetAnswers', { grammarId: unit.id }); setWorksheetAnswers(previous => ({ ...previous, [unit.id]: data.items })); })}>{worksheetAnswers[unit.id] ? '이 문법의 정답 다시 확인' : '이 문법의 정답 확인'}</button></section>
          <section className="quiz-section"><div className="row spread wrap"><h3>02 · 이해 확인 퀴즈</h3>{student.quizResults?.[unit.id] && <span className={`badge ${student.quizResults[unit.id].passed ? 'success' : ''}`}>{student.quizResults[unit.id].score}점 · {student.quizResults[unit.id].passed ? '통과' : '다시 도전'}</span>}</div><form className="stack" onSubmit={event => { event.preventDefault(); run('quiz', async () => { await save(); const data = await api('submitQuiz', { grammarId: unit.id, answers: currentAnswers }); setQuizFeedback(previous => ({ ...previous, [unit.id]: data })); installStudent(data.student,null,{storagePersistent:data.storagePersistent}); notify(data.passed ? `${unit.title} 복습을 통과했어요.` : '설명을 읽고 다시 도전해 보세요.', data.passed ? 'success' : 'info'); }); }}>
            {unit.quiz?.map((question, index) => <fieldset className="quiz-question" key={question.id || index}><legend>{index + 1}. {question.prompt}</legend><div className="quiz-options">{question.options.map((option, optionIndex) => <label key={optionIndex} className={`quiz-option ${currentAnswers[index] === optionIndex ? 'chosen' : ''}`}><input type="radio" name={`${unit.id}-${index}`} checked={currentAnswers[index] === optionIndex} value={optionIndex} onChange={() => { const next = [...currentAnswers]; next[index] = optionIndex; setQuizAnswers(previous => ({ ...previous, [unit.id]: next })); setQuizFeedback(previous => ({ ...previous, [unit.id]: null })); }} /><span>{option}</span></label>)}</div>{quizFeedback[unit.id]?.results?.[index] && <div className={`quiz-explanation ${quizFeedback[unit.id].results[index].correct ? 'correct' : 'incorrect'}`}><strong>{quizFeedback[unit.id].results[index].correct ? '정답이에요.' : '다시 살펴보세요.'}</strong><p>{quizFeedback[unit.id].results[index].explanation}</p></div>}</fieldset>)}<button className="btn primary" disabled={!!busy || !unit.quiz?.every((_, index) => Number.isInteger(currentAnswers[index]))}>{busy === 'quiz' ? '채점 중…' : student.quizResults?.[unit.id]?.passed ? '한 번 더 확인하기' : '퀴즈 채점하기'}</button>
          </form></section></article>}
        <div className="step-actions"><button className="btn ghost" onClick={() => setView(2)} disabled={!!busy}>← 문법 선택 보기</button><button className="btn primary" disabled={!!busy || selected.length < 3 || reviewed.length !== selected.length} onClick={() => advance(4)}>이제 영어 가사 써 보기 →</button></div></div>}

      {view === 4 && <div className="stack"><p className="section-lead">두 번째 절은 내가 쓰는 영어로.</p><p className="muted">1절의 마음을 이어서, 배운 문법을 활용해 4~8줄로 써 보세요. 한 줄은 영어 4~8단어를 목표로 해요. 단어와 어순을 바꿔 가며 내 표현을 찾아보세요.</p><div className="selected-grammar-strip">{selected.map(item => <span className="pill" key={item.id}>{item.title}</span>)}</div><div className="grid two lyric-pair"><div className="lyric-reference"><span className="eyebrow">VERSE 1 · 한국어</span><p className="pre-wrap">{student.koreanLyrics}</p></div><label className="field">VERSE 2 · 영어 가사<textarea className="lyric-editor" rows="10" lang="en" spellCheck value={student.englishLyrics || ''} maxLength={2000} onChange={event => edit({ englishLyrics: event.target.value })} placeholder={'4~8줄의 영어 가사를 직접 써 보세요.\n배운 문법을 하나씩 연결해 봐요.'} /></label></div><LengthMeter text={student.englishLyrics} language="en" /><div className="row wrap"><button className="btn" disabled={!!busy || !tidy(student.englishLyrics)} onClick={() => ai('feedback')}>{busy === 'feedback' ? '가사를 읽고 있어요…' : 'AI에게 문법과 표현 점검받기'}</button><small className="muted">대신 써 주기보다, 내가 고칠 곳을 알려 줘요.</small></div>{aiResult.feedback && <div className="ai-feedback"><span className="eyebrow">WRITING FEEDBACK</span><p className="pre-wrap">{aiResult.feedback}</p></div>}<div className="step-actions"><button className="btn ghost" onClick={() => setView(3)} disabled={!!busy}>← 문법 복습 보기</button><button className="btn primary" disabled={!!busy || !enValid} onClick={() => advance(5)}>내 가사를 노래에 맞게 다듬기 →</button></div></div>}

      {view === 5 && <div className="stack"><p className="section-lead">내 문장에 리듬을 입혀요.</p><p className="muted">1절은 한국어, 2절은 영어로 구성해요. 한 문장을 1~2줄로 나누고, 소리 내어 읽으며 리듬을 점검해 보세요.</p><div className="grid two"><label className="field">노래 제목<input value={student.songTitle || ''} maxLength={100} onChange={event => edit({ songTitle: event.target.value })} placeholder="내 노래에 이름을 붙여 주세요" /></label><label className="field">음악 스타일 · Styles<input value={student.musicStyle || ''} maxLength={500} onChange={event => edit({ musicStyle: event.target.value })} placeholder="예: warm indie pop, acoustic guitar, gentle vocals" /><small>장르, 분위기, 빠르기, 악기, 보컬 느낌을 적어요.</small></label></div><div className="row wrap"><button className="btn" disabled={!!busy} onClick={() => { if (!tidy(student.finalLyrics) || window.confirm('현재 편집 중인 최종 가사를 원본 1·2절로 바꿀까요?')) edit({ finalLyrics: songText(student) }); }}>내 1·2절 불러오기</button><button className="btn" disabled={!!busy || !enValid} onClick={() => ai('polish')}>{busy === 'polish' ? '리듬을 살펴보는 중…' : '가사 다듬기 3가지 제안'}</button></div>{aiResult.polish && <div className="ai-feedback"><span className="eyebrow">RHYTHM IDEAS</span><p className="pre-wrap">{aiResult.polish}</p><small className="muted">내가 쓴 내용과 뜻이 유지되는지 살펴보고, 마음에 드는 부분만 직접 반영하세요.</small></div>}<label className="field">최종 가사 · Lyrics<textarea className="lyric-editor" rows="16" value={student.finalLyrics || ''} maxLength={5000} onChange={event => edit({ finalLyrics: event.target.value })} placeholder={songText(student)} /><small>[Verse 1] 아래에 한국어, [Verse 2] 아래에 영어를 넣어요. 가사 칸에는 실제로 부를 말과 구조 태그만 적어요.</small></label>
        <details className="rhyme-tool"><summary>끝말이 고민될 때 · 라임 도우미</summary><div className="chat-composer"><label className="sr-only" htmlFor="rhyme-word">라임을 찾을 단어</label><input id="rhyme-word" value={rhymeWord} maxLength={100} onChange={event => setRhymeWord(event.target.value)} placeholder="한국어 또는 영어 단어" /><button className="btn" disabled={!!busy || !tidy(rhymeWord)} onClick={() => ai('rhyme', tidy(rhymeWord))}>라임 찾기</button></div>{aiResult.rhyme && <p className="pre-wrap">{aiResult.rhyme.replace(/\*\*/g, '')}</p>}</details>
        <div className="suno-guide"><div className="row spread wrap"><h3>Suno에서 내 노래 만들기</h3><span className="badge">2026.11.28 확인</span></div><ol><li><a href="https://suno.com/create" target="_blank" rel="noreferrer">Suno Create 열기 ↗</a> 후 <strong>Custom 또는 Advanced</strong>에서 직접 가사를 입력하는 화면을 열어요.</li><li><strong>Lyrics</strong>에 최종 가사를 붙여 넣어요. 자동 가사 생성 대신 내가 쓴 가사를 사용해요.</li><li><strong>Styles</strong>에 음악 스타일을, <strong>Title</strong>에 제목을 넣어요.</li><li>목소리로 부르는 노래를 만들려면 <strong>Instrumental을 끈 상태</strong>로 확인하고 <strong>Create</strong>를 눌러요.</li><li>노래를 듣고 발음과 줄 길이를 확인한 뒤, 공유 링크를 아래에 붙여 넣어요.</li></ol><p className="small muted">앱·계정·업데이트에 따라 메뉴 이름과 위치가 다를 수 있어요. <a href="https://help.suno.com/en/articles/2415873" target="_blank" rel="noreferrer">공식 도움말</a> · <a href="https://help.suno.com/en/articles/3726721" target="_blank" rel="noreferrer">모바일 안내</a></p><div className="row wrap"><button className="btn" disabled={!tidy(student.finalLyrics)} onClick={() => copy(student.finalLyrics)}>가사 복사</button><button className="btn" disabled={!tidy(student.musicStyle)} onClick={() => copy(student.musicStyle)}>스타일 복사</button><button className="btn" disabled={!tidy(student.songTitle)} onClick={() => copy(student.songTitle)}>제목 복사</button><a className="btn primary" href="https://suno.com/create" target="_blank" rel="noreferrer">Suno 열기 ↗</a></div></div><label className="field">완성한 노래 링크 · 선택<input type="url" inputMode="url" value={sunoValue} maxLength={500} onChange={event => { const value = event.target.value; setSunoDraft(value); if (!tidy(value) || /^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/.test(tidy(value))) edit({ sunoUrl: tidy(value) }); }} placeholder="https://suno.com/song/…" /><small>{sunoValid ? '링크가 아직 없어도 가사 작품을 먼저 제출할 수 있어요.' : 'Suno의 /song/ 또는 /s/ 공유 링크를 끝까지 붙여 넣어 주세요.'}</small></label><div className="step-actions"><button className="btn ghost" onClick={() => setView(4)} disabled={!!busy}>← 영어 가사 보기</button><button className="btn primary" disabled={!!busy || !tidy(student.finalLyrics) || !tidy(student.songTitle) || !sunoValid} onClick={() => advance(6)}>제출 파일 준비하기 →</button></div></div>}

      {view === 6 && <div className="stack"><div className="submitted-hero"><span className="completion-mark" aria-hidden="true">✓</span><span className="eyebrow">MY FIRST GRAMMAR SONG</span><h2>{student.songTitle || '나의 노래'}</h2><p>내 이야기와 영어가 만나, 하나의 작품이 되었어요.</p><span className="badge success">{demo ? '가상 작품 · 제출 파일 예시' : '제출 파일 준비 완료'}</span></div><div className="submission-meta"><span>{student.number} {student.name}</span><span>{room?.name}</span><span>문법 {selected.length}가지 복습 완료</span></div><div className="lyric-final"><p className="pre-wrap">{student.finalLyrics}</p></div><div className="selected-grammar-strip">{selected.map(item => <span className="pill" key={item.id}>✓ {item.title}</span>)}</div><p><strong>음악 스타일</strong><br /><span className="muted">{student.musicStyle || '직접 선택한 스타일'}</span></p>{student.sunoUrl && <a className="btn primary" href={/^https:\/\//.test(student.sunoUrl) ? student.sunoUrl : undefined} target="_blank" rel="noreferrer">완성한 노래 듣기 ↗</a>}<div className="row wrap"><button className="btn primary" disabled={!!busy} onClick={exportCsv}>제출용 결과 CSV 저장 ↓</button><button className="btn" disabled={!!busy || demo} onClick={exportStudyFile}>학습 파일 JSON 저장 ↓</button><button className="btn" disabled={!!busy} onClick={() => png()}>나의 작품 PNG 저장 ↓</button><button className="btn" onClick={() => copy(student.finalLyrics)}>가사 복사</button><button className="btn ghost" onClick={() => setView(5)} disabled={!!busy}>가사·노래 링크 수정</button></div><div className="notice subtle">아직 선생님께 전송된 상태가 아니에요. 결과 CSV 또는 학습 파일(.json)을 내려받아 안내된 방법으로 제출하세요. 내용을 고쳤다면 새 파일을 다시 제출해야 선생님이 최신 내용을 확인할 수 있어요.</div></div>}
      </fieldset>
    </section>
    <footer className="student-footer"><span>Grammar Song Maker</span><span>내가 쓰고, 배우고, 노래하는 영어</span></footer>
  </main>;
}
