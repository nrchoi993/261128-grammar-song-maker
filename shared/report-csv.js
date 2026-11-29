// Class result table for the teacher's CSV download.
import { STAGES } from './stages.js';
import { STATUS } from './presence.js';
import { grammarCheckState } from './grammar-check.js';

export const REPORT_HEADERS = ['반', '학번', '이름', '현재 상태', '현재 단계', '이탈 횟수', '이탈 시간(분)', '주제와 분위기', '한국어 1절', '선택 문법', '개념 익히기', '퀴즈 점수', '문법 점검', '문법 점검 횟수', '영어 2절', '후렴', '노래 제목', '음악 스타일', '최종 가사', 'Suno 링크', '처음 입장', '마지막 저장'];
const time = value => value ? new Date(value).toLocaleString('ko-KR') : '';
const checkLabel = student => {
  const state = grammarCheckState(student);
  if (state.passed) return student.grammarCheck?.method === 'teacher' ? '통과(교사 확인)' : student.grammarCheck?.method === 'rule' ? '통과(형태 확인)' : '통과';
  return { none: '점검 전', retry: '고치는 중', edited: '수정 후 재점검 필요', changed: '문법 변경 후 재점검 필요' }[state.status] || '';
};

export function reportRows(room, students, names = {}) {
  const title = id => names[id] || id;
  return [REPORT_HEADERS, ...students.map(student => {
    const selected = student.selectedGrammar || [];
    return [
      room?.name || '', student.number, student.name, STATUS[student.status]?.label || '', `${(student.stage ?? 0) + 1}. ${STAGES[student.stage ?? 0]}`,
      student.presence?.away || 0, Math.round((student.presence?.awayMs || 0) / 60000),
      student.theme || '', student.koreanLyrics || '', selected.map(title).join(' / '),
      selected.map(id => `${title(id)} ${(student.conceptSeen || []).includes(id) ? '완료' : '미완료'}`).join(' / '),
      selected.map(id => `${title(id)} ${student.quizResults?.[id]?.score ?? '-'}점${student.quizResults?.[id]?.passed ? '(통과)' : ''}`).join(' / '),
      checkLabel(student), (student.coach || []).length,
      student.englishLyrics || '', student.chorus || '', student.songTitle || '', student.musicStyle || '', student.finalLyrics || '', student.sunoUrl || '',
      time(student.createdAt), time(student.updatedAt),
    ];
  })];
}
