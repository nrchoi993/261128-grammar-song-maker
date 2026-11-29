import test from 'node:test';
import assert from 'node:assert/strict';
import grammar from '../content/grammar.json' with {type:'json'};
import {sanitizeProgress, sanitizeCurriculum, progressRevision, studentSummary, permittedStage, publicStudent} from '../server/core.js';
import {gradeUnitQuiz, QUIZ_PASS} from '../shared/grading.js';
import {STAGES, STAGE, MIN_GRAMMAR, MAX_GRAMMAR, migrateLegacyStage} from '../shared/stages.js';
import {lyricsHash} from '../shared/grammar-check.js';

const koreanLyrics = ['오늘도 친구들과 함께 걸어가', '작은 꿈을 서로에게 들려줘', '넘어져도 다시 함께 일어나', '우리들의 내일을 향해 나아가'].join('\n');
const englishLyrics = ['I wonder if you remember', 'We sing so that you can smile', 'If I were a shining star', 'I would guide you from afar'].join('\n');
const ids = ['l1-whether', 'l2-so-that'];
const passed = Object.fromEntries(ids.map(id => [id, {passed: true, score: 90, attempts: 1}]));
const base = {id: 'student1', roomId: 'room1', stage: 0, theme: '', koreanLyrics: '', selectedGrammar: [], quizResults: {}, conceptSeen: [], englishLyrics: '', chat: []};
const ready = {...base, stage: 3, theme: '친구와 미래의 꿈', koreanLyrics, selectedGrammar: ids};
const check = (lyrics, passedCheck = true, list = ids) => ({hash: lyricsHash(lyrics), ids: list, passed: passedCheck, method: 'ai', at: 1});

test('the learning flow has eight stages, a concept stage and two to five grammar choices', () => {
  assert.equal(STAGES.length, 8);
  assert.equal(STAGES[STAGE.SHEET], '개념 익히기');
  assert.equal(STAGES[STAGE.SUBMIT], '노래 완성');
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
  assert.equal(sanitizeProgress(current, {selectedGrammar: ids, stage: 3}, grammar).stage, 3);
});
test('concept cards come before the quiz, every quiz before English, and the grammar check before polishing', () => {
  assert.equal(permittedStage(ready), STAGE.SHEET);
  assert.equal(permittedStage({...ready, conceptSeen: ['l1-whether']}), STAGE.SHEET);
  assert.equal(permittedStage({...ready, conceptSeen: ids}), STAGE.QUIZ);
  assert.equal(permittedStage({...ready, conceptSeen: ids, quizResults: {'l1-whether': passed['l1-whether']}}), STAGE.QUIZ);
  const english = {...ready, conceptSeen: ids, quizResults: passed, englishLyrics};
  assert.equal(permittedStage(english), STAGE.ENGLISH, 'lyrics alone do not unlock polishing');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics, false)}), STAGE.ENGLISH, 'a failed check keeps the learner here');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics)}), STAGE.POLISH);
  assert.equal(permittedStage({...english, grammarCheck: check(`${englishLyrics}\nOne more line`)}), STAGE.ENGLISH, 'editing after a pass needs a new check');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics, true, ['l1-whether'])}), STAGE.ENGLISH, 'a check must cover every selected grammar');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics), finalLyrics: 'x', songTitle: 't'}), STAGE.POLISH, 'a chorus is required');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics), chorus: 'a\nb', finalLyrics: '[Verse 1]\nx', songTitle: 't'}), STAGE.POLISH, 'the final lyrics must contain the chorus');
  assert.equal(permittedStage({...english, grammarCheck: check(englishLyrics), chorus: 'a\nb', finalLyrics: '[Verse 1]\nx\n[Chorus]\na\nb', songTitle: 't'}), STAGE.SUBMIT);
});
test('changing the English lyrics after a pass moves a learner back to the English step', () => {
  const current = {...ready, stage: STAGE.POLISH, conceptSeen: ids, quizResults: passed, englishLyrics, grammarCheck: check(englishLyrics)};
  assert.equal(sanitizeProgress(current, {englishLyrics: `${englishLyrics}\nAnd a new ending`}, grammar).stage, STAGE.ENGLISH);
  assert.throws(() => sanitizeProgress({...current, stage: STAGE.ENGLISH, grammarCheck: null}, {stage: STAGE.POLISH}, grammar), /문법 점검/);
});
test('teacher preview may jump to any stage without prerequisites', () => {
  assert.equal(sanitizeProgress(base, {stage: 6}, grammar, {free: true}).stage, 6);
  assert.throws(() => sanitizeProgress(base, {stage: 6}, grammar));
});
test('learner patches cannot set identity, PIN, graded results or the grammar check', () => {
  for (const field of ['number', 'name', 'roomId', 'quizResults', 'grammarCheck', 'coach', 'revision']) {
    assert.throws(() => sanitizeProgress(ready, {[field]: 'x'}, grammar), error => error.code === 'VALIDATION');
  }
  const patch = sanitizeProgress(ready, {conceptSeen: ['l1-whether'], themeAuto: true, chatOptions: ['네', '아니요']}, grammar);
  assert.deepEqual(patch.conceptSeen, ['l1-whether']); assert.equal(patch.themeAuto, true); assert.deepEqual(patch.chatOptions, ['네', '아니요']);
  assert.throws(() => sanitizeProgress(ready, {conceptSeen: ['nope']}, grammar));
});
test('every grammar unit has infographic concept data and ten multiple-choice questions with valid keys', () => {
  assert.equal(grammar.length, 16);
  for (const unit of grammar) {
    const c = unit.concept;
    assert.ok(c.hook && c.formula.length >= 2 && c.formula.some(([, role]) => role === 'key'), `${unit.id} formula`);
    assert.ok(c.uses.length >= 3 && c.compare.items.length >= 2 && c.examples.length === 3 && c.traps.length === 2 && c.song, `${unit.id} slides`);
    for (const example of c.examples) for (const mark of example.hl) assert.ok(example.en.includes(mark), `${unit.id}: highlight “${mark}” is in “${example.en}”`);
    assert.ok(c.notes.length >= 2 && c.notes.every(section => section.title && section.lines.length && section.lines.every(line => line.split('**').length % 2 === 1)), `${unit.id}: worksheet notes`);
    const prompts = unit.quiz.map(question => question.prompt);
    assert.equal(new Set(prompts).size, 10, `${unit.id}: no repeated quiz prompt`);
    assert.equal(unit.sheet, undefined, 'the paper worksheet is used offline');
    assert.equal(unit.quiz.length, 10);
    for (const question of unit.quiz) {
      assert.equal(question.type, 'choice', question.id);
      assert.ok(question.options.length >= 2 && question.options.length <= 4, question.id);
      assert.equal(new Set(question.options).size, question.options.length, question.id);
      assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length);
      assert.ok(question.explanation && question.prompt && !/쓰세요|채우세요/.test(question.prompt.split('\n')[0]), question.id);
    }
  }
});
test('quiz grading uses an 80 point threshold and explains every answer', () => {
  const unit = grammar[0];
  const correct = unit.quiz.map(question => question.answer);
  const result = gradeUnitQuiz(unit, correct);
  assert.equal(result.score, 100); assert.equal(result.passed, true);
  const wrong = (answer, index) => (answer + 1) % unit.quiz[index].options.length;
  const twoWrong = correct.map((answer, index) => index < 2 ? wrong(answer, index) : answer);
  assert.equal(gradeUnitQuiz(unit, twoWrong).score, QUIZ_PASS); assert.equal(gradeUnitQuiz(unit, twoWrong).passed, true);
  const threeWrong = correct.map((answer, index) => index < 3 ? wrong(answer, index) : answer);
  assert.equal(gradeUnitQuiz(unit, threeWrong).passed, false);
  assert.ok(result.results.every(item => item.explanation && item.answer));
  assert.throws(() => gradeUnitQuiz(unit, correct.slice(1)), error => error.code === 'VALIDATION');
  assert.throws(() => gradeUnitQuiz(unit, correct.map(() => 'a')), error => error.code === 'VALIDATION');
});
test('public curriculum hides quiz answers, worksheet keys and explanations', () => {
  const view = sanitizeCurriculum(grammar);
  const text = JSON.stringify(view);
  assert.ok(view.every(unit => unit.quiz.every(question => question.answer === undefined && question.explanation === undefined)));
  assert.ok(view.every(unit => unit.worksheet.items === undefined && unit.worksheet.count > 0));
  assert.ok(view[0].concept.formula.length && !text.includes('"explanation"'));
});
test('revisions, summaries and the learner view stay compact and private', () => {
  assert.equal(progressRevision({revision: 2}, 2), 3);
  assert.throws(() => progressRevision({revision: 2}, 1), error => error.code === 'PROGRESS_CONFLICT');
  const summary = studentSummary({...ready, chat: [{role: 'user', content: 'long'}], englishLyrics, coach: [{}], grammarCheck: check(englishLyrics)});
  assert.equal(summary.chat, undefined); assert.equal(summary.englishLyrics, undefined);
  assert.equal(summary.grammarPassed, true); assert.equal(summary.coachRounds, 1);
  assert.equal(publicStudent({...ready, pinHash: 'old'}).pinHash, undefined);
});
