import test from 'node:test';
import assert from 'node:assert/strict';
import grammar from '../content/grammar.json' with {type:'json'};
import {sanitizeProgress, sanitizeCurriculum, progressRevision, studentSummary, permittedStage} from '../server/core.js';
import {gradeSheet, gradeUnitQuiz, sheetAnswerValues, sheetBlanks, answerMatches, parseSheetLine} from '../shared/grading.js';
import {STAGES, MIN_GRAMMAR, MAX_GRAMMAR, migrateLegacyStage} from '../shared/stages.js';

const koreanLyrics = ['오늘도 친구들과 함께 걸어가', '작은 꿈을 서로에게 들려줘', '넘어져도 다시 함께 일어나', '우리들의 내일을 향해 나아가'].join('\n');
const englishLyrics = ['I wonder if you remember', 'We sing so that you can smile', 'If I were a shining star', 'I would guide you from afar'].join('\n');
const ids = ['l1-whether', 'l2-so-that'];
const done = Object.fromEntries(ids.map(id => [id, {completed: true, score: 100, best: 100, attempts: 1}]));
const passed = Object.fromEntries(ids.map(id => [id, {passed: true, score: 90, attempts: 1}]));
const base = {id: 'student1', roomId: 'room1', stage: 0, theme: '', koreanLyrics: '', selectedGrammar: [], quizResults: {}, sheetResults: {}, englishLyrics: '', chat: []};
const ready = {...base, stage: 3, theme: '친구와 미래의 꿈', koreanLyrics, selectedGrammar: ids};

test('the learning flow has eight stages and two to five grammar choices', () => {
  assert.equal(STAGES.length, 8);
  assert.equal(MIN_GRAMMAR, 2); assert.equal(MAX_GRAMMAR, 5);
  assert.deepEqual([0, 3, 4, 5, 6].map(migrateLegacyStage), [0, 3, 5, 6, 7]);
});
test('theme is required before the Korean draft stage', () => {
  assert.throws(() => sanitizeProgress(base, {stage: 1}, grammar));
  assert.doesNotThrow(() => sanitizeProgress(base, {theme: '친구와 꿈', stage: 1}, grammar));
});
test('grammar selection accepts two to five known unique units', () => {
  const current = {...ready, stage: 2, selectedGrammar: []};
  assert.throws(() => sanitizeProgress(current, {selectedGrammar: ['l1-whether'], stage: 3}, grammar));
  assert.throws(() => sanitizeProgress(current, {selectedGrammar: ['l1-whether', 'l1-whether'], stage: 3}, grammar));
  assert.throws(() => sanitizeProgress(current, {selectedGrammar: ['l1-whether', 'unknown'], stage: 3}, grammar));
  assert.throws(() => sanitizeProgress(current, {selectedGrammar: grammar.slice(0, 6).map(unit => unit.id), stage: 3}, grammar));
  assert.doesNotThrow(() => sanitizeProgress(current, {selectedGrammar: ids, stage: 3}, grammar));
});
test('every selected worksheet must be completed before the quiz, and every quiz passed before English writing', () => {
  assert.throws(() => sanitizeProgress(ready, {stage: 4}, grammar), {code: 'PREREQUISITE'});
  const sheetsDone = {...ready, sheetResults: done};
  assert.doesNotThrow(() => sanitizeProgress(sheetsDone, {stage: 4}, grammar));
  const quizStage = {...sheetsDone, stage: 4};
  assert.throws(() => sanitizeProgress({...quizStage, quizResults: {[ids[0]]: passed[ids[0]]}}, {stage: 5}, grammar), {code: 'PREREQUISITE'});
  assert.doesNotThrow(() => sanitizeProgress({...quizStage, quizResults: passed}, {stage: 5}, grammar));
  assert.equal(permittedStage({...quizStage, quizResults: passed, englishLyrics, finalLyrics: 'x', songTitle: '제목'}), 7);
});
test('changing a prerequisite lowers an unlocked downstream stage', () => {
  const downstream = {...ready, stage: 6, sheetResults: done, quizResults: passed, englishLyrics};
  const output = sanitizeProgress(downstream, {selectedGrammar: [...ids, 'l3-cleft']}, grammar);
  assert.equal(output.stage, 3);
});
test('teacher preview may jump to any stage without prerequisites', () => {
  assert.deepEqual(sanitizeProgress(base, {stage: 7}, grammar, {free: true}), {stage: 7});
  assert.throws(() => sanitizeProgress(base, {stage: 8}, grammar, {free: true}));
});
test('student patches cannot set identity or graded results', () => {
  for (const patch of [{id: 'other'}, {roomId: 'other'}, {quizResults: passed}, {sheetResults: done}, {ownerId: 'x'}]) {
    assert.throws(() => sanitizeProgress(base, patch, grammar), {code: 'VALIDATION'});
  }
  const drafts = sanitizeProgress(base, {sheetAnswers: {'l1-whether': ['인지', 1]}}, grammar);
  assert.deepEqual(drafts.sheetAnswers['l1-whether'], ['인지', 1]);
  assert.throws(() => sanitizeProgress(base, {sheetAnswers: {'unknown': []}}, grammar));
});
test('every grammar unit has slides, a worksheet and ten mixed quiz questions with correct keys', () => {
  assert.equal(grammar.length, 16);
  for (const unit of grammar) {
    assert.ok(unit.slides.length >= 3, unit.id);
    assert.ok(sheetBlanks(unit).length >= 8, unit.id);
    assert.equal(unit.quiz.length, 10, unit.id);
    assert.ok(unit.quiz.some(q => q.type === 'choice') && unit.quiz.some(q => q.type === 'short'), unit.id);
    assert.equal(gradeSheet(unit, sheetAnswerValues(unit)).completed, true, unit.id);
    const result = gradeUnitQuiz(unit, unit.quiz.map(q => q.type === 'short' ? q.answers[0] : q.answer));
    assert.equal(result.score, 100, unit.id);
  }
});
test('quiz grading uses an 80 point threshold and explains every answer', () => {
  const unit = grammar[0];
  const answers = unit.quiz.map(q => q.type === 'short' ? q.answers[0] : q.answer);
  const twoWrong = answers.map((value, index) => index < 2 ? (unit.quiz[index].type === 'short' ? 'nope' : (value + 1) % unit.quiz[index].options.length) : value);
  assert.deepEqual([gradeUnitQuiz(unit, twoWrong).score, gradeUnitQuiz(unit, twoWrong).passed], [80, true]);
  const threeWrong = twoWrong.map((value, index) => index === 2 ? (unit.quiz[2].type === 'short' ? 'nope' : (value + 1) % unit.quiz[2].options.length) : value);
  assert.equal(gradeUnitQuiz(unit, threeWrong).passed, false);
  assert.ok(gradeUnitQuiz(unit, threeWrong).results.every(item => item.explanation && item.answer));
  assert.throws(() => gradeUnitQuiz(unit, answers.slice(1)), {code: 'VALIDATION'});
});
test('short answers ignore case, spacing, curly quotes, final punctuation and optional parentheses', () => {
  assert.equal(answerMatches('  i WONDER   if ', ['I wonder if']), true);
  assert.equal(answerMatches("I don't care if", ['I don’t care if']), true);
  assert.equal(answerMatches('It is true that Mary cooked all this food', ['It is true that Mary cooked all this food.']), true);
  assert.equal(answerMatches('동사원형', ['(to) 동사원형']), true);
  assert.equal(answerMatches('to 동사원형', ['(to) 동사원형']), true);
  assert.equal(answerMatches('', ['x']), false);
  assert.equal(answerMatches('whether', ['if']), false);
  assert.deepEqual(parseSheetLine('a {b;c#h} d {!x|y*}').map(segment => segment.type), ['text', 'input', 'text', 'select']);
});
test('public curriculum hides worksheet and quiz answers', () => {
  const text = JSON.stringify(sanitizeCurriculum(grammar));
  const pub = sanitizeCurriculum(grammar);
  assert.ok(pub.every(unit => unit.quiz.every(q => !('answer' in q) && !('answers' in q) && !('explanation' in q))));
  assert.ok(pub.every(unit => unit.sheet.sections.every(section => section.lines.every(line => !line.text && line.segments.every(segment => !segment.answers && segment.answer === undefined)))));
});
test('revisions and summaries stay compact', () => {
  assert.equal(progressRevision({revision: 2}, 2, true), 3);
  assert.throws(() => progressRevision({revision: 2}, 1, true), {code: 'PROGRESS_CONFLICT'});
  const summary = studentSummary({...ready, finalLyrics: 'x', chat: [{role: 'user', content: 'x'}]});
  assert.ok(!('finalLyrics' in summary) && !('chat' in summary) && 'sheetResults' in summary);
});
