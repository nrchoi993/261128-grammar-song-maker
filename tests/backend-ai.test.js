import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, validateRecommendations, promptFor } from '../server/ai.js';
const units = ['g1','g2','g3','g4','g5','g6'].map(id=>({id,title:id,form:'form'}));
const ready = {theme:'친구와 꿈',koreanLyrics:'함께 걸어가요',englishLyrics:'If I were a star\nI would shine for you',selectedGrammar:['g1','g2','g3']};


test('malformed recommendation objects produce AI_FORMAT, not a database error', () => {
  for (const text of ['null', '{"recommendations":[null,null,null]}', '{"recommendations":[]}', '{"recommendations":[{"id":"unknown","reason":"x"}]}']) {
    assert.throws(() => validateRecommendations(text, units), error => error.code === 'AI_FORMAT');
  }
});

test('AI prompts omit stored student identity and preserve student authorship', () => {
  const student = { ...ready, name: 'PRIVATE_STUDENT_NAME', number: 'PRIVATE_STUDENT_NUMBER' };
  const feedback = promptFor('feedback', student, '', units).prompt;
  assert.ok(!feedback.includes(student.name));
  assert.ok(!feedback.includes(student.number));
  assert.ok(feedback.includes(JSON.stringify(student.englishLyrics)));
  assert.ok(feedback.includes('정답 문장'));
  assert.throws(() => promptFor('feedback', { ...student, englishLyrics: '' }, '', units));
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
    assert.equal(seen[0].body.reasoning_effort, 'low');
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
