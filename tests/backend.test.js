import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeProgress, gradeQuiz, sanitizeCurriculum, progressRevision, studentSummary,
} from '../server/core.js';

const units = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].map((id, index) => ({
  id, lesson: index + 1, title: `Grammar ${index + 1}`,
  worksheet: { source: '교사용 수업 자료', items: [{ prompt: 'I ___ happy.', answer: 'am', explanation: 'be동사' }] },
  quiz: [0, 1, 2, 3, 0].map((answer, i) => ({
    id: `${id}q${i}`, prompt: '정답을 고르세요.', options: ['a', 'b', 'c', 'd'], answer,
    explanation: '문장의 주어와 시제를 확인합니다.',
  })),
}));
const koreanLyrics = ['오늘도 친구들과 함께 걸어가', '작은 꿈을 서로에게 들려줘', '넘어져도 다시 함께 일어나', '우리들의 내일을 향해 나아가'].join('\n');
const englishLyrics = ['I wish that I could fly', 'We will keep our dreams alive', 'If I were a shining star', 'I would guide you from afar'].join('\n');
const passed = { g1: { passed: true, score: 80 }, g2: { passed: true, score: 100 }, g3: { passed: true, score: 80 } };
const base = { id: 'student1', roomId: 'room1', stage: 0, theme: '', koreanLyrics: '', selectedGrammar: [], quizResults: {}, englishLyrics: '', chat: [] };
const ready = { ...base, stage: 3, theme: '친구와 미래의 꿈', koreanLyrics, selectedGrammar: ['g1', 'g2', 'g3'], quizResults: passed, englishLyrics };

test('theme is required before the Korean draft stage', () => {
  assert.throws(() => sanitizeProgress(base, { stage: 1 }, units));
  assert.doesNotThrow(() => sanitizeProgress(base, { theme: '친구와 꿈', stage: 1 }, units));
});

test('direct stage jumps cannot bypass learning activities', () => {
  assert.throws(() => sanitizeProgress(base, { theme: ready.theme, koreanLyrics, selectedGrammar: ['g1', 'g2', 'g3'], englishLyrics, stage: 6, finalLyrics: 'submitted' }, units));
  assert.throws(() => sanitizeProgress({ ...ready, stage: 3, quizResults: {} }, { stage: 4 }, units));
  assert.throws(() => sanitizeProgress({ ...ready, stage: 4, englishLyrics: '' }, { stage: 5 }, units));
});

test('Korean draft progression enforces useful line and length bounds', () => {
  const current = { ...base, stage: 1, theme: '친구' };
  assert.throws(() => sanitizeProgress(current, { koreanLyrics: '짧은 가사', stage: 2 }, units));
  assert.throws(() => sanitizeProgress(current, { koreanLyrics: Array(17).fill('길고 긴 나의 가사 한 줄').join('\n'), stage: 2 }, units));
  assert.doesNotThrow(() => sanitizeProgress(current, { koreanLyrics, stage: 2 }, units));
});

test('grammar selection enforces known unique units and three-to-five choices', () => {
  const current = { ...ready, stage: 2 };
  assert.throws(() => sanitizeProgress(current, { selectedGrammar: ['g1', 'g2'], stage: 3 }, units));
  assert.throws(() => sanitizeProgress(current, { selectedGrammar: ['g1', 'g1', 'g2'], stage: 3 }, units));
  assert.throws(() => sanitizeProgress(current, { selectedGrammar: ['g1', 'g2', 'unknown'], stage: 3 }, units));
  assert.throws(() => sanitizeProgress(current, { selectedGrammar: units.map(x => x.id), stage: 3 }, units));
  assert.doesNotThrow(() => sanitizeProgress(current, { selectedGrammar: ['g1', 'g2', 'g3'], stage: 3 }, units));
});

test('every selected grammar must be passed before English writing', () => {
  assert.doesNotThrow(() => sanitizeProgress(ready, { stage: 4 }, units));
  assert.throws(() => sanitizeProgress({ ...ready, quizResults: { ...passed, g2: { passed: false, score: 60 } } }, { stage: 4 }, units));
  assert.throws(() => sanitizeProgress({ ...ready, selectedGrammar: ['g1', 'g2', 'g4'] }, { stage: 4 }, units));
});

test('changing a prerequisite cannot retain an unlocked downstream stage', () => {
  const downstream = { ...ready, stage: 5 };
  // Server may reject the change or lower the stage; it must not retain stage 5.
  let output;
  try { output = sanitizeProgress(downstream, { selectedGrammar: ['g1', 'g2', 'g4'] }, units); }
  catch (error) { assert.ok(error instanceof Error); return; }
  assert.ok((output.stage ?? downstream.stage) < 4);
});

test('student patches cannot set stored identity or quiz results', () => {
  for (const patch of [{ id: 'other' }, { roomId: 'other' }, { quizResults: passed }, { ownerId: 'attacker' }]) {
    let output;
    try { output = sanitizeProgress(base, patch, units); }
    catch (error) { assert.ok(error instanceof Error); continue; }
    for (const field of Object.keys(patch)) assert.notDeepEqual(output[field], patch[field]);
  }
});

test('80 percent quiz threshold is graded with feedback', () => {
  const all = gradeQuiz(units[0], [0, 1, 2, 3, 0]);
  assert.equal(all.score, 100);
  assert.equal(all.passed, true);
  assert.equal(all.results.length, 5);
  assert.equal(gradeQuiz(units[0], [0, 1, 2, 3, 1]).passed, true);
  assert.equal(gradeQuiz(units[0], [0, 1, 2, 0, 1]).passed, false);
  assert.throws(() => gradeQuiz(units[0], [0]));
  assert.throws(() => gradeQuiz(units[0], ['0', 1, 2, 3, 0]));
  assert.throws(() => gradeQuiz(units[0], [4, 1, 2, 3, 0]));
});

test('curriculum fetch reveals prompts but withholds quiz and worksheet answers', () => {
  const publicUnits = sanitizeCurriculum(units);
  assert.equal(publicUnits.length, units.length);
  assert.equal(publicUnits[0].quiz[0].prompt, units[0].quiz[0].prompt);
  assert.equal(publicUnits[0].quiz[0].answer, undefined);
  assert.equal(publicUnits[0].quiz[0].explanation, undefined);
  assert.equal(publicUnits[0].worksheet.items[0].answer, undefined);
  assert.equal(units[0].quiz[0].answer, 0, 'redaction must not mutate the scoring source');
});


test('nonempty progress writes require the current revision and increment exactly once', () => {
  assert.equal(progressRevision({}, 0), 1, 'old records without revision start at zero');
  assert.equal(progressRevision({revision:7}, 7), 8);
  for (const expected of [undefined,null,'7',6,8,-1,7.1]) {
    assert.throws(() => progressRevision({revision:7},expected), error => error.code === 'PROGRESS_CONFLICT' && error.status === 409);
  }
  assert.equal(progressRevision({revision:7}, undefined, false), 7, 'presence does not need or change revision');
});

test('teacher polling summaries omit full writing and chat payloads', () => {
  const full = {...ready, number:'30401',name:'학생',songTitle:'노래',chat:[{role:'user',content:'private long discussion'}],koreanLyrics,englishLyrics,finalLyrics:'complete lyrics',sunoUrl:'https://suno.com/s/abc',recommendations:[{id:'g1',reason:'explanation'}],revision:5};
  const summary = studentSummary(full);
  for (const field of ['id','roomId','number','name','stage','selectedGrammar','quizResults','songTitle','theme']) assert.deepEqual(summary[field],full[field]);
  for (const field of ['chat','koreanLyrics','englishLyrics','finalLyrics','sunoUrl','recommendations']) assert.equal(summary[field],undefined);
});
