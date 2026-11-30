import React, { useEffect, useMemo, useRef, useState } from 'react';
import { STEP_GUIDES } from './examples.js';
import { STAGES } from '../shared/stages.js';
import { STYLE_GROUPS, STYLE_PRESETS, parseStyle, toggleStyle, presetStyle, styleTagCount } from './sunoStyles.js';

export const tidy = value => String(value || '').trim();
export const lyricLines = value => tidy(value).split(/\n/).map(line => line.trim()).filter(line => line && !/^\[[^\]]+\]$/.test(line));

export function useWide(query = '(min-width: 1100px)') {
  const get = () => typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : true;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const list = window.matchMedia(query);
    const update = () => setWide(list.matches);
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, [query]);
  return wide;
}

export function ErrorMessage({ error }) {
  if (!error) return null;
  return <div className="notice error" role="alert"><strong>{error.message}</strong>{error.code && <small className="error-detail">진단 코드: {error.code}{error.requestId ? ` · 문의 번호: ${error.requestId}` : ''}</small>}</div>;
}

export function LengthMeter({ text, language }) {
  const lines = lyricLines(text);
  const count = tidy(text).length;
  const valid = lines.length >= 4 && lines.length <= 16 && (language === 'ko' ? count >= 40 && count <= 1000 : count >= 20);
  const message = !lines.length ? '한 줄에 장면 하나씩.' : lines.length < 4 ? `4줄 이상 써 주세요. (지금 ${lines.length}줄)` : lines.length > 16 ? '16줄 이내로 줄여 주세요.' : language === 'ko' && count < 40 ? '조금 더 구체적으로 (40자 이상)' : language === 'ko' && count > 1000 ? '1,000자 이내로 줄여 주세요.' : language === 'en' && count < 20 ? '조금 더 써 주세요.' : lines.length > 8 ? '통과! 4~8줄이면 더 부르기 좋아요.' : '좋은 분량이에요. ✓';
  return <div className={`length-meter ${valid ? 'valid' : ''}`} aria-live="polite"><div className="length-meter-row"><span><b>{lines.length}</b>줄 <span className="muted">/ 권장 4~8줄</span></span><span>{count.toLocaleString()}자</span></div><div className="meter-track"><span style={{ width: `${Math.min(100, (lines.length / 8) * 100)}%` }} /></div><small>{message}</small></div>;
}

export function Stepper({ stage, view, onSelect, busy, free, limit = STAGES.length - 1 }) {
  const listRef = useRef(null);
  useEffect(() => {
    const active = listRef.current?.querySelector('[aria-current="step"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [view]);
  return <nav className="stepper" aria-label="작사 활동 단계">
    <div className="stepper-progress" aria-hidden="true"><span style={{ width: `${(Math.min(stage, STAGES.length - 1) / (STAGES.length - 1)) * 100}%` }} /></div>
    <ol ref={listRef}>
      {STAGES.map((label, index) => {
        const done = index < stage;
        const locked = !free && index > stage;
        const closed = !free && index > limit;
        return <li key={label}><button type="button" className={`step-chip ${view === index ? 'active' : ''} ${done ? 'done' : ''} ${closed ? 'closed' : ''}`} disabled={locked || !!busy} aria-current={view === index ? 'step' : undefined} onClick={() => onSelect(index)}>
          <span className="step-num">{done ? '✓' : closed ? '🔒' : index + 1}</span><span className="step-label">{label}</span>{locked && <span className="sr-only">잠김</span>}
        </button></li>;
      })}
    </ol>
  </nav>;
}

const guideKey = index => `gsm-guide-closed-${index}`;
function guideClosed(index) { try { return sessionStorage.getItem(guideKey(index)) === '1'; } catch { return false; } }
function rememberGuide(index, closed) { try { if (closed) sessionStorage.setItem(guideKey(index), '1'); else sessionStorage.removeItem(guideKey(index)); } catch { /* ignore */ } }

export function StepGuide({ index, layout = 'side' }) {
  const guide = STEP_GUIDES[index];
  const ref = useRef(null);
  if (!guide) return null;
  return <aside className={`guide guide-${layout}`} aria-label="이번 단계 도움말">
    <details open={!guideClosed(index)} key={index} ref={ref} onToggle={event => rememberGuide(index, !event.currentTarget.open)}>
      <summary><span className="guide-icon" aria-hidden="true">💡</span><span>예시 보기 · 할 일</span></summary>
      <div className="guide-body">
        <p className="guide-goal">{guide.goal}</p>
        <ul className="guide-checklist">{guide.checklist.map(item => <li key={item}>{item}</li>)}</ul>
        <div className="guide-example">
          <span className="eyebrow">EXAMPLE</span>
          <h4>{guide.example.title}</h4>
          {guide.example.blocks.map(block => <div className="guide-block" key={block.label}><small>{block.label}</small><p className="pre-wrap">{block.text}</p></div>)}
          {guide.example.tip && <p className="guide-tip">{guide.example.tip}</p>}
        </div>
        <button type="button" className="btn small ghost guide-close" onClick={() => { if (ref.current) ref.current.open = false; }}>접기 ▴</button>
      </div>
    </details>
  </aside>;
}

export function QuizForm({ unit, answers, onChange, feedback, disabled, answerKey }) {
  return <ol className="quiz-list">
    {unit.quiz.map((question, index) => {
      const result = feedback?.results?.[index];
      const keyValue = answerKey?.[index];
      return <li className={`quiz-card ${result ? (result.correct ? 'correct' : 'wrong') : ''}`} key={question.id}>
        <div className="quiz-card-head"><span className="quiz-number">{index + 1}</span>{result && <span className={`badge ${result.correct ? 'success' : 'danger'}`}>{result.correct ? '정답' : '오답'}</span>}</div>
        <p className="quiz-prompt pre-wrap" id={`${question.id}-prompt`}>{question.prompt}</p>
        <div className="quiz-options" role="radiogroup" aria-labelledby={`${question.id}-prompt`}>{question.options.map((option, optionIndex) => <label key={option} className={`quiz-option ${answers[index] === optionIndex ? 'chosen' : ''}`}><input type="radio" name={question.id} checked={answers[index] === optionIndex} disabled={disabled} onChange={() => onChange(index, optionIndex)} /><span className="option-mark" aria-hidden="true">{'①②③④'[optionIndex]}</span><span>{option}</span></label>)}</div>
        {keyValue !== undefined && !result && <p className="answer-peek">교사 미리보기 정답: {question.options[keyValue]}</p>}
        {result && <div className={`quiz-explanation ${result.correct ? 'correct' : ''}`}>{!result.correct && <strong>정답: {result.answer}</strong>}<p>{result.explanation}</p></div>}
      </li>;
    })}
  </ol>;
}

export const UnitTabs = React.forwardRef(function UnitTabs({ units, current, onSelect, status, label, nudge }, ref) {
  return <div className="unit-tabs" role="tablist" aria-label={label} ref={ref}>
    {units.map(item => {
      const state = status(item);
      return <button type="button" role="tab" key={item.id} aria-selected={current?.id === item.id} className={`unit-tab ${current?.id === item.id ? 'active' : ''} ${state.done ? 'done' : ''} ${nudge === item.id ? 'nudge' : ''}`} onClick={() => onSelect(item.id)}>{nudge === item.id && <span className="nudge-tip">다음은 여기 👆</span>}
        <span className="unit-tab-mark" aria-hidden="true">{state.done ? '✓' : '○'}</span><span className="unit-tab-title">{item.title}</span>{state.text && <small>{state.text}</small>}
      </button>;
    })}
  </div>;
});

export function useSelectedUnits(curriculum, selectedIds) {
  return useMemo(() => (selectedIds || []).map(id => curriculum.find(unit => unit.id === id)).filter(Boolean), [curriculum, selectedIds]);
}

/** Suno Style 칩 선택기. 선택 상태는 Style 문자열에서 바로 읽으므로 직접 고쳐 쓴 내용과 항상 일치해요. */
export function StylePicker({ value, onChange, disabled }) {
  const { chosen, custom } = parseStyle(value);
  const [info, setInfo] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const say = (group, text) => setInfo({ group, text });
  const infoLine = group => info?.group === group && <p className="style-info" role="status">ℹ️ {info.text}</p>;
  return <div className={`style-picker ${showAll ? 'show-desc' : ''}`}>
    <div className="style-top"><span className="style-label">빠른 추천</span><button type="button" className={`chip mini ${showAll ? 'selected' : ''}`} aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>📖 뜻 함께 보기</button></div>
    <div className="chip-row">{STYLE_PRESETS.map(preset => <button type="button" key={preset.name} className="chip preset" disabled={disabled} onClick={() => { onChange(presetStyle(value, preset)); say('preset', `‘${preset.name}’ 조합을 넣었어요. 칩을 눌러 바꿔 보세요.`); }}>{preset.name}</button>)}</div>
    {infoLine('preset')}
    {STYLE_GROUPS.map(group => <div className="style-group" key={group.id}>
      <span className="style-label">{group.label}<small>{group.hint}</small></span>
      <div className="chip-row">{group.items.map(item => { const on = chosen[group.id].includes(item.value); return <button type="button" key={item.value} className={`chip ${on ? 'selected' : ''}`} aria-pressed={on} disabled={disabled} title={item.desc} onClick={() => { onChange(toggleStyle(value, group.id, item.value)); say(group.id, on ? `‘${item.ko}’ 선택을 풀었어요.` : `${item.ko} (${item.value}) — ${item.desc}`); }}>{item.ko}<span lang="en">{item.value}</span>{showAll && <small className="chip-desc">{item.desc}</small>}</button>; })}</div>
      {infoLine(group.id)}
    </div>)}
    {custom.length > 0 && <p className="small muted">직접 쓴 말: {custom.join(', ')}</p>}
    <small className="muted">태그 {styleTagCount(value)}개 · 4~10개가 좋아요</small>
  </div>;
}
