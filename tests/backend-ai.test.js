import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, validateRecommendations, promptFor, validateChat, validateLineCheck, validatePolish } from '../server/ai.js';
const units = ['g1','g2','g3','g4','g5','g6'].map(id=>({id,title:id,form:'form',points:['p']}));
const ready = {theme:'친구와 꿈',koreanLyrics:'함께 걸어가요',englishLyrics:'If I were a star\nI would shine for you',selectedGrammar:['g1','g2','g3'],chorus:'Shine on tonight\nWe are the light'};


test('malformed recommendation objects produce AI_FORMAT, not a database error', () => {
  for (const text of ['null', '{"recommendations":[null,null,null]}', '{"recommendations":[]}', '{"recommendations":[{"id":"unknown","reason":"x"}]}']) {
    assert.throws(() => validateRecommendations(text, units), error => error.code === 'AI_FORMAT');
  }
});

test('AI prompts omit stored student identity and preserve student authorship', () => {
  const student = { ...ready, name: 'PRIVATE_STUDENT_NAME', number: 'PRIVATE_STUDENT_NUMBER' };
  for (const mode of ['coach', 'polish']) {
    const prompt = promptFor(mode, student, '', units, { levels: { g1: 3 } }).prompt;
    assert.ok(!prompt.includes(student.name));
    assert.ok(!prompt.includes(student.number));
  }
  const coach = promptFor('coach', student, '', units, { levels: { g1: 3 }, lines: [{ i: 0, text: 'If I were a star' }] });
  assert.ok(coach.prompt.includes(JSON.stringify(student.englishLyrics).slice(1, -1)));
  assert.ok(coach.prompt.includes('"level":3') && coach.prompt.includes('level 4 예시 문장'));
  assert.ok(coach.prompt.includes('너그럽게') && coach.prompt.includes('"text":"If I were a star"'));
  assert.equal(coach.temperature, 0);
  assert.equal(coach.speed, 'think');
  assert.throws(() => promptFor('coach', { ...student, englishLyrics: '' }, '', units));
  assert.throws(() => promptFor('feedback', student, '', units));
});

test('Gemini key stays in the request header and upstream secrets are not relayed', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.ok(!url.includes('PRIVATE_API_KEY'));
    assert.equal(options.headers['x-goog-api-key'], 'PRIVATE_API_KEY');
    return { ok: false, status: 403, json: async () => ({ error: { message: 'PRIVATE_API_KEY' } }) };
  };
  try {
    await assert.rejects(generate({ apiKey: 'PRIVATE_API_KEY', model: 'gemini-2.5-flash', prompt: 'test' }), error => error.code === 'API_KEY' && !error.message.includes('PRIVATE_API_KEY'));
    assert.equal(calls, 1, 'invalid credentials must not be retried');
  } finally { globalThis.fetch = originalFetch; }
});

test('Gemini safety blocks remain distinct from connection and key failures', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ promptFeedback: { blockReason: 'SAFETY' } }) });
  try {
    await assert.rejects(generate({ apiKey: 'PRIVATE_API_KEY', prompt: 'test' }), error => error.code === 'AI_BLOCKED');
  } finally { globalThis.fetch = originalFetch; }
});

test('recommendations retain provided order and receive contiguous priorities', () => {
  const recommendations = validateRecommendations(JSON.stringify({ recommendations: [
    { id: 'g3', priority: 8, reason: '미래의 꿈을 표현합니다.' },
    { id: 'g1', priority: 1, reason: '조건을 표현합니다.' },
    { id: 'g2', priority: 50, reason: '감정을 표현합니다.' },
  ] }), units);
  assert.deepEqual(recommendations.map(r => [r.id,r.priority]), [['g3',1],['g1',2],['g2',3]]);
  assert.throws(() => validateRecommendations(JSON.stringify({ recommendations: [
    { id:'g1', reason:'a' }, { id:'g1', reason:'b' }, { id:'g2', reason:'c' },
  ] }), units), error => error.code === 'AI_FORMAT');
});

test('Gemini quota responses receive one bounded retry with stable error classification', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return { ok:false, status:429 }; };
  try {
    await assert.rejects(generate({ apiKey:'PRIVATE_API_KEY', prompt:'test' }), error => error.code === 'AI_QUOTA');
    assert.equal(calls,2);
  } finally { globalThis.fetch=originalFetch; }
});

test('network errors never expose provider error contents', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('PRIVATE_API_KEY upstream connection failed'); };
  try {
    await assert.rejects(generate({ apiKey:'PRIVATE_API_KEY', prompt:'test' }), error => error.code === 'AI_NETWORK' && !error.message.includes('PRIVATE_API_KEY'));
    assert.equal(calls,2);
  } finally { globalThis.fetch=originalFetch; }
});

test('OpenAI and Claude adapters keep keys in headers and parse their response formats', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({url, headers: options.headers, body: JSON.parse(options.body)});
    assert.ok(!url.includes('sk-'));
    if (url.includes('openai')) return {ok: true, json: async () => ({choices: [{message: {content: 'OpenAI OK'}, finish_reason: 'stop'}]})};
    return {ok: true, json: async () => ({content: [{type: 'text', text: 'Claude OK'}], stop_reason: 'end_turn'})};
  };
  try {
    const one = await generate({provider: 'openai', apiKey: 'sk-test_key_abcdefghijklmnopqrstuvwxyz', model: 'gpt-5.4-mini', prompt: 'hi'});
    assert.equal(one.text, 'OpenAI OK');
    assert.equal(seen[0].headers.Authorization, 'Bearer sk-test_key_abcdefghijklmnopqrstuvwxyz');
    assert.equal(seen[0].body.reasoning_effort, 'none', 'fast chat skips reasoning on GPT-5.4 models');
    const two = await generate({provider: 'anthropic', apiKey: 'sk-ant-test_key_abcdefghijklmnopqrstuvwxyz', model: 'claude-haiku-5-5', prompt: 'hi', json: true});
    assert.equal(two.text, 'Claude OK');
    assert.equal(seen[1].headers['x-api-key'], 'sk-ant-test_key_abcdefghijklmnopqrstuvwxyz');
    assert.equal(seen[1].headers['anthropic-version'], '2023-06-01');
    assert.ok(seen[1].body.system && seen[1].body.max_tokens);
  } finally { globalThis.fetch = originalFetch; }
});

test('OpenAI requests retry once without reasoning_effort when a model rejects it', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body); bodies.push(body);
    if (body.reasoning_effort) return {ok: false, status: 400, json: async () => ({error: {param: 'reasoning_effort'}})};
    return {ok: true, json: async () => ({choices: [{message: {content: 'fine'}}]})};
  };
  try {
    const result = await generate({provider: 'openai', apiKey: 'sk-test_key_abcdefghijklmnopqrstuvwxyz', model: 'gpt-5.4-mini', prompt: 'hi'});
    assert.equal(result.text, 'fine'); assert.equal(bodies.length, 2); assert.ok(!('reasoning_effort' in bodies[1]));
  } finally { globalThis.fetch = originalFetch; }
});

test('provider key and model formats are checked per provider', async () => {
  const { validateApiKey, validateModel } = await import('../server/ai.js');
  assert.throws(() => validateApiKey('AIzaSyThisIsGeminiStyleKey123456', 'openai'), {code: 'VALIDATION'});
  assert.throws(() => validateModel('gpt-5.4-mini', 'anthropic'), {code: 'VALIDATION'});
  assert.equal(validateModel(undefined, 'anthropic'), 'claude-haiku-5-5');
  assert.throws(() => validateModel('x', 'unknown'), {code: 'VALIDATION'});
});

test('recommendations accept JSON wrapped in prose from providers without a JSON mode', () => {
  const units2 = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  const result = validateRecommendations('여기 있어요: {"recommendations":[{"id":"a","reason":"x"},{"id":"b","reason":"y"}]}', units2);
  assert.deepEqual(result.map(item => item.id), ['a', 'b']);
});

test('topic chat asks one step at a time and only summarises the theme from the third answer', () => {
  const early = promptFor('chat', { ...ready, chat: [] }, '친구 이야기를 하고 싶어요', units, { themeAfter: 3 });
  assert.equal(early.speed, 'fast'); assert.equal(early.json, true);
  assert.ok(early.prompt.includes('1번째 말') && early.prompt.includes('빈 문자열로 둔다'));
  const history = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }, { role: 'assistant', content: 'd' }];
  const third = promptFor('chat', { ...ready, chat: history }, '고마운 마음이요', units, { themeAfter: 3 });
  assert.ok(third.prompt.includes('3번째 말') && third.prompt.includes('누구에게 / 어떤 장면'));
  const parsed = validateChat('```json\n{"reply":"좋아요 **정말**","options":["하나","둘","셋","넷"],"theme":"우정 노래"}\n```');
  assert.deepEqual(parsed, { reply: '좋아요 정말', options: ['하나', '둘', '셋'], theme: '우정 노래' });
  assert.throws(() => validateChat('{"reply":""}'), error => error.code === 'AI_FORMAT');
});

test('line verdicts keep only the chosen grammar, default to lenient, and cap other remarks', () => {
  const text = JSON.stringify({ lines: [
    { i: 0, uses: [{ id: 'g1', ok: true, why: 'good' }, { id: 'zzz', ok: true }], others: ['a', 'b', 'c'], hint: 'ignored' },
    { i: 1, uses: [{ id: 'g2', ok: false, why: 'so that 뒤 동사' }, { id: 'g2', ok: true }], others: [], hint: 'level 2 hint' },
    { i: 2, uses: [{ id: 'g3' }], others: [], hint: '' },
    { i: 9, uses: [{ id: 'g1', ok: true }], others: [], hint: '' },
  ], unusedHints: [{ id: 'g3', hint: '1절의 ~' }, { id: 'nope', hint: 'x' }] });
  const result = validateLineCheck(text, ['g1', 'g2', 'g3'], 3);
  assert.deepEqual(result.lines.get(0).uses.map(u => u.id), ['g1']);
  assert.equal(result.lines.get(0).others.length, 2);
  assert.equal(result.lines.get(0).hint, '', 'a hint only comes with a wrong line');
  assert.deepEqual(result.lines.get(1).uses, [{ id: 'g2', ok: false, why: 'so that 뒤 동사' }]);
  assert.equal(result.lines.get(1).hint, 'level 2 hint');
  assert.equal(result.lines.get(2).uses[0].ok, true, 'missing ok counts as correct (lenient)');
  assert.equal(result.lines.has(9), false);
  assert.deepEqual(result.hints, { g3: '1절의 ~' });
});

test('polish keeps one card per direction, flags a rhyme card without rhymes and lost grammar', () => {
  const original = '[Verse 1]\n창밖엔 비가 와\n우산이 없어\n\n[Verse 2]\nI walk alone\nIf I were a bird I would fly';
  const rhyme = '[Verse 1]\n창밖엔 비가 내려\n우산 없이 걸어 내려\n너를 사랑해\n이제는 다 말해\n\n[Verse 2]\nI walk alone tonight\nUnder the city light\nIf I were a bird I would fly';
  const plain = '[Verse 1]\n창밖에 비\n우산 없음\n\n[Verse 2]\nI walk by myself\nI would fly';
  const grammar = [{ title: '가정법 과거', rule: /\bif\s+[a-z]+\s+(?:were)\b[\s\S]{0,80}?\bwould\b/i }];
  const good = validatePolish(JSON.stringify({ versions: [
    { type: 'rhyme', label: '', lyrics: rhyme, note: 'n', changes: [{ before: 'I walk alone', after: 'I walk alone tonight', why: 'light와 끝소리' }] },
    { type: 'rhythm', label: '운율', lyrics: plain, note: '', changes: [] },
    { type: 'words', label: '단어', lyrics: rhyme.replace('tonight', 'at night'), note: '', changes: [] },
  ] }), { original, grammar });
  assert.deepEqual(good.versions.map(v => v.type), ['rhyme', 'rhythm', 'words']);
  assert.equal(good.versions[0].label, '라임 살리기');
  assert.equal(good.versions[0].rhymeOk, true);
  assert.deepEqual(good.versions[1].lost, ['가정법 과거']);
  assert.ok(good.problems.some(p => p.includes('가정법 과거')));
  assert.ok(!good.problems.some(p => p.includes('rhyme 버전')));
  const bad = validatePolish(JSON.stringify({ versions: [{ type: 'rhyme', label: 'A', lyrics: plain, note: '', changes: [] }] }), { original, grammar });
  assert.equal(bad.versions[0].rhymeOk, false);
  assert.ok(bad.problems.some(p => p.includes('[Verse 1]')) && bad.problems.some(p => p.includes('[Verse 2]')));
  assert.throws(() => validatePolish('{"versions":[]}'), error => error.code === 'AI_FORMAT');
});

test('the eighth chat turn wraps up and asks whether to keep talking', () => {
  const history = Array.from({ length: 7 }, (_, i) => [{ role: 'user', content: `u${i}` }, { role: 'assistant', content: `a${i}` }]).flat();
  const last = promptFor('chat', { ...ready, chat: history, chatTurns: 7 }, '음', units, { themeAfter: 3, turnLimit: 8 });
  assert.match(last.prompt, /8번째 말/);
  assert.match(last.prompt, /더 이어갈지 여기서 마무리할지/);
  assert.match(last.prompt, /options: 빈 배열/);
  const mid = promptFor('chat', { ...ready, chat: history.slice(0, 4), chatTurns: 2 }, '음', units, { themeAfter: 3, turnLimit: 8 });
  assert.doesNotMatch(mid.prompt, /options: 빈 배열/);
});

test('fast Gemini calls use minimal thinking and fall back once when a model rejects the level', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body); bodies.push(body);
    if (bodies.length === 1) return { ok: false, status: 400, json: async () => ({ error: { message: 'thinking level not supported' } }) };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] }) };
  };
  try {
    const result = await generate({ provider: 'gemini', apiKey: 'AIza_test_key_abcdefghijklmnop', model: 'gemini-3.5-flash-lite', prompt: 'hi', speed: 'fast' });
    assert.equal(result.text, 'OK');
    assert.equal(bodies[0].generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.equal(bodies[1].generationConfig.thinkingConfig, undefined);
  } finally { globalThis.fetch = originalFetch; }
});

test('chat mode changes the voice, and the coach treats Korean names as nouns', () => {
  const friend = promptFor('chat', { ...ready, chat: [], chatMode: 'friend' }, '친구', units).prompt;
  const producer = promptFor('chat', { ...ready, chat: [], chatMode: 'producer' }, '친구', units).prompt;
  assert.match(friend, /반말/); assert.match(producer, /프로듀서/);
  assert.match(friend, /뻔한 칭찬으로 시작하지 않는다/);
  assert.match(promptFor('coach', ready, '', units).prompt, /한글 단어 규칙/);
});

test('scaffold drafts reject blanks without exactly one right option and report grammar left out', async () => {
  const { validateScaffold } = await import('../server/ai.js');
  const result = validateScaffold(JSON.stringify({ lines: [
    { ko: '가', en: 'I sing ___ you smile', blanks: [{ id: 'g1', options: [{ text: 'so that', correct: true, why: '' }, { text: 'because', correct: true, why: '' }] }] },
    { ko: '나', en: 'If I ____ a bird', blanks: [{ id: 'g2', options: [{ text: 'were', correct: true, why: 'w' }, { text: 'am', correct: false, why: 'x' }] }] },
  ] }), ['g1', 'g2', 'g3']);
  assert.equal(result.lines[0].blanks.length, 0, 'a broken blank becomes plain text');
  assert.equal(result.lines[0].en, 'I sing so that you smile');
  assert.equal(result.lines[1].en, 'If I ___ a bird', 'long underscores become one blank');
  assert.ok(result.problems.some(p => p.includes('g1') && p.includes('g3')));
  assert.throws(() => validateScaffold('{"lines":[]}', ['g1']), { code: 'AI_FORMAT' });
});
