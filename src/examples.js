// Worked examples shown beside each step, and the sample used by the teacher preview.

export const STEP_GUIDES = [
  {
    goal: '도우미와 이야기하며 노래에 담을 장면과 마음을 찾아요.',
    checklist: ['소재 칩을 하나 골라 대화를 시작해요.', '장면 → 감정 → 들려줄 사람 → 분위기 순서로 답해요.', '3번 이야기하면 주제와 분위기가 자동으로 채워져요. 마음에 맞게 고쳐요.', '마음에 들지 않으면 ‘대화 다시 시작하기’를 눌러요.'],
    example: {
      title: '주제 찾기 대화 예시',
      blocks: [
        { label: '소재 고르기', text: '👫 친구·우정' },
        { label: '도우미 → 나', text: '친구와 함께한 장면 중 가장 먼저 떠오르는 건 뭐예요?\n→ 쉬는 시간에 창가에서 같이 웃던 때요.' },
        { label: '자동으로 채워진 주제와 분위기', text: '졸업을 앞둔 우리 반 친구들에게, 창가에서 함께 웃던 시간을 떠올리며 서로의 꿈을 응원하는 마음을 밝고 따뜻한 팝으로 전한다.' },
      ],
      tip: '“누구에게 + 어떤 장면 + 어떤 마음 + 분위기”가 들어가면 다음 단계가 쉬워져요.',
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
    checklist: ['가사 속 표현과 어울리는 문법 찾기', 'AI 추천은 참고만, 선택은 내가', '사용한 문법 표현은 영어 가사에 넣기'],
    example: {
      title: '가사 → 문법 연결 예시',
      blocks: [
        { label: '“네가 웃을 수 있도록 노래할게”', text: '목적의 so that → I sing so that you can smile.' },
        { label: '“내가 별이라면 너를 비출 텐데”', text: '가정법 과거 → If I were a star, I would shine for you.' },
        { label: '“어떻게 말해야 할지 모르겠어”', text: '의문사 + to부정사 → I don’t know how to say it.' },
      ],
      tip: '고른 문법은 6단계 문법 점검에서 영어 가사에 바르게 들어갔는지 확인해요.',
    },
  },
  {
    goal: '고른 문법의 개념 카드를 끝까지 넘겨 보며 익혀요.',
    checklist: ['핵심 공식의 색깔 블록을 소리 내어 읽기', '예문의 형광펜 부분이 공식의 어디인지 찾기', '종이 학습지에 공식·예문을 옮겨 적기', '마지막 장 ‘내 가사에 넣기’까지 보면 ✓'],
    example: {
      title: '개념 카드 읽는 법',
      blocks: [
        { label: '01 핵심 공식', text: '주어 + 동사 + [so that] + 주어 + can + 동사원형' },
        { label: '04 예문', text: 'I sing out loud [so that] you [can] hear me.' },
        { label: '05 자주 하는 실수', text: '✗ I run so that I can to win.\n✓ I run so that I can win.' },
      ],
      tip: '휴대전화에서는 카드를 좌우로 밀어서 넘길 수 있어요.',
    },
  },
  {
    goal: '문법마다 객관식 10문제를 풀고 80점 이상이면 통과해요.',
    checklist: ['문제를 끝까지 읽고 보기 4개를 모두 비교', '헷갈리면 ‘핵심 공식 다시 보기’ 열기', '틀린 문제의 해설을 읽고 다시 도전'],
    example: {
      title: '보기 고르는 요령',
      blocks: [
        { label: '문제', text: 'I have no time ______. (waste)' },
        { label: '생각하기', text: '명사 time을 꾸미는 말 → to + 동사원형' },
        { label: '정답', text: 'to waste' },
      ],
      tip: '통과하면 종이 활동지 정답을 확인할 수 있어요.',
    },
  },
  {
    goal: '1절의 마음을 이어, 고른 문법을 모두 넣어 영어 2절을 써요.',
    checklist: ['고른 문법을 한 줄에 하나씩 넣기', '‘문법 점검받기’로 바르게 썼는지 확인', '점검할 때마다 힌트가 더 구체적으로 바뀌어요', '그 밖의 오류는 참고만 — 진행에는 영향 없음'],
    example: {
      title: '영어 2절 예시 (so that · 가정법 과거)',
      blocks: [
        { label: 'VERSE 2', text: 'I sing out loud so that you can hear me\nIf I were a star, I would shine for you\nWe walk our ways, but we stay as one\nRemember the light of our little room' },
        { label: '문법 점검 결과', text: '✅ 목적의 so that · ✅ 가정법 과거 → 다음 단계 열림' },
      ],
      tip: '힌트 단계: ① 스스로 찾기 질문 → ② 규칙 힌트 → ③ 문장 틀 → ④ 예시 문장',
    },
  },
  {
    goal: '스타일을 고르고, 제목을 붙이고, 1·2절을 부르기 좋게 다듬어요.',
    checklist: ['스타일 칩: 장르 → 분위기 → 악기 → 보컬 → 빠르기', '스타일 아래에서 노래 제목 정하기', '[Verse 1] 아래 한국어, [Verse 2] 아래 영어'],
    example: {
      title: '스타일 · 제목 · 가사 예시',
      blocks: [
        { label: 'Styles (칩으로 고른 결과)', text: 'indie pop, warm, hopeful, acoustic guitar, piano, bright female vocals, mid tempo, 100 BPM, Korean and English bilingual lyrics' },
        { label: '노래 제목', text: '창가의 우리' },
        { label: 'Lyrics', text: '[Verse 1]\n쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n\n[Verse 2]\nI sing out loud so that you can hear me\nIf I were a star, I would shine for you' },
      ],
      tip: '가사 칸에는 실제로 부를 말과 [Verse] 같은 구조 태그만 적어요.',
    },
  },
  {
    goal: '마지막으로 점검하고, Suno에서 노래를 만들고, 작품 이미지로 제출해요.',
    checklist: ['점검 목록이 모두 ✓인지 확인', '가사·스타일·제목을 복사해 Suno에 붙여 넣기', '완성한 노래 링크 붙여 넣기 (선택)', '📸 작품 이미지를 저장해 패들렛에 올리기'],
    example: {
      title: 'Suno에서 만들기',
      blocks: [
        { label: '1. 복사', text: 'Lyrics → Styles → Title 순서로 복사 버튼 누르기' },
        { label: '2. Suno', text: 'Create → Custom 켜기 → 각 칸에 붙여 넣기 → Instrumental 끄고 Create' },
        { label: '3. 제출', text: '📸 작품 이미지 저장 → 패들렛 + → 업로드' },
      ],
      tip: 'Suno 화면은 업데이트에 따라 메뉴 이름이 조금 다를 수 있어요.',
    },
  },
];

export { previewSample, SAMPLE_GRAMMAR } from '../shared/sample.js';
