// Sample class shown by ‘예시 반 만들기’ on the teacher dashboard.
import { buildSong } from '../shared/song.js';
const DEMO_CHORUS = 'Shine on, shine on tonight\nWe are the stars, we are the light';
import { STAGE, LAST_STAGE } from '../shared/stages.js';
import { lyricsHash } from '../shared/grammar-check.js';

export const DEMO_GRAMMAR_IDS = ['l2-so-that', 'l8-subjunctive'];
export const DEMO_FIXTURE_VERSION = 4;

const koreanDrafts = [
  '교실 창가로 햇빛이 내려와\n친구와 나누던 작은 꿈 하나\n넘어져도 서로의 손을 잡고\n내일을 향해 함께 걸어가',
  '졸업을 앞두고 교실을 둘러봐\n우리의 웃음이 복도에 남아\n다른 길에서도 꿈을 지키도록\n서로의 내일을 응원해 줄게',
  '내가 만약 작은 별이 된다면\n너의 밤길을 조용히 비출게\n다시 일어설 꿈을 찾을 수 있게\n우리의 노래를 함께 부를게',
  '시험이 끝난 오후의 운동장\n아무 말 없이 함께 걷던 길\n네가 웃을 수 있도록 나는\n오늘도 작은 노래를 불러',
];
const englishDrafts = [
  'We sing so that we feel brave\nIf I were a shining star\nI would light our way ahead\nWe walk together every day',
  'We sing so that hope can stay\nIf I were a little bird\nI would fly to you today\nAnd keep our dream alive',
  'I shine so that you feel brave\nIf I were a little star\nI would light your way tonight\nAnd sing our song with you',
  'I sing so that you can smile\nIf I were the sun\nI would stay with you all day\nOn our way home',
];
const themes = [
  '친구와 함께 꿈을 향해 나아가는 마음을 밝은 팝으로 표현하기',
  '졸업을 앞둔 우리 반 친구들에게 서로를 응원하는 마음 전하기',
  '작은 별이 되어 친구의 밤길을 비춰 주고 싶은 마음 전하기',
  '시험이 끝난 날 함께 걸은 친구에게 고마운 마음을 잔잔하게 전하기',
];
/** [stage, presence state, seconds since that state began] */
const SCENARIOS = [[STAGE.KOREAN, 'active', 20], [STAGE.ENGLISH, 'hidden', 45], [LAST_STAGE, 'active', 40], [STAGE.QUIZ, 'idle', 240]];
export const DEMO_COUNT = SCENARIOS.length;

export function buildDemoStudent({ id, roomId = 'demo-room', index = 1, stage, now = Date.now() } = {}) {
  if (!Number.isInteger(index) || index < 1 || index > DEMO_COUNT) throw new RangeError(`가상 학생 번호는 1~${DEMO_COUNT}입니다.`);
  const target = stage === undefined ? SCENARIOS[index - 1][0] : stage;
  if (!Number.isInteger(target) || target < 0 || target > LAST_STAGE) throw new RangeError(`가상 학습 단계는 0~${LAST_STAGE}입니다.`);
  const selectedGrammar = target >= STAGE.SHEET ? [...DEMO_GRAMMAR_IDS] : [];
  const quizResults = {};
  if (target >= STAGE.QUIZ) DEMO_GRAMMAR_IDS.forEach((grammarId, i) => {
    const passed = target >= STAGE.ENGLISH || i === 0;
    quizResults[grammarId] = { score: passed ? 90 : 60, last: passed ? 90 : 60, passed, attempts: passed ? 1 : 2, at: now };
  });
  const koreanLyrics = target >= STAGE.GRAMMAR ? koreanDrafts[index - 1] : '';
  const englishLyrics = target >= STAGE.ENGLISH ? englishDrafts[index - 1] : '';
  const passedCheck = target >= STAGE.POLISH;
  return {
    id: id || `demo-student-${index}`, roomId, number: `9000${index}`, name: `가상학생 ${index}`,
    isDemo: true, fixtureVersion: DEMO_FIXTURE_VERSION, revision: 0, stage: target, pinHash: '', pinChanged: false,
    theme: target >= STAGE.KOREAN ? themes[index - 1] : '', themeAuto: false,
    chat: [{ role: 'user', content: '[체험 예시] 친구와 꿈에 관한 노래를 만들고 싶어요.' }, { role: 'assistant', content: '[가상 대화] 친구와 함께했던 어떤 장면을 노래에 담고 싶나요?' }],
    koreanLyrics, selectedGrammar, conceptSeen: target >= STAGE.QUIZ ? [...DEMO_GRAMMAR_IDS] : [], quizResults, englishLyrics,
    coach: [], grammarCheck: englishLyrics ? { hash: lyricsHash(englishLyrics), ids: [...DEMO_GRAMMAR_IDS], passed: passedCheck, method: 'sample', at: now } : null,
    musicStyle: target >= STAGE.POLISH ? 'bright pop, hopeful, acoustic guitar, mid-tempo' : '',
    songTitle: target >= STAGE.SUBMIT ? '작은 별이 되는 노래 · 체험 예시' : '',
    chorus: target >= STAGE.SUBMIT ? DEMO_CHORUS : '',
    finalLyrics: target >= STAGE.SUBMIT ? buildSong({ koreanLyrics, englishLyrics, chorus: DEMO_CHORUS }) : '',
    sunoUrl: '', recommendations: [],
    createdAt: now, updatedAt: now, lastSeenAt: now,
  };
}

/** Presence that keeps each sample learner in a fixed status whenever the board is read. */
export function demoPresence(index, now = Date.now()) {
  const [, state, seconds] = SCENARIOS[index - 1] || SCENARIOS[0];
  const since = now - seconds * 1000;
  return { state, since, at: state === 'active' ? now - 5000 : now - 8000, away: index === 2 ? 2 : index === 4 ? 1 : 0, awayMs: index === 2 ? 95000 : 0 };
}

export function buildDemoClass({ roomId = 'demo-room', code = 'DEMO26', now = Date.now(), studentIds } = {}) {
  const ids = studentIds || SCENARIOS.map((_, index) => `demo-student-${index + 1}`);
  if (!Array.isArray(ids) || ids.length !== DEMO_COUNT || new Set(ids).size !== DEMO_COUNT) throw new TypeError(`가상 반에는 서로 다른 학생 ID ${DEMO_COUNT}개가 필요합니다.`);
  return {
    room: { id: roomId, name: '예시 반 · 가상학생 4명', code, open: true, isDemo: true, fixtureVersion: DEMO_FIXTURE_VERSION, createdAt: now },
    students: ids.map((id, i) => buildDemoStudent({ id, roomId, index: i + 1, now })),
  };
}
