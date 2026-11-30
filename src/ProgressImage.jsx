import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas';
import { STAGES, STAGE } from '../shared/stages.js';
import { grammarCheckState } from '../shared/grammar-check.js';
import { downloadBlob } from './exports.js';
import { lyricSections } from '../shared/song.js';

const shownLines = section => section.repeat ? 1 : section.lines.length + (section.tag ? 1 : 0);

/** The whole lyrics, never cut off. Long lyrics flow into two balanced columns. */
function Lyrics({ text, lang }) {
  const sections = lyricSections(text);
  const total = sections.reduce((sum, section) => sum + shownLines(section), 0);
  const block = (section, index) => <div className="pc-sec" key={index}>
    {section.tag && <b className="pc-tagline">[{section.tag}]{section.repeat && <span> ↻ 반복</span>}</b>}
    {!section.repeat && section.lines.map((line, i) => <span className="pc-line" key={i}>{line}</span>)}
  </div>;
  if (total <= 18) return <div className="pc-lyrics" lang={lang}>{sections.map(block)}</div>;
  let split = 0, acc = 0;
  while (split < sections.length && acc + shownLines(sections[split]) <= total / 2 + 1) acc += shownLines(sections[split++]);
  if (split === 0) split = 1;
  return <div className={`pc-lyrics two ${total > 44 ? 'dense' : ''}`} lang={lang}><div>{sections.slice(0, split).map(block)}</div><div>{sections.slice(split).map((section, i) => block(section, split + i))}</div></div>;
}
const today = () => new Date().toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const empty = text => <p className="pc-empty">{text}</p>;

function StepContent({ step, student, units }) {
  const seen = id => (student.conceptSeen || []).includes(id);
  const quiz = id => student.quizResults?.[id];
  const check = grammarCheckState(student);
  const lastRound = (student.coach || []).at(-1);
  if (step === STAGE.THEME) return <>
    <h3>내 노래의 주제와 분위기</h3>
    {student.theme ? <p className="pc-quote">{student.theme}</p> : empty('아직 주제를 정하는 중이에요.')}
    {student.chat?.length > 0 && <p className="pc-note">작사 도우미와 {student.chat.filter(item => item.role === 'user').length}번 이야기를 나눴어요.</p>}
  </>;
  if (step === STAGE.KOREAN) return <>
    <h3>1절 · 한국어 가사</h3>
    {student.koreanLyrics ? <Lyrics text={student.koreanLyrics} /> : empty('한국어 가사를 쓰는 중이에요.')}
  </>;
  if (step === STAGE.GRAMMAR) return <>
    <h3>영어 가사에 쓸 문법 {units.length}가지</h3>
    {units.length ? <ul className="pc-list">{units.map(unit => <li key={unit.id}><strong>{unit.title}</strong><small>{unit.form}</small></li>)}</ul> : empty('문법을 고르는 중이에요.')}
  </>;
  if (step === STAGE.SHEET) return <>
    <h3>개념 익히기</h3>
    {units.length ? <ul className="pc-list">{units.map(unit => <li key={unit.id}><strong>{unit.title}</strong><span className={`pc-tag ${seen(unit.id) ? 'ok' : ''}`}>{seen(unit.id) ? '✓ 개념 카드 완료' : '보는 중'}</span><small>{unit.form}</small></li>)}</ul> : empty('문법을 먼저 골라야 해요.')}
  </>;
  if (step === STAGE.QUIZ) return <>
    <h3>이해 퀴즈 결과 (10문항씩)</h3>
    {units.length ? <ul className="pc-list">{units.map(unit => { const result = quiz(unit.id); return <li key={unit.id}><strong>{unit.title}</strong><span className={`pc-tag ${result?.passed ? 'ok' : ''}`}>{result ? `${result.score}점 · ${result.passed ? '통과' : '재도전'}` : '응시 전'}</span>{result && <small>{result.attempts}번 도전</small>}</li>; })}</ul> : empty('문법을 먼저 골라야 해요.')}
  </>;
  if (step === STAGE.ENGLISH) return <>
    <h3>2절 · 영어 가사</h3>
    {student.englishLyrics ? <Lyrics text={student.englishLyrics} lang="en" /> : empty('영어 가사를 쓰는 중이에요.')}
    {units.length > 0 && <ul className="pc-list">{units.map(unit => { const target = lastRound?.targets?.find(item => item.id === unit.id); const ok = check.passed || target?.pass; return <li key={unit.id}><strong>{unit.title}</strong><span className={`pc-tag ${ok ? 'ok' : ''}`}>{ok ? '✓ 문법 점검 통과' : target ? '고치는 중' : '점검 전'}</span></li>; })}</ul>}
  </>;
  if (step === STAGE.POLISH) return <>
    <h3>{student.songTitle ? `♪ ${student.songTitle}` : '노래 다듬기'}</h3>
    {student.musicStyle && <p className="pc-note" lang="en">Styles · {student.musicStyle}</p>}
    {student.finalLyrics ? <Lyrics text={student.finalLyrics} /> : empty('최종 가사를 다듬는 중이에요.')}
  </>;
  return <>
    <h3>{student.songTitle ? `♪ ${student.songTitle}` : '나의 노래'}</h3>
    <ul className="pc-list">{units.map(unit => <li key={unit.id}><strong>{unit.title}</strong><span className={`pc-tag ${quiz(unit.id)?.passed ? 'ok' : ''}`}>퀴즈 {quiz(unit.id)?.score ?? '—'}점</span><span className={`pc-tag ${check.passed ? 'ok' : ''}`}>문법 점검 {check.passed ? '✓' : '—'}</span></li>)}</ul>
    {student.musicStyle && <p className="pc-note" lang="en">Styles · {student.musicStyle}</p>}
    {student.finalLyrics ? <Lyrics text={student.finalLyrics} /> : null}
    {student.sunoUrl && <p className="pc-note">🎧 {student.sunoUrl}</p>}
  </>;
}

/** The card that becomes the PNG. Fixed width keeps the image identical on phones and PCs. */
export function ProgressCard({ step, student, room, units, cardRef }) {
  return <article className="progress-card" ref={cardRef}>
    <header className="pc-head"><span className="pc-mark"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="6.5" cy="18" r="2.6" fill="#fff"/><circle cx="17.5" cy="16" r="2.6" fill="#fff"/></svg></span><div><b>Grammar Song Maker</b><small>{room?.name || '나의 작업실'}</small></div><span className="pc-date">{today()}</span></header>
    <div className="pc-who"><div><small>참여 학생</small><strong>{student.number} {student.name}</strong></div><div className="pc-step"><small>STEP {String(step + 1).padStart(2, '0')} / 08</small><strong>{STAGES[step]}</strong></div></div>
    <ol className="pc-track">{STAGES.map((label, index) => <li key={label} className={index < student.stage ? 'done' : index === step ? 'now' : ''}><span>{index < student.stage ? <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg> : <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><text x="15" y="19.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor" fontFamily="inherit">{index + 1}</text></svg>}</span><small>{label}</small></li>)}</ol>
    <section className="pc-body"><StepContent step={step} student={student} units={units} /></section>
    <footer className="pc-foot">나의 이야기가 노래가 되는 시간 · {student.stage >= STAGES.length - 1 ? '모든 단계 완료!' : `${student.stage}/${STAGES.length}단계 완료`}</footer>
  </article>;
}

export function ProgressImageDialog({ student, room, units, initialStep, free, onClose, notify }) {
  const maxStep = free ? STAGES.length - 1 : Math.max(0, Math.min(STAGES.length - 1, student.stage));
  const [step, setStep] = useState(Math.min(initialStep, maxStep));
  const [image, setImage] = useState(null);
  const [error, setError] = useState('');
  const cardRef = useRef(null);
  const dialogRef = useRef(null);
  const fileName = `${student.number}_${student.name}_${step + 1}단계_${STAGES[step]}.png`.replace(/[\\/:*?"<>|\s]/g, '_');

  useEffect(() => {
    let alive = true, url = '';
    setImage(null); setError('');
    (async () => {
      try {
        await document.fonts?.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const height = cardRef.current.getBoundingClientRect().height;
        const scale = Math.max(1, Math.min(2, 7000 / Math.max(1, height)));
        const canvas = await html2canvas(cardRef.current, { backgroundColor: '#ffffff', scale, useCORS: true, logging: false });
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('이미지를 만들지 못했어요.');
        url = URL.createObjectURL(blob);
        if (alive) setImage({ blob, url }); else URL.revokeObjectURL(url);
      } catch (caught) { if (alive) setError(caught.message || '이미지를 만들지 못했어요.'); }
    })();
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [step, student.updatedAt, student.stage]);

  useEffect(() => {
    const previous = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('select, button')?.focus();
    const key = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = overflow; previous?.focus?.(); };
  }, [onClose]);

  return <div className="dialog-overlay" onClick={onClose}>
    <section ref={dialogRef} className="dialog image-dialog" role="dialog" aria-modal="true" aria-labelledby="image-title" onClick={event => event.stopPropagation()}>
      <div className="section-heading"><div><span className="eyebrow">PADLET · 참여 인증</span><h2 id="image-title">단계 참여 이미지</h2></div><button type="button" className="btn ghost small" onClick={onClose}>닫기</button></div>
      <label className="field">어느 단계의 이미지를 만들까요?<select value={step} onChange={event => setStep(Number(event.target.value))}>{STAGES.map((label, index) => <option key={label} value={index} disabled={index > maxStep}>{index + 1}. {label}{index > maxStep ? ' (아직 잠김)' : ''}</option>)}</select></label>
      <div className="image-preview" aria-live="polite">{image ? <img src={image.url} alt={`${STAGES[step]} 참여 인증 이미지 미리보기`} /> : error ? <p className="notice error">{error}</p> : <div className="loading-state"><span className="spinner" aria-hidden="true" />이미지를 만드는 중…</div>}</div>
      <div className="image-actions">
        <button type="button" className="btn primary lg" disabled={!image} onClick={() => { downloadBlob(image.blob, fileName); notify('이미지를 저장했어요. 패들렛의 + 버튼에서 첨부하세요.', 'success'); }}>⬇ 이미지 저장</button>
      </div>
      <ol className="padlet-steps"><li><b>이미지 저장</b>을 눌러요.</li><li>패들렛에서 <b>+</b> → <b>업로드</b>로 저장한 이미지를 올려요.</li><li>휴대전화에서는 미리보기 이미지를 길게 눌러 사진에 저장할 수도 있어요.</li></ol>
      {createPortal(<div className="card-stage" aria-hidden="true"><ProgressCard step={step} student={student} room={room} units={units} cardRef={cardRef} /></div>, document.body)}
    </section>
  </div>;
}
