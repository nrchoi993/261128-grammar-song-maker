import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isPreviewMode } from './api.js';
import { getTeacherSession } from './session.js';
import { copyText, downloadStagePng, downloadCsv, downloadJson } from './exports.js';
import { isDemoMode } from './demo.js';
import { invitationFromLocation } from './local.js';
import { submissionCsvRows, parseSubmissionCsv } from '../shared/submission-csv.js';
import { STAGES, STAGE, MIN_GRAMMAR, MAX_GRAMMAR } from '../shared/stages.js';
import { QUIZ_PASS } from '../shared/grading.js';
import { ProgressImageDialog } from './ProgressImage.jsx';
import { tidy, lyricLines, useWide, ErrorMessage, LengthMeter, StylePicker, Stepper, StepGuide, SlideViewer, SheetForm, QuizForm, UnitTabs, countSheetBlanks, useSelectedUnits } from './StudentParts.jsx';

const timeLabel = value => value ? new Date(value).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
const songText = student => `[Verse 1]\n${tidy(student.koreanLyrics)}\n\n[Verse 2]\n${tidy(student.englishLyrics)}`;
const failure = error => ({ message: error?.message || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: error?.code, requestId: error?.requestId });
const conflictMessage = '다른 탭에서 저장된 내용이 있습니다. 새로 불러오기 전에 현재 내용을 복사하세요.';
const SUNO = /^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/;
const draftText = student => `Grammar Song Maker · 현재 기기의 작업\n${student?.number || ''} ${student?.name || ''}\n\n[주제]\n${student?.theme || ''}\n\n[1절 · 한국어]\n${student?.koreanLyrics || ''}\n\n[2절 · 영어]\n${student?.englishLyrics || ''}\n\n[제목]\n${student?.songTitle || ''}\n\n[음악 스타일]\n${student?.musicStyle || ''}\n\n[최종 가사]\n${student?.finalLyrics || ''}\n\n[노래 링크]\n${student?.sunoUrl || ''}`;
const koReady = text => lyricLines(text).length >= 4 && lyricLines(text).length <= 16 && tidy(text).length >= 40 && tidy(text).length <= 1000;
const enReady = text => lyricLines(text).length >= 4 && lyricLines(text).length <= 16 && tidy(text).length >= 20;

export default function Student({ notify = () => {} }) {
  const demo = isDemoMode();
  const preview = isPreviewMode();
  const wide = useWide();
  const linkRoom = useMemo(() => { try { return invitationFromLocation(); } catch { return null; } }, []);
  const classInLink = Boolean(linkRoom);
  const [gate, setGate] = useState(preview ? 'checking' : 'open');
  const [student, setStudent] = useState(null);
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joinMode, setJoinMode] = useState('join');
  const [code, setCode] = useState('');
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [filesOpen, setFilesOpen] = useState(false);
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
  const [sheetUnitId, setSheetUnitId] = useState('');
  const [quizUnitId, setQuizUnitId] = useState('');
  const [sheetFeedback, setSheetFeedback] = useState({});
  const [sheetKeys, setSheetKeys] = useState({});
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizFeedback, setQuizFeedback] = useState({});
  const [quizKeys, setQuizKeys] = useState({});
  const [practice, setPractice] = useState({});
  const [aiResult, setAiResult] = useState({});
  const [rhymeWord, setRhymeWord] = useState('');
  const [sunoDraft, setSunoDraft] = useState(null);
  const [conflicted, setConflicted] = useState(false);
  const [imageStep, setImageStep] = useState(null);
  const conflictRef = useRef(false);
  const studentRef = useRef(null);
  const pendingRef = useRef({});
  const queueRef = useRef(Promise.resolve());
  const aliveRef = useRef(true);
  const stageRef = useRef(null);
  const chatEndRef = useRef(null);
  const topRef = useRef(null);

  const installStudent = useCallback((next, nextRoom, options = {}) => {
    if (!next || !aliveRef.current) return;
    const merged = { ...next, ...pendingRef.current };
    studentRef.current = merged;
    setStudent(merged);
    if (Array.isArray(next.recommendations)) setRecommendations(next.recommendations);
    if (nextRoom) setRoom(nextRoom);
    if (typeof options.storagePersistent === 'boolean') setStoragePersistent(options.storagePersistent);
    if (options.navigate) setView(next.stage || 0);
    else if (!preview) setView(current => Math.min(current, next.stage || 0));
  }, [preview]);

  const save = useCallback((extra = {}) => {
    const snapshot = { ...pendingRef.current, ...extra };
    const operation = async () => {
      if (!studentRef.current) return null;
      if (conflictRef.current) throw Object.assign(new Error(conflictMessage), { code: 'PROGRESS_CONFLICT' });
      if (Object.keys(snapshot).length) setSaveStatus('saving');
      try {
        const result = await api('saveProgress', { patch: snapshot, ...(Object.keys(snapshot).length ? { expectedRevision: studentRef.current.revision || 0 } : {}) });
        for (const key of Object.keys(snapshot)) if (pendingRef.current[key] === snapshot[key]) delete pendingRef.current[key];
        installStudent(result.student, result.room, { storagePersistent: result.storagePersistent });
        setSaveStatus(Object.keys(pendingRef.current).length ? 'unsaved' : 'saved');
        setSavedAt(Date.now());
        return result;
      } catch (caught) {
        setSaveStatus('error');
        if (caught.code === 'PROGRESS_CONFLICT') {
          conflictRef.current = true; setConflicted(true);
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
    (async () => {
      try {
        if (preview) {
          try { await getTeacherSession(); setGate('open'); }
          catch (caught) { if (aliveRef.current) setGate(caught.code === 'AUTH' ? 'locked' : 'error'); if (caught.code !== 'AUTH') setError(failure(caught)); return; }
        }
        let data;
        try { data = await api('studentMe'); }
        catch (caught) {
          if (!preview || !['NOT_JOINED', 'NOT_FOUND'].includes(caught.code)) throw caught;
          data = await api('join', {});
        }
        if (!aliveRef.current) return;
        installStudent(data.student, data.room, { navigate: true, storagePersistent: data.storagePersistent });
        setSavedAt(Date.now());
      } catch (caught) {
        if (aliveRef.current && !['NOT_JOINED', 'NOT_FOUND'].includes(caught.code)) setError(failure(caught));
      } finally { if (aliveRef.current) setLoading(false); }
    })();
    return () => { aliveRef.current = false; };
  }, [installStudent, preview]);

  useEffect(() => {
    if (!student?.id) return undefined;
    let active = true;
    api('curriculum').then(data => { if (active) setCurriculum(data.curriculum || []); }).catch(caught => { if (active) setError(failure(caught)); });
    return () => { active = false; };
  }, [student?.id]);

  useEffect(() => {
    if (!student?.id || room?.open === false || conflicted || !Object.keys(pendingRef.current).length) return undefined;
    const timer = setTimeout(() => { save().catch(caught => setError(failure(caught))); }, 1200);
    return () => clearTimeout(timer);
  }, [editVersion, student?.id, room?.open, conflicted, save]);

  useEffect(() => {
    const warnBeforeLeave = event => { if (Object.keys(pendingRef.current).length) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [student?.chat?.length]);

  const selected = useSelectedUnits(curriculum, student?.selectedGrammar);
  const sheetUnit = selected.find(item => item.id === sheetUnitId) || selected.find(item => !student?.sheetResults?.[item.id]?.completed) || selected[0];
  const quizUnit = selected.find(item => item.id === quizUnitId) || selected.find(item => !student?.quizResults?.[item.id]?.passed) || selected[0];
  const sheetsDone = selected.length > 0 && selected.every(item => student?.sheetResults?.[item.id]?.completed);
  const quizzesDone = selected.length > 0 && selected.every(item => student?.quizResults?.[item.id]?.passed);
  const hasAi = demo || preview || Boolean(room?.aiTicket);

  async function run(label, callback) {
    setBusy(label); setError(null);
    try { return await callback(); }
    catch (caught) { setError(failure(caught)); return null; }
    finally { setBusy(''); }
  }
  const goTo = index => { setView(index); setError(null); topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  async function enter(event) {
    event.preventDefault();
    await run('enter', async () => {
      const data = await api('join', { code: tidy(code), number: tidy(number), name: tidy(name) });
      if (data.room?.invitation) { const url = new URL(window.location.href); url.searchParams.set('class', data.room.invitation); url.searchParams.delete('code'); window.history.replaceState(null, '', url); }
      pendingRef.current = {}; conflictRef.current = false; setConflicted(false);
      installStudent(data.student, data.room, { navigate: true, storagePersistent: data.storagePersistent });
      setSavedAt(Date.now()); setSaveStatus('saved');
      notify('이 기기에 나의 작업실을 만들었어요. 작업은 자동으로 저장돼요.', 'success');
    });
  }

  async function exportStudyFile() {
    if (demo || preview) { notify('체험 화면에서는 결과 CSV·PNG만 예시로 저장할 수 있어요.', 'info'); return; }
    await run('export-file', async () => {
      if (Object.keys(pendingRef.current).length) await save();
      const data = await api('exportSubmission');
      downloadJson(data.submission, `${studentRef.current.number}_${studentRef.current.name}_학습파일.json`);
      notify('학습 파일을 저장했어요.', 'success');
    });
  }
  async function exportCsv() {
    if (preview) { notify('교사 미리보기 기록은 제출 파일로 저장하지 않아요. 실제 학생 화면에서 저장해 주세요.', 'info'); return; }
    await run('csv', async () => {
      if (Object.keys(pendingRef.current).length) await save();
      const value = studentRef.current;
      const data = await api('exportSubmission');
      downloadCsv(submissionCsvRows(data.submission), `${value.number}_${value.name}_작사결과.csv`);
      notify('나의 결과를 CSV로 저장했어요. 선생님이 안내한 곳에 제출하세요.', 'success');
    });
  }

  async function restoreFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (demo || preview) { notify('학습 파일 불러오기는 실제 학생 화면에서 사용할 수 있어요.', 'info'); return; }
    if (file.size > 2 * 1024 * 1024 || !/\.(json|csv)$/i.test(file.name)) { setError(failure({ message: '2MB 이하의 학습 파일(.json) 또는 결과 CSV를 선택해 주세요.', code: 'SUBMISSION_FILE' })); return; }
    if (studentRef.current && !window.confirm('현재 작업 대신 선택한 학습 파일을 불러올까요? 현재 글을 남기려면 먼저 학습 파일을 저장하세요.')) return;
    await run('restore-file', async () => {
      let submission;
      const content = await file.text();
      if (/\.csv$/i.test(file.name)) {
        const submissions = parseSubmissionCsv(content);
        if (submissions.length !== 1) throw Object.assign(new Error('내 기록 한 명만 들어 있는 결과 CSV를 선택해 주세요.'), { code: 'SUBMISSION_FILE' });
        [submission] = submissions;
      } else {
        try { submission = JSON.parse(content.replace(/^﻿/, '')); }
        catch { throw Object.assign(new Error('올바른 JSON 학습 파일을 읽을 수 없습니다.'), { code: 'SUBMISSION_FILE' }); }
      }
      await queueRef.current;
      const data = await api('restoreSubmission', { submission });
      if (data.room?.invitation) { const url = new URL(window.location.href); url.searchParams.set('class', data.room.invitation); url.searchParams.delete('code'); window.history.replaceState(null, '', url); }
      pendingRef.current = {}; conflictRef.current = false; setConflicted(false);
      setQuizAnswers({}); setQuizFeedback({}); setSheetFeedback({}); setSheetKeys({}); setAiResult({}); setSunoDraft(null);
      installStudent(data.student, data.room, { navigate: true, storagePersistent: data.storagePersistent });
      setSaveStatus('saved'); setSavedAt(Date.now()); setFilesOpen(false);
      notify('학습 파일을 불러왔어요. 이어서 작성할 수 있어요.', 'success');
    });
  }

  async function advance(next) {
    await run('advance', async () => {
      const result = await save({ stage: next });
      if (result) { goTo(result.student.stage); notify(`‘${STAGES[next - 1]}’ 단계 완료! 📸 버튼으로 참여 이미지를 저장할 수 있어요.`, 'success'); }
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

  async function png(element = stageRef.current, label = `단계${view + 1}_${STAGES[view]}`) {
    await run('png', async () => { await downloadStagePng(element, `${student.number}_${student.name}_${label}.png`); notify('이미지를 저장했어요.', 'success'); });
  }
  async function copy(value) {
    try { await copyText(value); notify('복사했어요.', 'success'); }
    catch { notify('복사하지 못했어요. 텍스트를 길게 눌러 직접 복사해 주세요.', 'error'); }
  }
  async function logout() {
    await run('logout', async () => {
      if (studentRef.current && Object.keys(pendingRef.current).length) {
        try { await save(); } catch (caught) { if (!window.confirm('아직 저장하지 못한 내용이 있어요. 현재 화면을 나갈까요?')) throw caught; }
      }
      if (demo) { window.location.assign('/teacher?demo=1'); return; }
      if (preview) { window.location.assign('/teacher'); return; }
      await api('leaveStudent');
      studentRef.current = null; pendingRef.current = {}; conflictRef.current = false;
      setStudent(null); setFilesOpen(false); setError(null); setSunoDraft(null); setConflicted(false);
    });
  }
  async function reloadLatest() {
    if (!window.confirm('이 기기의 미저장 입력을 최신 기록으로 바꿉니다. 현재 내용을 복사해 두었나요?')) return;
    await run('reload', async () => {
      await queueRef.current;
      const data = await api('studentMe');
      pendingRef.current = {}; conflictRef.current = false; setConflicted(false); setSunoDraft(null);
      installStudent(data.student, data.room, { navigate: true, storagePersistent: data.storagePersistent });
      setSaveStatus('saved'); setSavedAt(Date.now());
      notify('가장 최근에 저장한 기록을 불러왔어요.', 'success');
    });
  }

  // Concept worksheet
  const sheetValues = unit => {
    const stored = student?.sheetAnswers?.[unit.id] || [];
    return Array.from({ length: countSheetBlanks(unit) }, (_, index) => stored[index] ?? '');
  };
  function changeSheet(unit, index, value) {
    const next = sheetValues(unit); next[index] = value;
    edit({ sheetAnswers: { ...(studentRef.current.sheetAnswers || {}), [unit.id]: next } });
    setSheetFeedback(previous => previous[unit.id] ? { ...previous, [unit.id]: { ...previous[unit.id], stale: true } } : previous);
  }
  async function checkSheet(unit) {
    await run('sheet', async () => {
      await save();
      const data = await api('checkSheet', { grammarId: unit.id, answers: sheetValues(unit) });
      setSheetFeedback(previous => ({ ...previous, [unit.id]: data }));
      installStudent(data.student, null, { storagePersistent: data.storagePersistent });
      if (data.completed) {
        notify(`${unit.title} 학습지를 완성했어요!`, 'success');
        const nextUnit = selected.find(item => item.id !== unit.id && !data.student.sheetResults?.[item.id]?.completed);
        if (nextUnit) setTimeout(() => setSheetUnitId(nextUnit.id), 600);
      } else notify(`${data.correct} / ${data.total}칸 정답이에요. 빨간 칸을 고쳐 보세요.`, 'info');
    });
  }
  async function revealSheet(unit) {
    await run('reveal', async () => {
      const data = await api('sheetAnswers', { grammarId: unit.id });
      setSheetKeys(previous => ({ ...previous, [unit.id]: data.answers }));
    });
  }
  // Quiz
  async function submitQuiz(unit) {
    await run('quiz', async () => {
      await save();
      const answers = unit.quiz.map((question, index) => quizAnswers[unit.id]?.[index] ?? (question.type === 'short' ? '' : -1));
      const data = await api('submitQuiz', { grammarId: unit.id, answers });
      setQuizFeedback(previous => ({ ...previous, [unit.id]: data }));
      installStudent(data.student, null, { storagePersistent: data.storagePersistent });
      notify(data.passed ? `${unit.title} 퀴즈 통과! (${data.score}점)` : `${data.score}점이에요. 해설을 읽고 다시 도전해 보세요.`, data.passed ? 'success' : 'info');
      window.requestAnimationFrame(() => document.getElementById('quiz-result')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    });
  }
  function retryQuiz(unit) {
    setQuizAnswers(previous => ({ ...previous, [unit.id]: [] }));
    setQuizFeedback(previous => ({ ...previous, [unit.id]: null }));
  }
  async function loadPractice(unit) {
    await run('practice', async () => {
      const data = await api('worksheetAnswers', { grammarId: unit.id });
      setPractice(previous => ({ ...previous, [unit.id]: data.items }));
    });
  }
  // Teacher preview helpers
  async function previewFill(target) {
    await run('fill', async () => {
      await queueRef.current;
      pendingRef.current = {};
      const data = await api('previewFill', { stage: target });
      installStudent(data.student, data.room, { navigate: true });
      setView(target);
      setSheetFeedback({}); setSheetKeys({}); setQuizFeedback({}); setQuizKeys({}); setAiResult({}); setSunoDraft(null);
      setQuizAnswers(data.quizKeys || {});
      setSheetUnitId(''); setQuizUnitId('');
      notify(`${target + 1}. ${STAGES[target]}까지 예시로 채웠어요.${target < STAGES.length - 1 ? ' 이후 단계는 비워 두었어요.' : ''}`, 'success');
    });
  }
  async function previewReset() {
    if (!window.confirm('미리보기 기록을 모두 지우고 처음부터 시작할까요?')) return;
    await run('reset', async () => {
      await api('previewReset');
      pendingRef.current = {};
      const data = await api('join', {});
      installStudent(data.student, data.room, { navigate: true });
      setSheetFeedback({}); setSheetKeys({}); setQuizFeedback({}); setQuizAnswers({}); setQuizKeys({}); setAiResult({}); setRecommendations([]);
      notify('미리보기를 처음 상태로 되돌렸어요.', 'success');
    });
  }
  async function peekQuiz(unit) {
    await run('peek', async () => {
      const data = await api('quizAnswers', { grammarId: unit.id });
      setQuizKeys(previous => ({ ...previous, [unit.id]: data.answers }));
    });
  }

  if (gate === 'locked') return <main className="student-shell narrow-shell"><section className="card stack center-card"><span className="eyebrow">TEACHER PREVIEW</span><h1>교사 로그인이 필요해요</h1><p className="muted">학생 화면 미리보기는 교사 대시보드에 로그인한 상태에서 열 수 있어요. 모든 단계를 자유롭게 오가며 체험할 수 있어요.</p><a className="btn primary" href="/teacher">교사 대시보드로 이동</a></section></main>;
  if (loading || gate === 'checking') return <main className="student-shell narrow-shell"><div className="card loading-state" role="status"><span className="spinner" aria-hidden="true" />작업실을 여는 중이에요…</div></main>;

  if (!student) return <main className="student-shell join-shell">
    <div className="join-intro">
      <span className="eyebrow">MY WORDS, MY SONG</span>
      <h1>나의 이야기가<br /><span className="text-purple">노래가 되는 시간.</span></h1>
      <p className="muted">한국어로 마음을 담고, 배운 문법으로 영어 가사를 써 보세요.</p>
      <ol className="join-steps">{['주제 정하기', '한국어 1절', '문법 학습지·퀴즈', '영어 2절', '노래 완성'].map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}</ol>
    </div>
    <section className="card join-card">
      {linkRoom ? <span className="badge">🎵 {linkRoom.name}</span> : null}
      <h2>나의 작사 작업실</h2>
      <div className="segmented" role="tablist" aria-label="시작 방식"><button type="button" role="tab" aria-selected={joinMode === 'join'} className={`tab ${joinMode === 'join' ? 'active' : ''}`} onClick={() => { setJoinMode('join'); setError(null); }}>처음 시작해요</button><button type="button" role="tab" aria-selected={joinMode === 'restore'} className={`tab ${joinMode === 'restore' ? 'active' : ''}`} onClick={() => { setJoinMode('restore'); setError(null); }}>학습 파일 불러오기</button></div>
      {joinMode === 'join' ? <form className="stack" onSubmit={enter}>
        {classInLink ? <div className="notice success">선생님의 수업 링크로 들어왔어요. 학번과 이름만 입력하면 시작해요.</div> : <details className="code-details"><summary>선생님께 받은 수업 링크·설정 코드가 있나요?</summary><label className="field">수업 링크 또는 설정 코드<textarea rows="2" value={code} maxLength={16000} onChange={event => setCode(event.target.value)} placeholder="링크 전체를 붙여 넣으세요. 없으면 비워 두고 개인 작사로 시작해요." /></label></details>}
        <div className="form-grid"><label className="field">학번<input inputMode="numeric" autoComplete="off" value={number} onChange={event => setNumber(event.target.value)} maxLength={20} placeholder="예: 30401" required /></label><label className="field">이름<input autoComplete="name" value={name} onChange={event => setName(event.target.value)} maxLength={30} placeholder="내 이름" required /></label></div>
        <button className="btn primary full lg" disabled={!!busy}>{busy === 'enter' ? '작업실 여는 중…' : '나의 노래 시작하기 →'}</button>
        <p className="small muted">작업은 이 기기의 브라우저에 자동 저장돼요. 선생님께는 마지막 단계에서 결과 파일로 제출해요.</p>
      </form> : <div className="stack"><p className="muted">이전에 저장한 학습 파일(.json)이나 이 앱의 결과 CSV를 선택하면 이어서 작성할 수 있어요.</p><label className="file-drop"><input type="file" accept=".json,.csv,application/json,text/csv" disabled={!!busy} onChange={restoreFile} /><span>📂 파일 선택하기</span><small>JSON 학습 파일 권장 · CSV도 가능</small></label></div>}
      <ErrorMessage error={error} />
    </section>
  </main>;

  const sunoValue = sunoDraft ?? student.sunoUrl ?? '';
  const sunoValid = !tidy(sunoValue) || SUNO.test(tidy(sunoValue));
  const guideLayout = wide && ![STAGE.SHEET, STAGE.QUIZ].includes(view) ? 'side' : 'top';
  const nextBlock = {
    [STAGE.THEME]: !tidy(student.theme) && '주제와 분위기를 한두 문장으로 적어 주세요.',
    [STAGE.KOREAN]: !koReady(student.koreanLyrics) && '한국어 가사를 4줄 이상, 40자 이상 써 주세요.',
    [STAGE.GRAMMAR]: (student.selectedGrammar || []).length < MIN_GRAMMAR && `문법을 ${MIN_GRAMMAR}가지 이상 골라 주세요.`,
    [STAGE.SHEET]: !sheetsDone && '고른 문법의 학습지를 모두 완성하면 열려요.',
    [STAGE.QUIZ]: !quizzesDone && `모든 문법 퀴즈에서 ${QUIZ_PASS}점 이상 받으면 열려요.`,
    [STAGE.ENGLISH]: !enReady(student.englishLyrics) && '영어 가사를 4줄 이상 써 주세요.',
    [STAGE.POLISH]: (!tidy(student.finalLyrics) || !tidy(student.songTitle)) ? '노래 제목과 최종 가사를 채워 주세요.' : !sunoValid && 'Suno 링크 형식을 확인해 주세요.',
  }[view];
  const stepFooter = (next, label) => <div className="step-footer">
    {view > 0 ? <button type="button" className="btn ghost" onClick={() => goTo(view - 1)} disabled={!!busy}>← 이전 단계</button> : <span />}
    <div className="step-next">{nextBlock && <small className="next-hint">{nextBlock}</small>}<button type="button" className="btn primary" disabled={!!busy || (!!nextBlock && !preview)} onClick={() => (next <= student.stage ? goTo(next) : advance(next))}>{busy === 'advance' ? '저장 중…' : label}</button></div>
  </div>;

  const sheetData = sheetUnit && sheetFeedback[sheetUnit.id];
  const sheetResult = sheetUnit && student.sheetResults?.[sheetUnit.id];
  const sheetVals = sheetUnit ? sheetValues(sheetUnit) : [];
  const filled = sheetVals.filter(value => value !== '' && value !== undefined).length;
  const quizData = quizUnit && quizFeedback[quizUnit.id];
  const quizRecord = quizUnit && student.quizResults?.[quizUnit.id];
  const currentQuiz = quizUnit ? quizAnswers[quizUnit.id] || [] : [];
  const answered = quizUnit ? quizUnit.quiz.filter((question, index) => question.type === 'short' ? tidy(currentQuiz[index]) : Number.isInteger(currentQuiz[index]) && currentQuiz[index] >= 0).length : 0;
  const quizLocked = quizUnit && !preview && !student.sheetResults?.[quizUnit.id]?.completed;

  return <main className={`student-shell ${preview ? 'is-preview' : ''}`} ref={topRef}>
    {demo && <section className="mode-banner demo"><div><strong>가상학생 화면 체험</strong><p>예시 데이터이며 이 브라우저에만 저장돼요. 실제 AI는 호출하지 않아요.</p></div><a className="btn small ghost" href="/teacher?demo=1">가상 반 대시보드로 ←</a></section>}
    {preview && <section className="mode-banner preview">
      <div><strong>교사 미리보기 · 학생 시점 체험</strong><p>모든 단계를 자유롭게 오갈 수 있어요. 기록은 학생 기록과 따로 보관되며 제출 파일로 저장되지 않아요.{room?.aiTicket ? ' 이 반의 AI 연결로 실제 AI를 사용해요.' : ''}</p></div>
      <div className="mode-actions">
        <label className="inline-field">예시로 채우기<select value="" disabled={!!busy} onChange={event => { if (event.target.value !== '') previewFill(Number(event.target.value)); }}><option value="">어디까지 채울까요?</option>{STAGES.map((label, index) => <option key={label} value={index}>{index + 1}. {label}{index === 0 ? '만' : '까지 완료'}</option>)}</select></label>
        <button type="button" className="btn small ghost" onClick={previewReset} disabled={!!busy}>처음부터</button>
        <a className="btn small ghost" href="/teacher">대시보드로 ←</a>
      </div>
    </section>}

    <header className="student-bar">
      <div className="student-id"><span className="eyebrow">{room?.name || '나의 작업실'}</span><strong>{student.name}</strong><span className="muted small">{student.number}</span></div>
      <div className={`save-pill ${saveStatus}`} role="status"><span className="status-dot" />{saveStatus === 'saving' ? '저장 중…' : saveStatus === 'unsaved' ? '변경 사항 저장 대기' : saveStatus === 'error' ? '저장 실패 · 파일로 보관하세요' : `자동 저장됨${savedAt ? ` · ${timeLabel(savedAt)}` : ''}`}</div>
      <div className="student-actions"><button type="button" className={`btn small ${filesOpen ? 'primary' : 'ghost'}`} aria-expanded={filesOpen} onClick={() => setFilesOpen(value => !value)}>📁 저장·제출</button><button type="button" className="btn small ghost" onClick={logout} disabled={!!busy}>{preview ? '미리보기 종료' : '나가기'}</button></div>
    </header>

    {filesOpen && <section className="card files-panel" aria-label="저장과 제출">
      <div className="files-grid">
        <div className="file-action"><h3>제출용 결과 CSV</h3><p>가사·문법 학습지·퀴즈 결과가 담겨요. 선생님께 제출하는 파일이에요.</p><button className="btn primary" onClick={exportCsv} disabled={!!busy || preview}>결과 CSV 저장 ↓</button></div>
        <div className="file-action"><h3>학습 파일 (JSON)</h3><p>대화 기록까지 모두 담긴 백업이에요. 다른 기기에서 이어 쓸 때 사용해요.</p><button className="btn" onClick={exportStudyFile} disabled={!!busy || demo || preview}>JSON 저장 ↓</button></div>
        <div className="file-action highlight"><h3>📸 단계 참여 이미지</h3><p>단계별 참여 현황을 카드 이미지로 저장해 패들렛에 올려요.</p><button className="btn primary" onClick={() => { setFilesOpen(false); setImageStep(view); }}>이미지 만들기</button></div>
        <div className="file-action"><h3>파일 불러오기</h3><p>저장해 둔 JSON·CSV로 이어서 작성해요.</p><label className={`btn ${demo || preview ? 'disabled' : ''}`}><input className="sr-only" type="file" accept=".json,.csv,application/json,text/csv" disabled={!!busy || demo || preview} onChange={restoreFile} />파일 선택</label></div>
      </div>
      <small className="muted">기록은 이 기기의 브라우저에만 저장돼요. 브라우저 데이터를 지우면 사라지니, 중요한 순간에는 파일로 보관하세요.</small>
    </section>}
    {!storagePersistent && <div className="notice error" role="alert">브라우저 저장 공간을 사용할 수 없어 화면에만 임시 보관 중이에요. 화면을 닫기 전에 학습 파일을 꼭 저장하세요.</div>}
    {room?.open === false && <div className="notice">불러온 활동이 읽기 전용이에요. 결과를 확인하거나 파일로 보관할 수 있어요.</div>}

    <Stepper stage={student.stage} view={view} busy={busy} free={preview} onSelect={goTo} />
    <ErrorMessage error={error} />
    {conflicted && <section className="card recovery-card"><h2>현재 기기의 내용을 먼저 보관하세요.</h2><p>{conflictMessage}</p><label className="field">현재 기기의 미저장 작업<textarea rows="8" readOnly value={draftText(student)} /></label><div className="row wrap"><button className="btn" onClick={() => copy(draftText(student))}>현재 내용 모두 복사</button><button className="btn primary" disabled={!!busy} onClick={reloadLatest}>최신 기록 불러오기</button></div></section>}

    <div className={`step-layout ${guideLayout === 'side' ? 'with-side' : ''}`}>
      {guideLayout === 'top' && <StepGuide index={view} layout="top" defaultOpen={false} />}
      <section className="card stage-card" ref={stageRef}>
        <div className="stage-heading"><div><span className="eyebrow">STEP {String(view + 1).padStart(2, '0')} / {String(STAGES.length).padStart(2, '0')}</span><h1>{STAGES[view]}</h1></div><button type="button" className="btn photo-btn" data-no-export onClick={() => setImageStep(view)}><span aria-hidden="true">📸</span><span>참여 이미지 저장<small>패들렛 인증용</small></span></button></div>
        <fieldset className="plain-fieldset" disabled={room?.open === false || busy === 'reload' || busy === 'restore-file'}>

        {view === STAGE.THEME && <div className="stack">
          <p className="section-lead">어떤 순간을 노래로 남기고 싶나요?</p>
          <p className="muted">친구, 꿈, 소중한 기억, 요즘의 고민… 정답은 없어요. {hasAi ? '도우미와 이야기하며 장면과 분위기를 좁혀 보세요.' : '떠오르는 장면을 아래에 바로 적어도 좋아요.'}</p>
          {hasAi ? <div className="chat-box"><div className="chat-thread" aria-live="polite"><div className="chat-bubble assistant"><small>작사 도우미</small><p>가사에 담고 싶은 장면 하나를 알려 주세요. 그때의 기분이나 전하고 싶은 말도 좋아요.</p></div>{(student.chat || []).map((message, index) => <div key={index} className={`chat-bubble ${message.role === 'user' ? 'user' : 'assistant'}`}><small>{message.role === 'user' ? '나' : '작사 도우미'}</small><p className="pre-wrap">{message.content}</p></div>)}{busy === 'chat' && <div className="chat-bubble assistant typing" role="status"><span /><span /><span /></div>}<span ref={chatEndRef} /></div>
            <form className="chat-composer" onSubmit={sendChat}><label className="sr-only" htmlFor="theme-chat">도우미에게 할 말</label><input id="theme-chat" value={chatInput} onChange={event => setChatInput(event.target.value)} placeholder="예: 졸업을 앞둔 우리 반에게 하고 싶은 말" maxLength={1000} disabled={!!busy} /><button className="btn primary" disabled={!!busy || !tidy(chatInput)}>보내기</button></form></div>
            : <div className="notice subtle">이 수업은 AI 도우미 없이 진행해요. 오른쪽(또는 위) 예시를 참고해 직접 주제를 정리해 보세요.</div>}
          <label className="field emphasis">내 노래의 주제와 분위기<textarea rows="3" value={student.theme || ''} onChange={event => edit({ theme: event.target.value })} maxLength={500} placeholder="누구에게, 어떤 장면과 마음을, 어떤 분위기로 전하고 싶은지 한두 문장으로 정리해요." /></label>
          {stepFooter(STAGE.KOREAN, "이 주제로 한국어 가사 쓰기 →")}
        </div>}

        {view === STAGE.KOREAN && <div className="stack">
          <p className="section-lead">첫 번째 절은 내 말로 써요.</p>
          <div className="theme-chip"><span className="badge">내 주제</span><span>{student.theme}</span></div>
          <label className="field">1절 · 한국어 가사<textarea className="lyric-editor" rows="10" value={student.koreanLyrics || ''} maxLength={1000} onChange={event => edit({ koreanLyrics: event.target.value })} placeholder={'전하고 싶은 이야기를 한 줄씩 적어 보세요.\n\n장면 → 감정 → 하고 싶은 말의 흐름도 좋아요.'} /></label>
          <LengthMeter text={student.koreanLyrics} language="ko" />
          {stepFooter(STAGE.GRAMMAR, "가사에 어울리는 문법 찾기 →")}
        </div>}

        {view === STAGE.GRAMMAR && <div className="stack">
          <p className="section-lead">내 이야기를 영어로 표현할 도구를 골라요.</p>
          <p className="muted">영어 가사에 써 보고 싶은 문법을 <strong>{MIN_GRAMMAR}~{MAX_GRAMMAR}가지</strong> 골라 주세요. 고른 문법마다 개념 학습지와 10문항 퀴즈를 풀어요.</p>
          <div className="select-bar"><span className={`badge ${(student.selectedGrammar || []).length >= MIN_GRAMMAR ? 'success' : ''}`}>{(student.selectedGrammar || []).length}개 선택 · 최소 {MIN_GRAMMAR}개</span>{hasAi && <button type="button" className="btn small" disabled={!!busy || !tidy(student.koreanLyrics)} onClick={() => ai('recommend')}>{busy === 'recommend' ? '가사와 문법을 연결하는 중…' : '✨ 내 가사로 AI 추천 받기'}</button>}</div>
          {recommendations.length > 0 && <div className="recommendation-list"><h3>내 가사에 먼저 써 보면 좋은 표현</h3>{recommendations.map((recommendation, index) => { const item = curriculum.find(unit => unit.id === recommendation.id); return item ? <div className="recommendation" key={recommendation.id}><span className="recommendation-rank">{index + 1}</span><div><strong>{item.title}</strong><p>{recommendation.reason}</p></div></div> : null; })}</div>}
          {!curriculum.length && <div className="notice" role="status">문법 자료를 불러오고 있어요…</div>}
          <div className="grammar-grid">{curriculum.map(item => { const checked = (student.selectedGrammar || []).includes(item.id); const rank = recommendations.findIndex(rec => rec.id === item.id); const full = !checked && (student.selectedGrammar || []).length >= MAX_GRAMMAR; return <label className={`grammar-card ${checked ? 'selected' : ''} ${full ? 'dim' : ''}`} key={item.id}>
            <div className="grammar-card-top"><span className="lesson-tag">{item.lesson}과{rank >= 0 ? ` · 추천 ${rank + 1}` : ''}</span><input type="checkbox" checked={checked} disabled={!!busy || full} onChange={() => edit({ selectedGrammar: checked ? student.selectedGrammar.filter(id => id !== item.id) : [...(student.selectedGrammar || []), item.id] })} /></div>
            <strong>{item.title}</strong><p>{item.short}</p><code>{item.form}</code>{item.lyricExample && <small className="lyric-hint" lang="en">♪ {item.lyricExample.en}</small>}
          </label>; })}</div>
          {stepFooter(STAGE.SHEET, "개념 학습지로 →")}
        </div>}

        {view === STAGE.SHEET && <div className="stack">
          <p className="section-lead">PPT로 개념을 보고, 학습지의 문법 부분을 채워요.</p>
          <UnitTabs label="학습지를 채울 문법" units={selected} current={sheetUnit} onSelect={setSheetUnitId} status={item => { const result = student.sheetResults?.[item.id]; return { done: Boolean(result?.completed), text: result?.completed ? '완료' : result?.attempts ? `${result.best}%` : '' }; }} />
          {sheetUnit && <div className="sheet-layout" key={sheetUnit.id}>
            <div className="sheet-side"><SlideViewer unit={sheetUnit} /></div>
            <div className="sheet-main">
              <div className="sheet-head"><div><span className="eyebrow">{sheetUnit.lesson}과 학습지</span><h2>{sheetUnit.title}</h2><small className="muted">{sheetUnit.sheet?.source}</small></div><span className={`badge ${sheetResult?.completed ? 'success' : ''}`}>{sheetResult?.completed ? '✓ 완성' : `${filled} / ${countSheetBlanks(sheetUnit)}칸 입력`}</span></div>
              {sheetResult?.legacy && <div className="notice subtle">이전 버전에서 이미 복습을 마친 문법이라 완료로 표시했어요. 원하면 다시 풀어 볼 수 있어요.</div>}
              <SheetForm unit={sheetUnit} values={sheetVals} onChange={(index, value) => changeSheet(sheetUnit, index, value)} results={sheetData && !sheetData.stale ? sheetData.results : null} answerKey={sheetKeys[sheetUnit.id]} disabled={!!busy && busy !== 'sheet'} />
              {sheetData && !sheetData.stale && <div className={`result-banner ${sheetData.completed ? 'success' : ''}`} role="status"><strong>{sheetData.correct} / {sheetData.total}칸 정답</strong><span>{sheetData.completed ? '모든 칸을 맞혔어요! 다음 문법으로 넘어가요.' : '빨간 칸을 고친 뒤 다시 채점하세요. 막히면 정답 보기를 눌러요.'}</span></div>}
              <div className="row wrap sheet-actions">
                <button type="button" className="btn primary" disabled={!!busy} onClick={() => checkSheet(sheetUnit)}>{busy === 'sheet' ? '채점 중…' : sheetResult?.attempts ? '다시 채점하기' : '채점하기'}</button>
                {(sheetResult?.attempts > 0 || preview) && <button type="button" className="btn ghost" disabled={!!busy} onClick={() => sheetKeys[sheetUnit.id] ? setSheetKeys(previous => ({ ...previous, [sheetUnit.id]: null })) : revealSheet(sheetUnit)}>{sheetKeys[sheetUnit.id] ? '정답 숨기기' : '틀린 칸 정답 보기'}</button>}
                {preview && <small className="muted">미리보기에서는 채점 전에도 정답을 볼 수 있어요. 채점하면 틀린 칸 아래에 정답이 표시돼요.</small>}
              </div>
            </div>
          </div>}
          {stepFooter(STAGE.QUIZ, "이해 퀴즈 풀기 →")}
        </div>}

        {view === STAGE.QUIZ && <div className="stack">
          <p className="section-lead">문법마다 10문제! {QUIZ_PASS}점 이상이면 통과예요.</p>
          <UnitTabs label="퀴즈를 풀 문법" units={selected} current={quizUnit} onSelect={setQuizUnitId} status={item => { const result = student.quizResults?.[item.id]; return { done: Boolean(result?.passed), text: result ? `${result.score}점` : '' }; }} />
          {quizUnit && <div className="quiz-area" key={quizUnit.id}>
            <div className="sheet-head"><div><span className="eyebrow">{quizUnit.lesson}과 · 객관식 + 단답형</span><h2>{quizUnit.title}</h2></div><span className={`badge ${quizRecord?.passed ? 'success' : ''}`}>{quizRecord ? `최고 ${quizRecord.score}점 · ${quizRecord.passed ? '통과' : '도전 중'}` : `${answered} / ${quizUnit.quiz.length} 답함`}</span></div>
            {quizLocked ? <div className="notice">이 문법의 <strong>개념 학습지</strong>를 먼저 완성해 주세요. <button type="button" className="text-button" onClick={() => { setSheetUnitId(quizUnit.id); goTo(STAGE.SHEET); }}>학습지로 가기</button></div> : <>
              <details className="mini-review"><summary>핵심 개념 다시 보기</summary><div className="grammar-form"><code>{quizUnit.form}</code></div><ul>{quizUnit.points?.map(point => <li key={point}>{point}</li>)}</ul></details>
              <QuizForm unit={quizUnit} answers={currentQuiz} disabled={!!busy || Boolean(quizData)} feedback={quizData} answerKey={preview ? quizKeys[quizUnit.id] : undefined} onChange={(index, value) => setQuizAnswers(previous => { const next = [...(previous[quizUnit.id] || [])]; next[index] = value; return { ...previous, [quizUnit.id]: next }; })} />
              {quizData && <div id="quiz-result" className={`result-banner ${quizData.passed ? 'success' : ''}`} role="status"><strong>{quizData.score}점</strong><span>{quizData.passed ? '통과했어요! 아래에서 활동지 전체 정답도 확인할 수 있어요.' : `${QUIZ_PASS}점 이상이면 통과예요. 해설을 읽고 다시 풀어 보세요.`}</span></div>}
              <div className="row wrap sheet-actions">
                {!quizData ? <button type="button" className="btn primary" disabled={!!busy || answered < quizUnit.quiz.length} onClick={() => submitQuiz(quizUnit)}>{busy === 'quiz' ? '채점 중…' : answered < quizUnit.quiz.length ? `${quizUnit.quiz.length - answered}문제 남았어요` : '제출하고 채점하기'}</button> : <button type="button" className="btn primary" onClick={() => retryQuiz(quizUnit)}>다시 풀기</button>}
                {preview && !quizData && <button type="button" className="btn ghost" disabled={!!busy} onClick={() => quizKeys[quizUnit.id] ? setQuizKeys(previous => ({ ...previous, [quizUnit.id]: undefined })) : peekQuiz(quizUnit)}>{quizKeys[quizUnit.id] ? '정답 숨기기' : '정답 미리 보기'}</button>}
              </div>
              {(quizRecord?.passed || preview) && <details className="practice-panel" onToggle={event => { if (event.currentTarget.open && !practice[quizUnit.id]) loadPractice(quizUnit); }}><summary>활동지 연습문제 전체 정답 ({quizUnit.worksheet?.count || 0}항목)</summary>{practice[quizUnit.id] ? <ol className="practice-list">{practice[quizUnit.id].map((item, index) => <li key={index}><p>{item.prompt}</p><strong>{item.answer}</strong><small>{item.explanation}</small></li>)}</ol> : <p className="muted" role="status">불러오는 중…</p>}</details>}
            </>}
          </div>}
          {stepFooter(STAGE.ENGLISH, "이제 영어 가사 써 보기 →")}
        </div>}

        {view === STAGE.ENGLISH && <div className="stack">
          <p className="section-lead">두 번째 절은 내가 쓰는 영어로.</p>
          <p className="muted">1절의 마음을 이어, 고른 문법을 활용해 4~8줄로 써 보세요. 한 줄은 4~8단어가 부르기 좋아요.</p>
          <div className="grammar-hints">{selected.map(item => <div className="grammar-hint" key={item.id}><strong>{item.title}</strong><code>{item.form}</code>{item.lyricExample && <small lang="en">예: {item.lyricExample.en}</small>}</div>)}</div>
          <div className="lyric-pair"><div className="lyric-reference"><span className="eyebrow">VERSE 1 · 한국어</span><p className="pre-wrap">{student.koreanLyrics}</p></div><label className="field">VERSE 2 · 영어 가사<textarea className="lyric-editor" rows="10" lang="en" spellCheck value={student.englishLyrics || ''} maxLength={2000} onChange={event => edit({ englishLyrics: event.target.value })} placeholder={'4~8줄의 영어 가사를 직접 써 보세요.\n배운 문법을 하나씩 연결해 봐요.'} /></label></div>
          <LengthMeter text={student.englishLyrics} language="en" />
          {hasAi && <div className="ai-row"><button type="button" className="btn" disabled={!!busy || !tidy(student.englishLyrics)} onClick={() => ai('feedback')}>{busy === 'feedback' ? '가사를 읽고 있어요…' : '✨ AI에게 문법·표현 점검받기'}</button><small className="muted">대신 써 주지 않고, 고칠 곳을 알려 줘요.</small></div>}
          {aiResult.feedback && <div className="ai-feedback"><span className="eyebrow">WRITING FEEDBACK</span><p className="pre-wrap">{aiResult.feedback}</p></div>}
          {stepFooter(STAGE.POLISH, "노래에 맞게 다듬기 →")}
        </div>}

        {view === STAGE.POLISH && <div className="stack">
          <p className="section-lead">내 문장에 리듬을 입혀요.</p>
          <label className="field">노래 제목<input value={student.songTitle || ''} maxLength={100} onChange={event => edit({ songTitle: event.target.value })} placeholder="내 노래에 이름을 붙여 주세요" /></label>
          <section className="style-box"><div className="style-box-head"><h3>🎹 음악 스타일 고르기 · Suno Styles</h3><button type="button" className="btn small ghost" disabled={!tidy(student.musicStyle)} onClick={() => copy(student.musicStyle)}>스타일 복사</button></div>
            <StylePicker value={student.musicStyle || ''} disabled={!!busy} onChange={musicStyle => edit({ musicStyle })} />
            <label className="field">완성된 Style 문장 · 직접 고쳐 써도 돼요<textarea rows="2" className="style-output" lang="en" value={student.musicStyle || ''} maxLength={1000} onChange={event => edit({ musicStyle: event.target.value })} placeholder="위에서 칩을 고르면 자동으로 채워져요." /></label>
          </section>
          <div className="row wrap"><button type="button" className="btn" disabled={!!busy} onClick={() => { if (!tidy(student.finalLyrics) || window.confirm('현재 편집 중인 최종 가사를 원본 1·2절로 바꿀까요?')) edit({ finalLyrics: songText(student) }); }}>내 1·2절 불러오기</button>{hasAi && <button type="button" className="btn" disabled={!!busy || !enReady(student.englishLyrics)} onClick={() => ai('polish')}>{busy === 'polish' ? '리듬을 살펴보는 중…' : '✨ 가사 다듬기 3가지 제안'}</button>}</div>
          {aiResult.polish && <div className="ai-feedback"><span className="eyebrow">RHYTHM IDEAS</span><p className="pre-wrap">{aiResult.polish}</p><small className="muted">내 뜻이 유지되는지 살펴보고, 마음에 드는 부분만 직접 반영하세요.</small></div>}
          <label className="field">최종 가사 · Lyrics<textarea className="lyric-editor tall" rows="16" value={student.finalLyrics || ''} maxLength={5000} onChange={event => edit({ finalLyrics: event.target.value })} placeholder={songText(student)} /><small className="muted">[Verse 1] 아래에 한국어, [Verse 2] 아래에 영어를 넣어요.</small></label>
          {hasAi && <details className="rhyme-tool"><summary>끝말이 고민될 때 · 라임 도우미</summary><div className="chat-composer"><label className="sr-only" htmlFor="rhyme-word">라임을 찾을 단어</label><input id="rhyme-word" value={rhymeWord} maxLength={100} onChange={event => setRhymeWord(event.target.value)} placeholder="한국어 또는 영어 단어" /><button type="button" className="btn" disabled={!!busy || !tidy(rhymeWord)} onClick={() => ai('rhyme', tidy(rhymeWord))}>라임 찾기</button></div>{aiResult.rhyme && <p className="pre-wrap">{aiResult.rhyme.replace(/\*\*/g, '')}</p>}</details>}
          <details className="suno-guide"><summary>Suno에서 내 노래 만들기 (선택)</summary><ol><li><a href="https://suno.com/create" target="_blank" rel="noreferrer">Suno Create</a>에서 가사를 직접 입력하는 화면(Custom)을 열어요. 무료 계정은 v6-mini 모델을 써요.</li><li><strong>Lyrics</strong>에 최종 가사, <strong>Styles</strong>에 위에서 고른 스타일, <strong>Title</strong>에 제목을 붙여 넣어요.</li><li>부르는 노래를 만들려면 Instrumental을 끈 상태로 Create를 눌러요.</li><li>완성되면 공유 링크를 아래에 붙여 넣어요.</li></ol><p className="small muted">2026년 11월 기준 안내예요. 앱 업데이트에 따라 메뉴 이름과 위치가 다를 수 있어요.</p><div className="row wrap"><button type="button" className="btn small" disabled={!tidy(student.finalLyrics)} onClick={() => copy(student.finalLyrics)}>가사 복사</button><button type="button" className="btn small" disabled={!tidy(student.musicStyle)} onClick={() => copy(student.musicStyle)}>스타일 복사</button><button type="button" className="btn small" disabled={!tidy(student.songTitle)} onClick={() => copy(student.songTitle)}>제목 복사</button></div></details>
          <label className="field">완성한 노래 링크 · 선택<input type="url" inputMode="url" value={sunoValue} maxLength={500} onChange={event => { const value = event.target.value; setSunoDraft(value); if (!tidy(value) || SUNO.test(tidy(value))) edit({ sunoUrl: tidy(value) }); }} placeholder="https://suno.com/song/…" /><small className={sunoValid ? 'muted' : 'error-text'}>{sunoValid ? '링크가 없어도 가사 작품을 먼저 제출할 수 있어요.' : 'Suno의 /song/ 또는 /s/ 공유 링크를 끝까지 붙여 넣어 주세요.'}</small></label>
          {stepFooter(STAGE.SUBMIT, "제출 파일 준비하기 →")}
        </div>}

        {view === STAGE.SUBMIT && <div className="stack">
          <div className="submitted-hero"><span className="completion-mark" aria-hidden="true">♫</span><span className="eyebrow">MY GRAMMAR SONG</span><h2>{student.songTitle || '나의 노래'}</h2><p>내 이야기와 영어가 만나, 하나의 작품이 되었어요.</p></div>
          <div className="submission-meta"><span>{student.number} {student.name}</span><span>{room?.name}</span><span>문법 {selected.length}가지 완료</span></div>
          <div className="score-table">{selected.map(item => <div key={item.id}><strong>{item.title}</strong><span>학습지 {student.sheetResults?.[item.id]?.completed ? '✓' : '—'}</span><span>퀴즈 {student.quizResults?.[item.id]?.score ?? '—'}점</span></div>)}</div>
          <div className="lyric-final"><p className="pre-wrap">{student.finalLyrics}</p></div>
          <p><strong>음악 스타일</strong><br /><span className="muted">{student.musicStyle || '직접 선택한 스타일'}</span></p>
          {student.sunoUrl && <a className="btn" href={/^https:\/\//.test(student.sunoUrl) ? student.sunoUrl : undefined} target="_blank" rel="noreferrer">완성한 노래 듣기 ↗</a>}
          <div className="submit-box" data-no-export><h3>선생님께 제출하기</h3><ol><li><strong>결과 CSV 저장</strong> 버튼을 눌러 파일을 받아요.</li><li>선생님이 안내한 곳(클래스룸 등)에 파일을 올려요.</li><li>내용을 고쳤다면 새 파일을 다시 제출해요.</li></ol><div className="row wrap"><button type="button" className="btn primary lg" disabled={!!busy || preview} onClick={exportCsv}>제출용 결과 CSV 저장 ↓</button><button type="button" className="btn" disabled={!!busy} onClick={() => setImageStep(STAGE.SUBMIT)}>📸 작품 이미지 저장</button><button type="button" className="btn" disabled={!!busy || demo || preview} onClick={exportStudyFile}>JSON 백업 ↓</button><button type="button" className="btn ghost" onClick={() => copy(student.finalLyrics)}>가사 복사</button></div>{preview && <small className="muted">교사 미리보기에서는 제출 파일을 만들지 않아요.</small>}</div>
          <div className="step-footer"><button type="button" className="btn ghost" onClick={() => goTo(STAGE.POLISH)} disabled={!!busy}>← 가사·링크 수정</button><span /></div>
        </div>}
        </fieldset>
      </section>
      {guideLayout === 'side' && <StepGuide index={view} layout="side" defaultOpen />}
    </div>
    {imageStep !== null && <ProgressImageDialog student={student} room={room} units={selected} initialStep={imageStep} free={preview} notify={notify} onClose={() => setImageStep(null)} />}
    <footer className="student-footer"><span>Grammar Song Maker</span><span>내가 쓰고, 배우고, 노래하는 영어</span></footer>
  </main>;
}
