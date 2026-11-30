import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isPreviewMode, studentToken } from './api.js';
import { getTeacherSession, remoteApi } from './session.js';
import { copyText } from './exports.js';
import { usePresence } from './presence.js';
import { STAGES, STAGE, LAST_STAGE, MIN_GRAMMAR, MAX_GRAMMAR, CHAT_MIN_TURNS, CHAT_TURN_BLOCK, CHAT_MAX_TURNS, chatLimitOf, chatTurnsOf, stageLimitOf } from '../shared/stages.js';
import { QUIZ_PASS } from '../shared/grading.js';
import { grammarCheckState, normalizeLyrics, lyricsHash } from '../shared/grammar-check.js';
import { buildSong, songLines, estimateSeconds, formatDuration } from '../shared/song.js';
import { ProgressImageDialog } from './ProgressImage.jsx';
import { tidy, lyricLines, useWide, ErrorMessage, LengthMeter, StylePicker, Stepper, StepGuide, QuizForm, UnitTabs, useSelectedUnits } from './StudentParts.jsx';
import { ConceptDeck, TopicPicker, TOPIC_QUESTIONS, CoachPanel, SunoLaunch, ReturnNotice, ChatModePicker, CHAT_MODE_OPTIONS, PolishCards, SunoMobileGuide, RhymeView, RhymeLegend, SongPlan, HelpModePicker, ScaffoldPanel } from './LearningParts.jsx';

const timeLabel = value => value ? new Date(value).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
const songText = student => buildSong(student);
const failure = error => ({ message: error?.message || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: error?.code, requestId: error?.requestId });
const conflictMessage = '다른 창에서 저장된 내용이 있어요. 새로 불러오기 전에 지금 내용을 복사해 두세요.';
const SUNO = /^https:\/\/(?:www\.)?suno\.com\/(?:s\/|song\/)[A-Za-z0-9_-]+(?:[/?#][^\s]*)?$/;
const draftText = student => `Grammar Song Maker\n${student?.number || ''} ${student?.name || ''}\n\n[주제]\n${student?.theme || ''}\n\n[1절 · 한국어]\n${student?.koreanLyrics || ''}\n\n[2절 · 영어]\n${student?.englishLyrics || ''}\n\n[후렴]\n${student?.chorus || ''}\n\n[제목]\n${student?.songTitle || ''}\n\n[음악 스타일]\n${student?.musicStyle || ''}\n\n[최종 가사]\n${student?.finalLyrics || ''}`;
const koReady = text => lyricLines(text).length >= 4 && lyricLines(text).length <= 16 && tidy(text).length >= 40 && tidy(text).length <= 1000;
const enReady = text => lyricLines(text).length >= 4 && lyricLines(text).length <= 16 && tidy(text).length >= 20;
const urlCode = () => (new URLSearchParams(window.location.search).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const CHECK_HINT = {
  none: '‘문법 점검받기’를 통과하면 열려요.',
  retry: '✗ 줄을 고치고 다시 점검받아요.',
  edited: '고친 가사로 다시 점검받아요.',
  changed: '문법이 바뀌었어요. 다시 점검받아요.',
};

function JoinScreen({ initialCode, busy, error, onJoin, switching, onKeep }) {
  const [code, setCode] = useState(initialCode || '');
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [roomName, setRoomName] = useState('');
  useEffect(() => {
    if (code.length < 6) { setRoomName(''); return undefined; }
    let active = true;
    const timer = setTimeout(() => { remoteApi('joinInfo', { code }).then(data => { if (active) setRoomName(data.room?.name || ''); }).catch(() => { if (active) setRoomName(''); }); }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [code]);
  const submit = event => { event.preventDefault(); onJoin({ code: tidy(code), number: tidy(number), name: tidy(name) }); };
  return <main className="student-shell join-shell">
    <div className="join-intro">
      <span className="eyebrow">MY WORDS, MY SONG</span>
      <h1>나의 이야기가<br /><span className="text-purple">노래가 되는 시간.</span></h1>
      <p className="muted">한국어 1절 + 영어 2절로 내 노래 만들기</p>
      <ol className="join-steps">{['주제 찾기', '한국어 1절', '문법 개념·퀴즈', '영어 2절 · 문법 점검', 'Suno로 노래 완성'].map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}</ol>
    </div>
    <section className="card join-card">
      {switching && <div className="notice"><p>이 기기에는 <b>{switching.room?.name}</b> 작업실({switching.number} {switching.name})이 열려 있어요.</p><button type="button" className="btn small" onClick={onKeep}>지금 작업실로 계속하기 →</button></div>}
      <h2>나의 작사 작업실</h2>
      <form className="stack" onSubmit={submit}>
        <label className="field">참여 코드<input className="code-input" value={code} onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))} placeholder="예: K7P3QX" autoCapitalize="characters" autoComplete="off" spellCheck={false} required />{roomName ? <small className="success-text">🎵 {roomName}</small> : <small className="muted">QR로 들어오면 자동으로 채워져요.</small>}</label>
        <div className="form-grid"><label className="field">학번(반번호)<input inputMode="numeric" autoComplete="off" value={number} onChange={event => setNumber(event.target.value)} maxLength={20} placeholder="예: 30401" required /></label><label className="field">이름<input autoComplete="name" value={name} onChange={event => setName(event.target.value)} maxLength={30} placeholder="내 이름" required /></label></div>
        <button className="btn primary full lg" disabled={busy}>{busy ? '작업실 여는 중…' : '입장하기 →'}</button>
        <p className="small muted">다른 기기에서도 <b>같은 코드·학번·이름</b>이면 이어서 해요.</p>
      </form>
      <ErrorMessage error={error} />
    </section>
  </main>;
}

export default function Student({ notify = () => {} }) {
  const preview = isPreviewMode();
  const wide = useWide();
  const [gate, setGate] = useState(preview ? 'checking' : 'open');
  const [student, setStudent] = useState(null);
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(null);
  const [joinCode, setJoinCode] = useState(() => urlCode());
  const [view, setView] = useState(0);
  const [curriculum, setCurriculum] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');
  const [saveStatus, setSaveStatus] = useState('saved');
  const [savedAt, setSavedAt] = useState(null);
  const [editVersion, setEditVersion] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [pendingChat, setPendingChat] = useState('');
  const [themeFlash, setThemeFlash] = useState(false);
  const [recommendations, setRecommendations] = useState([]);
  const [conceptUnitId, setConceptUnitId] = useState('');
  const [quizUnitId, setQuizUnitId] = useState('');
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizFeedback, setQuizFeedback] = useState({});
  const [quizKeys, setQuizKeys] = useState({});
  const [practice, setPractice] = useState({});
  const [aiResult, setAiResult] = useState({});
  const [rhymeWord, setRhymeWord] = useState('');
  const [sunoDraft, setSunoDraft] = useState(null);
  const [conflicted, setConflicted] = useState(false);
  const [imageStep, setImageStep] = useState(null);
  const [polish, setPolish] = useState(null);
  const [chorusIdeas, setChorusIdeas] = useState(null);
  const [returnInfo, setReturnInfo] = useState(null);
  const finishedRef = useRef(false);
  const [aiTrouble, setAiTrouble] = useState(false);
  const [skipRec, setSkipRec] = useState(false);
  const [nudge, setNudge] = useState('');
  const conceptTabsRef = useRef(null);
  const quizTabsRef = useRef(null);
  const conflictRef = useRef(false);
  const studentRef = useRef(null);
  const pendingRef = useRef({});
  const queueRef = useRef(Promise.resolve());
  const aliveRef = useRef(true);
  const stageRef = useRef(null);
  const chatEndRef = useRef(null);
  const topRef = useRef(null);
  const themeRef = useRef(null);

  const presence = usePresence({
    enabled: Boolean(student),
    send: (state, options) => api('heartbeat', { state }, options),
    onReturn: info => { if (!finishedRef.current) setReturnInfo(info); },
  });
  const presenceState = () => presence.stateRef.current === 'hidden' ? 'hidden' : 'active';

  const installStudent = useCallback((next, nextRoom, options = {}) => {
    if (!next || !aliveRef.current) return;
    const merged = { ...next, ...pendingRef.current };
    studentRef.current = merged;
    setStudent(merged);
    if (Array.isArray(next.recommendations)) setRecommendations(next.recommendations);
    if (nextRoom) setRoom(nextRoom);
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
        const result = await api('saveProgress', { patch: snapshot, state: presenceState(), ...(Object.keys(snapshot).length ? { expectedRevision: studentRef.current.revision || 0 } : {}) });
        for (const key of Object.keys(snapshot)) if (pendingRef.current[key] === snapshot[key]) delete pendingRef.current[key];
        installStudent(result.student);
        setSaveStatus(Object.keys(pendingRef.current).length ? 'unsaved' : 'saved');
        setSavedAt(Date.now());
        return result;
      } catch (caught) {
        setSaveStatus('error');
        if (caught.code === 'PROGRESS_CONFLICT') { conflictRef.current = true; setConflicted(true); throw Object.assign(new Error(conflictMessage), { code: caught.code, requestId: caught.requestId }); }
        throw caught;
      }
    };
    const result = queueRef.current.catch(() => {}).then(operation);
    queueRef.current = result.catch(() => {});
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        } else if (!studentToken.get()) return;
        const data = await api('studentMe');
        if (!aliveRef.current) return;
        const code = urlCode();
        if (!preview && code && data.room?.code !== code) { setSwitching({ room: data.room, number: data.student.number, name: data.student.name, data }); return; }
        installStudent(data.student, data.room, { navigate: true });
        setSavedAt(Date.now());
      } catch (caught) {
        if (aliveRef.current && caught.code !== 'NOT_JOINED') setError(failure(caught));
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
    if (!student?.id || conflicted || !Object.keys(pendingRef.current).length) return undefined;
    const timer = setTimeout(() => { save().catch(caught => setError(failure(caught))); }, 2000);
    return () => clearTimeout(timer);
  }, [editVersion, student?.id, conflicted, save]);

  useEffect(() => {
    const flush = () => { if (document.hidden && Object.keys(pendingRef.current).length && studentRef.current) save().catch(() => {}); };
    const warnBeforeLeave = event => { if (Object.keys(pendingRef.current).length) { event.preventDefault(); event.returnValue = ''; } };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('beforeunload', warnBeforeLeave); };
  }, [save]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [student?.chat?.length, pendingChat]);

  const selected = useSelectedUnits(curriculum, student?.selectedGrammar);
  const conceptUnit = selected.find(item => item.id === conceptUnitId) || selected.find(item => !(student?.conceptSeen || []).includes(item.id)) || selected[0];
  const quizUnit = selected.find(item => item.id === quizUnitId) || selected.find(item => !student?.quizResults?.[item.id]?.passed) || selected[0];
  const conceptsDone = selected.length > 0 && selected.every(item => (student?.conceptSeen || []).includes(item.id));
  const quizzesDone = selected.length > 0 && selected.every(item => student?.quizResults?.[item.id]?.passed);
  const hasAi = Boolean(room?.hasAi);
  const stageLimit = preview ? LAST_STAGE : stageLimitOf(room, student);
  const waitingForTeacher = Boolean(student) && !preview && student.stage >= stageLimit && student.stage < LAST_STAGE;
  useEffect(() => {
    if (!waitingForTeacher) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await api('studentMe');
        if (!aliveRef.current) return;
        if (data.room) setRoom(data.room);
        const fresh = { stageUnlock: data.student?.stageUnlock, helpMode: data.student?.helpMode };
        studentRef.current = { ...studentRef.current, ...fresh };
        setStudent(previous => previous && ({ ...previous, ...fresh }));
      } catch { /* try again on the next tick */ }
    }, 20000);
    return () => clearInterval(timer);
  }, [waitingForTeacher]);
  const checkState = grammarCheckState(student || {});

  async function run(label, callback) {
    setBusy(label); setError(null);
    try { return await callback(); }
    catch (caught) { setError(failure(caught)); return null; }
    finally { setBusy(''); }
  }
  const goTo = index => { setView(index); setError(null); topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  async function join(payload) {
    await run('enter', async () => {
      const data = await remoteApi('join', payload);
      studentToken.set(data.token);
      pendingRef.current = {}; conflictRef.current = false; setConflicted(false); setSwitching(null);
      const url = new URL(window.location.href); if (data.room?.code) url.searchParams.set('code', data.room.code); window.history.replaceState(null, '', url);
      installStudent(data.student, data.room, { navigate: true });
      setSavedAt(Date.now()); setSaveStatus('saved');
      notify(data.created ? '작업실을 만들었어요!' : `다시 왔어요, ${data.student.name}!`, 'success');
    });
  }
  function keepCurrent() {
    const data = switching?.data; if (!data) return;
    const url = new URL(window.location.href); url.searchParams.set('code', data.room.code); window.history.replaceState(null, '', url);
    setSwitching(null); installStudent(data.student, data.room, { navigate: true });
  }

  async function advance(next) {
    await run('advance', async () => {
      let result;
      try { result = await save({ stage: next }); }
      catch (caught) {
        if (caught.code === 'STAGE_LOCKED') { try { const data = await api('studentMe'); if (data.room) setRoom(data.room); } catch { /* ignore */ } }
        throw caught;
      }
      if (result) {
        goTo(result.student.stage);
        let hinted = false;
        try { hinted = sessionStorage.getItem('gsm-photo-hint') === '1'; sessionStorage.setItem('gsm-photo-hint', '1'); } catch { /* ignore */ }
        if (!hinted) notify(`‘${STAGES[next - 1]}’ 완료! 📸 버튼으로 참여 이미지를 저장할 수 있어요.`, 'success');
      }
    });
  }

  async function ai(mode, input) {
    return run(mode, async () => {
      await save();
      let data;
      try { data = await api('ai', { mode, state: presenceState(), ...(input ? { input } : {}) }); }
      catch (caught) { if (/^(AI_|API_)/.test(caught.code || '')) setAiTrouble(true); throw caught; }
      if (mode === 'recommend') {
        setRecommendations(data.recommendations || []); if (data.student) installStudent(data.student);
        setTimeout(() => document.getElementById('rec-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      }
      else if (mode === 'polish') setPolish({ versions: data.versions || [], original: data.original || '', applied: null, before: null });
      else if (mode === 'chorus') setChorusIdeas(data.options || []);
      else if (mode === 'scaffold') { if (data.student) installStudent(data.student); notify('빈칸에 알맞은 말을 골라 보세요.', 'success'); }
      else setAiResult(previous => ({ ...previous, [mode]: data.text }));
      return data;
    });
  }

  async function sendChat(text) {
    const message = tidy(text);
    if (!message || busy) return;
    setChatInput(''); setPendingChat(message);
    await run('chat', async () => {
      await save();
      let data;
      try { data = await api('ai', { mode: 'chat', input: message, state: presenceState() }); }
      catch (caught) { if (/^(AI_|API_)/.test(caught.code || '')) setAiTrouble(true); throw caught; }
      installStudent(data.student);
      if (data.themeFilled) {
        notify('주제와 분위기를 채웠어요. 고쳐도 돼요.', 'success');
        setThemeFlash(true); setTimeout(() => setThemeFlash(false), 2400);
        setTimeout(() => themeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
      }
    });
    setPendingChat('');
  }
  async function restartChat() {
    if (!window.confirm(`지금까지의 대화${student.themeAuto ? '와 대화로 채운 주제' : ''}를 지우고 처음부터 다시 이야기할까요? 대화 스타일도 다시 고를 수 있어요.`)) return;
    await run('restart', async () => {
      await save({ chat: [], chatOptions: [], chatMode: '', chatTurns: 0, chatLimit: CHAT_TURN_BLOCK, ...(student.themeAuto ? { theme: '', themeAuto: false } : {}) });
      setChatInput('');
      notify('대화를 새로 시작해요. 대화 스타일과 소재를 다시 골라 보세요.', 'success');
    });
  }
  async function extendChat() {
    await run('extend', async () => {
      await save({ chatLimit: Math.min(CHAT_MAX_TURNS, chatLimitOf(student) + CHAT_TURN_BLOCK) });
      notify(`좋아요, ${CHAT_TURN_BLOCK}번 더 이야기할 수 있어요.`, 'success');
      setTimeout(() => document.getElementById('theme-chat')?.focus(), 80);
    });
  }
  function finishChat() {
    setTimeout(() => themeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    setThemeFlash(true); setTimeout(() => setThemeFlash(false), 2400);
    notify('대화를 마무리했어요. 아래 주제를 확인하고 다음 단계로 가요.', 'success');
  }
  async function pickMode(chatMode) {
    await run('mode', async () => { await save({ chatMode }); });
  }
  function applyPolish(index) {
    const version = polish?.versions?.[index];
    if (!version) return;
    setPolish(previous => ({ ...previous, applied: index, before: previous.before ?? (student.finalLyrics || '') }));
    edit({ finalLyrics: version.lyrics });
    notify(`‘${version.label}’ 버전을 최종 가사에 넣었어요.`, 'success');
  }
  function undoPolish() {
    if (polish?.before === null || polish?.before === undefined) return;
    edit({ finalLyrics: polish.before });
    setPolish(previous => ({ ...previous, applied: null, before: null }));
    notify('바꾸기 전 가사로 되돌렸어요.', 'info');
  }
  function buildFinal() {
    const next = songText(studentRef.current || student);
    if (tidy(student.finalLyrics) && tidy(student.finalLyrics) !== next && !window.confirm('지금 최종 가사를 6단계 구성대로 새로 만들까요? (고친 내용은 사라져요)')) return;
    edit({ finalLyrics: next });
    setPolish(null);
    notify('최종 가사를 만들었어요.', 'success');
  }
  function pickTopic(topic) {
    if (hasAi) { sendChat(`‘${topic.label}’에 대한 노래를 만들고 싶어요.`); return; }
    if (!tidy(student.theme)) edit({ theme: `${topic.label}에 관한 노래 — `, themeAuto: false });
    setTimeout(() => themeRef.current?.querySelector('textarea')?.focus(), 50);
  }

  async function copy(value) {
    try { await copyText(value); notify('복사했어요.', 'success'); return true; }
    catch { notify('복사하지 못했어요. 텍스트를 길게 눌러 직접 복사해 주세요.', 'error'); return false; }
  }
  async function logout() {
    await run('logout', async () => {
      if (studentRef.current && Object.keys(pendingRef.current).length) {
        try { await save(); } catch (caught) { if (!window.confirm('아직 저장하지 못한 내용이 있어요. 그래도 나갈까요?')) throw caught; }
      }
      if (preview) { window.location.assign('/teacher'); return; }
      try { await api('heartbeat', { state: 'left' }); } catch { /* leaving anyway */ }
      const code = room?.code || '';
      studentToken.clear();
      studentRef.current = null; pendingRef.current = {}; conflictRef.current = false;
      setStudent(null); setRoom(null); setError(null); setSunoDraft(null); setConflicted(false); setJoinCode(code);
      notify('나갔어요. 이어서 하려면 같은 참여 코드·학번·이름으로 다시 들어오세요.', 'info');
    });
  }
  async function reloadLatest() {
    if (!window.confirm('저장하지 못한 입력을 최신 기록으로 바꿉니다. 지금 내용을 복사해 두었나요?')) return;
    await run('reload', async () => {
      await queueRef.current;
      const data = await api('studentMe');
      pendingRef.current = {}; conflictRef.current = false; setConflicted(false); setSunoDraft(null);
      installStudent(data.student, data.room, { navigate: true });
      setSaveStatus('saved'); setSavedAt(Date.now());
      notify('가장 최근에 저장한 기록을 불러왔어요.', 'success');
    });
  }
  const markConceptSeen = useCallback(id => {
    const seen = studentRef.current?.conceptSeen || [];
    if (seen.includes(id)) return;
    setConceptUnitId(id);
    edit({ conceptSeen: [...seen, id] });
    save().catch(caught => setError(failure(caught)));
    const title = curriculum.find(unit => unit.id === id)?.title;
    const nextId = (studentRef.current?.selectedGrammar || []).find(other => other !== id && !seen.includes(other));
    const nextTitle = curriculum.find(unit => unit.id === nextId)?.title;
    notify(nextTitle ? `‘${title}’ 개념 완료 ✓ 위에서 ‘${nextTitle}’을 눌러 이어서 봐요.` : `‘${title}’ 개념을 끝까지 봤어요. ✓ 이제 이해 퀴즈로 가요.`, 'success');
    if (nextId) { setNudge(nextId); setTimeout(() => conceptTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 900); }
  }, [edit, save, curriculum, notify]);

  async function submitQuiz(unit) {
    await run('quiz', async () => {
      await save();
      const answers = unit.quiz.map((question, index) => quizAnswers[unit.id]?.[index] ?? -1);
      const data = await api('submitQuiz', { grammarId: unit.id, answers, state: presenceState() });
      setQuizUnitId(unit.id);
      setQuizFeedback(previous => ({ ...previous, [unit.id]: data }));
      installStudent(data.student);
      notify(data.passed ? `${unit.title} 퀴즈 통과! (${data.score}점)` : `${data.score}점이에요. 해설을 읽고 다시 도전해 보세요.`, data.passed ? 'success' : 'info');
      const nextId = data.passed && (data.student.selectedGrammar || []).find(id => id !== unit.id && !data.student.quizResults?.[id]?.passed);
      if (nextId) { setNudge(nextId); setTimeout(() => quizTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300); }
      else window.requestAnimationFrame(() => document.getElementById('quiz-result')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    });
  }
  function retryQuiz(unit) { setQuizAnswers(previous => ({ ...previous, [unit.id]: [] })); setQuizFeedback(previous => ({ ...previous, [unit.id]: null })); }
  async function loadPractice(unit) {
    await run('practice', async () => { const data = await api('worksheetAnswers', { grammarId: unit.id }); setPractice(previous => ({ ...previous, [unit.id]: data.items })); });
  }
  async function coach() {
    await run('coach', async () => {
      await save();
      const data = await api('ai', { mode: 'coach', state: presenceState() });
      installStudent(data.student);
      if (data.unchanged) notify('가사가 그대로라 결과도 그대로예요. ✗ 표시된 줄을 고친 뒤 다시 점검받아요.', 'info');
      else notify(data.round.passed ? '고른 문법을 모두 바르게 썼어요! 다음 단계로 갈 수 있어요.' : '✗ 표시된 줄만 고치면 돼요.', data.round.passed ? 'success' : 'info');
    });
  }
  async function askLine(line, question) {
    const data = await run('coach', async () => {
      await save();
      const result = await api('ai', { mode: 'ask', line, input: question, state: presenceState() });
      installStudent(result.student);
      return result;
    });
    return Boolean(data);
  }
  function applyScaffold(text) {
    if (tidy(student.englishLyrics) && tidy(student.englishLyrics) !== tidy(text) && !window.confirm('지금 쓴 영어 가사를 빈칸 채운 가사로 바꿀까요?')) return;
    edit({ englishLyrics: text });
    notify('영어 2절에 넣었어요. 이제 ‘문법 점검받기’를 눌러요.', 'success');
    setTimeout(() => document.querySelector('.coach')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  }
  function replaceEnglishLine(oldLine, newLine) {
    const rows = String(student.englishLyrics || '').split('\n');
    const at = rows.findIndex(row => normalizeLyrics(row) === normalizeLyrics(oldLine));
    if (at < 0) { notify('그 줄을 찾지 못했어요. 위 영어 가사 칸에서 직접 고쳐 주세요.', 'error'); return; }
    rows[at] = newLine;
    edit({ englishLyrics: rows.join('\n') });
    notify('고친 줄을 가사에 넣었어요. ‘다시 점검받기’를 눌러 확인해요.', 'success');
  }
  async function previewFill(target) {
    await run('fill', async () => {
      await queueRef.current; pendingRef.current = {};
      const data = await api('previewFill', { stage: target });
      installStudent(data.student, data.room, { navigate: true });
      setView(target);
      setQuizFeedback({}); setQuizKeys({}); setAiResult({}); setPolish(null); setSunoDraft(null);
      setQuizAnswers(data.quizKeys || {}); setConceptUnitId(''); setQuizUnitId('');
      notify(`${target + 1}. ${STAGES[target]}까지 예시로 채웠어요.${target < STAGES.length - 1 ? ' 이후 단계는 비워 두었어요.' : ''}`, 'success');
    });
  }
  async function previewReset() {
    if (!window.confirm('미리보기 기록을 모두 지우고 처음부터 시작할까요?')) return;
    await run('reset', async () => {
      const data = await api('previewReset'); pendingRef.current = {};
      installStudent(data.student, null, { navigate: true });
      setQuizFeedback({}); setQuizAnswers({}); setQuizKeys({}); setAiResult({}); setRecommendations([]);
      notify('미리보기를 처음 상태로 되돌렸어요.', 'success');
    });
  }
  async function peekQuiz(unit) {
    await run('peek', async () => { const data = await api('quizAnswers', { grammarId: unit.id }); setQuizKeys(previous => ({ ...previous, [unit.id]: data.answers })); });
  }

  if (gate === 'locked') return <main className="student-shell narrow-shell"><section className="card stack center-card"><span className="eyebrow">TEACHER PREVIEW</span><h1>교사 로그인이 필요해요</h1><p className="muted">학생 화면 미리보기는 교사 대시보드에 로그인한 상태에서 열 수 있어요.</p><a className="btn primary" href="/teacher">교사 대시보드로 이동</a></section></main>;
  if (loading && (gate === 'checking' || studentToken.get() || preview)) return <main className="student-shell narrow-shell"><div className="card loading-state" role="status"><span className="spinner" aria-hidden="true" />작업실을 여는 중이에요…</div></main>;
  if (!student) return <JoinScreen initialCode={joinCode} busy={busy === 'enter'} error={error} onJoin={join} switching={switching} onKeep={keepCurrent} />;

  const sunoValue = sunoDraft ?? student.sunoUrl ?? '';
  const sunoValid = !tidy(sunoValue) || SUNO.test(tidy(sunoValue));
  const guideLayout = wide && ![STAGE.SHEET, STAGE.QUIZ, STAGE.ENGLISH].includes(view) ? 'side' : 'top';
  const grammarOpen = !hasAi || preview || skipRec || recommendations.length > 0 || (student.selectedGrammar || []).length > 0;
  const turns = chatTurnsOf(student);
  const turnLimit = chatLimitOf(student);
  const atLimit = hasAi && turns >= turnLimit;
  const blockStart = turnLimit - CHAT_TURN_BLOCK;
  const chatMode = CHAT_MODE_OPTIONS.find(mode => mode.id === student.chatMode) || CHAT_MODE_OPTIONS[1];
  const blocks = {
    [STAGE.THEME]: hasAi && !aiTrouble && turns < CHAT_MIN_TURNS ? `${CHAT_MIN_TURNS}번 이상 이야기해요 (${turns}/${CHAT_MIN_TURNS})` : !tidy(student.theme) && '주제를 적어 주세요.',
    [STAGE.KOREAN]: !koReady(student.koreanLyrics) && '4줄 이상, 40자 이상 써요.',
    [STAGE.GRAMMAR]: !grammarOpen ? '먼저 AI 추천을 받아요.' : (student.selectedGrammar || []).length < MIN_GRAMMAR && `${MIN_GRAMMAR}개 이상 골라요.`,
    [STAGE.SHEET]: !conceptsDone && '카드를 마지막 장까지 넘겨요.',
    [STAGE.QUIZ]: !quizzesDone && `모든 퀴즈 ${QUIZ_PASS}점 이상이면 열려요.`,
    [STAGE.ENGLISH]: !enReady(student.englishLyrics) ? '4줄 이상 써요.' : !checkState.passed && CHECK_HINT[checkState.status],
    [STAGE.POLISH]: !tidy(student.songTitle) ? '제목을 붙여요.' : !tidy(student.finalLyrics) && '‘최종 가사 만들기’를 눌러요.',
  };
  const nextBlock = blocks[view];
  // 교사가 연 단계까지 다 했으면 이탈 안내·알림을 띄우지 않아요.
  const finishedToday = waitingForTeacher && (student.stage > stageLimit || !blocks[student.stage]);
  finishedRef.current = finishedToday;
  const stepFooter = (next, label) => next > stageLimit && next > student.stage ? <div className="step-footer">
    {view > 0 ? <button type="button" className="btn ghost" onClick={() => goTo(view - 1)} disabled={!!busy}>← 이전</button> : <span />}
    <div className="step-next"><small className="next-hint">{nextBlock ? nextBlock : '🎉 오늘 활동 끝! 선생님이 다음 단계를 열어 줄 거예요.'}</small><button type="button" className="btn primary" disabled>🔒 {next + 1}단계 잠김</button></div>
  </div> : <div className="step-footer">
    {view > 0 ? <button type="button" className="btn ghost" onClick={() => goTo(view - 1)} disabled={!!busy}>← 이전</button> : <span />}
    <div className="step-next">{nextBlock && <small className="next-hint">{nextBlock}</small>}<button type="button" className="btn primary" disabled={!!busy || (!!nextBlock && !preview)} onClick={() => (next <= student.stage ? goTo(next) : advance(next))}>{busy === 'advance' ? '저장 중…' : label}</button></div>
  </div>;

  const quizData = quizUnit && quizFeedback[quizUnit.id];
  const quizRecord = quizUnit && student.quizResults?.[quizUnit.id];
  const currentQuiz = quizUnit ? quizAnswers[quizUnit.id] || [] : [];
  const answered = quizUnit ? quizUnit.quiz.filter((question, index) => Number.isInteger(currentQuiz[index]) && currentQuiz[index] >= 0).length : 0;
  const quizLocked = quizUnit && !preview && !(student.conceptSeen || []).includes(quizUnit.id);
  const lastAssistant = [...(student.chat || [])].reverse().find(message => message.role === 'assistant');
  const checks = [
    ['노래 제목', Boolean(tidy(student.songTitle))],
    ['음악 스타일', Boolean(tidy(student.musicStyle))],
    ['최종 가사 ([Verse 1] · [Verse 2])', /\[Verse 1\]/i.test(student.finalLyrics || '') && /\[Verse 2\]/i.test(student.finalLyrics || '')],
    ['핵심 문법 점검 통과', checkState.passed || preview],
  ];

  return <main className={`student-shell ${preview ? 'is-preview' : ''}`} ref={topRef}>
    {preview && <section className="mode-banner preview">
      <div><strong>교사 미리보기 · 학생 시점 체험</strong><p>모든 단계를 자유롭게 오갈 수 있어요. 기록은 학생 명단에 들어가지 않아요.{hasAi ? ' 저장된 AI 연결로 실제 AI를 사용해요.' : ' AI가 연결되지 않아 문법 점검은 형태만 확인해요.'}</p></div>
      <div className="mode-actions">
        <label className="inline-field">예시로 채우기<select value="" disabled={!!busy} onChange={event => { if (event.target.value !== '') previewFill(Number(event.target.value)); }}><option value="">어디까지 채울까요?</option>{STAGES.map((label, index) => <option key={label} value={index}>{index + 1}. {label}{index === 0 ? '만' : '까지 완료'}</option>)}</select></label>
        <button type="button" className="btn small ghost" onClick={previewReset} disabled={!!busy}>처음부터</button>
        <a className="btn small ghost" href="/teacher">대시보드로 ←</a>
      </div>
    </section>}

    <header className="student-bar">
      <div className="student-id"><span className="eyebrow">{room?.name || '나의 작업실'}</span><strong>{student.name}</strong><span className="muted small">{student.number}</span></div>
      <div className={`save-pill ${saveStatus}`} role="status"><span className="status-dot" />{saveStatus === 'saving' ? '저장 중…' : saveStatus === 'unsaved' ? '저장 대기' : saveStatus === 'error' ? '저장 실패 · 연결 확인' : `자동 저장됨${savedAt ? ` · ${timeLabel(savedAt)}` : ''}`}</div>
      <div className="student-actions">
        <button type="button" className="btn small photo-mini" onClick={() => setImageStep(view)}>📸 참여 이미지</button>
        <button type="button" className="btn small ghost" onClick={logout} disabled={!!busy}>{preview ? '미리보기 종료' : '나가기'}</button>
      </div>
    </header>
    {presence.idle && !finishedToday && <div className="idle-banner" role="alert"><span aria-hidden="true">⏸️</span><p><b>잠깐 멈췄나요?</b> 계속 멈춰 있으면 선생님 화면에 ‘이탈’로 보여요.</p><button type="button" className="btn small primary" onClick={() => presence.touch()}>계속할게요</button></div>}

    <Stepper stage={student.stage} view={view} busy={busy} free={preview} limit={stageLimit} onSelect={goTo} />
    <ErrorMessage error={error} />
    {conflicted && <section className="card recovery-card"><h2>지금 기기의 내용을 먼저 보관하세요.</h2><p>{conflictMessage}</p><label className="field">저장하지 못한 내용<textarea rows="8" readOnly value={draftText(student)} /></label><div className="row wrap"><button className="btn" onClick={() => copy(draftText(student))}>내용 모두 복사</button><button className="btn primary" disabled={!!busy} onClick={reloadLatest}>최신 기록 불러오기</button></div></section>}

    <div className={`step-layout ${guideLayout === 'side' ? 'with-side' : ''}`}>
      {guideLayout === 'top' && <StepGuide index={view} layout="top" />}
      <section className="card stage-card" ref={stageRef}>
        <div className="stage-heading"><div><span className="eyebrow">STEP {String(view + 1).padStart(2, '0')} / {String(STAGES.length).padStart(2, '0')}</span><h1>{STAGES[view]}</h1></div><button type="button" className="btn photo-btn" data-no-export onClick={() => setImageStep(view)}><span aria-hidden="true">📸</span><span>참여 이미지<small>패들렛 인증용</small></span></button></div>
        <fieldset className="plain-fieldset" disabled={busy === 'reload'}>

        {view === STAGE.THEME && <div className="stack">
          <p className="section-lead">어떤 이야기를 노래로 만들까요?</p>
          {hasAi && !student.chatMode ? <ChatModePicker onPick={pickMode} disabled={!!busy} /> : hasAi ? <div className="chat-box">
            <div className="chat-thread" aria-live="polite">
              <div className="chat-bubble assistant"><small>{chatMode.icon} {chatMode.label}</small><p>{chatMode.hello}</p></div>
              {!(student.chat || []).length && !pendingChat && <TopicPicker onPick={pickTopic} disabled={!!busy} />}
              {(student.chat || []).map((message, index) => <div key={index} className={`chat-bubble ${message.role === 'user' ? 'user' : 'assistant'}`}><small>{message.role === 'user' ? '나' : `${chatMode.icon} ${chatMode.label}`}</small><p className="pre-wrap">{message.content}</p></div>)}
              {pendingChat && <div className="chat-bubble user pending"><small>나</small><p className="pre-wrap">{pendingChat}</p></div>}
              {busy === 'chat' && <div className="chat-bubble assistant typing" role="status" aria-label="답을 쓰는 중"><span /><span /><span /></div>}
              {!busy && !atLimit && lastAssistant && (student.chatOptions || []).length > 0 && <div className="quick-replies" aria-label="눌러서 답하기">{student.chatOptions.map(option => <button type="button" key={option} className="quick-reply" onClick={() => sendChat(option)}>{option}</button>)}</div>}
              <span ref={chatEndRef} />
            </div>
            {atLimit ? <div className="chat-limit" role="group" aria-label="대화 계속하기">
              <p><b>{turns}번 이야기했어요.</b> 더 이야기할까요?</p>
              <div className="row wrap">{turns < CHAT_MAX_TURNS && <button type="button" className="btn primary" disabled={!!busy} onClick={extendChat}>💬 더 이야기하기</button>}<button type="button" className="btn" disabled={!!busy} onClick={finishChat}>✅ 마무리</button></div>
            </div> : <form className="chat-composer" onSubmit={event => { event.preventDefault(); sendChat(chatInput); }}><label className="sr-only" htmlFor="theme-chat">도우미에게 할 말</label><input id="theme-chat" value={chatInput} onChange={event => setChatInput(event.target.value)} placeholder={turns ? '내 생각을 적어요' : '예: 졸업하는 우리 반 이야기'} maxLength={1000} disabled={!!busy} /><button className="btn primary" disabled={!!busy || !tidy(chatInput)}>보내기</button></form>}
            <div className="chat-meta"><div className="turn-meter" aria-label={`대화 ${turns}/${turnLimit}`}>{Array.from({ length: CHAT_TURN_BLOCK }, (_, i) => <span key={i} className={`${i < turns - blockStart ? 'on' : ''} ${blockStart === 0 && i === CHAT_MIN_TURNS - 1 ? 'goal' : ''}`} />)}<small>{turns < CHAT_MIN_TURNS ? `최소 ${CHAT_MIN_TURNS}번 (${turns}/${CHAT_MIN_TURNS})` : `${turns} / ${turnLimit}번`}</small></div><button type="button" className="btn small ghost" onClick={restartChat} disabled={!!busy}>↺ 다시 시작</button></div>
          </div>
          : <div className="stack"><div className="notice subtle">소재를 고르고, 질문에 답하듯 주제를 적어요.</div><TopicPicker onPick={pickTopic} disabled={!!busy} compact /><ul className="question-list">{TOPIC_QUESTIONS.map(question => <li key={question}>{question}</li>)}</ul></div>}
          <div ref={themeRef} className={`theme-field ${themeFlash ? 'flash' : ''}`}><label className="field emphasis">내 노래의 주제와 분위기{student.themeAuto && <span className="badge auto">✨ 대화로 채움</span>}<textarea rows="3" value={student.theme || ''} onChange={event => edit({ theme: event.target.value, themeAuto: false })} maxLength={500} placeholder="누구에게 · 어떤 장면과 마음 · 어떤 분위기" /></label></div>
          {stepFooter(STAGE.KOREAN, '1절 쓰기 →')}
        </div>}

        {view === STAGE.KOREAN && <div className="stack">
          <p className="section-lead">1절은 내 말로 써요.</p>
          <div className="theme-chip"><span className="badge">내 주제</span><span>{student.theme}</span></div>
          <label className="field">1절 · 한국어 가사<textarea className="lyric-editor" rows="10" value={student.koreanLyrics || ''} maxLength={1000} onChange={event => edit({ koreanLyrics: event.target.value })} placeholder={'한 줄에 장면 하나씩\n장면 → 감정 → 하고 싶은 말'} /></label>
          <LengthMeter text={student.koreanLyrics} language="ko" />
          {stepFooter(STAGE.GRAMMAR, '문법 고르기 →')}
        </div>}

        {view === STAGE.GRAMMAR && <div className="stack">
          <p className="section-lead">영어 2절에 꼭 넣을 문법을 <b>2개 이상</b> 골라요.</p>
          {hasAi && <section className={`rec-cta ${recommendations.length ? 'done' : ''}`}>
            <div className="rec-cta-text"><span className="rec-step">1</span><div><strong>먼저 AI 추천 받기</strong><p>추천을 받으면 문법 목록이 열려요.</p></div></div>
            <button type="button" className={`btn ${recommendations.length ? '' : 'primary lg'}`} disabled={!!busy || !tidy(student.koreanLyrics)} onClick={() => ai('recommend')}>{busy === 'recommend' ? '추천하는 중…' : recommendations.length ? '↺ 다시 추천' : '✨ AI 추천 받기'}</button>
          </section>}
          {recommendations.length > 0 && <div className="recommendation-list" id="rec-list"><h3>추천 <small className="muted">· 참고만, 선택은 내가</small></h3>{recommendations.map((recommendation, index) => { const item = curriculum.find(unit => unit.id === recommendation.id); return item ? <div className="recommendation" key={recommendation.id}><span className="recommendation-rank">{index + 1}</span><div><strong>{item.title}</strong><p>{recommendation.reason}</p></div></div> : null; })}</div>}
          {!grammarOpen ? <div className="grammar-locked"><span aria-hidden="true">🔒</span><p><b>2. 문법 고르기</b> · 추천 후 열려요</p>{aiTrouble && <button type="button" className="btn small" onClick={() => setSkipRec(true)}>추천 없이 직접 고르기</button>}</div> : <>
          <div className="select-bar"><span className={`badge ${(student.selectedGrammar || []).length >= MIN_GRAMMAR ? 'success' : ''}`}>{hasAi ? '2. ' : ''}{(student.selectedGrammar || []).length}개 선택 · 최소 {MIN_GRAMMAR}개 · 최대 {MAX_GRAMMAR}개</span></div>
          {!curriculum.length && <div className="notice" role="status">문법 자료를 불러오고 있어요…</div>}
          <div className="grammar-grid">{curriculum.map(item => { const checked = (student.selectedGrammar || []).includes(item.id); const rank = recommendations.findIndex(rec => rec.id === item.id); const full = !checked && (student.selectedGrammar || []).length >= MAX_GRAMMAR; return <label className={`grammar-card ${checked ? 'selected' : ''} ${full ? 'dim' : ''}`} key={item.id}>
            <div className="grammar-card-top"><span className="lesson-tag">{item.lesson}과{rank >= 0 ? ` · 추천 ${rank + 1}` : ''}</span><input type="checkbox" checked={checked} disabled={!!busy || full} onChange={() => edit({ selectedGrammar: checked ? student.selectedGrammar.filter(id => id !== item.id) : [...(student.selectedGrammar || []), item.id] })} /></div>
            <strong>{item.title}</strong><p>{item.short}</p><code>{item.form}</code>{item.lyricExample && <small className="lyric-hint" lang="en">♪ {item.lyricExample.en}</small>}
          </label>; })}</div></>}
          {stepFooter(STAGE.SHEET, '개념 익히기 →')}
        </div>}

        {view === STAGE.SHEET && <div className="stack">
          <p className="section-lead">카드를 마지막 장까지 넘겨요. 📝 학습지에 옮겨 적기!</p>
          <UnitTabs ref={conceptTabsRef} nudge={nudge} label="개념을 볼 문법" units={selected} current={conceptUnit} onSelect={id => { setConceptUnitId(id); setNudge(''); }} status={item => ({ done: (student.conceptSeen || []).includes(item.id), text: (student.conceptSeen || []).includes(item.id) ? '확인' : '' })} />
          {conceptUnit && <ConceptDeck key={conceptUnit.id} unit={conceptUnit} seen={(student.conceptSeen || []).includes(conceptUnit.id)} onFinish={markConceptSeen} />}
          {conceptUnit && (student.conceptSeen || []).includes(conceptUnit.id) && !conceptsDone && <button type="button" className="btn primary" onClick={() => { setConceptUnitId(selected.find(item => !(student.conceptSeen || []).includes(item.id))?.id || ''); setNudge(''); conceptTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>다음 문법 보기 ↑</button>}
          {stepFooter(STAGE.QUIZ, '퀴즈 풀기 →')}
        </div>}

        {view === STAGE.QUIZ && <div className="stack">
          <p className="section-lead">문법마다 10문제 · {QUIZ_PASS}점 이상 통과</p>
          <UnitTabs ref={quizTabsRef} nudge={nudge} label="퀴즈를 풀 문법" units={selected} current={quizUnit} onSelect={id => { setQuizUnitId(id); setNudge(''); }} status={item => { const result = student.quizResults?.[item.id]; return { done: Boolean(result?.passed), text: result ? `${result.score}점` : '' }; }} />
          {nudge && selected.some(item => item.id === nudge) && quizUnit?.id !== nudge && <div className="next-set" role="status"><span>✓ 통과! 다음: <b>{selected.find(item => item.id === nudge)?.title}</b></span><button type="button" className="btn small primary" onClick={() => { setQuizUnitId(nudge); setNudge(''); }}>다음 퀴즈 →</button></div>}
          {quizUnit && <div className="quiz-area" key={quizUnit.id}>
            <div className="sheet-head"><div><span className="eyebrow">{quizUnit.lesson}과 · 객관식 10문항</span><h2>{quizUnit.title}</h2></div><span className={`badge ${quizRecord?.passed ? 'success' : ''}`}>{quizRecord ? `최고 ${quizRecord.score}점 · ${quizRecord.passed ? '통과' : '도전 중'}` : `${answered} / ${quizUnit.quiz.length} 답함`}</span></div>
            {quizLocked ? <div className="notice">이 문법의 <strong>개념 슬라이드</strong>를 먼저 끝까지 봐 주세요. <button type="button" className="text-button" onClick={() => { setConceptUnitId(quizUnit.id); goTo(STAGE.SHEET); }}>개념 익히기로 가기</button></div> : <>
              <details className="mini-review"><summary>핵심 공식 다시 보기</summary><div className="grammar-form"><code>{quizUnit.form}</code></div><ul>{quizUnit.points?.map(point => <li key={point}>{point}</li>)}</ul></details>
              <QuizForm unit={quizUnit} answers={currentQuiz} disabled={!!busy || Boolean(quizData)} feedback={quizData} answerKey={preview ? quizKeys[quizUnit.id] : undefined} onChange={(index, value) => setQuizAnswers(previous => { const next = [...(previous[quizUnit.id] || [])]; next[index] = value; return { ...previous, [quizUnit.id]: next }; })} />
              {quizData && <div id="quiz-result" className={`result-banner ${quizData.passed ? 'success' : ''}`} role="status"><strong>{quizData.score}점</strong><span>{quizData.passed ? '통과! 아래에서 활동지 정답도 볼 수 있어요.' : '해설을 읽고 다시 풀어요.'}</span></div>}
              <div className="row wrap sheet-actions">
                {!quizData ? <button type="button" className="btn primary" disabled={!!busy || answered < quizUnit.quiz.length} onClick={() => submitQuiz(quizUnit)}>{busy === 'quiz' ? '채점 중…' : answered < quizUnit.quiz.length ? `${quizUnit.quiz.length - answered}문제 남았어요` : '제출하고 채점하기'}</button> : <button type="button" className="btn primary" onClick={() => retryQuiz(quizUnit)}>다시 풀기</button>}
                {preview && !quizData && <button type="button" className="btn ghost" disabled={!!busy} onClick={() => quizKeys[quizUnit.id] ? setQuizKeys(previous => ({ ...previous, [quizUnit.id]: undefined })) : peekQuiz(quizUnit)}>{quizKeys[quizUnit.id] ? '정답 숨기기' : '정답 미리 보기'}</button>}
              </div>
              {(quizRecord?.passed || preview) && <details className="practice-panel" onToggle={event => { if (event.currentTarget.open && !practice[quizUnit.id]) loadPractice(quizUnit); }}><summary>활동지 정답 ({quizUnit.worksheet?.count || 0})</summary>{practice[quizUnit.id] ? <ol className="practice-list">{practice[quizUnit.id].map((item, index) => <li key={index}><p>{item.prompt}</p><strong>{item.answer}</strong><small>{item.explanation}</small></li>)}</ol> : <p className="muted" role="status">불러오는 중…</p>}</details>}
            </>}
          </div>}
          {stepFooter(STAGE.ENGLISH, '2절 쓰기 →')}
        </div>}

        {view === STAGE.ENGLISH && <div className="stack">
          <p className="section-lead">2절은 영어로 4~8줄. 고른 문법 {selected.length}개를 모두 넣어요.</p>
          {hasAi && <HelpModePicker value={student.helpMode || ''} disabled={!!busy} onChange={helpMode => edit({ helpMode })} />}
          {hasAi && student.helpMode === 'high' && <ScaffoldPanel scaffold={student.scaffold} stale={Boolean(student.scaffold) && student.scaffold.hash !== lyricsHash(`${student.koreanLyrics}|${(student.selectedGrammar || []).join(',')}`)} busy={busy === 'scaffold'} onCreate={() => ai('scaffold')} onUse={applyScaffold} />}
          <div className="grammar-hints">{selected.map(item => <div className="grammar-hint" key={item.id}><strong>{item.title}</strong><code>{item.form}</code>{item.lyricExample && <small lang="en">예: {item.lyricExample.en}</small>}</div>)}</div>
          <div className="lyric-pair"><div className="lyric-reference"><span className="eyebrow">VERSE 1 · 한국어</span><p className="pre-wrap">{student.koreanLyrics}</p></div><label className="field">VERSE 2 · 영어 가사<textarea className="lyric-editor" rows="10" lang="en" spellCheck value={student.englishLyrics || ''} maxLength={2000} onChange={event => edit({ englishLyrics: event.target.value })} placeholder={'한 줄에 문법 하나씩 넣어 봐요.'} /></label></div>
          <LengthMeter text={student.englishLyrics} language="en" />
          {enReady(student.englishLyrics) ? <CoachPanel units={selected} rounds={student.coach || []} lyrics={student.englishLyrics} questions={student.lineQuestions || []} checkState={checkState} busy={busy === 'coach'} hasAi={hasAi} preview={preview} onCheck={coach} onAsk={askLine} onReplaceLine={replaceEnglishLine} /> : <div className="notice subtle">4줄 이상 쓰면 <b>문법 점검</b>이 열려요.</div>}
          <section className="song-part song-builder">
            <div className="part-head"><h3>🎼 노래 구성</h3><span className="badge">선택</span></div>
            <p className="part-tip">후렴·브리지를 넣으면 노래가 길어져요. 안 넣어도 돼요.</p>
            <label className="field-label" htmlFor="chorus">후렴 · Chorus <small>2~4줄 · 세 번 반복</small></label>
            <textarea id="chorus" className="lyric-editor short" rows="4" value={student.chorus || ''} maxLength={600} onChange={event => edit({ chorus: event.target.value })} placeholder={'(선택) 예)\nWe stay as one tonight\nOur window full of light'} />
            {tidy(student.chorus) && <small className="muted">{songLines(student.chorus).length}줄 · 한국어·영어 모두 좋아요</small>}
            {hasAi && <button type="button" className="btn" disabled={!!busy} onClick={() => ai('chorus')}>{busy === 'chorus' ? '후렴을 떠올리는 중…' : '✨ 후렴 아이디어 3가지'}</button>}
            {chorusIdeas?.length > 0 && <div className="idea-list">{chorusIdeas.map((idea, index) => <div className="idea" key={index}><div className="idea-head"><strong>{idea.label}</strong><button type="button" className="btn small primary" onClick={() => { edit({ chorus: idea.lines }); notify('후렴에 넣었어요. 내 말로 고쳐도 돼요.', 'success'); }}>이 후렴 쓰기</button></div><RhymeView text={idea.lines} compact />{idea.why && <small className="muted">{idea.why}</small>}</div>)}</div>}
            <SongPlan student={student} disabled={!!busy} onChange={edit} />
          </section>
          {stepFooter(STAGE.POLISH, '노래 다듬기 →')}
        </div>}

        {view === STAGE.POLISH && <div className="stack">
          <p className="section-lead">스타일과 제목을 정하고, 가사를 다듬어요.</p>
          <section className="song-part">
            <div className="part-head"><span className="part-num">1</span><h3>음악 스타일 · Styles</h3><button type="button" className="btn small ghost" disabled={!tidy(student.musicStyle)} onClick={() => copy(student.musicStyle)}>복사</button></div>
            <StylePicker value={student.musicStyle || ''} disabled={!!busy} onChange={musicStyle => edit({ musicStyle })} />
            <label className="field">완성된 스타일 · 직접 고쳐도 돼요<textarea rows="2" className="style-output" lang="en" value={student.musicStyle || ''} maxLength={1000} onChange={event => edit({ musicStyle: event.target.value })} placeholder="칩을 고르면 채워져요." /></label>
          </section>
          <section className="song-part">
            <div className="part-head"><span className="part-num">2</span><h3>노래 제목</h3></div>
            <label className="sr-only" htmlFor="song-title">노래 제목</label>
            <input id="song-title" value={student.songTitle || ''} maxLength={100} onChange={event => edit({ songTitle: event.target.value })} placeholder="예: 창가의 우리" />
          </section>
          <section className="song-part">
            <div className="part-head"><span className="part-num">3</span><h3>최종 가사 · Lyrics</h3></div>
            <div className="row wrap"><button type="button" className={`btn ${tidy(student.finalLyrics) ? '' : 'primary'}`} disabled={!!busy} onClick={buildFinal}>📝 최종 가사 만들기</button>{hasAi && <button type="button" className="btn" disabled={!!busy || !tidy(student.finalLyrics)} onClick={() => ai('polish')}>{busy === 'polish' ? '다듬는 중… (최대 30초)' : '✨ AI로 다듬기'}</button>}</div>
            <small className="muted">구성은 6단계에서 바꿀 수 있어요.</small>
            {polish?.versions?.length > 0 && <PolishCards versions={polish.versions} original={polish.original || songText(student)} current={student.finalLyrics} appliedIndex={polish.applied} canUndo={polish.before !== null && polish.before !== undefined} onApply={applyPolish} onUndo={undoPolish} />}
            <label className="sr-only" htmlFor="final-lyrics">최종 가사</label>
            <textarea id="final-lyrics" className="lyric-editor tall" rows="16" value={student.finalLyrics || ''} maxLength={5000} onChange={event => edit({ finalLyrics: event.target.value })} placeholder="‘최종 가사 만들기’를 누르면 채워져요." />
            {tidy(student.finalLyrics) && <p className="length-guess">⏱️ 예상 길이 약 <b>{formatDuration(estimateSeconds(student.finalLyrics))}</b> <small>(대략)</small></p>}
            {tidy(student.finalLyrics) && <details className="rhyme-panel"><summary>🎯 라임·박자 보기</summary><RhymeLegend /><RhymeView text={student.finalLyrics} /></details>}
            {hasAi && <details className="rhyme-tool"><summary>🔎 끝말 고민될 때 · 라임 도우미</summary><div className="chat-composer"><label className="sr-only" htmlFor="rhyme-word">라임을 찾을 단어</label><input id="rhyme-word" value={rhymeWord} maxLength={100} onChange={event => setRhymeWord(event.target.value)} placeholder="한국어 또는 영어 단어" /><button type="button" className="btn" disabled={!!busy || !tidy(rhymeWord)} onClick={() => ai('rhyme', tidy(rhymeWord))}>찾기</button></div>{aiResult.rhyme && <p className="pre-wrap">{aiResult.rhyme}</p>}</details>}
          </section>
          {stepFooter(STAGE.SUBMIT, 'Suno로 노래 만들기 →')}
        </div>}

        {view === STAGE.SUBMIT && <div className="stack">
          <div className="submitted-hero"><span className="completion-mark" aria-hidden="true">♫</span><span className="eyebrow">MY GRAMMAR SONG</span><h2>{student.songTitle || '나의 노래'}</h2><p>Suno에서 진짜 노래로 만들어요.</p></div>
          <ul className="final-checks">{checks.map(([label, ok]) => <li key={label} className={ok ? 'ok' : ''}><span aria-hidden="true">{ok ? '✓' : '!'}</span>{label}{!ok && <button type="button" className="text-button" onClick={() => goTo(label.includes('문법') ? STAGE.ENGLISH : STAGE.POLISH)}>고치기</button>}</li>)}</ul>
          <SunoLaunch student={student} onCopy={copy} />
          <SunoMobileGuide />
          <label className="field">완성한 노래 링크 · 선택<input type="url" inputMode="url" value={sunoValue} maxLength={500} onChange={event => { const value = event.target.value; setSunoDraft(value); if (!tidy(value) || SUNO.test(tidy(value))) edit({ sunoUrl: tidy(value) }); }} placeholder="https://suno.com/song/…" /><small className={sunoValid ? 'muted' : 'error-text'}>{sunoValid ? '선생님 화면과 작품 이미지에 담겨요.' : 'Suno 공유 링크를 끝까지 붙여 넣어 주세요.'}</small></label>
          {student.sunoUrl && <a className="btn" href={student.sunoUrl} target="_blank" rel="noreferrer">🎧 완성한 노래 듣기 ↗</a>}
          <div className="submit-box" data-no-export><h3>📸 작품 이미지로 제출</h3><p className="small muted">이미지를 저장해 패들렛 등에 올려요.</p><div className="row wrap"><button type="button" className="btn primary lg" onClick={() => setImageStep(STAGE.SUBMIT)}>📸 작품 이미지 저장</button><button type="button" className="btn ghost" onClick={() => copy(student.finalLyrics)}>가사 복사</button></div></div>
          <div className="step-footer"><button type="button" className="btn ghost" onClick={() => goTo(STAGE.POLISH)} disabled={!!busy}>← 가사·제목 수정</button><span /></div>
        </div>}
        </fieldset>
      </section>
      {guideLayout === 'side' && <StepGuide index={view} layout="side" />}
    </div>
    {imageStep !== null && <ProgressImageDialog student={student} room={room} units={selected} initialStep={imageStep} free={preview} notify={notify} onClose={() => setImageStep(null)} />}
    {returnInfo && <ReturnNotice info={returnInfo} onClose={() => setReturnInfo(null)} />}
    <footer className="student-footer"><span>Grammar Song Maker</span></footer>
  </main>;
}
