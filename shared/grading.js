// Grading for the 10-question multiple-choice understanding quiz.
export const QUIZ_PASS = 80;

export function quizAnswerText(question) {
  return question.options[question.answer];
}

/** Grade a 10-question quiz. Every question is multiple choice. */
export function gradeUnitQuiz(unit, answers) {
  const questions = unit?.quiz || [];
  if (!Array.isArray(answers) || answers.length !== questions.length) {
    throw Object.assign(new Error('모든 문제에 답을 골라 주세요.'), { code: 'VALIDATION' });
  }
  const results = questions.map((question, index) => {
    const value = answers[index];
    if (!Number.isInteger(value) || value < 0 || value >= question.options.length) throw Object.assign(new Error('모든 문제에 답을 골라 주세요.'), { code: 'VALIDATION' });
    return { correct: value === question.answer, answer: quizAnswerText(question), explanation: question.explanation };
  });
  const score = Math.round((results.filter(item => item.correct).length / results.length) * 100);
  return { score, passed: score >= QUIZ_PASS, results };
}
