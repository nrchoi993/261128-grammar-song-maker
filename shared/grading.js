// Shared parsing and grading for the concept worksheet (sheet) and the 10-question quiz.
// Sheet blank syntax inside a line of text:
//   {answer1;answer2#hint}       free-text blank; any listed answer is accepted
//   {!option1|option2*|option3}  select blank; the option marked with * is correct

export const SHEET_PASS = 100;
export const QUIZ_PASS = 80;

const TOKEN = /\{([^{}]*)\}/g;

/** Split a sheet line into text and blank segments. */
export function parseSheetLine(text) {
  const segments = [];
  let last = 0;
  for (const match of String(text || '').matchAll(TOKEN)) {
    if (match.index > last) segments.push({ type: 'text', value: text.slice(last, match.index) });
    const body = match[1];
    if (body.startsWith('!')) {
      const raw = body.slice(1).split('|');
      const options = raw.map(option => option.replace(/\*$/, ''));
      segments.push({ type: 'select', options, answer: raw.findIndex(option => option.endsWith('*')) });
    } else {
      const [answerText, hint = ''] = body.split('#');
      const answers = answerText.split(';').map(value => value.trim()).filter(Boolean);
      segments.push({ type: 'input', answers, hint });
    }
    last = match.index + match[0].length;
  }
  if (last < String(text || '').length) segments.push({ type: 'text', value: text.slice(last) });
  return segments;
}

/** Blanks of a whole unit sheet in display order. */
export function sheetBlanks(unit) {
  const blanks = [];
  for (const section of unit?.sheet?.sections || []) {
    for (const line of section.lines || []) {
      for (const segment of parseSheetLine(line.text)) if (segment.type !== 'text') blanks.push(segment);
    }
  }
  return blanks;
}

function expandOptional(answer) {
  // “(to) 동사원형” accepts both “to 동사원형” and “동사원형”.
  if (!/\([^()]*\)/.test(answer)) return [answer];
  return [answer, answer.replace(/\([^()]*\)/g, '')];
}

export function looseText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’‘`´']/g, '')
    .replace(/[“”"]/g, '')
    .replace(/[~～·・]/g, '')
    .replace(/[.,!?;:()]/g, '')
    .replace(/\s+/g, '');
}

export function answerMatches(input, accepted) {
  const typed = looseText(input);
  if (!typed) return false;
  return (accepted || []).some(answer => expandOptional(String(answer)).some(variant => looseText(variant) === typed));
}

function gradeBlank(blank, value) {
  if (blank.type === 'select') return Number.isInteger(value) ? value === blank.answer : String(value) === String(blank.answer);
  return answerMatches(value, blank.answers);
}

/** Grade a full sheet. answers is an array aligned with sheetBlanks(unit). */
export function gradeSheet(unit, answers) {
  const blanks = sheetBlanks(unit);
  const list = Array.isArray(answers) ? answers : [];
  const results = blanks.map((blank, index) => gradeBlank(blank, list[index]));
  const correct = results.filter(Boolean).length;
  const total = blanks.length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  return { total, correct, score, results, completed: total > 0 && correct === total };
}

export function sheetAnswerKey(unit) {
  return sheetBlanks(unit).map(blank => blank.type === 'select' ? blank.options[blank.answer] : blank.answers[0]);
}

/** Values that would fill every blank correctly (select blanks use option indexes). */
export function sheetAnswerValues(unit) {
  return sheetBlanks(unit).map(blank => blank.type === 'select' ? blank.answer : blank.answers[0]);
}

export function quizAnswerText(question) {
  return question.type === 'short' ? question.answers[0] : question.options[question.answer];
}

/** Grade a 10-question quiz with choice and short-answer questions. */
export function gradeUnitQuiz(unit, answers) {
  const questions = unit?.quiz || [];
  if (!Array.isArray(answers) || answers.length !== questions.length) {
    throw Object.assign(new Error('모든 문제에 답을 입력해 주세요.'), { code: 'VALIDATION' });
  }
  const results = questions.map((question, index) => {
    const value = answers[index];
    let correct;
    if (question.type === 'short') {
      if (typeof value !== 'string' || !value.trim() || value.length > 300) throw Object.assign(new Error('모든 문제에 답을 입력해 주세요.'), { code: 'VALIDATION' });
      correct = answerMatches(value, question.answers);
    } else {
      if (!Number.isInteger(value) || value < 0 || value >= question.options.length) throw Object.assign(new Error('모든 문제에 답을 선택해 주세요.'), { code: 'VALIDATION' });
      correct = value === question.answer;
    }
    return { correct, answer: quizAnswerText(question), explanation: question.explanation };
  });
  const score = Math.round((results.filter(item => item.correct).length / results.length) * 100);
  return { score, passed: score >= QUIZ_PASS, results };
}
