// Suno Style 선택 도우미 (2027 업데이트판).
// 기반: 이전 GAS 버전의 분위기·장르·악기·보컬·템포 칩. Suno v6 세대 기준으로 정리했어요.
// Suno는 Style 칸의 앞쪽 단어를 더 강하게 반영하므로 장르 → 분위기 → 악기 → 보컬 → 빠르기 → 마무리 순서로 이어 붙입니다.
// 2026년 11월 Suno 웹(Advanced → Styles)은 쉼표로 나눈 짧은 태그를 칩으로 보여 줘서, 값도 짧은 태그로 맞췄어요.

export const STYLE_GROUPS = [
  { id: 'genre', label: '장르', hint: '1개 고르기', max: 1, items: [
    { value: 'K-pop', ko: 'K-팝', desc: '댄스·힙합·멜로디가 어우러진 한국 대중음악' },
    { value: 'bright pop', ko: '밝은 팝', desc: '누구나 따라 부르기 쉬운 대중적인 팝' },
    { value: 'indie pop', ko: '인디 팝', desc: '담백하고 감성적인 밴드 느낌의 팝' },
    { value: 'bedroom pop', ko: '베드룸 팝', desc: '방에서 녹음한 듯 포근하고 소박한 팝' },
    { value: 'ballad', ko: '발라드', desc: '느리고 감성적인 고백 노래' },
    { value: 'R&B', ko: 'R&B', desc: '부드러운 그루브와 리듬감 있는 보컬' },
    { value: 'city pop', ko: '시티팝', desc: '80년대 도시 밤 느낌의 세련된 팝' },
    { value: 'hip hop', ko: '힙합', desc: '비트 위에 리듬감 있는 랩' },
    { value: 'lo-fi hip hop', ko: '로파이', desc: '잡음이 살짝 섞인 편안한 비트 · chill과 잘 어울려요' },
    { value: 'acoustic folk', ko: '어쿠스틱 포크', desc: '통기타 중심의 이야기하는 노래' },
    { value: 'pop rock', ko: '팝 록', desc: '밴드 사운드의 시원한 록' },
    { value: 'pop punk', ko: '팝 펑크', desc: '빠르고 신나는 학창 시절 록' },
    { value: 'EDM', ko: 'EDM', desc: '신나는 전자 댄스 음악' },
    { value: 'synthwave', ko: '신스웨이브', desc: '80년대 신시사이저 레트로 사운드' },
    { value: 'jazz', ko: '재즈', desc: '스윙 리듬과 피아노·브라스' },
    { value: 'musical theater', ko: '뮤지컬', desc: '이야기를 들려주는 뮤지컬 넘버' },
    { value: 'cinematic', ko: '영화 음악', desc: '오케스트라의 웅장한 영화 음악' },
    { value: 'afrobeats', ko: '아프로비츠', desc: '통통 튀는 리듬의 아프리카 팝' },
    { value: 'rock', ko: '록', desc: '강렬한 일렉 기타와 드럼' },
    { value: '80s pop', ko: '80년대 팝', desc: '신시사이저가 돋보이는 레트로 팝' },
  ] },
  { id: 'mood', label: '분위기', hint: '최대 2개', max: 2, items: [
    { value: 'hopeful', ko: '희망찬', desc: '앞으로 나아가는 밝은 느낌' },
    { value: 'upbeat', ko: '경쾌한', desc: '빠르고 신나는 분위기' },
    { value: 'warm', ko: '따뜻한', desc: '포근하고 다정한 느낌' },
    { value: 'energetic', ko: '에너지 넘치는', desc: '활기차고 힘찬 느낌' },
    { value: 'playful', ko: '장난스러운', desc: '귀엽고 통통 튀는 느낌' },
    { value: 'calm', ko: '잔잔한', desc: '편안하고 차분한 분위기' },
    { value: 'dreamy', ko: '몽환적인', desc: '꿈꾸는 듯 신비로운 느낌' },
    { value: 'nostalgic', ko: '그리운', desc: '추억을 부르는 아련한 느낌' },
    { value: 'bittersweet', ko: '아련한', desc: '기쁨과 슬픔이 섞인 졸업식 같은 느낌' },
    { value: 'emotional', ko: '감성적인', desc: '마음이 뭉클해지는 느낌' },
    { value: 'epic', ko: '웅장한', desc: '서사시처럼 크고 벅찬 느낌 · 영화 음악과 잘 어울려요' },
    { value: 'confident', ko: '당당한', desc: '자신감 넘치는 느낌' },
    { value: 'happy', ko: '행복한', desc: '밝고 긍정적인 분위기' },
    { value: 'chill', ko: '편안한', desc: '여유롭고 긴장이 풀리는 느낌 · 로파이와 잘 어울려요' },
    { value: 'sad', ko: '슬픈', desc: '직설적으로 슬픈 멜로디 · 발라드와 잘 어울려요' },
    { value: 'melancholy', ko: '쓸쓸한', desc: '조금 우울하고 서정적인 슬픔' },
  ] },
  { id: 'instrument', label: '악기', hint: '최대 3개', max: 3, items: [
    { value: 'piano', ko: '피아노', desc: '피아노 멜로디 중심' },
    { value: 'acoustic guitar', ko: '통기타', desc: '따뜻한 통기타 소리' },
    { value: 'electric guitar', ko: '일렉 기타', desc: '밴드 느낌의 전기 기타' },
    { value: 'drums', ko: '드럼', desc: '박자가 또렷한 드럼' },
    { value: '808 bass', ko: '808 베이스', desc: '힙합의 묵직한 저음' },
    { value: 'synth', ko: '신스', desc: '부드러운 전자음 배경' },
    { value: 'strings', ko: '현악기', desc: '바이올린·첼로' },
    { value: 'ukulele', ko: '우쿨렐레', desc: '통통 튀는 귀여운 소리' },
    { value: 'claps', ko: '박수 소리', desc: '함께 치는 박수 리듬' },
    { value: 'brass', ko: '브라스', desc: '트럼펫 등 금관악기' },
    { value: 'glockenspiel', ko: '실로폰', desc: '반짝이는 종소리' },
    { value: 'bass', ko: '베이스', desc: '둥둥거리는 저음 · 리듬의 바탕' },
    { value: 'orchestra', ko: '오케스트라', desc: '현악기를 포함한 큰 악단 · 웅장한 곡에' },
  ] },
  { id: 'vocal', label: '보컬', hint: '1개 고르기', max: 1, items: [
    { value: 'female vocals', ko: '여성 보컬', desc: '밝고 깨끗한 여성 목소리' },
    { value: 'male vocals', ko: '남성 보컬', desc: '부드러운 남성 목소리' },
    { value: 'soft vocals', ko: '속삭이는 보컬', desc: '숨결이 느껴지는 잔잔한 목소리' },
    { value: 'powerful vocals', ko: '파워 보컬', desc: '시원하게 내지르는 목소리' },
    { value: 'duet', ko: '남녀 듀엣', desc: '두 사람이 주고받는 노래' },
    { value: 'group vocals', ko: '단체 합창', desc: '반 친구들이 함께 부르는 느낌' },
    { value: 'rap', ko: '랩', desc: '리듬감 있는 랩 파트' },
    { value: 'choir', ko: '합창단', desc: '웅장하거나 성스러운 합창' },
  ] },
  { id: 'tempo', label: '빠르기', hint: '1개 고르기', max: 1, items: [
    { value: 'slow tempo', ko: '느리게', desc: '발라드·잔잔한 노래 (약 70 BPM)' },
    { value: 'mid-tempo', ko: '보통', desc: '걷는 속도 (약 100 BPM)' },
    { value: 'fast tempo', ko: '빠르게', desc: '댄스·신나는 노래 (약 128 BPM)' },
  ] },
  { id: 'extra', label: '마무리', hint: '선택 · 최대 3개', max: 3, items: [
    { value: 'bilingual Korean English', ko: '한영 가사', desc: '1절 한국어·2절 영어를 자연스럽게 부르도록' },
    { value: 'clear vocals', ko: '또렷한 발음', desc: '가사가 잘 들리도록' },
    { value: 'catchy chorus', ko: '따라 부르기 쉬운 후렴', desc: '한 번 들으면 기억나는 후렴' },
    { value: 'clean production', ko: '깔끔한 사운드', desc: '요즘 노래처럼 선명한 소리' },
    { value: 'live band', ko: '라이브 밴드 느낌', desc: '공연장에서 연주하는 느낌' },
    { value: 'graduation song', ko: '졸업식 노래', desc: '졸업·작별의 분위기' },
    { value: 'modern', ko: '모던', desc: '세련되고 요즘 느낌의 소리' },
    { value: 'retro', ko: '레트로', desc: '복고풍 옛날 소리' },
  ] },
];

export const STYLE_PRESETS = [
  { name: '🎓 밝은 졸업송', values: ['bright pop', 'hopeful', 'bittersweet', 'piano', 'acoustic guitar', 'claps', 'group vocals', 'mid-tempo', 'bilingual Korean English', 'catchy chorus'] },
  { name: '💜 감성 발라드', values: ['ballad', 'warm', 'emotional', 'piano', 'strings', 'soft vocals', 'slow tempo', 'bilingual Korean English', 'clear vocals'] },
  { name: '⚡ 신나는 K-팝', values: ['K-pop', 'upbeat', 'confident', 'drums', 'synth', '808 bass', 'female vocals', 'fast tempo', 'bilingual Korean English', 'catchy chorus'] },
  { name: '☕ 로파이 공부 음악', values: ['lo-fi hip hop', 'calm', 'dreamy', 'piano', 'synth', 'soft vocals', 'slow tempo', 'clear vocals'] },
  { name: '🏕️ 어쿠스틱 캠프', values: ['acoustic folk', 'warm', 'nostalgic', 'acoustic guitar', 'ukulele', 'claps', 'duet', 'mid-tempo', 'live band'] },
  { name: '🎸 청춘 밴드', values: ['pop punk', 'energetic', 'hopeful', 'electric guitar', 'drums', 'powerful vocals', 'fast tempo', 'live band'] },
];

const norm = value => value.trim().toLowerCase();
const KNOWN = STYLE_GROUPS.flatMap(group => group.items.map(item => ({ ...item, group: group.id })));
export const LEGACY_STYLE = { 'emotional ballad': 'ballad', 'cinematic orchestral': 'cinematic', 'punchy drums': 'drums', 'synth pads': 'synth', 'brass section': 'brass', 'hand claps': 'claps', 'bright female vocals': 'female vocals', 'warm male vocals': 'male vocals', 'soft breathy vocals': 'soft vocals', 'powerful belting vocals': 'powerful vocals', 'male and female duet': 'duet', 'group vocals, sing-along': 'group vocals', 'rhythmic rap verses': 'rap', 'slow tempo, 70 BPM': 'slow tempo', 'mid tempo, 100 BPM': 'mid-tempo', 'fast tempo, 128 BPM': 'fast tempo', 'Korean and English bilingual lyrics': 'bilingual Korean English', 'clear pronunciation': 'clear vocals', 'catchy sing-along chorus': 'catchy chorus', 'clean modern production': 'clean production', 'live band feel': 'live band', 'school graduation song': 'graduation song' };
const LEGACY = Object.fromEntries(Object.entries(LEGACY_STYLE).map(([key, value]) => [norm(key), value]));
const findItem = term => KNOWN.find(item => norm(item.value) === norm(LEGACY[norm(term)] || term));

/** Split a Style string into known chips (by group) and the learner's own words. */
export function parseStyle(text) {
  const terms = String(text || '').split(',').map(term => term.trim()).filter(Boolean);
  const chosen = Object.fromEntries(STYLE_GROUPS.map(group => [group.id, []]));
  const custom = [];
  // “slow tempo, 70 BPM” contains a comma: join adjacent pieces before matching.
  for (let index = 0; index < terms.length; index++) {
    const pair = index + 1 < terms.length ? `${terms[index]}, ${terms[index + 1]}` : '';
    const pairItem = pair && findItem(pair);
    if (pairItem) { chosen[pairItem.group].push(pairItem.value); index++; continue; }
    const item = findItem(terms[index]);
    if (item) { if (!chosen[item.group].includes(item.value)) chosen[item.group].push(item.value); }
    else if (!/^\d{2,3}\s*bpm$/i.test(terms[index]) || !chosen.tempo.length) custom.push(terms[index]);
  }
  return { chosen, custom };
}

export function buildStyle(chosen, custom = []) {
  return [...STYLE_GROUPS.flatMap(group => chosen[group.id] || []), ...custom].join(', ');
}

/** Toggle one chip, respecting each group's limit (single-choice groups swap). */
export function toggleStyle(text, groupId, value) {
  const { chosen, custom } = parseStyle(text);
  const group = STYLE_GROUPS.find(item => item.id === groupId);
  const list = chosen[groupId];
  if (list.includes(value)) chosen[groupId] = list.filter(item => item !== value);
  else chosen[groupId] = [...list, value].slice(-group.max);
  return buildStyle(chosen, custom);
}

export function presetStyle(text, preset) {
  const { custom } = parseStyle(text);
  const chosen = Object.fromEntries(STYLE_GROUPS.map(group => [group.id, []]));
  for (const value of preset.values) { const item = findItem(value); if (item) chosen[item.group].push(item.value); }
  return buildStyle(chosen, custom);
}

export function describeChip(value) {
  const item = findItem(value);
  return item ? `${item.ko} · ${item.desc}` : '';
}

/** Number of comma-separated tags (Suno shows each tag as a chip). */
export const styleTagCount = text => String(text || '').split(',').map(term => term.trim()).filter(Boolean).length;
