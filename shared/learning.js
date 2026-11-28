import { gradeSheet, gradeUnitQuiz, sheetAnswerKey, sheetBlanks } from './grading.js';
import { STAGE } from './stages.js';

const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

export function findSelectedUnit(curriculum, student, grammarId) {
  const unit = curriculum.find(item => item.id === grammarId);
  if (!unit || !(student.selectedGrammar || []).includes(unit.id)) fail('PREREQUISITE', '먼저 학습할 문법을 선택해 주세요.');
  return unit;
}

function checkedAnswers(unit, answers) {
  const blanks = sheetBlanks(unit);
  if (!Array.isArray(answers) || answers.length > blanks.length) fail('VALIDATION', '학습지 답안 형식을 확인해 주세요.');
  return blanks.map((blank, index) => {
    const value = answers[index];
    if (blank.type === 'select') return Number.isInteger(value) && value >= 0 && value < blank.options.length ? value : '';
    return typeof value === 'string' ? value.slice(0, 300) : '';
  });
}

/** Grade the concept worksheet and return the updated record fields. */
export function checkSheet(student, unit, answers, at, { free = false } = {}) {
  if (!free && (student.stage ?? 0) < STAGE.SHEET) fail('PREREQUISITE', '먼저 개념 학습지 단계로 이동해 주세요.');
  const values = checkedAnswers(unit, answers);
  const result = gradeSheet(unit, values);
  const old = student.sheetResults?.[unit.id];
  const sheetResults = {
    ...(student.sheetResults || {}),
    [unit.id]: {
      score: old?.attempts ? old.score : result.score,
      best: Math.max(old?.best || 0, result.score),
      completed: Boolean(old?.completed || result.completed),
      attempts: (old?.attempts || 0) + 1,
      at,
    },
  };
  return { result, patch: { sheetResults, sheetAnswers: { ...(student.sheetAnswers || {}), [unit.id]: values } } };
}

/** Correct answers become visible after the first check so learners can fix the remaining blanks themselves. */
export function revealSheet(student, unit, { free = false } = {}) {
  if (!free && !(student.sheetResults?.[unit.id]?.attempts > 0)) fail('PREREQUISITE', '먼저 학습지를 한 번 채점해 보세요.');
  return sheetAnswerKey(unit);
}

export function checkQuiz(student, unit, answers, at, { free = false } = {}) {
  if (!free && (student.stage ?? 0) < STAGE.QUIZ) fail('PREREQUISITE', '먼저 이해 퀴즈 단계로 이동해 주세요.');
  if (!free && !student.sheetResults?.[unit.id]?.completed) fail('PREREQUISITE', '이 문법의 개념 학습지를 먼저 완성해 주세요.');
  const result = gradeUnitQuiz(unit, answers);
  const old = student.quizResults?.[unit.id];
  const quizResults = {
    ...(student.quizResults || {}),
    [unit.id]: { score: Math.max(old?.score || 0, result.score), passed: Boolean(old?.passed || result.passed), attempts: (old?.attempts || 0) + 1, at },
  };
  return { result, patch: { quizResults } };
}

export function worksheetPracticeItems(student, unit, { free = false } = {}) {
  if (!free && !student.quizResults?.[unit.id]?.passed) fail('PREREQUISITE', '이해 퀴즈를 통과하면 활동지 전체 정답을 볼 수 있어요.');
  return unit.worksheet.items;
}

export function quizAnswerKey(unit) {
  return unit.quiz.map(question => question.type === 'short' ? question.answers[0] : question.answer);
}
