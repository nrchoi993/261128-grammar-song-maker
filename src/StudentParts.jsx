import React, { useEffect, useMemo, useRef, useState } from 'react';
import { STEP_GUIDES } from './examples.js';
import { STAGES } from '../shared/stages.js';
import { STYLE_GROUPS, STYLE_PRESETS, parseStyle, toggleStyle, presetStyle, describeChip } from './sunoStyles.js';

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
  const message = !lines.length ? '한 줄에 하나의 장면이나 생각을 적어 보세요.' : lines.length < 4 ? `생각을 조금 더 펼쳐서 4줄 이상 써 주세요. (지금 ${lines.length}줄)` : lines.length > 16 ? '비슷한 생각을 묶어서 16줄 이내로 다듬어 주세요.' : language === 'ko' && count < 40 ? '장면이나 감정을 조금 더 구체적으로 적어 주세요. (40자 이상)' : language === 'ko' && count > 1000 ? '핵심 장면을 골라 1,000자 이내로 줄여 주세요.' : language === 'en' && count < 20 ? '전하고 싶은 생각이 드러나도록 조금 더 구체적으로 써 주세요.' : lines.length > 8 ? '분량은 통과했어요. 노래로 부르기 좋게 4~8줄로 다듬어도 좋아요.' : '노래 한 절에 어울리는 분량이에요. ✓';
  return <div className={`length-meter ${valid ? 'valid' : ''}`} aria-live="polite"><div className="length-meter-row"><span><b>{lines.length}</b>줄 <span className="muted">/ 권장 4~8줄</span></span><span>{count.toLocaleString()}자</span></div><div className="meter-track"><span style={{ width: `${Math.min(100, (lines.length / 8) * 100)}%` }} /></div><small>{message}</small></div>;
}

export function Stepper({ stage, view, onSelect, busy, free }) {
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
        return <li key={label}><button type="button" className={`step-chip ${view === index ? 'active' : ''} ${done ? 'done' : ''}`} disabled={locked || !!busy} aria-current={view === index ? 'step' : undefined} onClick={() => onSelect(index)}>
          <span className="step-num">{done ? '✓' : index + 1}</span><span className="step-label">{label}</span>{locked && <span className="sr-only">잠김</span>}
        </button></li>;
      })}
    </ol>
  </nav>;
}

export function StepGuide({ index, layout = 'side', defaultOpen }) {
  const guide = STEP_GUIDES[index];
  if (!guide) return null;
  return <aside className={`guide guide-${layout}`} aria-label="이번 단계 도움말">
    <details open={defaultOpen}>
      <summary><span className="guide-icon" aria-hidden="true">💡</span><span>예시 보기 · 이번 단계에서 할 일</span></summary>
      <div className="guide-body">
        <p className="guide-goal">{guide.goal}</p>
        <ul className="guide-checklist">{guide.checklist.map(item => <li key={item}>{item}</li>)}</ul>
        <div className="guide-example">
          <span className="eyebrow">EXAMPLE</span>
          <h4>{guide.example.title}</h4>
          {guide.example.blocks.map(block => <div className="guide-block" key={block.label}><small>{block.label}</small><p className="pre-wrap">{block.text}</p></div>)}
          {guide.example.tip && <p className="guide-tip">{guide.example.tip}</p>}
        </div>
      </div>
    </details>
  </aside>;
}

export function SlideViewer({ unit }) {
  const slides = unit?.slides || [];
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); }, [unit?.id]);
  if (!slides.length) return null;
  const slide = slides[Math.min(index, slides.length - 1)];
  return <section className="slide-viewer" aria-label={`${unit.title} 개념 슬라이드`}>
    <div className="slide-top"><span className="eyebrow">PPT 개념 슬라이드</span><span className="slide-count">{index + 1} / {slides.length}</span></div>
    <article className="slide" key={`${unit.id}-${index}`}>
      <h3>{slide.title}</h3>
      {slide.points?.length > 0 && <ul>{slide.points.map(point => <li key={point}>{point}</li>)}</ul>}
      {slide.examples?.length > 0 && <div className="slide-examples">{slide.examples.map(example => <div className="slide-example" key={example.en}><p lang="en">{example.en}</p><small>{example.ko}</small></div>)}</div>}
      {slide.ref && <small className="slide-ref">출처 · {slide.ref}</small>}
    </article>
    <div className="slide-nav">
      <button type="button" className="btn small ghost" onClick={() => setIndex(value => Math.max(0, value - 1))} disabled={index === 0}>← 이전</button>
      <div className="slide-dots" role="tablist" aria-label="슬라이드 선택">{slides.map((item, i) => <button type="button" role="tab" key={item.title} aria-selected={i === index} aria-label={`${i + 1}번 슬라이드: ${item.title}`} className={i === index ? 'active' : ''} onClick={() => setIndex(i)} />)}</div>
      <button type="button" className="btn small ghost" onClick={() => setIndex(value => Math.min(slides.length - 1, value + 1))} disabled={index >= slides.length - 1}>다음 →</button>
    </div>
  </section>;
}

/** Inline worksheet lines with text inputs and selects, aligned with the flattened answers array. */
export function SheetForm({ unit, values, onChange, results, answerKey, disabled }) {
  let counter = 0;
  return <div className="sheet">
    {unit.sheet.sections.map(section => <section className="sheet-section" key={section.title}>
      <h4>{section.title}</h4>
      <ol className="sheet-lines">
        {section.lines.map(line => <li className="sheet-line" key={line.id}>
          {line.segments.map((segment, segmentIndex) => {
            if (segment.type === 'text') return <span key={segmentIndex}>{segment.value}</span>;
            const index = counter++;
            const state = results ? (results[index] ? 'correct' : 'wrong') : '';
            const value = values[index];
            const reveal = answerKey && results && !results[index] ? answerKey[index] : '';
            if (segment.type === 'select') {
              return <span className={`blank-wrap ${state}`} key={segmentIndex}><select className={`blank-select ${state}`} aria-label={`${index + 1}번 빈칸`} value={Number.isInteger(value) ? value : ''} disabled={disabled} onChange={event => onChange(index, event.target.value === '' ? '' : Number(event.target.value))}>
                <option value="">선택</option>
                {segment.options.map((option, optionIndex) => <option key={option} value={optionIndex}>{option}</option>)}
              </select>{reveal && <span className="blank-answer">정답: {reveal}</span>}</span>;
            }
            const chars = Math.max(segment.size || 3, (segment.hint || '').length);
            const width = segment.ko ? `calc(${Math.min(16, Math.max(3, chars)) * 1.05}em + 22px)` : `calc(${Math.min(30, Math.max(4, chars))}ch + 24px)`;
            return <span className={`blank-wrap ${state}`} key={segmentIndex}><input className={`blank-input ${state}`} aria-label={`${index + 1}번 빈칸${segment.hint ? ` (힌트: ${segment.hint})` : ''}`} style={{ width }} value={typeof value === 'string' ? value : ''} placeholder={segment.hint || ''} disabled={disabled} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={event => onChange(index, event.target.value)} />{reveal && <span className="blank-answer">정답: {reveal}</span>}</span>;
          })}
        </li>)}
      </ol>
    </section>)}
  </div>;
}

export function countSheetBlanks(unit) {
  return (unit?.sheet?.sections || []).reduce((sum, section) => sum + section.lines.reduce((n, line) => n + line.segments.filter(segment => segment.type !== 'text').length, 0), 0);
}

export function QuizForm({ unit, answers, onChange, feedback, disabled, answerKey }) {
  return <ol className="quiz-list">
    {unit.quiz.map((question, index) => {
      const result = feedback?.results?.[index];
      const keyValue = answerKey?.[index];
      return <li className={`quiz-card ${result ? (result.correct ? 'correct' : 'wrong') : ''}`} key={question.id}>
        <div className="quiz-card-head"><span className="quiz-number">{index + 1}</span><span className={`badge ${question.type === 'short' ? 'warning' : ''}`}>{question.type === 'short' ? '단답형' : '객관식'}</span>{result && <span className={`badge ${result.correct ? 'success' : 'danger'}`}>{result.correct ? '정답' : '오답'}</span>}</div>
        <p className="quiz-prompt pre-wrap" id={`${question.id}-prompt`}>{question.prompt}</p>
        {question.type === 'short'
          ? <input className="quiz-input" aria-labelledby={`${question.id}-prompt`} value={typeof answers[index] === 'string' ? answers[index] : ''} disabled={disabled} placeholder={question.placeholder || '답을 입력하세요'} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={event => onChange(index, event.target.value)} />
          : <div className="quiz-options" role="radiogroup" aria-labelledby={`${question.id}-prompt`}>{question.options.map((option, optionIndex) => <label key={option} className={`quiz-option ${answers[index] === optionIndex ? 'chosen' : ''}`}><input type="radio" name={question.id} checked={answers[index] === optionIndex} disabled={disabled} onChange={() => onChange(index, optionIndex)} /><span>{option}</span></label>)}</div>}
        {keyValue !== undefined && !result && <p className="answer-peek">교사 미리보기 정답: {question.type === 'short' ? keyValue : question.options[keyValue]}</p>}
        {result && <div className={`quiz-explanation ${result.correct ? 'correct' : ''}`}>{!result.correct && <strong>정답: {result.answer}</strong>}<p>{result.explanation}</p></div>}
      </li>;
    })}
  </ol>;
}

export function UnitTabs({ units, current, onSelect, status, label }) {
  return <div className="unit-tabs" role="tablist" aria-label={label}>
    {units.map(item => {
      const state = status(item);
      return <button type="button" role="tab" key={item.id} aria-selected={current?.id === item.id} className={`unit-tab ${current?.id === item.id ? 'active' : ''} ${state.done ? 'done' : ''}`} onClick={() => onSelect(item.id)}>
        <span className="unit-tab-mark" aria-hidden="true">{state.done ? '✓' : '○'}</span><span className="unit-tab-title">{item.title}</span>{state.text && <small>{state.text}</small>}
      </button>;
    })}
  </div>;
}

export function useSelectedUnits(curriculum, selectedIds) {
  return useMemo(() => (selectedIds || []).map(id => curriculum.find(unit => unit.id === id)).filter(Boolean), [curriculum, selectedIds]);
}

/** Suno Style 칩 선택기. 선택 상태는 Style 문자열에서 바로 읽으므로 직접 고쳐 쓴 내용과 항상 일치해요. */
export function StylePicker({ value, onChange, disabled }) {
  const { chosen, custom } = parseStyle(value);
  const [info, setInfo] = useState('칩을 누르면 뜻이 여기에 나와요. 다시 누르면 선택이 풀려요.');
  const length = String(value || '').length;
  return <div className="style-picker">
    <div className="style-presets"><span className="style-label">빠른 추천</span><div className="chip-row">{STYLE_PRESETS.map(preset => <button type="button" key={preset.name} className="chip preset" disabled={disabled} onClick={() => { onChange(presetStyle(value, preset)); setInfo(`‘${preset.name}’ 조합을 넣었어요. 원하는 칩만 바꿔 보세요.`); }}>{preset.name}</button>)}</div></div>
    {STYLE_GROUPS.map(group => <div className="style-group" key={group.id}>
      <span className="style-label">{group.label}<small>{group.hint}</small></span>
      <div className="chip-row">{group.items.map(item => { const on = chosen[group.id].includes(item.value); return <button type="button" key={item.value} className={`chip ${on ? 'selected' : ''}`} aria-pressed={on} disabled={disabled} title={item.desc} onClick={() => { onChange(toggleStyle(value, group.id, item.value)); setInfo(on ? `‘${item.ko}’ 선택을 풀었어요.` : describeChip(item.value)); }}>{item.ko}<span lang="en">{item.value}</span></button>; })}</div>
    </div>)}
    <p className="style-info" role="status">ℹ️ {info}</p>
    {custom.length > 0 && <p className="small muted">직접 쓴 표현: {custom.join(', ')}</p>}
    <small className={`muted ${length > 1000 ? 'error-text' : ''}`}>{length.toLocaleString()} / 1,000자 · Suno는 앞쪽 단어를 더 강하게 반영해요.</small>
  </div>;
}
