// 노래 구성: [Intro] · [Verse 1] 한국어 · [Chorus] · [Verse 2] 영어 · [Chorus] · [Bridge] · [Chorus] · [Outro]
// 후렴(Chorus)·Bridge·Intro·Outro는 모두 선택이에요. 활동지 기준: Verse 4~8줄, Chorus·Bridge 2~4줄.

const clean = value => String(value || '').replace(/\r/g, '').trim();
export const songLines = value => clean(value).split('\n').map(line => line.trim()).filter(line => line && !/^\[[^\]]+\]$/.test(line));

export const CHORUS_MIN = 2;
export const CHORUS_MAX = 4;
export const chorusReady = text => { const n = songLines(text).length; return n >= CHORUS_MIN && n <= 6; };

/** Section list in singing order (labels only). */
export function songSections(student = {}) {
  const parts = student.songParts || {};
  const bridge = songLines(student.bridge).length > 0;
  const chorus = songLines(student.chorus).length > 0;
  return [
    parts.intro && 'Intro', 'Verse 1', chorus && 'Chorus', 'Verse 2', chorus && 'Chorus', bridge && 'Bridge', chorus && 'Chorus', parts.outro && 'Outro',
  ].filter(Boolean);
}

/** Full Suno lyrics from the learner's parts. A chorus, when written, is repeated three times. */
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

/** Split lyrics into [Tag] sections; a section repeated word for word (e.g. the chorus) is shown once, then as ‘반복’. */
export function lyricSections(text) {
  const sections = [];
  let current = { tag: '', lines: [] };
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const tag = line.match(/^\[([^\]]+)\]$/);
    if (tag) { if (current.tag || current.lines.length) sections.push(current); current = { tag: tag[1], lines: [] }; }
    else if (line) current.lines.push(line);
  }
  if (current.tag || current.lines.length) sections.push(current);
  const seen = new Set();
  return sections.map(section => {
    const key = `${section.tag}|${section.lines.join('\n')}`;
    const repeat = section.lines.length > 0 && seen.has(key);
    seen.add(key);
    return { ...section, repeat };
  });
}
