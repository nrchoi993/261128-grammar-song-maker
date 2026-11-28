import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, validateRecommendations, promptFor } from '../server/gemini.js';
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
