import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HELP_LEVELS } from '../shared/grammar-check.js';
import { analyzeLyrics, endWordRange, changedLines } from '../shared/rhyme.js';
import { buildSong, songSections, songLines, estimateSeconds, formatDuration } from '../shared/song.js';

/** Highlight each grammar word once, in order (so a later ‘that night’ is not marked by mistake). */
export function Highlight({ text, marks = [] }) {
  const parts = useMemo(() => {
    const out = [];
    let from = 0;
    const source = String(text);
    for (const mark of marks.filter(Boolean)) {
      const at = source.indexOf(mark, from);
      if (at < 0) continue;
      out.push(source.slice(from, at), { mark });
      from = at + mark.length;
    }
    out.push(source.slice(from));
    return out;
  }, [text, marks]);
  return <>{parts.map((part, index) => typeof part === 'string' ? <React.Fragment key={index}>{part}</React.Fragment> : <mark key={index}>{part.mark}</mark>)}</>;
}

/** Text with **answer** markers, as used in the worksheet summary cards. */
export function Marked({ text }) {
  return <>{String(text).split(/\*\*(.+?)\*\*/g).map((part, index) => index % 2 ? <b className="ans" key={index}>{part}</b> : <React.Fragment key={index}>{part}</React.Fragment>)}</>;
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
    ...(concept.notes || []).map((section, i, all) => ({ key: `note-${i}`, label: `학습지 정리${all.length > 1 ? ` ${i + 1}/${all.length}` : ''} · ${section.title}`, note: section })),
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
        <div className="formula" aria-label={`형태: ${unit.form}`}>{concept.formula.map(([text, role, label], i) => <span key={i} className={`f-block role-${role}`}><b>{text}</b><small>{label || ROLE_LABEL[role]}</small></span>)}</div>
        <div className="deck-meaning"><span>뜻</span><strong>{unit.short}</strong></div>
      </>}
      {slide.note && <>
        <p className="note-hint">📝 학습지 빈칸 = <b className="ans">이렇게</b></p>
        <ul className="note-list">{slide.note.lines.map((line, i) => <li key={i}><Marked text={line} /></li>)}</ul>
      </>}
      {slide.key === 'uses' && <div className={`use-grid n${concept.uses.length}`}>{concept.uses.map(([icon, title, text]) => <div className="use-card" key={title}><span className="use-icon" aria-hidden="true">{icon}</span><strong>{title}</strong><p>{text}</p></div>)}</div>}
      {slide.key === 'compare' && <div className={`compare n${concept.compare.items.length}`}>{concept.compare.items.map((item, i) => <React.Fragment key={item.label}>{i > 0 && concept.compare.items.length === 2 && <span className="vs" aria-hidden="true">VS</span>}<div className="compare-card"><strong>{item.label}</strong>{item.text && <p>{item.text}</p>}<p className="compare-ex" lang="en">{item.ex}</p></div></React.Fragment>)}</div>}
      {slide.key === 'examples' && <ol className="ex-list">{concept.examples.map(example => <li key={example.en}><p lang="en"><Highlight text={example.en} marks={example.hl} /></p><small>{example.ko}</small></li>)}</ol>}
      {slide.key === 'traps' && <div className="trap-list">{concept.traps.map(item => <div className="trap" key={item.wrong}><p className="trap-wrong"><span aria-label="틀린 문장">✗</span><s>{item.wrong}</s></p><p className="trap-right"><span aria-label="바른 문장">✓</span>{item.right}</p><small>{item.why}</small></div>)}</div>}
      {slide.key === 'song' && <>
        <div className="song-line"><span aria-hidden="true">♪</span><p lang="en">{unit.lyricExample?.en}</p><small>{unit.lyricExample?.ko}</small></div>
        <p className="deck-tip">💡 {concept.song}</p>
        {unit.sheetSource && <p className="deck-paper">📝 학습지 <b>{unit.sheetSource}</b>에 옮겨 적어요.</p>}
        <p className={`deck-done ${seen ? 'on' : ''}`}>{seen ? '✓ 끝까지 봤어요' : '마지막 장!'}</p>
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
    {!compact && <p className="topic-title">소재를 하나 눌러요</p>}
    <div className="topic-grid">{TOPICS.map(topic => <button type="button" key={topic.label} className="topic-chip" disabled={disabled} onClick={() => onPick(topic)}><span aria-hidden="true">{topic.icon}</span>{topic.label}</button>)}</div>
  </div>;
}

const normLine = line => String(line || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').trim().replace(/\s+/g, ' ');
const isTag = line => /^\[[^\]]+\]$/.test(line);

/**
 * Line-by-line grammar check: which chosen grammar each line uses and whether it is right.
 * Only lines marked ✗ need fixing; any line can be asked about.
 */
export function CoachPanel({ units, rounds, lyrics, checkState, busy, hasAi, onCheck, onAsk, onReplaceLine, questions = [], preview }) {
  const latest = rounds[rounds.length - 1];
  const [editing, setEditing] = useState(null);
  const [asking, setAsking] = useState(null);
  const title = id => units.find(unit => unit.id === id)?.title || id;
  const byText = useMemo(() => new Map((latest?.lines || []).map(line => [normLine(line.text), line])), [latest]);
  const current = String(lyrics || '').split('\n').map(normLine).filter(line => line && !isTag(line));
  const rows = current.map((text, index) => ({ index, text, result: byText.get(text) }));
  const unchecked = rows.filter(row => !row.result).length;
  const statusText = { none: '아직 점검하지 않았어요', passed: '모든 핵심 문법 통과!', retry: '고칠 곳이 남아 있어요', edited: '가사를 고쳤어요 · 다시 점검해요', changed: '문법 선택이 바뀌었어요 · 다시 점검해요' }[checkState.status];
  const targets = latest?.targets || [];
  const missing = targets.filter(target => !target.used);
  const unitState = unit => {
    const target = targets.find(item => item.id === unit.id);
    if (!target) return { icon: '○', text: '점검 전', tone: 'none' };
    if (target.pass) return { icon: '✅', text: '바르게 씀', tone: 'ok' };
    return target.used ? { icon: '🛠️', text: '고칠 줄 있음', tone: 'fix' } : { icon: '⬜', text: '아직 안 씀', tone: 'none' };
  };
  return <section className="coach" aria-label="문장별 문법 점검">
    <div className="coach-head">
      <div><span className="eyebrow">GRAMMAR CHECK</span><h3>문장별 문법 점검</h3></div>
      <span className={`badge ${checkState.status === 'passed' ? 'success' : checkState.status === 'none' ? '' : 'warning'}`}>{statusText}</span>
    </div>
    <div className="coach-targets">{units.map(unit => { const s = unitState(unit); return <span key={unit.id} className={`coach-target ${s.tone}`}><span aria-hidden="true">{s.icon}</span>{unit.title}<small>{s.text}</small></span>; })}</div>
    <p className="coach-rule">✓ 맞음 · ✗ 고칠 줄 · 문법마다 ✓ 1줄 이상, ✗ 0줄이면 통과!</p>
    {latest && <ol className="line-checks">{rows.map(({ index, text, result }) => {
      const wrong = result?.uses.some(use => !use.ok);
      const tone = !result ? 'pending' : wrong ? 'fix' : result.uses.length ? 'ok' : 'plain';
      const asked = questions.filter(item => normLine(item.line) === text);
      return <li key={`${index}-${text}`} className={`line-check ${tone}`}>
        <div className="lc-main">
          <span className="lc-mark" aria-hidden="true">{{ pending: '…', fix: '✗', ok: '✓', plain: '·' }[tone]}</span>
          <p className="lc-text" lang="en">{text}</p>
        </div>
        <div className="lc-uses">
          {!result && <span className="lc-chip pending">고친 줄 · 다시 점검해요</span>}
          {result && !result.uses.length && <span className="lc-chip plain">고른 문법 없음 · 괜찮아요</span>}
          {result?.uses.map(use => <span key={use.id} className={`lc-chip ${use.ok ? 'ok' : 'fix'}`}>{use.ok ? '✓' : '✗'} {title(use.id)}</span>)}
        </div>
        {result?.uses.filter(use => use.why).map(use => <p key={use.id} className={`lc-why ${use.ok ? '' : 'fix'}`}>{use.ok ? '👍' : '🔎'} {use.why}</p>)}
        {wrong && result.hint && <p className="lc-hint"><span className="level-badge">도움 {targets.find(target => result.uses.some(use => !use.ok && use.id === target.id))?.level || 1}단계</span> {result.hint}</p>}
        {wrong && result.fix && <div className="lc-fix"><span>💡 정답 예시</span><p lang="en">{result.fix}</p><button type="button" className="btn small" disabled={busy} onClick={() => onReplaceLine(text, result.fix)}>이 문장으로 바꾸기</button></div>}
        {result?.others?.length > 0 && <p className="lc-other">참고: {result.others.join(' / ')}</p>}
        {asked.map(item => <div key={item.at} className="lc-qa"><p>🙋 {item.question}</p><p>💬 {item.answer}</p></div>)}
        {editing === index ? <LineEditor initial={text} busy={busy} onCancel={() => setEditing(null)} onSave={value => { onReplaceLine(text, value); setEditing(null); }} />
          : asking === index ? <LineQuestion busy={busy} onCancel={() => setAsking(null)} onAsk={async question => { if (await onAsk(text, question)) setAsking(null); }} />
          : <div className="lc-actions">{wrong && <button type="button" className="btn small primary" disabled={busy} onClick={() => setEditing(index)}>✏️ 이 줄 고치기</button>}{hasAi && <button type="button" className="btn small ghost" disabled={busy} onClick={() => setAsking(index)}>🙋 이 줄 질문하기</button>}</div>}
      </li>;
    })}</ol>}
    {latest && missing.length > 0 && <div className="coach-missing"><strong>아직 가사에 안 쓴 문법</strong>{missing.map(target => <div key={target.id} className="missing-item"><b>⬜ {title(target.id)}</b> <span className="level-badge">도움 {target.level}단계 · {HELP_LEVELS[(target.level || 1) - 1].label}</span><p>{target.feedback}</p></div>)}</div>}
    {latest?.message && <p className="round-message">💬 {latest.message}</p>}
    <div className="coach-form">
      <button type="button" className="btn primary" disabled={busy} onClick={() => onCheck()}>{busy ? '줄마다 읽고 있어요…' : !latest ? '✨ 문법 점검받기' : unchecked ? `✨ 고친 ${unchecked}줄 다시 점검받기` : '✨ 다시 점검받기'}</button>
      {!hasAi && <small className="muted">AI 없이 문법이 들어갔는지만 봐요.</small>}
    </div>
  </section>;
}

function LineEditor({ initial, busy, onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  return <form className="lc-form" onSubmit={event => { event.preventDefault(); if (value.trim()) onSave(value.trim()); }}>
    <label className="sr-only" htmlFor="line-edit">고친 줄</label>
    <input id="line-edit" lang="en" spellCheck autoFocus value={value} maxLength={300} onChange={event => setValue(event.target.value)} />
    <div className="row wrap"><button className="btn small primary" disabled={busy || !value.trim() || value.trim() === initial}>가사에 반영</button><button type="button" className="btn small ghost" onClick={onCancel}>취소</button></div>
  </form>;
}
function LineQuestion({ busy, onAsk, onCancel }) {
  const [value, setValue] = useState('');
  return <form className="lc-form" onSubmit={event => { event.preventDefault(); if (value.trim()) onAsk(value.trim()); }}>
    <label className="sr-only" htmlFor="line-ask">이 줄에 대한 질문</label>
    <input id="line-ask" autoFocus value={value} maxLength={500} onChange={event => setValue(event.target.value)} placeholder="예: 여기서 that 대신 which를 써도 돼요?" />
    <div className="row wrap"><button className="btn small primary" disabled={busy || !value.trim()}>{busy ? '답을 쓰는 중…' : '질문하기'}</button><button type="button" className="btn small ghost" onClick={onCancel}>취소</button></div>
  </form>;
}

/** Lyrics with rhyming line endings coloured (same colour = same end sound) and syllable counts. */
export function RhymeView({ text, changed, compact }) {
  const { lines } = useMemo(() => analyzeLyrics(text), [text]);
  const changedSet = useMemo(() => new Set((changed || []).map(normLine)), [changed]);
  return <div className={`rhyme-view ${compact ? 'compact' : ''}`}>
    {lines.map((line, index) => {
      if (line.kind === 'blank') return <div key={index} className="rv-gap" />;
      if (line.kind === 'tag') return <div key={index} className="rv-tag">{line.text.trim()}</div>;
      const raw = line.text.trim();
      const range = line.group !== undefined ? endWordRange(raw) : null;
      return <div key={index} className={`rv-line ${changedSet.has(normLine(raw)) ? 'changed' : ''}`}>
        <span className="rv-text">{range ? <>{raw.slice(0, range.start)}<mark className={`rh rh-${line.group % 6}`}>{raw.slice(range.start, range.end)}</mark>{raw.slice(range.end)}</> : raw}</span>
        <span className="rv-syl" title="음절 수">{line.syllables}</span>
      </div>;
    })}
  </div>;
}
export function RhymeLegend() {
  return <p className="rv-legend"><span><mark className="rh rh-0">같은 색</mark> 라임</span><span><b className="rv-syl">7</b> 음절 수</span><span><i className="rv-changed-key" /> 바뀐 줄</span></p>;
}

/** Copy-and-go panel for Suno: the three boxes on Suno's Advanced create screen. */
export function SunoLaunch({ student, onCopy }) {
  const [copied, setCopied] = useState({});
  const items = [
    { key: 'lyrics', label: '가사', suno: 'Lyrics', value: student.finalLyrics, rows: 5 },
    { key: 'style', label: '스타일', suno: 'Styles', value: student.musicStyle, rows: 2 },
    { key: 'title', label: '제목', suno: 'Song Title', value: student.songTitle, rows: 1 },
  ];
  return <section className="suno-launch" aria-label="Suno에 붙여 넣을 내용">
    <div className="suno-head"><span className="suno-logo" aria-hidden="true">♫</span><div><span className="eyebrow">SUNO · ADVANCED</span><h3>Suno에 붙여 넣을 3가지</h3></div></div>
    <ol className="suno-steps">{items.map((item, index) => <li key={item.key} className={copied[item.key] ? 'copied' : ''}>
      <div className="suno-step-head"><span className="suno-num">{copied[item.key] ? '✓' : '①②③'[index]}</span><strong>{item.label}<span className="suno-field" lang="en">→ {item.suno}</span></strong><button type="button" className="btn small" disabled={!String(item.value || '').trim()} onClick={async () => { if (await onCopy(item.value)) setCopied(previous => ({ ...previous, [item.key]: true })); }}>{copied[item.key] ? '다시 복사' : '복사'}</button></div>
      <p className={`suno-preview rows-${item.rows}`} lang={item.key === 'style' ? 'en' : undefined}>{item.value || <span className="muted">7단계에서 채워요.</span>}</p>
    </li>)}</ol>
    <a className="btn suno-go" href="https://suno.com/create" target="_blank" rel="noreferrer">🎵 Suno 열기 ↗</a>
    <p className="suno-notes">복사 → Suno 칸을 길게 눌러 붙여넣기 × 3번. 무료 계정은 하루 사용량이 정해져 있어요.</p>
  </section>;
}

/** Shown after the learner comes back from another window or a long pause. */
export function ReturnNotice({ info, onClose }) {
  useEffect(() => { navigator.vibrate?.(120); }, []);
  if (!info) return null;
  const seconds = Math.round(info.ms / 1000);
  const span = seconds >= 60 ? `${Math.floor(seconds / 60)}분 ${seconds % 60}초` : `${seconds}초`;
  return <div className="dialog-overlay attention" role="presentation"><section className="dialog return-dialog" role="alertdialog" aria-modal="true" aria-labelledby="return-title">
    <span className="return-icon" aria-hidden="true">👀</span>
    <h2 id="return-title">다른 화면에 다녀왔어요</h2>
    <p><b>{span}</b> 동안 떠나 있었어요. 선생님 화면에 <b>이탈</b>로 기록돼요.</p>
    <button type="button" className="btn primary lg full" autoFocus onClick={onClose}>계속하기</button>
  </section></div>;
}


export const CHAT_MODE_OPTIONS = [
  { id: 'friend', icon: '😎', label: '찐친 모드', desc: '반말로 편하게', hello: '오 왔어? 무슨 이야기로 노래 만들까? 골라도 되고 그냥 말해도 돼!' },
  { id: 'kind', icon: '🙂', label: '다정 모드', desc: '다정한 존댓말', hello: '반가워요! 어떤 이야기를 노래로 남길까요? 소재를 고르거나 바로 적어 주세요.' },
  { id: 'producer', icon: '🎧', label: '프로듀서 모드', desc: '곡 작업하듯이', hello: '자, 곡 작업 시작해 볼까요? 어떤 얘기로 한 곡 써 볼래요?' },
];

export function ChatModePicker({ onPick, disabled }) {
  return <div className="mode-picker">
    <p className="topic-title">대화 스타일을 골라요</p>
    <div className="mode-grid">{CHAT_MODE_OPTIONS.map(mode => <button type="button" key={mode.id} className="mode-card" disabled={disabled} onClick={() => onPick(mode.id)}><span className="mode-icon" aria-hidden="true">{mode.icon}</span><strong>{mode.label}</strong><small>{mode.desc}</small></button>)}</div>
  </div>;
}

const POLISH_ICON = { rhyme: '🎯', rhythm: '🥁', words: '✏️' };

/** Three polished versions as swipe cards: what changed, where and why. Choosing one replaces the final lyrics (with undo). */
export function PolishCards({ versions, original, current, onApply, onUndo, canUndo, appliedIndex }) {
  const [index, setIndex] = useState(0);
  const touch = useRef(null);
  useEffect(() => { setIndex(0); }, [versions]);
  const changed = useMemo(() => (versions || []).map(version => changedLines(original, version.lyrics)), [versions, original]);
  if (!versions?.length) return null;
  const go = next => setIndex(Math.max(0, Math.min(versions.length - 1, next)));
  const version = versions[index];
  return <section className="polish-cards" aria-label="가사 다듬기 제안"
    onTouchStart={event => { touch.current = event.touches[0].clientX; }}
    onTouchEnd={event => { if (touch.current === null) return; const dx = event.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 60) go(index + (dx < 0 ? 1 : -1)); }}>
    <div className="polish-tabs" role="tablist">{versions.map((item, i) => <button type="button" role="tab" key={i} aria-selected={i === index} className={`polish-tab ${i === index ? 'active' : ''} ${appliedIndex === i ? 'applied' : ''}`} onClick={() => go(i)}><span aria-hidden="true">{POLISH_ICON[item.type] || '✨'}</span>{item.label}{appliedIndex === i && <small>반영됨</small>}</button>)}</div>
    <article className={`polish-card ${appliedIndex === index ? 'applied' : ''}`} key={index}>
      <div className="polish-card-top"><strong>{POLISH_ICON[version.type] || '✨'} {version.label}</strong><span className="polish-badges">{version.type === 'rhyme' && <span className={`badge ${version.rhymeOk ? 'success' : 'warning'}`}>{version.rhymeOk ? '라임 ✓' : '라임 부족'}</span>}<span className="badge">바뀐 줄 {changed[index].length}개</span></span></div>
      {version.note && <p className="polish-note">{version.note}</p>}
      {version.lost?.length > 0 && <p className="polish-warn">⚠️ <b>{version.lost.join(', ')}</b> 표현이 빠졌어요. 확인해요.</p>}
      <RhymeView text={version.lyrics} changed={changed[index]} compact />
      {version.changes?.length > 0 && <div className="polish-changes"><strong>바꾼 곳과 이유</strong><ol>{version.changes.map((change, i) => <li key={i}>{change.before && <s>{change.before}</s>}<span className="pc-arrow" aria-hidden="true">→</span><b>{change.after}</b>{change.why && <small>{change.why}</small>}</li>)}</ol></div>}
    </article>
    <div className="deck-nav">
      <button type="button" className="btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>← 이전</button>
      <span className="deck-count">{index + 1} / {versions.length}</span>
      <button type="button" className="btn ghost" onClick={() => go(index + 1)} disabled={index >= versions.length - 1}>다음 →</button>
    </div>
    <div className="row wrap"><button type="button" className="btn primary" disabled={appliedIndex === index && current === version.lyrics} onClick={() => onApply(index)}>이 버전으로 바꾸기</button>{canUndo && <button type="button" className="btn ghost" onClick={onUndo}>↺ 되돌리기</button>}</div>
  </section>;
}

export const SUNO_GUIDE = [
  { id: 'signup', icon: '🔑', title: '회원가입', steps: [
    { img: 'signup-1', title: '‘로그인’ 누르기', text: '‘Suno 열기’ → 오른쪽 위 ‘로그인’. ‘앱 열기’는 안 눌러도 돼요.' },
    { img: 'signup-2', title: 'Google로 계속하기', text: '선생님이 정한 계정으로 가입해요.' },
    { img: 'signup-3', title: '내 계정 고르기', text: '내 구글 계정을 눌러요.', note: '사진 속 이름·메일은 예시예요.' },
    { img: 'signup-4', title: '생일 고르고 Continue', text: 'Month(월) · Day(일) · Year(연도)에서 내 생일을 골라요. 생일은 공개되지 않아요.' },
    { img: 'signup-5', title: 'Skip 3번', text: '프로필 · 자기소개 · 첫 노래 안내가 나오면 오른쪽 위 ‘Skip’을 눌러 건너뛰어요.' },
    { img: 'signup-6', title: '🎵 버튼 누르기', text: '가입 끝! 맨 아래 가운데 주황색 🎵 버튼을 눌러요. Upgrade(유료)는 누르지 않아요.' },
  ] },
  { id: 'create', icon: '🎼', title: '노래 만들기', steps: [
    { img: 'create-1', title: 'Advanced 누르기', text: 'Simple 옆의 Advanced를 눌러요. v6-mini는 그대로 둬요.' },
    { img: 'create-2', title: 'Lyrics ← ① 가사', text: 'Lyrics 칸에 가사를 붙여 넣어요. 회색 글씨는 예시라 사라져요.' },
    { img: 'create-3', title: 'Styles ② · Song Title ③ · Create', text: '스타일과 제목을 붙여 넣고 Create! More Options는 그대로 둬요. 1~2분 뒤 2곡이 나와요.' },
  ] },
  { id: 'share', icon: '🔗', title: '링크 공유', steps: [
    { img: 'share-1', title: '보관함에서 듣고 ➦', text: '아래 Library(보관함)에서 들어 보고, 마음에 드는 곡의 ➦를 눌러요. ‘Upgrade for full song’ 곡은 1분짜리라 고르지 않아요.' },
    { img: 'share-2', title: '링크 복사 → 붙여 넣기', text: '복사 아이콘(⧉)을 누르고, 이 화면 아래 ‘완성한 노래 링크’ 칸에 붙여 넣어요.', note: '사진 속 연락처는 가렸어요.' },
  ] },
];
const GLOSSARY = [['Month · Day · Year', '월 · 일 · 연도'], ['Continue', '계속'], ['Skip', '건너뛰기'], ['Advanced', '가사 직접 넣기'], ['Lyrics', '가사'], ['Styles', '스타일'], ['Song Title', '제목'], ['Create', '만들기'], ['Library', '보관함'], ['Upgrade', '유료 · 누르지 않기']];

/** Korean step-by-step guide with real Suno mobile screenshots: sign up → make the song → share the link. */
export function SunoMobileGuide() {
  const [phase, setPhase] = useState(0);
  const [index, setIndex] = useState(0);
  const touch = useRef(null);
  const group = SUNO_GUIDE[phase];
  const step = group.steps[index];
  const total = SUNO_GUIDE.reduce((sum, item) => sum + item.steps.length, 0);
  const flat = SUNO_GUIDE.slice(0, phase).reduce((sum, item) => sum + item.steps.length, 0) + index;
  const move = delta => {
    let p = phase, i = index + delta;
    if (i >= group.steps.length && p < SUNO_GUIDE.length - 1) { p += 1; i = 0; }
    if (i < 0 && p > 0) { p -= 1; i = SUNO_GUIDE[p].steps.length - 1; }
    if (i < 0 || i >= SUNO_GUIDE[p].steps.length) return;
    setPhase(p); setIndex(i);
  };
  return <details className="suno-guide" open>
    <summary>📱 Suno 사용법 · 실제 화면</summary>
    <div className="sg-phases" role="tablist" aria-label="Suno 안내 단계">{SUNO_GUIDE.map((item, i) => <button type="button" role="tab" key={item.id} aria-selected={i === phase} className={`sg-phase ${i === phase ? 'active' : ''} ${i < phase ? 'done' : ''}`} onClick={() => { setPhase(i); setIndex(0); }}><span className="sg-phase-num">{i < phase ? '✓' : i + 1}</span><span className="sg-phase-title"><span aria-hidden="true">{item.icon} </span>{item.title}</span></button>)}</div>
    <div className="sg-body" onTouchStart={event => { touch.current = event.touches[0].clientX; }} onTouchEnd={event => { if (touch.current === null) return; const dx = event.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 60) move(dx < 0 ? 1 : -1); }}>
      <div className="sg-visual"><img src={`/suno-guide/${step.img}.webp`} alt={`${group.title} ${index + 1}단계 화면: ${step.title}`} loading="lazy" /></div>
      <div className="sg-text">
        <span className="eyebrow">{phase + 1}단계 {group.title} · {index + 1} / {group.steps.length}</span>
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        {step.note && <small className="muted">{step.note}</small>}
        <div className="deck-nav"><button type="button" className="btn ghost small" onClick={() => move(-1)} disabled={flat === 0}>← 이전</button><div className="deck-dots">{group.steps.map((item, i) => <button type="button" key={i} aria-label={`${i + 1}번째 화면`} className={i === index ? 'active' : ''} onClick={() => setIndex(i)} />)}</div><button type="button" className="btn primary small" onClick={() => move(1)} disabled={flat === total - 1}>{index === group.steps.length - 1 && phase < SUNO_GUIDE.length - 1 ? `${phase + 2}단계로 →` : '다음 →'}</button></div>
      </div>
    </div>
    <div className="sg-glossary"><strong>영어 버튼 뜻</strong>{GLOSSARY.map(([en, ko]) => <span key={en}><b lang="en">{en}</b> {ko}</span>)}</div>
    <small className="muted">2026년 11월 화면이에요. Suno가 바뀌면 조금 다를 수 있어요.</small>
  </details>;
}

const PART_KO = { Intro: '전주', 'Verse 1': '1절', Chorus: '후렴', 'Verse 2': '2절', Bridge: '브리지', Outro: '마무리' };

/** Optional parts (Intro · Bridge · Outro), the singing order and a rough length. */
export function SongPlan({ student, disabled, onChange }) {
  const parts = student.songParts || {};
  const [bridgeOpen, setBridgeOpen] = useState(() => songLines(student.bridge).length > 0);
  const sections = songSections(student);
  const seconds = estimateSeconds(buildSong(student));
  const toggle = key => onChange({ songParts: { intro: !!parts.intro, outro: !!parts.outro, [key]: !parts[key] } });
  return <div className="song-plan">
    <div className="part-toggles">
      <button type="button" className={`chip ${parts.intro ? 'selected' : ''}`} aria-pressed={!!parts.intro} disabled={disabled} onClick={() => toggle('intro')}>🎹 Intro<span>전주</span></button>
      <button type="button" className={`chip ${bridgeOpen ? 'selected' : ''}`} aria-pressed={bridgeOpen} disabled={disabled} onClick={() => { if (bridgeOpen && songLines(student.bridge).length && !window.confirm('브리지 가사를 지울까요?')) return; if (bridgeOpen) onChange({ bridge: '' }); setBridgeOpen(!bridgeOpen); }}>🌉 Bridge<span>분위기 전환</span></button>
      <button type="button" className={`chip ${parts.outro ? 'selected' : ''}`} aria-pressed={!!parts.outro} disabled={disabled} onClick={() => toggle('outro')}>🎹 Outro<span>마무리</span></button>
    </div>
    {bridgeOpen && <label className="field">브리지 · 2~4줄<textarea className="lyric-editor short" rows="3" value={student.bridge || ''} maxLength={600} disabled={disabled} onChange={event => onChange({ bridge: event.target.value })} placeholder="분위기를 바꾸는 부분" /></label>}
    <ol className="song-flow" aria-label="부르는 순서">{sections.map((name, i) => <li key={i} className={`flow-${name.replace(' ', '').toLowerCase()}`}>{PART_KO[name]}</li>)}</ol>
    <small className="muted">⏱️ 예상 길이 약 {formatDuration(seconds)} (대략)</small>
  </div>;
}

export const HELP_MODE_OPTIONS = [
  { id: 'high', icon: '🌱', label: '많이 도와줘요', desc: 'AI가 문장을 만들고, 빈칸만 골라요' },
  { id: 'mid', icon: '🌿', label: '조금씩 도와줘요', desc: '내가 쓰고, 3번 틀리면 정답을 보여 줘요' },
  { id: 'low', icon: '🌳', label: '혼자 해 볼게요', desc: '내가 쓰고, 힌트만 받아요' },
];

/** Choose how much help to get while writing the English verse (can be changed any time). */
export function HelpModePicker({ value, onChange, disabled }) {
  const [open, setOpen] = useState(!value);
  const current = HELP_MODE_OPTIONS.find(item => item.id === value);
  if (current && !open) return <div className="help-bar"><span>{current.icon} 도움: <b>{current.label}</b></span><button type="button" className="btn small ghost" disabled={disabled} onClick={() => setOpen(true)}>바꾸기</button></div>;
  return <section className="help-picker" aria-label="도움 단계 고르기">
    <p className="topic-title">영어 작사, 얼마나 도와줄까요?</p>
    <div className="help-grid">{HELP_MODE_OPTIONS.map(item => <button type="button" key={item.id} className={`help-card ${value === item.id ? 'selected' : ''}`} disabled={disabled} onClick={() => { onChange(item.id); setOpen(false); }}>
      <span className="help-icon" aria-hidden="true">{item.icon}</span><strong>{item.label}</strong><small>{item.desc}</small>
    </button>)}</div>
    {value && <small className="muted">언제든 다시 바꿀 수 있어요.</small>}
  </section>;
}

const pickKey = hash => `gsm-scaffold-${hash}`;
/** ‘많이’ 도움: pick the word for each blank; every choice explains why. */
export function ScaffoldPanel({ scaffold, stale, busy, onCreate, onUse }) {
  const [picks, setPicks] = useState({});
  useEffect(() => {
    if (!scaffold) return;
    try { setPicks(JSON.parse(sessionStorage.getItem(pickKey(scaffold.hash)) || '{}')); } catch { setPicks({}); }
  }, [scaffold]);
  const choose = (key, index) => setPicks(previous => {
    const next = { ...previous, [key]: index };
    try { sessionStorage.setItem(pickKey(scaffold.hash), JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const blanks = (scaffold?.lines || []).flatMap((line, l) => line.blanks.map((blank, b) => ({ key: `${l}-${b}`, blank })));
  const solved = blanks.filter(({ key, blank }) => blank.options[picks[key]]?.correct).length;
  const done = blanks.length > 0 && solved === blanks.length;
  const filled = line => { let b = 0; return line.en.replace(/___/g, () => { const blank = line.blanks[b]; const key = `${scaffold.lines.indexOf(line)}-${b++}`; const option = blank?.options[picks[key]]; return option?.correct ? option.text : '___'; }); };
  return <section className="scaffold" aria-label="빈칸 채우며 영어 가사 만들기">
    <div className="coach-head"><div><span className="eyebrow">🌱 많이 도와줘요</span><h3>빈칸 골라 영어 가사 만들기</h3></div>{scaffold && <span className={`badge ${done ? 'success' : ''}`}>빈칸 {solved} / {blanks.length}</span>}</div>
    {!scaffold || stale ? <>
      <p className="part-tip">{stale ? '1절이나 문법이 바뀌었어요. 새로 만들어요.' : 'AI가 내 1절을 영어로 옮기고, 고른 문법 자리를 빈칸으로 남겨 줘요.'}</p>
      <button type="button" className="btn primary" disabled={busy} onClick={onCreate}>{busy ? '영어 문장을 만드는 중… (최대 30초)' : '✨ 내 1절로 영어 초안 만들기'}</button>
    </> : <>
      <ol className="scaffold-lines">{scaffold.lines.map((line, l) => <li key={l}>
        {line.ko && <small className="sc-ko">{line.ko}</small>}
        <p className="sc-en" lang="en">{line.en.split('___').map((part, b, all) => <React.Fragment key={b}>{part}{b < all.length - 1 && (() => { const option = line.blanks[b]?.options[picks[`${l}-${b}`]]; return <span className={`sc-slot ${option ? (option.correct ? 'ok' : 'no') : ''}`}>{option?.correct ? option.text : `빈칸 ${b + 1}`}</span>; })()}</React.Fragment>)}</p>
        {line.blanks.map((blank, b) => { const key = `${l}-${b}`; const picked = blank.options[picks[key]]; return <div className="sc-blank" key={b}>
          <div className="sc-options">{blank.options.map((option, o) => <button type="button" key={o} lang="en" className={`chip sc-option ${picks[key] === o ? (option.correct ? 'right' : 'wrong') : ''}`} disabled={picked?.correct && picks[key] !== o} onClick={() => choose(key, o)}>{line.blanks.length > 1 ? `${b + 1}. ` : ''}{option.text}</button>)}</div>
          {picked && <p className={`sc-why ${picked.correct ? 'ok' : 'no'}`}>{picked.correct ? '⭕' : '❌'} {picked.why}</p>}
        </div>; })}
      </li>)}</ol>
      <div className="row wrap"><button type="button" className="btn primary" disabled={!done || busy} onClick={() => onUse(scaffold.lines.map(filled).join('\n'))}>✍️ 이 가사를 영어 2절에 넣기</button><button type="button" className="btn ghost" disabled={busy} onClick={onCreate}>↺ 새로 만들기</button></div>
      {!done && <small className="muted">빈칸을 모두 맞히면 넣을 수 있어요. 넣은 뒤에 내 말로 고쳐도 돼요.</small>}
    </>}
  </section>;
}
