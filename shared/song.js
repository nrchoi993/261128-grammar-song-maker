// 노래 구성: [Intro] · [Verse 1] 한국어 · [Chorus] · [Verse 2] 영어 · [Chorus] · [Bridge] · [Chorus] · [Outro]
// 후렴(Chorus)은 꼭 넣고, Bridge·Intro·Outro는 고를 수 있어요. 활동지 기준: Verse 4~8줄, Chorus·Bridge 2~4줄.

const clean = value => String(value || '').replace(/\r/g, '').trim();
export const songLines = value => clean(value).split('\n').map(line => line.trim()).filter(line => line && !/^\[[^\]]+\]$/.test(line));

export const CHORUS_MIN = 2;
export const CHORUS_MAX = 4;
export const chorusReady = text => { const n = songLines(text).length; return n >= CHORUS_MIN && n <= 6; };

/** Section list in singing order (labels only). */
export function songSections(student = {}) {
  const parts = student.songParts || {};
  const bridge = songLines(student.bridge).length > 0;
  return [
    parts.intro && 'Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', bridge && 'Bridge', 'Chorus', parts.outro && 'Outro',
  ].filter(Boolean);
}

/** Full Suno lyrics from the learner's parts. The chorus is repeated three times. */
export function buildSong(student = {}) {
  const body = {
    'Verse 1': clean(student.koreanLyrics),
    'Verse 2': clean(student.englishLyrics),
    Chorus: songLines(student.chorus).join('\n'),
    Bridge: songLines(student.bridge).join('\n'),
    Intro: '',
    Outro: '',
  };
  return songSections(student).map(name => (body[name] ? `[${name}]\n${body[name]}` : `[${name}]`)).join('\n\n');
}

/**
 * Rough length in seconds. Suno sings a lyric line in about 5 seconds; each section adds a short gap,
 * and an [Intro]/[Outro] tag adds an instrumental part. (11 lines ≈ 1 minute, as observed in class.)
 */
export function estimateSeconds(lyrics) {
  const text = clean(lyrics);
  if (!text) return 0;
  const lines = songLines(text).length;
  const tags = (text.match(/^\[[^\]]+\]$/gm) || []).map(tag => tag.slice(1, -1).toLowerCase());
  const instrumental = tags.filter(tag => /intro|outro/.test(tag)).length;
  return Math.round(lines * 5 + tags.length * 2 + instrumental * 10);
}
export const formatDuration = seconds => `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, '0')}초`;
export const TARGET_SECONDS = 120;

/** What to add when the song is under two minutes. */
export function lengthTip(student = {}) {
  const missing = [];
  if (!songLines(student.bridge).length) missing.push('브리지');
  if (!student.songParts?.intro) missing.push('전주');
  if (!student.songParts?.outro) missing.push('마무리');
  if (songLines(student.chorus).length < 4) missing.push('후렴 4줄');
  if (songLines(student.koreanLyrics).length < 6 || songLines(student.englishLyrics).length < 6) missing.push('1·2절 6줄 이상');
  return missing.length ? `${missing.slice(0, 2).join('·')}을(를) 더해 보세요.` : '';
}
