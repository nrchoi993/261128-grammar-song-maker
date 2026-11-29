import { gradeUnitQuiz } from './grading.js';
import { STAGE } from './stages.js';

const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

export function findSelectedUnit(curriculum, student, grammarId) {
  const unit = curriculum.find(item => item.id === grammarId);
  if (!unit || !(student.selectedGrammar || []).includes(unit.id)) fail('PREREQUISITE', '먼저 학습할 문법을 선택해 주세요.');
  return unit;
}

export function checkQuiz(student, unit, answers, at, { free = false } = {}) {
  if (!free && (student.stage ?? 0) < STAGE.QUIZ) fail('PREREQUISITE', '먼저 이해 퀴즈 단계로 이동해 주세요.');
  if (!free && !(student.conceptSeen || []).includes(unit.id)) fail('PREREQUISITE', '이 문법의 개념 슬라이드를 먼저 끝까지 넘겨 보세요.');
  const result = gradeUnitQuiz(unit, answers);
  const old = student.quizResults?.[unit.id];
  const quizResults = {
    ...(student.quizResults || {}),
    [unit.id]: { score: Math.max(old?.score || 0, result.score), last: result.score, passed: Boolean(old?.passed || result.passed), attempts: (old?.attempts || 0) + 1, at },
  };
  return { result, patch: { quizResults } };
}

export function worksheetPracticeItems(student, unit, { free = false } = {}) {
  if (!free && !student.quizResults?.[unit.id]?.passed) fail('PREREQUISITE', '이해 퀴즈를 통과하면 종이 활동지 정답을 볼 수 있어요.');
  return unit.worksheet.items;
}

export function quizAnswerKey(unit) {
  return unit.quiz.map(question => question.answer);
}
