import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HELP_LEVELS } from '../shared/grammar-check.js';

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

/** Three polished versions as swipe cards. Choosing one replaces the final lyrics right away (with undo). */
export function PolishCards({ versions, current, onApply, onUndo, canUndo, appliedIndex }) {
  const [index, setIndex] = useState(0);
  const touch = useRef(null);
  useEffect(() => { setIndex(0); }, [versions]);
  if (!versions?.length) return null;
  const go = next => setIndex(Math.max(0, Math.min(versions.length - 1, next)));
  const version = versions[index];
  return <section className="polish-cards" aria-label="가사 다듬기 제안"
    onTouchStart={event => { touch.current = event.touches[0].clientX; }}
    onTouchEnd={event => { if (touch.current === null) return; const dx = event.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(index + (dx < 0 ? 1 : -1)); }}>
    <div className="polish-head"><span className="eyebrow">RHYTHM IDEAS · 넘겨 보고 마음에 드는 버전을 골라요</span><span className="deck-count">{index + 1} / {versions.length}</span></div>
    <article className={`polish-card ${appliedIndex === index ? 'applied' : ''}`} key={index}>
      <div className="polish-card-top"><strong>{version.label}</strong>{appliedIndex === index && <span className="badge success">✓ 최종 가사에 반영됨</span>}</div>
      {version.note && <p className="polish-note">{version.note}</p>}
      <pre className="polish-lyrics">{version.lyrics}</pre>
    </article>
    <div className="deck-nav">
      <button type="button" className="btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>←</button>
      <div className="deck-dots">{versions.map((item, i) => <button type="button" key={i} aria-label={`${i + 1}번 제안`} className={i === index ? 'active' : ''} onClick={() => go(i)} />)}</div>
      <button type="button" className="btn ghost" onClick={() => go(index + 1)} disabled={index >= versions.length - 1}>→</button>
    </div>
    <div className="row wrap"><button type="button" className="btn primary" disabled={appliedIndex === index && current === version.lyrics} onClick={() => onApply(index)}>이 버전으로 바꾸기</button>{canUndo && <button type="button" className="btn ghost" onClick={onUndo}>↺ 바꾸기 전으로</button>}</div>
    <small className="muted">고른 버전이 아래 ‘최종 가사’에 바로 들어가요. 내 뜻이 그대로인지 확인하고 직접 고쳐도 돼요.</small>
  </section>;
}

const SUNO_STEPS = [
  { title: '만들기(Create) 누르기', en: 'Create', text: 'Suno 앱(또는 suno.com)에 로그인한 뒤, 화면 아래 가운데의 둥근 Create 버튼을 눌러요.', screen: 'home' },
  { title: 'Custom(직접 설정) 켜기', en: 'Custom', text: '만들기 화면 위쪽 오른쪽의 Custom 스위치를 켜요. 그래야 내 가사·스타일·제목을 넣을 수 있어요.', screen: 'custom' },
  { title: '가사(Lyrics) 붙여 넣기', en: 'Lyrics', text: '①번에서 복사한 가사를 Lyrics 칸에 길게 눌러 붙여 넣어요. Instrumental(반주만)은 꺼 둬요.', screen: 'lyrics' },
  { title: '스타일(Styles) 붙여 넣기', en: 'Styles', text: '②번에서 복사한 스타일을 Styles 칸에 붙여 넣어요. Advanced options(고급 설정)는 그대로 둬도 돼요.', screen: 'styles' },
  { title: '제목(Title) 넣고 Create', en: 'Title → Create', text: '③번 제목을 Title 칸에 붙여 넣고 아래 Create를 눌러요. 1~2분 뒤 노래 2곡이 만들어져요.', screen: 'title' },
  { title: '링크 복사(Copy link)', en: 'Share → Copy link', text: '마음에 드는 곡을 눌러 들어 보고, 공유(Share 또는 ⋯) → Copy link로 링크를 복사해 아래 칸에 붙여 넣어요.', screen: 'share' },
];
const GLOSSARY = [['Create', '만들기'], ['Custom', '직접 설정'], ['Lyrics', '가사'], ['Instrumental', '반주만(목소리 없음)'], ['Styles', '음악 스타일'], ['Title', '제목'], ['Share', '공유'], ['Copy link', '링크 복사'], ['Library', '내 노래 보관함']];

function PhoneMock({ screen, step }) {
  const on = name => screen === name ? 'hot' : '';
  return <div className="phone" aria-hidden="true"><div className="phone-notch" />
    {screen === 'home' && <div className="pm-body"><div className="pm-bar" /><div className="pm-cards"><span /><span /><span /></div><div className="pm-tabbar"><span /><span className="pm-create hot">＋<small>Create</small></span><span /></div></div>}
    {['custom', 'lyrics', 'styles', 'title'].includes(screen) && <div className="pm-body">
      <div className="pm-top"><b>Create</b><span className={`pm-toggle ${on('custom')}`}>Custom <i /></span></div>
      <div className={`pm-field tall ${on('lyrics')}`}><small>Lyrics</small><em>[Verse 1]…</em><span className="pm-switch">Instrumental <i className="off" /></span></div>
      <div className={`pm-field ${on('styles')}`}><small>Styles</small><em>indie pop, warm…</em></div>
      <div className={`pm-field ${on('title')}`}><small>Title</small><em>창가의 우리</em></div>
      <div className={`pm-cta ${screen === 'title' ? 'hot' : ''}`}>Create</div>
    </div>}
    {screen === 'share' && <div className="pm-body"><div className="pm-song"><span className="pm-cover" /><div><b>창가의 우리</b><small>v6-mini</small></div><span className="pm-dots hot">⋯</span></div><div className="pm-song"><span className="pm-cover b" /><div><b>창가의 우리</b><small>v6-mini</small></div><span className="pm-dots">⋯</span></div><div className="pm-sheet"><span>Share</span><span className="hot">Copy link</span></div></div>}
    <span className="pm-step">{step}</span>
  </div>;
}

/** Korean, picture-based guide for making the song in the Suno mobile app. Teacher screenshots in /suno-guide/step-N.png replace the drawings. */
export function SunoMobileGuide() {
  const [index, setIndex] = useState(0);
  const [missing, setMissing] = useState({});
  const step = SUNO_STEPS[index];
  const src = `/suno-guide/step-${index + 1}.png`;
  return <details className="suno-guide" open>
    <summary>📱 휴대전화로 Suno 노래 만들기 · 그림 안내</summary>
    <div className="sg-body">
      <div className="sg-visual">{missing[index] ? <PhoneMock screen={step.screen} step={index + 1} /> : <img src={src} alt={`${index + 1}단계 화면: ${step.title}`} onError={() => setMissing(previous => ({ ...previous, [index]: true }))} />}</div>
      <div className="sg-text">
        <span className="eyebrow">STEP {index + 1} / {SUNO_STEPS.length}</span>
        <h4>{step.title}</h4>
        <p className="sg-en">화면의 영어: <b lang="en">{step.en}</b></p>
        <p>{step.text}</p>
        <div className="deck-nav"><button type="button" className="btn ghost small" onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0}>← 이전</button><div className="deck-dots">{SUNO_STEPS.map((item, i) => <button type="button" key={i} aria-label={`${i + 1}단계`} className={i === index ? 'active' : ''} onClick={() => setIndex(i)} />)}</div><button type="button" className="btn primary small" onClick={() => setIndex(Math.min(SUNO_STEPS.length - 1, index + 1))} disabled={index === SUNO_STEPS.length - 1}>다음 →</button></div>
      </div>
    </div>
    <div className="sg-glossary"><strong>영어 버튼 뜻</strong>{GLOSSARY.map(([en, ko]) => <span key={en}><b lang="en">{en}</b> {ko}</span>)}</div>
    <small className="muted">Suno 앱은 업데이트에 따라 버튼 위치·이름이 조금 다를 수 있어요. 휴대전화 화면을 한국어로 번역하고 싶다면 브라우저(크롬 등)에서 suno.com을 열고 ‘번역’ 기능을 써도 돼요.</small>
  </details>;
}
