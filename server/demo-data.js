// Shared sample records for the browser preview and local teacher sample class.
// This module deliberately has no SDK, credential or Node-only imports.
import { STAGE, LAST_STAGE } from '../shared/stages.js';

export const DEMO_GRAMMAR_IDS = ['l2-so-that', 'l8-subjunctive'];
export const DEMO_STAGES = [STAGE.THEME, STAGE.QUIZ, STAGE.SUBMIT];
export const DEMO_FIXTURE_VERSION = 2;

const koreanDrafts = [
  '교실 창가로 햇빛이 내려와\n친구와 나누던 작은 꿈 하나\n넘어져도 서로의 손을 잡고\n내일을 향해 함께 걸어가',
  '졸업을 앞두고 교실을 둘러봐\n우리의 웃음이 복도에 남아\n다른 길에서도 꿈을 지키도록\n서로의 내일을 응원해 줄게',
  '내가 만약 작은 별이 된다면\n너의 밤길을 조용히 비출게\n다시 일어설 꿈을 찾을 수 있게\n우리의 노래를 함께 부를게',
];
const englishDrafts = [
  'We sing so that we feel brave\nIf I were a shining star\nI would light our way ahead\nWe walk together every day',
  'We sing so that hope can stay\nIf I were a little bird\nI would fly to you today\nAnd keep our dream alive',
  'I shine so that you feel brave\nIf I were a little star\nI would light your way tonight\nAnd sing our song with you',
];
const themes = [
  '친구와 함께 꿈을 향해 나아가는 마음을 밝은 팝으로 표현하기',
  '졸업을 앞둔 우리 반 친구들에게 서로를 응원하는 마음 전하기',
  '작은 별이 되어 친구의 밤길을 비춰 주고 싶은 마음 전하기',
];

export function buildDemoStudent({id, roomId = 'demo-room', index = 1, stage, now = Date.now()} = {}) {
  if (!Number.isInteger(index) || index < 1 || index > 3) throw new RangeError('가상 학생 번호는 1~3입니다.');
  const target = stage === undefined ? DEMO_STAGES[index - 1] : stage;
  if (!Number.isInteger(target) || target < 0 || target > LAST_STAGE) throw new RangeError(`가상 학습 단계는 0~${LAST_STAGE}입니다.`);
  const selectedGrammar = target >= STAGE.SHEET ? [...DEMO_GRAMMAR_IDS] : [];
  const sheetResults = {};
  const quizResults = {};
  if (target >= STAGE.SHEET) {
    DEMO_GRAMMAR_IDS.forEach((grammarId, i) => {
      const sheetDone = target >= STAGE.QUIZ || i === 0;
      if (sheetDone || target === STAGE.SHEET) sheetResults[grammarId] = { score: sheetDone ? 92 : 64, best: sheetDone ? 100 : 64, completed: sheetDone, attempts: sheetDone ? 2 : 1, at: now };
      if (target >= STAGE.QUIZ) {
        const passed = target >= STAGE.ENGLISH || i === 0;
        quizResults[grammarId] = { score: passed ? 90 : 60, passed, attempts: passed ? 1 : 2, at: now };
      }
    });
  }
  const koreanLyrics = target >= STAGE.GRAMMAR ? koreanDrafts[index - 1] : '';
  const englishLyrics = target >= STAGE.POLISH ? englishDrafts[index - 1] : '';
  return {
    id:id || `demo-student-${index}`, roomId, number:`9000${index}`, name:`가상학생 ${index}`,
    isDemo:true, fixtureVersion:DEMO_FIXTURE_VERSION, revision:0, stage:target,
    theme:target >= STAGE.KOREAN ? themes[index - 1] : '',
    chat:[{role:'user',content:'[체험 예시] 친구와 꿈에 관한 노래를 만들고 싶어요.'}, {role:'assistant',content:'[가상 대화] 친구와 함께했던 어떤 장면을 노래에 담고 싶나요?'}],
    koreanLyrics, selectedGrammar, quizResults, sheetResults, sheetAnswers:{}, englishLyrics,
    musicStyle:target >= STAGE.POLISH ? 'warm pop, hopeful, acoustic guitar, medium tempo, clear vocals' : '',
    songTitle:target >= STAGE.SUBMIT ? '작은 별이 되는 노래 · 체험 예시' : '',
    finalLyrics:target >= STAGE.SUBMIT ? `[Verse 1]\n${koreanLyrics}\n\n[Verse 2]\n${englishLyrics}` : '',
    sunoUrl:'', recommendations:[],
    createdAt:now, updatedAt:now, lastSeenAt:now,
  };
}

export function buildDemoClass({roomId = 'demo-room', ownerId = 'demo-teacher', code = 'DEMO2026', now = Date.now(), studentIds} = {}) {
  const ids = studentIds || [1,2,3].map(index => `demo-student-${index}`);
  if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3 || ids.some(id => typeof id !== 'string' || !id)) throw new TypeError('가상 반에는 서로 다른 학생 ID 3개가 필요합니다.');
  return {
    room:{id:roomId,ownerId,name:'수업 미리보기 · 가상 반',code,pollSeconds:10,open:true,studentCount:3,isDemo:true,fixtureVersion:DEMO_FIXTURE_VERSION,createdAt:now},
    students:ids.map((id,i) => buildDemoStudent({id,roomId,index:i + 1,now})),
  };
}
