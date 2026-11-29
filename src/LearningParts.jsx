import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HELP_LEVELS } from '../shared/grammar-check.js';

/** Highlight the grammar words inside an example sentence. */
export function Highlight({ text, marks = [] }) {
  const parts = useMemo(() => {
    const words = [...marks].filter(Boolean).sort((a, b) => b.length - a.length).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) return [text];
    return String(text).split(new RegExp(`(${words.join('|')})`, 'g'));
  }, [text, marks]);
  return <>{parts.map((part, index) => marks.includes(part) ? <mark key={index}>{part}</mark> : <React.Fragment key={index}>{part}</React.Fragment>)}</>;
}

const ROLE_LABEL = { subj: '주어', verb: '동사', key: '핵심', obj: '명사·보어', base: '앞 문장', rest: '선택' };

/** Six infographic slides per grammar unit. Reaching the last slide marks the unit as studied. */
export function ConceptDeck({ unit, seen, onFinish }) {
  const concept = unit?.concept;
  const [index, setIndex] = useState(0);
  const touch = useRef(null);
  useEffect(() => { setIndex(0); }, [unit?.id]);
  const slides = useMemo(() => concept ? [
    { key: 'core', label: '핵심 공식' },
    { key: 'uses', label: '언제 쓸까?' },
    { key: 'compare', label: concept.compare.title },
    { key: 'examples', label: '예문으로 보기' },
    { key: 'traps', label: '자주 하는 실수' },
    { key: 'song', label: '내 가사에 넣기' },
  ] : [], [concept]);
  useEffect(() => { if (concept && index === slides.length - 1 && !seen) onFinish?.(unit.id); }, [index, slides.length, seen, unit?.id, concept, onFinish]);
  if (!concept) return null;
  const go = next => setIndex(Math.max(0, Math.min(slides.length - 1, next)));
  const slide = slides[index];
  return <section className="deck" aria-label={`${unit.title} 개념 인포그래픽`} aria-roledescription="carousel"
    onKeyDown={event => { if (event.key === 'ArrowRight') go(index + 1); if (event.key === 'ArrowLeft') go(index - 1); }}
    onTouchStart={event => { touch.current = event.touches[0].clientX; }}
    onTouchEnd={event => { if (touch.current === null) return; const dx = event.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(index + (dx < 0 ? 1 : -1)); }}>
    <div className="deck-top"><span className="deck-lesson">{unit.lesson}과 · {unit.title}</span><span className="deck-count">{index + 1} / {slides.length}</span></div>
    <article className={`deck-slide slide-${slide.key}`} key={`${unit.id}-${slide.key}`} aria-live="polite">
      <span className="deck-kicker">{String(index + 1).padStart(2, '0')} · {slide.label}</span>
      {slide.key === 'core' && <>
        <h3 className="deck-hook">{concept.hook}</h3>
        <div className="formula" aria-label={`형태: ${unit.form}`}>{concept.formula.map(([text, role], i) => <span key={i} className={`f-block role-${role}`}><b>{text}</b><small>{ROLE_LABEL[role]}</small></span>)}</div>
        <div className="deck-meaning"><span>뜻</span><strong>{unit.short}</strong></div>
      </>}
      {slide.key === 'uses' && <div className={`use-grid n${concept.uses.length}`}>{concept.uses.map(([icon, title, text]) => <div className="use-card" key={title}><span className="use-icon" aria-hidden="true">{icon}</span><strong>{title}</strong><p>{text}</p></div>)}</div>}
      {slide.key === 'compare' && <div className={`compare n${concept.compare.items.length}`}>{concept.compare.items.map((item, i) => <React.Fragment key={item.label}>{i > 0 && concept.compare.items.length === 2 && <span className="vs" aria-hidden="true">VS</span>}<div className="compare-card"><strong>{item.label}</strong>{item.text && <p>{item.text}</p>}<p className="compare-ex" lang="en">{item.ex}</p></div></React.Fragment>)}</div>}
      {slide.key === 'examples' && <ol className="ex-list">{concept.examples.map(example => <li key={example.en}><p lang="en"><Highlight text={example.en} marks={example.hl} /></p><small>{example.ko}</small></li>)}</ol>}
      {slide.key === 'traps' && <div className="trap-list">{concept.traps.map(item => <div className="trap" key={item.wrong}><p className="trap-wrong"><span aria-label="틀린 문장">✗</span><s>{item.wrong}</s></p><p className="trap-right"><span aria-label="바른 문장">✓</span>{item.right}</p><small>{item.why}</small></div>)}</div>}
      {slide.key === 'song' && <>
        <div className="song-line"><span aria-hidden="true">♪</span><p lang="en">{unit.lyricExample?.en}</p><small>{unit.lyricExample?.ko}</small></div>
        <p className="deck-tip">💡 {concept.song}</p>
        {unit.sheetSource && <p className="deck-paper">📝 종이 학습지 <b>{unit.sheetSource}</b>에 오늘 배운 공식과 예문을 옮겨 적어요.</p>}
        <p className={`deck-done ${seen ? 'on' : ''}`}>{seen ? '✓ 이 문법의 개념 슬라이드를 끝까지 봤어요.' : '마지막 장까지 왔어요!'}</p>
      </>}
    </article>
    <div className="deck-nav">
      <button type="button" className="btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>← 이전</button>
      <div className="deck-dots" role="tablist" aria-label="슬라이드 선택">{slides.map((item, i) => <button type="button" role="tab" key={item.key} aria-selected={i === index} aria-label={`${i + 1}. ${item.label}`} className={i === index ? 'active' : ''} onClick={() => go(i)} />)}</div>
      <button type="button" className="btn primary" onClick={() => go(index + 1)} disabled={index >= slides.length - 1}>다음 →</button>
    </div>
  </section>;
}

export const TOPICS = [
  { icon: '👫', label: '친구·우정' },
  { icon: '🌱', label: '꿈·진로' },
  { icon: '🏠', label: '가족' },
  { icon: '🏫', label: '학교생활·추억' },
  { icon: '💓', label: '설렘·좋아하는 사람' },
  { icon: '🙋', label: '나다움·자존감' },
  { icon: '🌧️', label: '고민·스트레스' },
  { icon: '🎧', label: '좋아하는 것 (취미·덕질)' },
];
export const TOPIC_QUESTIONS = ['그 소재에서 떠오르는 장면 하나는?', '그때 어떤 마음이 들었나요?', '이 노래를 누구에게 들려주고 싶나요?', '어떤 분위기로 부르고 싶나요? (밝게·잔잔하게·신나게)'];

export function TopicPicker({ onPick, disabled, compact }) {
  return <div className={`topic-picker ${compact ? 'compact' : ''}`}>
    {!compact && <p className="topic-title">어떤 이야기로 노래를 만들고 싶나요? <small>하나를 눌러 시작해요</small></p>}
    <div className="topic-grid">{TOPICS.map(topic => <button type="button" key={topic.label} className="topic-chip" disabled={disabled} onClick={() => onPick(topic)}><span aria-hidden="true">{topic.icon}</span>{topic.label}</button>)}</div>
  </div>;
}

const coachStatus = target => target.pass ? { icon: '✅', text: '통과', tone: 'ok' } : target.used ? { icon: '🛠️', text: '형태 다시 보기', tone: 'fix' } : { icon: '⬜', text: '아직 쓰지 않았어요', tone: 'none' };

/** Grammar coach thread: each check raises the help level for grammar that has not passed yet. */
export function CoachPanel({ units, rounds, checkState, busy, hasAi, onCheck, preview }) {
  const [question, setQuestion] = useState('');
  const endRef = useRef(null);
  const latest = rounds[rounds.length - 1];
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [rounds.length]);
  const title = id => units.find(unit => unit.id === id)?.title || id;
  const statusText = { none: '아직 점검하지 않았어요', passed: '모든 핵심 문법 통과!', retry: '고칠 문법이 남아 있어요', edited: '가사를 고쳤어요 · 다시 점검해요', changed: '문법 선택이 바뀌었어요 · 다시 점검해요' }[checkState.status];
  return <section className="coach" aria-label="문법 코치">
    <div className="coach-head">
      <div><span className="eyebrow">GRAMMAR COACH</span><h3>핵심 문법 점검</h3></div>
      <span className={`badge ${checkState.status === 'passed' ? 'success' : checkState.status === 'none' ? '' : 'warning'}`}>{statusText}</span>
    </div>
    <div className="coach-targets">{units.map(unit => { const target = latest?.targets.find(item => item.id === unit.id); const s = target ? coachStatus(target) : { icon: '○', text: '점검 전', tone: 'none' }; return <span key={unit.id} className={`coach-target ${s.tone}`}><span aria-hidden="true">{s.icon}</span>{unit.title}<small>{s.text}</small></span>; })}</div>
    <p className="coach-rule">고른 문법이 <b>모두 바르게</b> 쓰여야 다음 단계로 가요. 점검할 때마다 힌트가 조금씩 더 구체적으로 바뀌어요: {HELP_LEVELS.map(level => <span key={level.level} className="level-pill">{level.level}. {level.label}</span>)}</p>
    {rounds.length > 0 && <ol className="coach-thread">{rounds.map((round, index) => <li key={round.at} className={`coach-round ${round.passed ? 'passed' : ''}`}>
      <div className="round-head"><strong>{index + 1}번째 점검</strong><small>{new Date(round.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}{round.method === 'rule' ? ' · 형태만 확인' : ''}</small></div>
      {round.question && <p className="round-question">🙋 {round.question}</p>}
      <div className="round-targets">{round.targets.map(target => { const s = coachStatus(target); const level = HELP_LEVELS[(target.level || 1) - 1]; return <div key={target.id} className={`round-target ${s.tone}`}>
        <div className="round-target-head"><strong>{s.icon} {title(target.id)}</strong>{!target.pass && <span className="level-badge">도움 {level.level}단계 · {level.label}</span>}</div>
        {target.line && <p className="round-line" lang="en">“{target.line}”</p>}
        {target.feedback && <p className="pre-wrap">{target.feedback}</p>}
      </div>; })}</div>
      {round.others?.length > 0 && <div className="round-others"><strong>그 밖에 살펴볼 표현</strong><small>다음 단계로 가는 데에는 영향이 없어요. 스스로 고쳐 보면 더 좋아요.</small><ul>{round.others.map((item, i) => <li key={i}>{item.line && <q lang="en">{item.line}</q>} {item.issue}</li>)}</ul></div>}
      {round.message && <p className="round-message">💬 {round.message}</p>}
    </li>)}<span ref={endRef} /></ol>}
    <form className="coach-form" onSubmit={event => { event.preventDefault(); onCheck(question.trim()); setQuestion(''); }}>
      <label className="field">궁금한 점 (선택)<input value={question} maxLength={500} onChange={event => setQuestion(event.target.value)} placeholder="예: so that 뒤에 can을 꼭 써야 하나요?" disabled={busy} /></label>
      <button className="btn primary" disabled={busy}>{busy ? '가사를 읽고 있어요…' : rounds.length ? '✨ 고친 가사 다시 점검받기' : '✨ 문법 점검받기'}</button>
      {!hasAi && <small className="muted">AI가 연결되지 않은 수업이라 고른 문법이 들어갔는지만 확인해요.</small>}
      {preview && <small className="muted">교사 미리보기에서는 다음 단계로 자유롭게 넘어갈 수 있어요.</small>}
    </form>
  </section>;
}

/** Copy-and-go panel for Suno: lyrics, styles and title, then open Suno Create. */
export function SunoLaunch({ student, onCopy }) {
  const [copied, setCopied] = useState({});
  const items = [
    { key: 'lyrics', label: 'Lyrics · 가사', value: student.finalLyrics, rows: 5 },
    { key: 'style', label: 'Styles · 스타일', value: student.musicStyle, rows: 2 },
    { key: 'title', label: 'Title · 제목', value: student.songTitle, rows: 1 },
  ];
  return <section className="suno-launch" aria-label="Suno에서 노래 만들기">
    <div className="suno-head"><span className="suno-logo" aria-hidden="true">♫</span><div><span className="eyebrow">SUNO</span><h3>Suno에서 내 노래 만들기</h3><p>세 가지를 복사해 Suno의 Custom 화면에 붙여 넣으면 노래가 완성돼요.</p></div></div>
    <ol className="suno-steps">{items.map((item, index) => <li key={item.key} className={copied[item.key] ? 'copied' : ''}>
      <div className="suno-step-head"><span className="suno-num">{copied[item.key] ? '✓' : index + 1}</span><strong>{item.label}</strong><button type="button" className="btn small" disabled={!String(item.value || '').trim()} onClick={async () => { if (await onCopy(item.value)) setCopied(previous => ({ ...previous, [item.key]: true })); }}>{copied[item.key] ? '다시 복사' : '복사'}</button></div>
      <p className={`suno-preview rows-${item.rows}`} lang={item.key === 'style' ? 'en' : undefined}>{item.value || <span className="muted">7단계에서 먼저 채워 주세요.</span>}</p>
    </li>)}</ol>
    <a className="btn suno-go" href="https://suno.com/create" target="_blank" rel="noreferrer">🎵 Suno 열고 노래 만들기 ↗</a>
    <ul className="suno-notes"><li>Suno에서 <b>Custom</b>(가사 직접 입력)을 켜고, <b>Instrumental</b>은 꺼 둬요.</li><li>무료 계정은 v6-mini 모델로 만들 수 있어요. (2026년 11월 기준)</li><li>완성되면 <b>Share → Copy link</b>로 링크를 복사해 아래 칸에 붙여 넣어요.</li></ul>
  </section>;
}

/** Shown after the learner comes back from another window or a long pause. */
export function ReturnNotice({ info, onClose }) {
  useEffect(() => { navigator.vibrate?.(120); }, []);
  if (!info) return null;
  const seconds = Math.round(info.ms / 1000);
  const span = seconds >= 60 ? `${Math.floor(seconds / 60)}분 ${seconds % 60}초` : `${seconds}초`;
  return <div className="dialog-overlay attention" role="presentation"><section className="dialog return-dialog" role="alertdialog" aria-modal="true" aria-labelledby="return-title">
    <span className="return-icon" aria-hidden="true">{info.reason === 'idle' ? '⏸️' : '👀'}</span>
    <h2 id="return-title">{info.reason === 'idle' ? '잠시 멈춰 있었어요' : '다른 화면에 다녀왔어요'}</h2>
    <p><b>{span}</b> 동안 {info.reason === 'idle' ? '반응이 없었어요' : '수업 화면을 떠나 있었어요'}. 선생님 화면에는 이 시간이 <b>이탈</b>로 표시돼요.</p>
    <button type="button" className="btn primary lg full" autoFocus onClick={onClose}>수업으로 돌아왔어요 · 계속하기</button>
  </section></div>;
}

export function PinDialog({ onClose, onSave, busy }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const ok = /^\d{4}$/.test(current) && /^\d{4}$/.test(next) && next === confirm;
  return <div className="dialog-overlay" onClick={onClose}><section className="dialog pin-dialog stack" role="dialog" aria-modal="true" aria-labelledby="pin-title" onClick={event => event.stopPropagation()}>
    <div className="section-heading"><div><span className="eyebrow">MY PIN</span><h2 id="pin-title">식별 번호 바꾸기</h2></div><button type="button" className="btn ghost small" onClick={onClose}>닫기</button></div>
    <p className="muted small">다른 기기에서 <b>학번 · 이름 · 식별 번호</b>로 이어서 할 때 써요. 처음 번호는 <b>0000</b>이에요. 잊어버리면 선생님이 0000으로 되돌려 줄 수 있어요.</p>
    <form className="stack" onSubmit={event => { event.preventDefault(); if (ok) onSave(current, next); }}>
      <label className="field">지금 식별 번호<input inputMode="numeric" autoComplete="off" maxLength={4} value={current} onChange={event => setCurrent(event.target.value.replace(/\D/g, ''))} placeholder="0000" /></label>
      <div className="form-grid"><label className="field">새 식별 번호 (숫자 4자리)<input inputMode="numeric" autoComplete="off" maxLength={4} value={next} onChange={event => setNext(event.target.value.replace(/\D/g, ''))} /></label><label className="field">한 번 더<input inputMode="numeric" autoComplete="off" maxLength={4} value={confirm} onChange={event => setConfirm(event.target.value.replace(/\D/g, ''))} /></label></div>
      {next && confirm && next !== confirm && <small className="error-text">새 번호 두 칸이 달라요.</small>}
      <button className="btn primary" disabled={!ok || busy}>{busy ? '바꾸는 중…' : '식별 번호 바꾸기'}</button>
    </form>
  </section></div>;
}
