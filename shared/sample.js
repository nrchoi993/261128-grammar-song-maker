// Sample content used by ‘예시로 채우기’ in the teacher preview.
export const SAMPLE_GRAMMAR = ['l2-so-that', 'l8-subjunctive'];
export const SAMPLE_KOREAN = '쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n각자 다른 길로 걸어가도\n오늘의 우리를 잊지 않을게\n힘든 날엔 이 노래를 불러 줘';

export function previewSample(curriculum, selected) {
  const ids = (selected && selected.length >= 2 ? selected : SAMPLE_GRAMMAR).filter(id => curriculum.some(unit => unit.id === id));
  const lines = ids.map(id => curriculum.find(unit => unit.id === id)?.lyricExample?.en).filter(Boolean);
  const english = [...lines, 'We walk our ways, but we stay as one', 'Remember the light of our little room'].slice(0, Math.max(4, lines.length));
  return {
    theme: '졸업을 앞둔 우리 반 친구들에게 서로의 꿈을 응원하는 마음을 밝고 따뜻한 팝으로 전하기',
    koreanLyrics: SAMPLE_KOREAN,
    selectedGrammar: ids,
    englishLyrics: english.join('\n'),
    songTitle: '창가의 우리',
    musicStyle: 'indie pop, warm, hopeful, acoustic guitar, piano, bright female vocals, mid tempo, 100 BPM, Korean and English bilingual lyrics',
  };
}
