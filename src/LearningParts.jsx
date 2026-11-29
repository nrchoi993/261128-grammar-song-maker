import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HELP_LEVELS } from '../shared/grammar-check.js';
import { analyzeLyrics, endWordRange, changedLines } from '../shared/rhyme.js';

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
        <p className="note-hint">📝 종이 학습지의 빈칸에 들어갈 말은 <b className="ans">이렇게</b> 표시했어요.</p>
        <ul className="note-list">{slide.note.lines.map((line, i) => <li key={i}><Marked text={line} /></li>)}</ul>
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
    <p className="coach-rule"><span>고른 문법마다 <b>바르게 쓴 줄이 하나 이상</b> 있고 <b>✗ 표시된 줄이 없으면</b> 통과예요. 고치지 않은 줄은 다시 점검해도 결과가 그대로예요. 같은 문법을 또 틀리면 힌트가 한 단계씩 구체적으로 바뀌어요.</span>{HELP_LEVELS.map(level => <span key={level.level} className="level-pill">{level.level}. {level.label}</span>)}</p>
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
          {!result && <span className="lc-chip pending">고친 줄 · 다시 점검받으면 판정해요</span>}
          {result && !result.uses.length && <span className="lc-chip plain">핵심 문법 없음 · 괜찮아요</span>}
          {result?.uses.map(use => <span key={use.id} className={`lc-chip ${use.ok ? 'ok' : 'fix'}`}>{use.ok ? '✓' : '✗'} {title(use.id)}</span>)}
        </div>
        {result?.uses.filter(use => use.why).map(use => <p key={use.id} className={`lc-why ${use.ok ? '' : 'fix'}`}>{use.ok ? '👍' : '🔎'} {use.why}</p>)}
        {wrong && result.hint && <p className="lc-hint"><span className="level-badge">도움 {targets.find(target => result.uses.some(use => !use.ok && use.id === target.id))?.level || 1}단계</span> {result.hint}</p>}
        {result?.others?.length > 0 && <p className="lc-other">참고(통과에는 영향 없음): {result.others.join(' / ')}</p>}
        {asked.map(item => <div key={item.at} className="lc-qa"><p>🙋 {item.question}</p><p>💬 {item.answer}</p></div>)}
        {editing === index ? <LineEditor initial={text} busy={busy} onCancel={() => setEditing(null)} onSave={value => { onReplaceLine(text, value); setEditing(null); }} />
          : asking === index ? <LineQuestion busy={busy} onCancel={() => setAsking(null)} onAsk={async question => { if (await onAsk(text, question)) setAsking(null); }} />
          : <div className="lc-actions">{wrong && <button type="button" className="btn small primary" disabled={busy} onClick={() => setEditing(index)}>✏️ 이 줄 고치기</button>}{hasAi && <button type="button" className="btn small ghost" disabled={busy} onClick={() => setAsking(index)}>🙋 이 줄 질문하기</button>}</div>}
      </li>;
    })}</ol>}
    {latest && missing.length > 0 && <div className="coach-missing"><strong>아직 가사에 안 쓴 문법</strong>{missing.map(target => <div key={target.id} className="missing-item"><b>⬜ {title(target.id)}</b> <span className="level-badge">도움 {target.level}단계 · {HELP_LEVELS[(target.level || 1) - 1].label}</span><p>{target.feedback}</p></div>)}<small className="muted">이 문법을 넣은 줄을 위 영어 가사 칸에 더 쓰거나, 있던 줄을 바꿔 써도 돼요.</small></div>}
    {latest?.message && <p className="round-message">💬 {latest.message}</p>}
    <div className="coach-form">
      <button type="button" className="btn primary" disabled={busy} onClick={() => onCheck()}>{busy ? '줄마다 읽고 있어요…' : !latest ? '✨ 문법 점검받기' : unchecked ? `✨ 고친 ${unchecked}줄 다시 점검받기` : '✨ 다시 점검받기'}</button>
      {!hasAi && <small className="muted">AI가 연결되지 않은 수업이라 고른 문법이 들어갔는지만 확인해요.</small>}
      {preview && <small className="muted">교사 미리보기에서는 다음 단계로 자유롭게 넘어갈 수 있어요.</small>}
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
  return <p className="rv-legend"><span><mark className="rh rh-0">같은 색</mark> = 끝소리가 맞는 줄(라임)</span><span><b className="rv-syl">7</b> = 한 줄의 음절 수</span><span><i className="rv-changed-key" /> = 원래 가사에서 바뀐 줄</span></p>;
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
    <div className="suno-head"><span className="suno-logo" aria-hidden="true">♫</span><div><span className="eyebrow">SUNO · ADVANCED</span><h3>Suno에 붙여 넣을 3가지</h3><p>Suno 만들기 화면에서 <b>Advanced</b>를 누르면 나오는 세 칸에 하나씩 붙여 넣어요.</p></div></div>
    <ol className="suno-steps">{items.map((item, index) => <li key={item.key} className={copied[item.key] ? 'copied' : ''}>
      <div className="suno-step-head"><span className="suno-num">{copied[item.key] ? '✓' : '①②③'[index]}</span><strong>{item.label}<span className="suno-field" lang="en">Suno 칸: {item.suno}</span></strong><button type="button" className="btn small" disabled={!String(item.value || '').trim()} onClick={async () => { if (await onCopy(item.value)) setCopied(previous => ({ ...previous, [item.key]: true })); }}>{copied[item.key] ? '다시 복사' : '복사'}</button></div>
      <p className={`suno-preview rows-${item.rows}`} lang={item.key === 'style' ? 'en' : undefined}>{item.value || <span className="muted">7단계에서 먼저 채워 주세요.</span>}</p>
    </li>)}</ol>
    <a className="btn suno-go" href="https://suno.com/create" target="_blank" rel="noreferrer">🎵 Suno 열기 ↗</a>
    <ul className="suno-notes"><li>복사 → Suno 칸 누르기 → 길게 눌러 <b>붙여넣기</b>, 이 순서를 세 번 반복해요.</li><li>무료 계정은 하루에 쓸 수 있는 양(크레딧)이 정해져 있어요. 여러 번 다시 만들기보다 한 번에 신중하게 눌러요.</li></ul>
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
    <p><b>{span}</b> 동안 수업 화면을 떠나 있었어요. 30초가 넘는 이동은 선생님 화면에 <b>이탈</b>로 기록돼요.</p>
    <button type="button" className="btn primary lg full" autoFocus onClick={onClose}>수업으로 돌아왔어요 · 계속하기</button>
  </section></div>;
}


export const CHAT_MODE_OPTIONS = [
  { id: 'friend', icon: '😎', label: '찐친 모드', desc: '반말로 편하게, 친구랑 수다 떨듯이', hello: '오 왔어? 노래 만들 이야기 같이 찾아보자! 뭐에 대해 얘기하고 싶어? 아래에서 골라도 되고 그냥 말해도 돼 ㅋㅋ' },
  { id: 'kind', icon: '🙂', label: '다정 모드', desc: '차분한 존댓말, 다정한 선배처럼', hello: '반가워요! 노래로 남기고 싶은 이야기를 천천히 같이 찾아봐요. 아래에서 소재를 고르거나 하고 싶은 말을 바로 적어도 좋아요.' },
  { id: 'producer', icon: '🎧', label: '프로듀서 모드', desc: '노래 만드는 사람처럼, 장면과 한 줄을 찾아요', hello: '자, 오늘 곡 작업 시작해 볼까요? 노래가 될 만한 이야기부터 찾아보죠. 어떤 얘기로 한 곡 써 볼래요?' },
];

export function ChatModePicker({ onPick, disabled }) {
  return <div className="mode-picker">
    <p className="topic-title">먼저 대화 스타일을 골라 주세요 <small>나중에 ‘대화 다시 시작하기’로 바꿀 수 있어요</small></p>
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
      <div className="polish-card-top"><strong>{POLISH_ICON[version.type] || '✨'} {version.label}</strong><span className="polish-badges">{version.type === 'rhyme' && <span className={`badge ${version.rhymeOk ? 'success' : 'warning'}`}>{version.rhymeOk ? '1절·2절 모두 라임 ✓' : '라임이 덜 맞았어요'}</span>}<span className="badge">바뀐 줄 {changed[index].length}개</span></span></div>
      {version.note && <p className="polish-note">{version.note}</p>}
      {version.lost?.length > 0 && <p className="polish-warn">⚠️ 이 버전에서는 <b>{version.lost.join(', ')}</b> 표현이 보이지 않아요. 반영한 뒤 그 문법이 남아 있는지 꼭 확인해요.</p>}
      <RhymeView text={version.lyrics} changed={changed[index]} compact />
      {version.changes?.length > 0 && <div className="polish-changes"><strong>어디를, 왜 바꿨나요?</strong><ol>{version.changes.map((change, i) => <li key={i}>{change.before && <s>{change.before}</s>}<span className="pc-arrow" aria-hidden="true">→</span><b>{change.after}</b>{change.why && <small>{change.why}</small>}</li>)}</ol></div>}
    </article>
    <div className="deck-nav">
      <button type="button" className="btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>← 이전 제안</button>
      <span className="deck-count">{index + 1} / {versions.length}</span>
      <button type="button" className="btn ghost" onClick={() => go(index + 1)} disabled={index >= versions.length - 1}>다음 제안 →</button>
    </div>
    <div className="row wrap"><button type="button" className="btn primary" disabled={appliedIndex === index && current === version.lyrics} onClick={() => onApply(index)}>이 버전으로 바꾸기</button>{canUndo && <button type="button" className="btn ghost" onClick={onUndo}>↺ 바꾸기 전으로</button>}</div>
    <small className="muted">고른 버전이 아래 ‘최종 가사’에 바로 들어가요. 내 뜻이 그대로인지 확인하고, 마음에 드는 줄만 골라 직접 고쳐도 돼요.</small>
  </section>;
}

export const SUNO_GUIDE = [
  { id: 'signup', icon: '🔑', title: '회원가입', steps: [
    { img: 'signup-1', title: 'Suno 열고 ‘로그인’', text: '위의 ‘Suno 열기’를 눌러 suno.com에 들어가요. 오른쪽 위 ‘로그인’을 눌러요. ‘앱 열기’는 누르지 않아도 돼요. 앱을 깔지 않고 인터넷 창에서 그대로 만들어요.' },
    { img: 'signup-2', title: '‘Google로 계속하기’', text: '가입과 로그인이 한 번에 돼요. 선생님이 안내한 계정(예: 학교 구글 계정)을 써요. 구글 계정이 없으면 Apple이나 전화번호로도 할 수 있어요.' },
    { img: 'signup-3', title: '내 계정 고르기', text: '휴대전화에 저장된 구글 계정 중 내 것을 눌러요. 처음이면 이용 약관 동의나 이름(닉네임) 정하기 화면이 나올 수 있어요. 이름은 실명 대신 별명을 써도 돼요.', note: '사진 속 이름과 메일 주소는 예시로 바꿔 두었어요.' },
    { img: 'signup-4', title: '맨 아래 가운데 🎵 버튼', text: '로그인되면 이 화면이 나와요. 가운데 큰 입력칸 말고, 화면 맨 아래 가운데의 주황색 🎵 버튼을 눌러 만들기 화면으로 가요. Upgrade·할인 광고는 유료라 누르지 않아요.' },
  ] },
  { id: 'create', icon: '🎼', title: '노래 만들기', steps: [
    { img: 'create-1', title: '‘Advanced’ 누르기', text: '처음엔 Simple(간단히)이 골라져 있어요. Simple은 노래 설명만 쓰는 곳이라, 내 가사를 넣으려면 옆의 Advanced(고급)를 눌러요. 오른쪽 v6-mini(모델)는 그대로 둬요.' },
    { img: 'create-2', title: 'Lyrics 칸에 ① 가사', text: 'Lyrics(가사) 칸을 누르고, 위에서 ① 가사 복사를 누른 뒤 길게 눌러 붙여 넣어요. 회색 영어 글씨는 예시라 붙여 넣으면 사라져요.' },
    { img: 'create-3', title: 'Styles ② · Song Title ③ · Create', text: '아래로 내려 Styles(스타일) 칸에 ② 스타일을, Song Title(노래 제목) 칸에 ③ 제목을 붙여 넣어요. More Options(추가 설정)는 그대로 두고 맨 아래 Create(만들기)를 눌러요. 1~2분 뒤 노래 2곡이 만들어져요.' },
  ] },
  { id: 'share', icon: '🔗', title: '링크 공유', steps: [
    { img: 'share-1', title: '보관함에서 듣고 ➦ 공유', text: '만든 노래는 화면 아래 ‖\\ 모양 Library(보관함)에 있어요. ▶로 들어 보고, 마음에 드는 곡의 공유 화살표(➦)를 눌러요. ‘Upgrade for full song’이 붙은 곡은 1분만 들을 수 있는 유료 안내라 고르지 않아요.' },
    { img: 'share-2', title: '링크 복사 → 여기에 붙여 넣기', text: '‘링크 공유’ 창에서 링크 옆 복사 아이콘(⧉)을 눌러요. 이 화면으로 돌아와 아래 ‘완성한 노래 링크’ 칸에 붙여 넣으면 끝! 친구에게 보내는 버튼은 누르지 않아도 돼요.', note: '사진 속 개인 연락처는 가려 두었어요.' },
  ] },
];
const GLOSSARY = [['Sign in · 로그인', '로그인'], ['Advanced', '고급(가사 직접 넣기)'], ['Simple', '간단히(설명만)'], ['Lyrics', '가사'], ['Styles', '음악 스타일'], ['Song Title (Optional)', '노래 제목(선택)'], ['More Options', '추가 설정 · 그대로'], ['Create', '만들기'], ['Library', '내 노래 보관함'], ['Upgrade', '유료 결제 · 누르지 않기']];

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
    <summary>📱 휴대전화로 Suno 노래 만들기 · 실제 화면 안내</summary>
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
    <div className="sg-glossary"><strong>화면의 영어, 이런 뜻이에요</strong>{GLOSSARY.map(([en, ko]) => <span key={en}><b lang="en">{en}</b> {ko}</span>)}</div>
    <small className="muted">2026년 11월 휴대전화 인터넷 창(suno.com) 화면이에요. Suno가 업데이트되면 버튼 위치·이름이 조금 다를 수 있어요.</small>
  </details>;
}
