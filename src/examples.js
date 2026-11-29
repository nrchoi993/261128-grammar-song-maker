// Worked examples shown beside each step, and the sample used by the teacher preview.

export const STEP_GUIDES = [
  {
    goal: '도우미와 이야기하며 노래에 담을 장면과 마음을 찾아요.',
    checklist: ['소재 하나 고르기', '3번 이상 이야기하면 주제가 채워져요', '주제는 내 말로 고쳐도 돼요'],
    example: {
      title: '이렇게 정리돼요',
      blocks: [{ label: '주제와 분위기', text: '졸업을 앞둔 친구들에게, 창가에서 웃던 시간을 떠올리며 응원하는 밝고 따뜻한 팝' }],
    },
  },
  {
    goal: '1절을 내 말로 4~8줄 써요.',
    checklist: ['한 줄에 장면 하나', '한 줄은 짧게 (2~4어절)'],
    example: {
      title: '1절 예시',
      blocks: [{ label: 'Verse 1', text: '쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n각자 다른 길로 걸어가도\n오늘의 우리를 잊지 않을게' }],
    },
  },
  {
    goal: '내 가사를 영어로 옮길 때 쓸 문법을 2가지 이상 골라요.',
    checklist: ['가사 속 표현과 어울리는 문법 찾기', 'AI 추천은 참고만, 선택은 내가', '사용한 문법 표현은 영어 가사에 넣기'],
    example: {
      title: '가사 → 문법',
      blocks: [
        { label: '“네가 웃을 수 있도록”', text: 'so that → I sing so that you can smile.' },
        { label: '“내가 별이라면”', text: '가정법 과거 → If I were a star, I would shine.' },
      ],
    },
  },
  {
    goal: '개념 카드를 끝까지 넘겨요.',
    checklist: ['공식을 소리 내어 읽기', '학습지에 옮겨 적기', '마지막 장까지 보면 ✓'],
    example: {
      title: '핵심 공식',
      blocks: [{ label: '목적의 so that', text: '주어 + 동사 + so that + 주어 + can + 동사원형' }],
    },
  },
  {
    goal: '문법마다 10문제, 80점 이상이면 통과!',
    checklist: ['보기 4개를 모두 비교', '틀리면 해설 읽고 다시'],
    example: {
      title: '푸는 요령',
      blocks: [{ label: 'I have no time ___. (waste)', text: '명사 time을 꾸밈 → to waste' }],
    },
  },
  {
    goal: '고른 문법을 모두 넣어 영어 2절을 써요.',
    checklist: ['문법 하나씩 한 줄에', '점검에서 ✗ 줄만 고치기'],
    example: {
      title: '2절 예시',
      blocks: [{ label: 'Verse 2', text: 'I sing out loud so that you can hear me\nIf I were a star, I would shine for you\nWe walk our ways, but we stay as one' }],
    },
  },
  {
    goal: '후렴을 넣어 2분 넘는 노래로 완성해요.',
    checklist: ['후렴 2~4줄 (필수)', '브리지·전주는 선택', '스타일 → 제목 → 최종 가사'],
    example: {
      title: '노래 구성 (활동지와 같아요)',
      blocks: [{ label: '부르는 순서', text: '1절 → 후렴 → 2절 → 후렴 → (브리지) → 후렴' }, { label: '후렴 예시', text: 'We stay as one tonight\nOur window full of light' }],
    },
  },
  {
    goal: 'Suno에서 노래를 만들고 이미지로 제출해요.',
    checklist: ['가사·스타일·제목 복사', 'Suno에 붙여 넣고 Create', '📸 작품 이미지 저장 → 패들렛'],
    example: {
      title: 'Suno 순서',
      blocks: [{ label: '아래 실제 화면 안내', text: '회원가입 → 노래 만들기 → 링크 공유' }],
    },
  },
];

export { previewSample, SAMPLE_GRAMMAR } from '../shared/sample.js';
