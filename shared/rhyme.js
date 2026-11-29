// 가사의 끝소리(라임)와 음절 수를 어림하는 규칙.
// 사전 없이 쓰는 근사치라 완벽하지 않지만, 화면 강조와 ‘라임 버전’ 확인에 충분해요.
//  - 한국어: 끝 두 음절의 모음(마지막 음절은 받침 소리까지)이 같으면 라임. 끝 두 글자가 아예 같으면(했어요/봤어요) 같은 어미 반복이라 빼요.
//  - 영어: 마지막 단어의 끝소리(마지막 모음부터 끝까지)를 소리 나는 대로 맞춰 비교. 같은 단어 반복은 라임이 아니에요.

const HANGUL = /[가-힣]/;
// 중성 21자: ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅐ', 'ㅕ', 'ㅒ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅙ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅙ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
// 종성 28자를 대표 소리 7개로(없음 포함)
const JONG = ['', 'ㄱ', 'ㄱ', 'ㄱ', 'ㄴ', 'ㄴ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㄱ', 'ㅁ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㅂ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅂ', 'ㄷ', 'ㄷ', 'ㅇ', 'ㄷ', 'ㄷ', 'ㄱ', 'ㄷ', 'ㅂ', 'ㄷ'];
const parts = ch => { const code = ch.charCodeAt(0) - 0xac00; return { jung: JUNG[Math.floor(code / 28) % 21], jong: JONG[code % 28] }; };

const SPECIAL = {
  you: 'oo', through: 'oo', do: 'oo', to: 'oo', too: 'oo', two: 'oo', who: 'oo', true: 'oo', blue: 'oo', new: 'oo', knew: 'oo', view: 'oo', shoe: 'oo', move: 'oov', prove: 'oov', lose: 'ooz', choose: 'ooz',
  love: 'uv', above: 'uv', of: 'uv', dove: 'uv', glove: 'uv', come: 'um', some: 'um', done: 'un', one: 'un', none: 'un', won: 'un', son: 'un', sun: 'un', fun: 'un', run: 'un',
  heart: 'art', apart: 'art', start: 'art', art: 'art', smart: 'art', part: 'art',
  fire: 'eyer', higher: 'eyer', desire: 'eyer', tire: 'eyer', choir: 'eyer', wire: 'eyer', liar: 'eyer', flyer: 'eyer', inspire: 'eyer',
  eye: 'eye', eyes: 'eyez', bye: 'eye', buy: 'eye', guy: 'eye', lie: 'eye', die: 'eye', tie: 'eye', high: 'eye', sigh: 'eye', i: 'eye', why: 'eye', goodbye: 'eye',
  now: 'ow', how: 'ow', wow: 'ow', allow: 'ow', cow: 'ow', bow: 'ow', somehow: 'ow',
  out: 'owt', about: 'owt', shout: 'owt', doubt: 'owt', loud: 'owd', proud: 'owd', cloud: 'owd', crowd: 'owd', sound: 'ownd', around: 'ownd', found: 'ownd', ground: 'ownd',
  soul: 'ohl', whole: 'ohl', control: 'ohl', goal: 'ohl', roll: 'ohl', hole: 'ohl',
  said: 'ed', head: 'ed', bed: 'ed', red: 'ed', read: 'ed', instead: 'ed', ahead: 'ed', dead: 'ed', bread: 'ed',
  again: 'en', friend: 'end', friends: 'endz', end: 'end', send: 'end', pretend: 'end',
  been: 'in', there: 'air', where: 'air', care: 'air', air: 'air', share: 'air', hair: 'air', fair: 'air', bear: 'air', wear: 'air', stair: 'air', dare: 'air', aware: 'air', everywhere: 'air', their: 'air', prayer: 'air',
  are: 'ar', far: 'ar', star: 'ar', car: 'ar', guitar: 'ar', are_: 'ar',
  here: 'eer', near: 'eer', fear: 'eer', clear: 'eer', dear: 'eer', year: 'eer', ear: 'eer', tear: 'eer', hear: 'eer', appear: 'eer', disappear: 'eer', cheer: 'eer',
  world: 'url', girl: 'url', word: 'urd', heard: 'urd', bird: 'urd', third: 'urd',
  door: 'or', floor: 'or', more: 'or', before: 'or', for: 'or', or: 'or', store: 'or', score: 'or', shore: 'or', war: 'or', four: 'or', your: 'or', pour: 'or', anymore: 'or', explore: 'or', core: 'or',
  gone: 'on', on: 'on', upon: 'on', long: 'ong', strong: 'ong', song: 'ong', wrong: 'ong', along: 'ong', belong: 'ong',
  time: 'eyem', life: 'eyef', light: 'eyet', night: 'eyet', right: 'eyet', bright: 'eyet', fight: 'eyet', sight: 'eyet', tight: 'eyet', white: 'eyet', write: 'eyet', quite: 'eyet', tonight: 'eyet', flight: 'eyet', might: 'eyet',
};
const LONG = { a: 'ay', e: 'ee', i: 'eye', o: 'oh', u: 'oo', y: 'eye' };
const vowelGroups = word => (word.match(/[aeiouy]+/g) || []).length;

/** Sound key of an English word's ending (rough, rule based). */
export function englishRhymeKey(raw) {
  const word = String(raw || '').toLowerCase().replace(/[^a-z']/g, '').replace(/'s$/, '').replace(/'/g, '');
  if (!word) return '';
  if (SPECIAL[word]) return SPECIAL[word];
  if (/[^aeiou]ies$/.test(word)) return vowelGroups(word.slice(0, -3)) ? 'eez' : 'eyez'; // skies·tries → eyez, stories → eez
  if (/[^aeiou]y$/.test(word)) return vowelGroups(word.slice(0, -1)) ? 'ee' : 'eye'; // happy·story → ee, sky·fly → eye
  let w = word.replace(/^y/, 'Y').replace(/([aeiouy])ed$/, '$1d')
    .replace(/igh/g, 'I').replace(/eigh/g, 'A')
    .replace(/(?:ay|ai|ey$)/g, 'A').replace(/(?:ee|ea|ie(?=[^s]|$))/g, 'E').replace(/(?:oa|oe$|ow$)/g, 'O').replace(/(?:oo|ew|ue$)/g, 'U').replace(/ou/g, 'W').replace(/ck/g, 'k').replace(/ph/g, 'f');
  // magic e: time → tIm, home → hOm, cute → kUt
  w = w.replace(/([aeiouy])([^aeiouyAEIOUWY])e(s?)$/, (m, v, c, s) => ({ a: 'A', e: 'E', i: 'I', o: 'O', u: 'U', y: 'I' }[v] + c + s));
  if (/[^aeiouAEIOUW]e$/.test(w) && vowelGroups(w.slice(0, -1).replace(/[AEIOUW]/g, 'a'))) w = w.slice(0, -1);
  if (/^[^aeiouAEIOUW]*[eo]$/.test(w)) w = w.replace(/e$/, 'E').replace(/o$/, 'O'); // me, be, go, so
  const match = w.match(/([aeiouyAEIOUW]+)([^aeiouyAEIOUW]*)$/);
  if (!match) return w;
  const map = { A: 'ay', E: 'ee', I: 'eye', O: 'oh', U: 'oo', W: 'ow' };
  const vowel = match[1].split('').map(ch => map[ch] || ch).join('');
  const coda = match[2].replace(/(.)\1/g, '$1').replace(/s$/, 'z').toLowerCase();
  return (LONG[vowel] && match[1] === vowel && match[2] === '' ? LONG[vowel] : vowel) + coda;
}

const lastToken = line => {
  const words = String(line || '').match(/[가-힣]+|[A-Za-z']+/g) || [];
  return words.at(-1) || '';
};

/** Where the last word starts in the line (for highlighting). */
export function endWordRange(line) {
  const text = String(line || '');
  const token = lastToken(text);
  if (!token) return null;
  const at = text.lastIndexOf(token);
  return { start: at, end: at + token.length, word: token };
}

/** Rhyme key of a lyric line: { key, tail } where tail is used to drop plain repetition. */
export function rhymeKey(line) {
  const token = lastToken(line);
  if (!token) return null;
  if (HANGUL.test(token)) {
    const syllables = (String(line).match(/[가-힣]/g) || []);
    const last = syllables.at(-1), prev = syllables.at(-2);
    const a = parts(last);
    const key = `ko:${prev ? parts(prev).jung : ''}${a.jung}${a.jong}`;
    return { key, tail: `${prev || ''}${last}`, lang: 'ko' };
  }
  const key = englishRhymeKey(token);
  return key ? { key: `en:${key}`, tail: token.toLowerCase(), lang: 'en' } : null;
}

/** English syllables (vowel groups, minus a silent final e) + Hangul syllables. */
export function syllableCount(line) {
  const text = String(line || '');
  const korean = (text.match(/[가-힣]/g) || []).length;
  const english = (text.match(/[A-Za-z']+/g) || []).reduce((sum, raw) => {
    const word = raw.toLowerCase().replace(/'/g, '');
    let count = vowelGroups(word);
    if (/[^aeiouy]e$/.test(word) && !/[^aeiouy]le$/.test(word) && count > 1) count--;
    if (/(?:ed)$/.test(word) && !/[td]ed$/.test(word) && count > 1) count--;
    return sum + Math.max(1, count);
  }, 0);
  return korean + english;
}

const TAG = /^\[([^\]]+)\]$/;

/**
 * Split lyrics into sections and lines, then colour lines whose endings rhyme within the same section.
 * Returns { lines: [{ text, kind:'tag'|'blank'|'line', section, group, syllables }], sections: { [name]: pairs } }.
 */
export function analyzeLyrics(text) {
  const rows = String(text || '').replace(/\r/g, '').split('\n');
  let section = '';
  const lines = rows.map(raw => {
    const trimmed = raw.trim();
    if (!trimmed) return { text: raw, kind: 'blank', section };
    const tag = trimmed.match(TAG);
    if (tag) { section = tag[1].trim(); return { text: raw, kind: 'tag', section }; }
    return { text: raw, kind: 'line', section, rhyme: rhymeKey(trimmed), syllables: syllableCount(trimmed) };
  });
  const groups = {};
  const bySection = {};
  for (const line of lines) {
    if (line.kind !== 'line' || !line.rhyme) continue;
    const id = `${line.section}|${line.rhyme.key}`;
    (bySection[id] ||= []).push(line);
  }
  let colour = 0;
  const sections = {};
  for (const [id, members] of Object.entries(bySection)) {
    const tails = new Set(members.map(line => line.rhyme.tail));
    if (members.length < 2 || tails.size < 2) continue;
    groups[id] = colour++;
    const name = members[0].section;
    sections[name] = (sections[name] || 0) + 1;
    for (const line of members) line.group = groups[id];
  }
  return { lines, sections };
}

/** Which verses have at least one rhyme pair. */
export function rhymeCoverage(text) {
  const { sections } = analyzeLyrics(text);
  const verse = n => Object.entries(sections).some(([name, count]) => count > 0 && new RegExp(`verse\\s*${n}\\b`, 'i').test(name));
  const chorus = Object.entries(sections).some(([name, count]) => count > 0 && /chorus/i.test(name));
  return { verse1: verse(1), verse2: verse(2), chorus, sections };
}

/** Lines of `next` that are not in `previous` (normalised), i.e. what the suggestion changed. */
export function changedLines(previous, next) {
  const norm = line => line.trim().toLowerCase().replace(/[\s.,!?'"’]+/g, ' ').trim();
  const before = new Set(String(previous || '').split('\n').map(norm).filter(Boolean));
  return String(next || '').split('\n').filter(line => line.trim() && !TAG.test(line.trim()) && !before.has(norm(line)));
}
