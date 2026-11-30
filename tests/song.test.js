import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSong, songSections, chorusReady, estimateSeconds, formatDuration } from '../shared/song.js';
import { sanitizeProgress } from '../server/core.js';
import { validateChorus } from '../server/ai.js';

const verse1 = '중학교 마지막 1년이 끝나가요\n나는 지금 어디쯤 떠내려가나요\n아직은 조급하고 조금은 막막하지만\n언젠가 내가 진짜 하고 싶은 게 나타날 거라 믿어요\n나만이 아니라 우리 모두가\n같은 별을 향해 천천히 걸어가요';
const verse2 = "Just one month left 'til graduation\nStill wondering which road to take\nA little bit nervous, a little afraid\nStill I believe I'll find my way\nChasing after stars, walking in the same direction";

test('the song repeats the chorus three times and adds optional parts in order', () => {
  const song = buildSong({ koreanLyrics: verse1, englishLyrics: verse2, chorus: 'We chase the stars tonight\nTogether we shine bright', bridge: '조금 늦어도 괜찮아\nWe will be alright', songParts: { intro: true, outro: true } });
  assert.deepEqual(song.match(/^\[[^\]]+\]$/gm), ['[Intro]', '[Verse 1]', '[Chorus]', '[Verse 2]', '[Chorus]', '[Bridge]', '[Chorus]', '[Outro]']);
  assert.equal(song.split('We chase the stars tonight').length - 1, 3);
  assert.deepEqual(songSections({ chorus: 'a\nb' }), ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Chorus']);
  assert.deepEqual(songSections({}), ['Verse 1', 'Verse 2'], 'without a chorus the song is just the two verses');
  assert.equal(buildSong({ koreanLyrics: '가', englishLyrics: 'b' }), '[Verse 1]\n가\n\n[Verse 2]\nb');
});

test('length estimate: the class example (11 lines) is about a minute; a chorus and bridge make it longer', () => {
  const short = `[Verse 1]\n${verse1}\n\n[Verse 2]\n${verse2}`;
  const s1 = estimateSeconds(short);
  assert.ok(s1 >= 50 && s1 <= 70, `${s1}s`);
  const full = estimateSeconds(buildSong({ koreanLyrics: verse1, englishLyrics: verse2, chorus: 'a\nb\nc\nd', bridge: 'e\nf\ng\nh' }));
  assert.ok(full >= 120, `${full}s`);
  assert.equal(formatDuration(125), '2분 05초');
});

test('chorus rules and saved song parts', () => {
  assert.equal(chorusReady('한 줄'), false);
  assert.equal(chorusReady('하나\n둘'), true);
  const out = sanitizeProgress({}, { chorus: 'a\nb', bridge: '', songParts: { intro: true, outro: 'yes', extra: 1 } }, []);
  assert.deepEqual(out.songParts, { intro: true, outro: false });
  assert.throws(() => sanitizeProgress({}, { songParts: [] }, []), { code: 'VALIDATION' });
});

test('chorus ideas keep 2~4 lines and drop broken options', () => {
  const options = validateChorus(JSON.stringify({ options: [
    { label: '한국어', lines: '[Chorus]\n하나\n둘\n셋\n넷\n다섯', why: 'w' },
    { label: '영어', lines: 'only one line', why: '' },
    { label: '섞어서', lines: 'Shine on\n우리의 밤', why: 'x' },
  ] }));
  assert.equal(options.length, 2);
  assert.equal(options[0].lines, '하나\n둘\n셋\n넷');
  assert.throws(() => validateChorus('{"options":[]}'), { code: 'AI_FORMAT' });
});

test('the image shows every lyric line; a chorus sung again is listed once and then marked as a repeat', async () => {
  const { lyricSections } = await import('../shared/song.js');
  const long = buildSong({ koreanLyrics: verse1, englishLyrics: verse2, chorus: 'We chase the stars tonight\nTogether we shine bright', bridge: '조금 늦어도 괜찮아\nWe will be alright', songParts: { intro: true } });
  const sections = lyricSections(long);
  assert.deepEqual(sections.map(s => `${s.tag}${s.repeat ? '*' : ''}`), ['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus*', 'Bridge', 'Chorus*']);
  const shown = sections.filter(s => !s.repeat).flatMap(s => s.lines);
  for (const line of [...verse1.split('\n'), ...verse2.split('\n')]) assert.ok(shown.includes(line), line);
});
