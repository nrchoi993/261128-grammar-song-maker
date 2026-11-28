// Worked examples shown beside each step, and the sample used by the teacher preview.
export const SAMPLE_GRAMMAR = ['l2-so-that', 'l8-subjunctive'];

export const STEP_GUIDES = [
  {
    goal: '노래에 담을 장면 하나와 마음 하나를 정해요.',
    checklist: ['누구에게 전하는 노래인가요?', '떠오르는 장면 하나를 골라요.', '그때의 감정과 분위기를 한 문장으로 정리해요.'],
    example: {
      title: '주제 정리 예시',
      blocks: [
        { label: '도우미에게 말하기', text: '졸업을 앞두고 우리 반 친구들에게 고맙다고 말하고 싶어요.' },
        { label: '내 노래의 주제와 분위기', text: '졸업을 앞둔 우리 반 친구들에게, 서로의 꿈을 응원하는 마음을 밝고 따뜻한 팝으로 전하고 싶다.' },
      ],
      tip: '“누구에게 + 어떤 장면 + 어떤 마음 + 분위기”를 넣으면 다음 단계가 쉬워져요.',
    },
  },
  {
    goal: '1절을 내 말로 4~8줄 써요.',
    checklist: ['한 줄에 하나의 장면이나 생각', '구체적인 말: ‘행복하다’ → ‘너와 웃던 쉬는 시간’', '소리 내어 읽으며 긴 줄은 나누기'],
    example: {
      title: '한국어 1절 예시',
      blocks: [{ label: '주제: 친구들에게 보내는 응원', text: '쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n각자 다른 길로 걸어가도\n오늘의 우리를 잊지 않을게\n힘든 날엔 이 노래를 불러 줘' }],
      tip: '처음부터 라임을 맞추지 않아도 괜찮아요. 장면 → 감정 → 하고 싶은 말 순서가 쓰기 쉬워요.',
    },
  },
  {
    goal: '내 가사를 영어로 옮길 때 쓸 문법을 2가지 이상 골라요.',
    checklist: ['가사 속 표현과 어울리는 문법 찾기', 'AI 추천은 참고만, 선택은 내가', '2~5개 선택'],
    example: {
      title: '가사 → 문법 연결 예시',
      blocks: [
        { label: '“네가 웃을 수 있도록 노래할게”', text: '목적의 so that → I sing so that you can smile.' },
        { label: '“내가 별이라면 너를 비출 텐데”', text: '가정법 과거 → If I were a star, I would shine for you.' },
        { label: '“어떻게 말해야 할지 모르겠어”', text: '의문사 + to부정사 → I don’t know how to say it.' },
      ],
      tip: '가사에 “~하도록, ~라면, ~인지, ~하는 것” 같은 말이 있으면 연결되는 문법이 있어요.',
    },
  },
  {
    goal: '수업 PPT를 보며 학습지 문법 부분의 빈칸을 채워요.',
    checklist: ['왼쪽 개념 슬라이드를 넘기며 읽기', '오른쪽 학습지 빈칸 채우기', '채점 후 틀린 칸만 다시 고치기 — 모두 맞히면 완료'],
    example: {
      title: '빈칸 채우기 예시',
      blocks: [
        { label: '학습지 문장', text: '☞ whether / if 뒤에는 [ 주어 ] + [ 동사 ]가 나온다.' },
        { label: '초성 힌트 활용', text: '‘ㅈㅅㅅ’처럼 회색 힌트가 보이면 첫소리에 맞는 말을 넣어요. → 접속사' },
        { label: '고르는 칸', text: '선택 칸은 눌러서 알맞은 말을 골라요. 예: 가주어 it은 ‘그것’이라고 [해석하지 않는다].' },
      ],
      tip: '한 번 채점하면 ‘정답 보기’가 열려요. 정답을 보고 직접 다시 써야 완료돼요.',
    },
  },
  {
    goal: '문법마다 10문제를 풀고 80점 이상이면 통과해요.',
    checklist: ['객관식은 보기를 골라요.', '단답형은 철자와 띄어쓰기를 확인해요.', '틀린 문제의 해설을 읽고 다시 도전'],
    example: {
      title: '단답형 답 쓰기 예시',
      blocks: [
        { label: '문제', text: 'I have no time ______. (waste)' },
        { label: '이렇게 써요', text: 'to waste' },
        { label: '이렇게 쓰지 않아요', text: 'I have no time to waste. (빈칸 부분만 쓰라는 문제에서 전체 문장 쓰기)' },
      ],
      tip: '‘문장 전체를 쓰세요’라는 문제는 대문자와 마침표까지 쓰면 좋아요. 대소문자·마침표는 채점에 영향을 주지 않아요.',
    },
  },
  {
    goal: '1절의 마음을 이어, 고른 문법으로 영어 2절을 4~8줄 써요.',
    checklist: ['고른 문법을 한 번 이상 사용', '한 줄 4~8단어', 'AI 점검은 고칠 곳 힌트만 받기'],
    example: {
      title: '영어 2절 예시 (so that · 가정법 과거)',
      blocks: [{ label: 'VERSE 2', text: 'I sing out loud so that you can hear me\nIf I were a star, I would shine for you\nWe walk our ways, but we stay as one\nRemember the light of our little room' }],
      tip: '각 줄 끝에 쓴 문법을 표시해 보세요. 예) 1줄 so that, 2줄 가정법 과거',
    },
  },
  {
    goal: '1절·2절을 합쳐 부르기 좋게 다듬고, 제목과 스타일을 정해요.',
    checklist: ['[Verse 1] 아래 한국어, [Verse 2] 아래 영어', '제목 정하기', '스타일 칩: 장르 → 분위기 → 악기 → 보컬 → 빠르기 순서로 고르기'],
    example: {
      title: '최종 가사 · 스타일 예시',
      blocks: [
        { label: '노래 제목', text: '창가의 우리' },
        { label: 'Styles (칩으로 고른 결과)', text: 'indie pop, warm, hopeful, acoustic guitar, piano, bright female vocals, mid tempo, 100 BPM, Korean and English bilingual lyrics' },
        { label: 'Lyrics', text: '[Verse 1]\n쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n\n[Verse 2]\nI sing out loud so that you can hear me\nIf I were a star, I would shine for you' },
      ],
      tip: '가사 칸에는 실제로 부를 말과 [Verse] 같은 구조 태그만 적어요.',
    },
  },
  {
    goal: '결과 파일을 저장해 선생님이 안내한 방법으로 제출해요.',
    checklist: ['결과 CSV 저장 (제출용)', '필요하면 작품 PNG 저장', '고쳤다면 새 파일로 다시 제출'],
    example: {
      title: '제출 예시',
      blocks: [
        { label: '파일 이름', text: '30401_홍길동_작사결과.csv' },
        { label: '제출 방법 예', text: '학급 클래스룸 과제에 CSV 파일 첨부 → 제출' },
      ],
      tip: 'JSON 학습 파일은 다른 기기에서 이어 쓰거나 백업할 때 사용해요.',
    },
  },
];

/** Complete sample content for the teacher preview. */
export function previewSample(curriculum, selected) {
  const ids = (selected && selected.length >= 2 ? selected : SAMPLE_GRAMMAR).filter(id => curriculum.some(unit => unit.id === id));
  const lines = ids.map(id => curriculum.find(unit => unit.id === id)?.lyricExample?.en).filter(Boolean);
  const english = [...lines, 'We walk our ways, but we stay as one', 'Remember the light of our little room'].slice(0, Math.max(4, lines.length));
  return {
    theme: '졸업을 앞둔 우리 반 친구들에게 서로의 꿈을 응원하는 마음을 밝고 따뜻한 팝으로 전하기',
    koreanLyrics: STEP_GUIDES[1].example.blocks[0].text,
    selectedGrammar: ids,
    englishLyrics: english.join('\n'),
    songTitle: '창가의 우리',
    musicStyle: 'indie pop, warm, hopeful, acoustic guitar, piano, bright female vocals, mid tempo, 100 BPM, Korean and English bilingual lyrics',
  };
}
