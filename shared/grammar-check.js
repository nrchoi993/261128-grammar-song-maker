// 영어 가사의 ‘핵심 문법 점검’ 공통 규칙.
// 점검을 통과해야 노래 다듬기로 넘어갈 수 있고, 가사를 고치면 다시 점검해요.

export const HELP_LEVELS = [
  { level: 1, label: '스스로 찾기', hint: '어디를 다시 볼지 질문으로 짚어 줘요.' },
  { level: 2, label: '규칙 힌트', hint: '문법 형태 규칙을 내 문장에 맞춰 알려 줘요.' },
  { level: 3, label: '문장 틀', hint: '빈칸이 있는 문장 틀을 보여 줘요.' },
  { level: 4, label: '예시 문장', hint: '내 뜻에 맞는 예시를 보고 내 말로 바꿔 써요.' },
];
export const MAX_HELP = HELP_LEVELS.length;
export const MAX_COACH_ROUNDS = 12;

export function normalizeLyrics(text) {
  return String(text || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').split(/\r?\n/).map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n');
}
/** Small stable fingerprint (FNV-1a) so a pass only counts for the lyrics that were checked. */
export function lyricsHash(text) {
  let hash = 0x811c9dc5;
  for (const char of normalizeLyrics(text)) { hash ^= char.codePointAt(0); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash.toString(36);
}

/** 이전 점검에서 통과하지 못한 횟수만큼 도움을 한 단계씩 키워요(최대 4단계). */
export function helpLevel(rounds, id) {
  const misses = (rounds || []).filter(round => round.targets?.some(target => target.id === id && !target.pass)).length;
  return Math.min(MAX_HELP, misses + 1);
}

export function grammarCheckState(student) {
  const selected = student?.selectedGrammar || [];
  const check = student?.grammarCheck;
  if (!check) return { status: 'none', passed: false };
  const sameSet = selected.length > 0 && selected.every(id => check.ids?.includes(id));
  if (!sameSet) return { status: 'changed', passed: false };
  if (check.hash !== lyricsHash(student.englishLyrics)) return { status: check.passed ? 'edited' : 'retry', passed: false };
  return { status: check.passed ? 'passed' : 'retry', passed: Boolean(check.passed) };
}
export const grammarCheckPassed = student => grammarCheckState(student).passed;

// AI가 연결되지 않은 수업에서 쓰는 간단한 형태 확인 규칙(쓰였는지만 확인).
const NOUNS = 'something|nothing|anything|everything|someone|anyone|time|way|reason|place|dream|dreams|chance|thing|things|friend|friends|word|words|song|songs|story|stories|plan|plans|courage|hope|power|house|room|book|food|water|homework|promise|secret|day|days|moment|memories|place';
export const RULES = {
  'l1-whether': /\b(whether|(?:wonder|know|sure|care|ask|asked|see|tell|decide|remember)\s+if)\b/i,
  'l1-adjective-to': new RegExp(`\\b(?:${NOUNS})\\s+to\\s+(?!the\\b|my\\b|your\\b|me\\b|you\\b|him\\b|her\\b|us\\b|them\\b|a\\b|an\\b)[a-z]+`, 'i'),
  'l2-causative': /\b(?:make|makes|made|let|lets|have|has|had)\s+(?:me|you|him|her|us|them|it|everyone|everybody|my\s+\w+|the\s+\w+)\s+(?!to\b|be\s+\w+ed\b)[a-z]+\b/i,
  'l2-so-that': /\bso that\b/i,
  'l3-dummy-it': /\bit\s+(?:is|was|'s)\s+(?:so\s+|really\s+|very\s+)?[a-z]+\s+that\b/i,
  'l3-cleft': /\bit\s+(?:is|was|'s)\s+[^\n]{1,40}?\s+(?:that|who)\b/i,
  'l3-nonrestrictive': /,\s*(?:who|which|whom|whose)\b/i,
  'l4-present-perfect-progressive': /\b(?:have|has|'ve|'s)\s+(?:not\s+|never\s+|always\s+|just\s+)?been\s+[a-z]+ing\b/i,
  'l4-wh-to': /\b(?:what|how|where|when|who|whom|which)\s+to\s+[a-z]+/i,
  'l6-past-perfect': /\b(?:had|'d)\s+(?:never\s+|already\s+|just\s+|not\s+|ever\s+|always\s+)?(?:been|gone|seen|done|known|met|felt|lost|found|left|made|said|told|heard|thought|given|taken|forgotten|written|[a-z]+ed)\b/i,
  'l6-what': /(?:^|[\s,"])what\s+(?:i|you|we|they|he|she|it|my|your|our|their|his|her|makes|made|matters|keeps)\b/im,
  'l7-as': /\bas\s+[a-z]+\s+as\b|\bas\s+(?:i|you|we|they|he|she|it|the|time|night|day|our|my)\s+[a-z]+/i,
  'l7-participle': /\b(?:the|a|an|my|your|our|this|that)\s+[a-z]+(?:ing|ed|en)\s+[a-z]+|\b[a-z]+\s+[a-z]+(?:ing|ed|en)\s+(?:by|in|on|with|under|from)\b/i,
  'l7-participle-clause': /(?:^|\n)\s*(?:not\s+)?[a-z]+ing\b[^,\n]{0,60},/i,
  'l8-for-of': /\bit\s+(?:is|was|'s)\s+(?:so\s+|very\s+|really\s+)?[a-z]+\s+(?:for|of)\s+[a-z]+(?:\s+[a-z]+)?\s+to\s+[a-z]+/i,
  'l8-subjunctive': /\bif\s+[a-z]+\s+(?:were|had|was|did|could|knew|[a-z]+ed)\b[\s\S]{0,80}?\b(?:would|could|might)\b|\b(?:would|could|might)\b[^\n]{0,60}\bif\s+[a-z]+\s+(?:were|had|knew|[a-z]+ed)\b/i,
};

/** Korean words in English lyrics (names, places, 별명) count as ordinary English words. */
export function maskHangul(text) {
  return String(text || '').replace(/[가-힣ㄱ-ㅎㅏ-ㅣ]+/g, 'kname');
}

/** Rule check used without AI: finds the line that seems to use each grammar. */
export function ruleCheck(text, ids) {
  const original = normalizeLyrics(text).split('\n');
  const normalized = maskHangul(normalizeLyrics(text));
  const lines = normalized.split('\n');
  return ids.map(id => {
    const rule = RULES[id];
    let line = '';
    if (rule) {
      let index = lines.findIndex(item => rule.test(item));
      if (index < 0 && rule.test(normalized)) index = lines.findIndex((item, i) => rule.test(`${item}\n${lines[i + 1] || ''}`));
      line = index >= 0 ? original[index] : '';
    }
    return { id, used: Boolean(line), line };
  });
}
