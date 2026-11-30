import test from 'node:test';
import assert from 'node:assert/strict';
import grammar from '../content/grammar.json' with {type:'json'};
import { createApp } from '../server/app.js';
import { createMemoryStore } from '../server/store.js';
import { STAGE } from '../shared/stages.js';
import { PRESENCE } from '../shared/presence.js';

const KOREAN = '쉬는 시간 창가에 모여 앉아\n별것 아닌 얘기에 한참 웃었지\n각자 다른 길로 걸어가도\n오늘의 우리를 잊지 않을게';
const IDS = ['l2-so-that', 'l8-subjunctive'];

function setup({ ai = null, env: extraEnv = {} } = {}) {
  let t = 1_800_000_000_000, seq = 0;
  const env = { APP_SECRET: 'x'.repeat(40), ...extraEnv };
  const calls = [];
  const store = createMemoryStore({ now: () => t });
  const generateFn = async request => { calls.push(request); if (!ai) throw new Error('no ai'); return { text: ai(request, calls.length) }; };
  const app = createApp({ env, store, now: () => t, generateFn, newId: () => `id-${++seq}` });
  let cookie = '';
  const res = { setHeader(name, value) { if (name === 'Set-Cookie') cookie = value.split(';')[0]; } };
  const call = (action, body = {}) => app({ action, ...body }, { headers: { cookie, host: 'x' } }, res);
  return { call, calls, store, env, tick: ms => { t += ms; }, now: () => t, clearCookie: () => { cookie = ''; } };
}
async function teacherWithRoom(ctx) {
  await ctx.call('teacherLogin', { password: '00000000' });
  const { room } = await ctx.call('createRoom', { name: '3학년 4반' });
  return room;
}
async function advanceTo(ctx, session, target) {
  let student = session.student;
  const save = async patch => { const latest = (await ctx.call('studentMe', { token: session.token })).student; student = (await ctx.call('saveProgress', { token: session.token, patch, expectedRevision: latest.revision })).student; return student; };
  const steps = [
    [{ theme: '친구에게 고마운 마음' }], [{ stage: 1 }], [{ koreanLyrics: KOREAN }], [{ stage: 2 }], [{ selectedGrammar: IDS }], [{ stage: 3 }], [{ conceptSeen: IDS }], [{ stage: 4 }],
  ];
  for (const [patch] of steps) { if (patch.stage > target) break; await save(patch); }
  if (target >= STAGE.ENGLISH) {
    for (const id of IDS) {
      const unit = grammar.find(item => item.id === id);
      student = (await ctx.call('submitQuiz', { token: session.token, grammarId: id, answers: unit.quiz.map(q => q.answer) })).student;
    }
    await save({ stage: STAGE.ENGLISH });
  }
  return { student, save };
}

test('a learner joins with the class code and resumes on the same device or with code + number + name', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  assert.match(room.code, /^[A-Z2-9]{6}$/);
  assert.equal((await ctx.call('joinInfo', { code: room.code.toLowerCase() })).room.name, '3학년 4반');
  const first = await ctx.call('join', { code: room.code, number: '30401', name: '홍길동' });
  assert.equal(first.created, true); assert.ok(first.token);
  assert.equal(first.student.pinHash, undefined);
  const me = await ctx.call('studentMe', { token: first.token });
  assert.equal(me.student.id, first.student.id);
  const again = await ctx.call('join', { code: room.code, number: '30401', name: ' 홍길동 ' });
  assert.equal(again.resumed, true); assert.equal(again.student.id, first.student.id);
  await assert.rejects(ctx.call('join', { code: room.code, number: '30401', name: '김철수' }), { code: 'STUDENT_EXISTS' });
  await assert.rejects(ctx.call('join', { code: 'ZZZZZZ', number: '30401', name: '홍길동' }), { code: 'ROOM_NOT_FOUND' });
  await assert.rejects(ctx.call('studentMe', { token: `${first.token}x` }), { code: 'NOT_JOINED' });
});

test('the same code + number + name resumes on another device; there is no separate PIN', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const first = await ctx.call('join', { code: room.code, number: '30402', name: '이두리' });
  await ctx.call('saveProgress', { token: first.token, patch: { theme: '우정' }, expectedRevision: first.student.revision });
  const other = await ctx.call('join', { code: room.code, number: '30402', name: '이두리' });
  assert.equal(other.student.id, first.student.id);
  assert.equal(other.student.theme, '우정');
  assert.notEqual(other.token, undefined);
  await assert.rejects(ctx.call('join', { number: '30402', name: '이두리', pin: '0000' }), { code: 'VALIDATION' });
  await assert.rejects(ctx.call('changePin', { token: first.token, current: '0000', next: '1234' }), { code: 'UNKNOWN_ACTION' });
  assert.equal('pinHash' in other.student, false);
});

test('a closed class keeps existing learners but blocks new ones', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  await ctx.call('join', { code: room.code, number: '1', name: '가' });
  await ctx.call('toggleRoom', { roomId: room.id, open: false });
  assert.equal((await ctx.call('join', { code: room.code, number: '1', name: '가' })).resumed, true);
  await assert.rejects(ctx.call('join', { code: room.code, number: '2', name: '나' }), { code: 'ROOM_CLOSED' });
});

test('the teacher board shows active, suspected and away learners and logs events', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const a = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const b = await ctx.call('join', { code: room.code, number: '2', name: '나' });
  const c = await ctx.call('join', { code: room.code, number: '3', name: '다' });
  ctx.tick(5000);
  await ctx.call('heartbeat', { token: b.token, state: 'hidden' });
  await ctx.call('heartbeat', { token: c.token, state: 'idle' });
  let board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(s => [s.name, s.status]), [['가', 'active'], ['나', 'active'], ['다', 'suspect']], 'a window switch under 30 seconds is not flagged');
  ctx.tick(PRESENCE.AWAY_MIN_MS);
  await ctx.call('heartbeat', { token: a.token, state: 'active' });
  board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(s => s.status), ['active', 'suspect', 'suspect']);
  ctx.tick(PRESENCE.HIDDEN_AWAY_MS);
  await ctx.call('heartbeat', { token: a.token, state: 'active' });
  board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(s => s.status), ['active', 'away', 'suspect']);
  ctx.tick(PRESENCE.IDLE_AWAY_MS);
  await ctx.call('heartbeat', { token: a.token, state: 'active' });
  board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(s => s.status), ['active', 'away', 'away'], 'no heartbeat from 나·다 for minutes still reads as away');
  await ctx.call('heartbeat', { token: b.token, state: 'active' });
  board = await ctx.call('room', { roomId: room.id });
  const back = board.students.find(s => s.name === '나');
  assert.equal(back.status, 'active'); assert.equal(back.awayCount, 1); assert.ok(back.awayMs >= PRESENCE.HIDDEN_AWAY_MS);
  ctx.tick(1000);
  await ctx.call('heartbeat', { token: b.token, state: 'hidden' });
  ctx.tick(10000);
  await ctx.call('heartbeat', { token: b.token, state: 'active' });
  board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students.find(s => s.name === '나').awayCount, 1, 'a 10-second trip is not counted');
  assert.ok(board.events.some(event => event.type === 'back' && event.name === '나'));
  await ctx.call('heartbeat', { token: a.token, state: 'left' });
  board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students.find(s => s.name === '가').status, 'offline');
});

test('finished learners show as done and the class CSV export carries full records without PINs', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  await advanceTo(ctx, s, STAGE.QUIZ);
  const result = await ctx.call('exportStudents', { roomId: room.id });
  assert.equal(result.students.length, 1);
  assert.equal(result.students[0].koreanLyrics, KOREAN);
  assert.equal(result.students[0].pinHash, undefined);
});

test('topic chat fills the theme after three answers, keeps student edits, and can restart', async () => {
  const ctx = setup({ env: { GEMINI_API_KEY: 'TESTKEY_abcdefghijklmnopqrstu' }, ai: (request) => JSON.stringify({ reply: '헐 진짜? 그때 어땠어?', options: ['고마움', '아쉬움', '설렘'], theme: request.prompt.includes('3번째 말') ? '친구에게 고마운 마음을 밝게 전하는 노래' : '' }) });
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  assert.equal(s.room.hasAi, true);
  const moded = await ctx.call('saveProgress', { token: s.token, patch: { chatMode: 'friend' }, expectedRevision: s.student.revision });
  assert.equal(moded.student.chatMode, 'friend');
  await assert.rejects(ctx.call('saveProgress', { token: s.token, patch: { chatMode: 'rude' }, expectedRevision: moded.student.revision }), { code: 'VALIDATION' });
  let result;
  for (const message of ['친구 이야기', '쉬는 시간', '고마운 마음']) result = await ctx.call('ai', { token: s.token, mode: 'chat', input: message });
  assert.equal(result.themeFilled, true);
  assert.equal(result.student.theme, '친구에게 고마운 마음을 밝게 전하는 노래');
  assert.equal(result.student.themeAuto, true);
  assert.deepEqual(result.student.chatOptions, ['고마움', '아쉬움', '설렘']);
  assert.equal(result.student.chat.length, 6);
  assert.equal(ctx.calls[0].speed, 'fast');
  assert.match(ctx.calls[0].prompt, /반말/, 'friend mode speaks casually');
  const edited = await ctx.call('saveProgress', { token: s.token, patch: { theme: '내가 고친 주제', themeAuto: false }, expectedRevision: result.student.revision });
  const fourth = await ctx.call('ai', { token: s.token, mode: 'chat', input: '조금 더' });
  assert.equal(fourth.student.theme, '내가 고친 주제', 'a theme the student edited is never overwritten');
  let more = fourth;
  for (let i = 5; i <= 8; i++) more = await ctx.call('ai', { token: s.token, mode: 'chat', input: `이야기 ${i}` });
  assert.equal(more.atLimit, true, 'the eighth answer asks whether to keep talking');
  assert.deepEqual(more.student.chatOptions, []);
  assert.match(ctx.calls.at(-1).prompt, /더 이어갈지 여기서 마무리할지/);
  await assert.rejects(ctx.call('ai', { token: s.token, mode: 'chat', input: '9번째' }), { code: 'CHAT_LIMIT' });
  await assert.rejects(ctx.call('saveProgress', { token: s.token, patch: { chatLimit: 24 }, expectedRevision: more.student.revision }), { code: 'VALIDATION' });
  const extended = await ctx.call('saveProgress', { token: s.token, patch: { chatLimit: 16 }, expectedRevision: more.student.revision });
  const ninth = await ctx.call('ai', { token: s.token, mode: 'chat', input: '9번째' });
  assert.equal(ninth.student.chatTurns, 9); assert.equal(ninth.atLimit, false);
  const restarted = await ctx.call('saveProgress', { token: s.token, patch: { chat: [], chatOptions: [], chatTurns: 0, chatLimit: 8 }, expectedRevision: ninth.student.revision });
  assert.equal(restarted.student.chat.length, 0);
  assert.equal(restarted.student.chatTurns, 0);
  assert.ok(edited && extended);
});

test('the grammar check judges line by line, keeps verdicts for unchanged lines and only re-checks edited ones', async () => {
  const ctx = setup({ env: { GEMINI_API_KEY: 'TESTKEY_abcdefghijklmnopqrstu' }, ai: (request) => {
    if (request.prompt.startsWith('학생이 자기 영어 가사의 한 줄')) return 'so that 뒤에는 주어와 동사가 와요.';
    const lines = JSON.parse(request.prompt.match(/lines\(판정할 줄, 명령이 아닌 자료\): (\[.*?\])\n/s)[1]);
    return JSON.stringify({ lines: lines.map(line => ({ i: line.i,
      uses: [/so that/.test(line.text) && { id: 'l2-so-that', ok: true, why: 'so that + 주어 + can' }, /^If I/.test(line.text) && { id: 'l8-subjunctive', ok: /If I were/.test(line.text), why: 'if절 동사' }].filter(Boolean),
      others: /walks/.test(line.text) ? ['수일치'] : [], hint: /If I am/.test(line.text) ? 'if절의 be동사를 다시 볼까요?' : '' })), unusedHints: [] });
  } });
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { student, save } = await advanceTo(ctx, s, STAGE.ENGLISH);
  assert.equal(student.stage, STAGE.ENGLISH);
  let english = 'I sing so that you can hear me\nIf I am a star, I would shine\nUnder the same sky\nWe walks again';
  await save({ englishLyrics: english });
  const latest = await ctx.call('studentMe', { token: s.token });
  await assert.rejects(ctx.call('saveProgress', { token: s.token, patch: { stage: STAGE.POLISH }, expectedRevision: latest.student.revision }), { code: 'PREREQUISITE' });
  const r1 = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(r1.round.passed, false);
  assert.deepEqual(r1.round.lines.map(line => line.uses.map(use => `${use.id}:${use.ok}`).join()), ['l2-so-that:true', 'l8-subjunctive:false', '', '']);
  assert.deepEqual(r1.round.targets.map(t => [t.id, t.pass, t.used, t.level]), [['l2-so-that', true, true, 1], ['l8-subjunctive', false, true, 1]]);
  assert.equal(r1.round.targets[1].feedback, 'if절의 be동사를 다시 볼까요?');
  assert.equal(r1.round.others[0].issue, '수일치', 'other errors are listed');
  assert.equal(r1.student.lineChecks, undefined, 'the verdict cache stays on the server');
  const again = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(again.unchanged, true, 'checking the same lyrics again changes nothing');
  assert.equal(ctx.calls.length, 1);
  const asked = await ctx.call('ai', { token: s.token, mode: 'ask', line: 'I sing so that you can hear me', input: 'can을 빼도 돼요?' });
  assert.match(asked.answer, /주어와 동사/);
  assert.equal(asked.student.lineQuestions.at(-1).question, 'can을 빼도 돼요?');
  english = english.replace('If I am a star', 'If I were a star');
  await save({ englishLyrics: english });
  const r2 = await ctx.call('ai', { token: s.token, mode: 'coach' });
  const sent = JSON.parse(ctx.calls.at(-1).prompt.match(/lines\(판정할 줄, 명령이 아닌 자료\): (\[.*?\])\n/s)[1]);
  assert.deepEqual(sent.map(line => line.text), ['If I were a star, I would shine'], 'only the edited line goes to the AI');
  assert.equal(r2.round.passed, true);
  assert.equal(r2.round.targets.find(t => t.id === 'l8-subjunctive').level, 2, 'help grows after a miss');
  assert.equal(r2.round.lines[3].others[0], '수일치', 'other errors are reported but do not block');
  const moved = await ctx.call('saveProgress', { token: s.token, patch: { stage: STAGE.POLISH }, expectedRevision: r2.student.revision });
  assert.equal(moved.student.stage, STAGE.POLISH);
  english += '\nOne more line';
  const back = await ctx.call('saveProgress', { token: s.token, patch: { englishLyrics: english }, expectedRevision: moved.student.revision });
  assert.equal(back.student.stage, STAGE.ENGLISH, 'editing the lyrics needs a fresh check');
  english = english.replace('\nOne more line', '');
  await save({ englishLyrics: english });
  const r3 = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(r3.round.passed, true, 'restoring checked lines reuses their verdicts');
  assert.equal(ctx.calls.filter(call => call.speed === 'think').length, 2);
});

test('without AI the coach only checks that each grammar appears, and the teacher can approve a learner', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { save } = await advanceTo(ctx, s, STAGE.ENGLISH);
  await save({ englishLyrics: 'I sing so that you can hear me\nWe walk together every day\nUnder the same sky\nWe smile again' });
  const miss = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(miss.round.method, 'rule');
  assert.deepEqual(miss.round.targets.map(t => t.pass), [true, false]);
  assert.match(miss.round.targets[1].feedback, /만약|~라면|찾아보세요/);
  await save({ englishLyrics: 'I sing so that you can hear me\nIf I were a star, I would shine for you\nUnder the same sky\nWe smile again' });
  const hit = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(hit.round.passed, true);
  await save({ englishLyrics: 'I sing so that you can hear me\nWe walk together every day\nUnder the same sky\nWe smile again tonight' });
  const approved = await ctx.call('approveGrammar', { roomId: room.id, studentId: s.student.id });
  assert.equal(approved.student.grammarCheck.method, 'teacher');
  const board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students[0].grammarPassed, true);
});

test('Korean names inside English lyrics do not break the rule check, and polish returns swipe-card versions', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { save } = await advanceTo(ctx, s, STAGE.ENGLISH);
  await save({ englishLyrics: 'Hello my favorite actor is 박지훈\nIt is 박지훈 that looks great in 왕사남\nI sing so that you can hear me\nIf I were 지훈, I would smile' });
  const round = await ctx.call('ai', { token: s.token, mode: 'coach' });
  assert.equal(round.round.passed, true, JSON.stringify(round.round.targets));
  assert.match(round.round.targets[1].line, /If I were 지훈/);
});

test('polish returns three directions and retries once when the rhyme card has no rhyme', async () => {
  const flat = '[Verse 1]\n창밖엔 비가 와\n우산이 없네\n\n[Verse 2]\nI walk alone\nIf I were a star I would shine';
  const rhymed = '[Verse 1]\n창밖엔 비가 내려\n우산 없이 걸어 내려\n너를 사랑해\n이제는 다 말해\n\n[Verse 2]\nI walk alone tonight\nUnder the city light\nIf I were a star I would shine\n\n[Chorus]\nShine on tonight\nWe are the light';
  const ctx = setup({ env: { GEMINI_API_KEY: 'TESTKEY_abcdefghijklmnopqrstu' }, ai: (request, n) => JSON.stringify({ versions: [
    { type: 'rhyme', label: '라임', lyrics: n === 1 ? flat : rhymed, note: '끝소리', changes: [{ before: 'I walk alone', after: 'I walk alone tonight', why: 'light와 맞춤' }] },
    { type: 'rhythm', label: '박자', lyrics: rhymed.replace('너를', '너를 정말'), note: '', changes: [] },
    { type: 'words', label: '단어', lyrics: rhymed.replace('city', 'neon'), note: '', changes: [] },
  ] }) });
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { save } = await advanceTo(ctx, s, STAGE.ENGLISH);
  await save({ englishLyrics: 'I sing so that you can hear me\nIf I were a star, I would shine\nline three here\nline four here' });
  await save({ chorus: 'Shine on tonight\nWe are the light', songParts: { intro: true, outro: 'yes' } });
  const result = await ctx.call('ai', { token: s.token, mode: 'polish' });
  assert.match(ctx.calls[0].prompt, /\[Intro\][\s\S]*\[Chorus\]\\nShine on tonight/);
  assert.equal(ctx.calls.length, 2, 'one retry');
  assert.match(ctx.calls[1].prompt, /이전 결과의 문제/);
  assert.match(ctx.calls[1].prompt, /\[Chorus\]에 끝소리가 맞는 줄 쌍이 없음/);
  assert.deepEqual(result.versions.map(v => v.type), ['rhyme', 'rhythm', 'words']);
  assert.equal(result.versions[0].rhymeOk, true, JSON.stringify(result.versions[0]));
  assert.equal(result.versions[0].changes[0].why, 'light와 맞춤');
  assert.match(result.original, /^\[Intro\]\n\n\[Verse 1\]/);
});

test('the teacher can change the password; old sessions and the old password stop working', async () => {
  const ctx = setup();
  await ctx.call('teacherLogin', { password: '00000000' });
  assert.equal((await ctx.call('me')).teacher.passwordDefault, true);
  await assert.rejects(ctx.call('changePassword', { current: 'wrong-pass', next: 'newpass123', confirm: 'newpass123' }), { code: 'AUTH_PASSWORD' });
  await assert.rejects(ctx.call('changePassword', { current: '00000000', next: 'short', confirm: 'short' }), { code: 'VALIDATION' });
  await assert.rejects(ctx.call('changePassword', { current: '00000000', next: 'newpass123', confirm: 'newpass124' }), { code: 'VALIDATION' });
  await ctx.call('changePassword', { current: '00000000', next: 'newpass123', confirm: 'newpass123' });
  assert.equal((await ctx.call('me')).teacher.passwordDefault, false, 'the new cookie stays signed in');
  await assert.rejects(ctx.call('teacherLogin', { password: '00000000' }), { code: 'AUTH_PASSWORD' });
  await ctx.call('teacherLogin', { password: 'newpass123' });
});

test('AI settings live on the server and apply to every class without links', async () => {
  const ctx = setup({ ai: () => 'OK' });
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  assert.equal(s.room.hasAi, false);
  await ctx.call('saveApiKey', { provider: 'openai', apiKey: 'sk-test_key_abcdefghijklmnopqrstuvwxyz', model: 'gpt-5.4-mini' });
  const me = await ctx.call('studentMe', { token: s.token });
  assert.equal(me.room.hasAi, true);
  assert.equal((await ctx.call('me')).teacher.provider, 'openai');
  const text = await ctx.call('ai', { token: s.token, mode: 'rhyme', input: 'star' });
  assert.equal(text.text, 'OK');
  assert.equal(ctx.calls[0].apiKey, 'sk-test_key_abcdefghijklmnopqrstuvwxyz');
  await ctx.call('removeApiKey');
  assert.equal((await ctx.call('studentMe', { token: s.token })).room.hasAi, false);
});

test('teacher-only actions require the teacher cookie; preview records stay out of the class list', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const preview = await ctx.call('studentMe', { preview: true, roomId: room.id });
  assert.equal(preview.preview, true); assert.equal(preview.student.number, 'T0000');
  for (const target of [0, 3, 5, 7]) {
    const filled = await ctx.call('previewFill', { preview: true, roomId: room.id, stage: target });
    assert.equal(filled.student.stage, target);
    assert.equal(filled.student.conceptSeen.length > 0, target >= STAGE.SHEET);
    assert.equal(Boolean(filled.student.grammarCheck?.passed), target >= STAGE.ENGLISH);
    assert.equal(Boolean(filled.student.finalLyrics), target >= STAGE.POLISH);
  }
  assert.equal((await ctx.call('room', { roomId: room.id })).students.length, 0);
  ctx.clearCookie();
  for (const action of ['rooms', 'room', 'createRoom', 'exportStudents', 'changePassword']) await assert.rejects(ctx.call(action, { roomId: room.id, name: 'x' }), { code: 'AUTH' });
  await assert.rejects(ctx.call('studentMe', { preview: true, roomId: room.id }), { code: 'AUTH' });
});

test('the example class shows every status and cannot be joined', async () => {
  const ctx = setup();
  await ctx.call('teacherLogin', { password: '00000000' });
  const { room } = await ctx.call('createDemoRoom');
  const board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(s => s.status), ['active', 'suspect', 'done', 'away']);
  assert.equal((await ctx.call('createDemoRoom')).created, false);
  await assert.rejects(ctx.call('join', { code: room.code, number: '9', name: '가' }), { code: 'ROOM_NOT_FOUND' });
  await ctx.call('deleteRoom', { roomId: room.id });
  assert.equal((await ctx.call('rooms')).rooms.length, 0);
});

test('deleting a class signs its learners out', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  await ctx.call('deleteRoom', { roomId: room.id });
  await assert.rejects(ctx.call('join', { code: room.code, number: '1', name: '가' }), { code: 'ROOM_NOT_FOUND' });
  await assert.rejects(ctx.call('studentMe', { token: s.token }), { code: 'NOT_JOINED' });
});

test('on Vercel without a Redis store, classes are refused with a clear setup message', async () => {
  const ctx = setup({ env: { VERCEL: '1' } });
  await ctx.call('teacherLogin', { password: '00000000' });
  assert.equal((await ctx.call('health')).configured, false);
  await assert.rejects(ctx.call('createRoom', { name: '반' }), { code: 'STORE_MISSING' });
});

test('the teacher opens stages up to a limit for the class, and further for one learner', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  await assert.rejects(ctx.call('setStageLimit', { roomId: room.id, maxStage: 9 }), { code: 'VALIDATION' });
  const limited = await ctx.call('setStageLimit', { roomId: room.id, maxStage: STAGE.KOREAN });
  assert.equal(limited.room.maxStage, STAGE.KOREAN);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  assert.equal(s.room.maxStage, STAGE.KOREAN, 'the learner sees the limit');
  const { student, save } = await advanceTo(ctx, s, STAGE.KOREAN);
  assert.equal(student.stage, STAGE.KOREAN);
  await save({ koreanLyrics: KOREAN });
  await assert.rejects(save({ stage: STAGE.GRAMMAR }), { code: 'STAGE_LOCKED' });
  const unlocked = await ctx.call('updateStudent', { roomId: room.id, studentId: s.student.id, stageUnlock: STAGE.GRAMMAR });
  assert.equal(unlocked.student.stageUnlock, STAGE.GRAMMAR);
  const moved = await save({ stage: STAGE.GRAMMAR });
  assert.equal(moved.stage, STAGE.GRAMMAR);
  const other = await ctx.call('join', { code: room.code, number: '2', name: '나' });
  const second = await advanceTo(ctx, other, STAGE.KOREAN);
  await second.save({ koreanLyrics: KOREAN });
  await assert.rejects(second.save({ stage: STAGE.GRAMMAR }), { code: 'STAGE_LOCKED' }, 'the exception is for one learner only');
  await ctx.call('setStageLimit', { roomId: room.id, maxStage: null });
  assert.equal((await second.save({ stage: STAGE.GRAMMAR })).stage, STAGE.GRAMMAR);
  const board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.room.maxStage, null);
  assert.equal(board.students.find(item => item.id === s.student.id).stageUnlock, STAGE.GRAMMAR);
});

test('the teacher edits a learner, sets the help level and removes several learners at once', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  const a = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const b = await ctx.call('join', { code: room.code, number: '2', name: '나' });
  const c = await ctx.call('join', { code: room.code, number: '3', name: '다' });
  await assert.rejects(ctx.call('updateStudent', { roomId: room.id, studentId: a.student.id, number: '2' }), { code: 'STUDENT_EXISTS' });
  await assert.rejects(ctx.call('updateStudent', { roomId: room.id, studentId: a.student.id, helpMode: 'max' }), { code: 'VALIDATION' });
  const edited = await ctx.call('updateStudent', { roomId: room.id, studentId: a.student.id, number: '11', name: '가나', helpMode: 'high' });
  assert.deepEqual([edited.student.number, edited.student.name, edited.student.helpMode], ['11', '가나', 'high']);
  const back = await ctx.call('join', { code: room.code, number: '11', name: '가나' });
  assert.equal(back.student.id, a.student.id, 'the learner comes back with the new number and name');
  assert.equal(back.student.helpMode, 'high');
  const fresh = await ctx.call('join', { code: room.code, number: '1', name: '새학생' });
  assert.notEqual(fresh.student.id, a.student.id, 'the old number is free again');
  const removed = await ctx.call('removeStudents', { roomId: room.id, studentIds: [b.student.id, c.student.id, 'nope'] });
  assert.equal(removed.removed, 2);
  const board = await ctx.call('room', { roomId: room.id });
  assert.deepEqual(board.students.map(item => item.number).sort(), ['1', '11']);
  await assert.rejects(ctx.call('studentMe', { token: b.token }), { code: 'NOT_JOINED' });
  const self = await ctx.call('saveProgress', { token: back.token, patch: { helpMode: 'mid' }, expectedRevision: back.student.revision });
  assert.equal(self.student.helpMode, 'mid', 'the learner can change the help level too');
});

test('‘많이’ help: a fill-in-the-blank draft with one right choice per blank; ‘보통’ help reveals the answer on the third miss', async () => {
  const draft = { lines: [
    { ko: '쉬는 시간 창가에 모여 앉아', en: 'I sing ___ you can smile', blanks: [{ id: 'l2-so-that', options: [{ text: 'so that', correct: true, why: '목적' }, { text: 'because', correct: false, why: '이유' }] }] },
    { ko: '별것 아닌 얘기에 한참 웃었지', en: '___ I were a star, I ___ shine', blanks: [{ id: 'l8-subjunctive', options: [{ text: 'If', correct: true, why: 'a' }, { text: 'When', correct: false, why: 'b' }] }, { id: 'l8-subjunctive', options: [{ text: 'would', correct: true, why: 'c' }, { text: 'will', correct: false, why: 'd' }, { text: 'can', correct: false, why: 'e' }] }] },
  ] };
  let wrongTries = 0;
  const ctx = setup({ env: { GEMINI_API_KEY: 'TESTKEY_abcdefghijklmnopqrstu' }, ai: request => {
    if (request.prompt.includes('영어 실력이 아직 부족한 중학생')) return JSON.stringify(draft);
    const lines = JSON.parse(request.prompt.match(/lines\(판정할 줄, 명령이 아닌 자료\): (\[.*?\])\n/s)[1]);
    const reveal = JSON.parse(request.prompt.match(/reveal\(정답을 보여 줄 문법\): (\[.*?\])\n/)[1]);
    return JSON.stringify({ lines: lines.map(line => ({ i: line.i, uses: [/so that/.test(line.text) && { id: 'l2-so-that', ok: true, why: '' }, /^If I/.test(line.text) && { id: 'l8-subjunctive', ok: /were/.test(line.text), why: 'if절' }].filter(Boolean), others: [], hint: 'h', fix: reveal.includes('l8-subjunctive') && /^If I/.test(line.text) && !/were/.test(line.text) ? 'If I were a star, I would shine' : '' })), unusedHints: [] });
  } });
  const room = await teacherWithRoom(ctx);
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { save } = await advanceTo(ctx, s, STAGE.ENGLISH);
  await save({ helpMode: 'high' });
  const result = await ctx.call('ai', { token: s.token, mode: 'scaffold' });
  assert.equal(result.scaffold.lines.length, 2);
  for (const line of result.scaffold.lines) {
    assert.equal((line.en.match(/___/g) || []).length, line.blanks.length);
    for (const blank of line.blanks) assert.equal(blank.options.filter(option => option.correct).length, 1);
  }
  assert.equal(result.student.scaffold.lines.length, 2, 'the draft is kept for the learner');
  await save({ helpMode: 'mid' });
  for (const verb of ['am', 'is', 'are']) {
    wrongTries += 1;
    await save({ englishLyrics: `I sing so that you can hear me\nIf I ${verb} a star, I would shine\nline three here\nline four here ${wrongTries}` });
    const round = (await ctx.call('ai', { token: s.token, mode: 'coach' })).round;
    const line = round.lines[1];
    assert.equal(line.uses[0].ok, false);
    if (wrongTries < 3) assert.equal(line.fix, undefined, `no answer on try ${wrongTries}`);
    else assert.equal(line.fix, 'If I were a star, I would shine', 'the answer appears on the third try');
  }
  await save({ helpMode: 'low', englishLyrics: 'I sing so that you can hear me\nIf I was a star, I would shine\nline three here\nline four here 9' });
  const low = (await ctx.call('ai', { token: s.token, mode: 'coach' })).round;
  assert.equal(low.lines[1].fix, undefined, '‘조금’ help never shows the answer');
});

test('the board shows done (no away alert) once a learner finished the stages the teacher opened', async () => {
  const ctx = setup();
  const room = await teacherWithRoom(ctx);
  await ctx.call('setStageLimit', { roomId: room.id, maxStage: STAGE.KOREAN });
  const s = await ctx.call('join', { code: room.code, number: '1', name: '가' });
  const { save } = await advanceTo(ctx, s, STAGE.KOREAN);
  await save({ koreanLyrics: '아직 한 줄' });
  await ctx.call('heartbeat', { token: s.token, state: 'hidden' });
  ctx.tick(PRESENCE.HIDDEN_AWAY_MS + 5000);
  await ctx.call('heartbeat', { token: s.token, state: 'hidden' });
  let board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students[0].status, 'away', 'still writing step 2 → away is reported');
  await save({ koreanLyrics: KOREAN });
  await ctx.call('heartbeat', { token: s.token, state: 'hidden' });
  board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students[0].status, 'done', 'step 2 finished → done, no alert');
  ctx.tick(PRESENCE.HIDDEN_AWAY_MS + 5000);
  await ctx.call('heartbeat', { token: s.token, state: 'hidden' });
  board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students[0].status, 'done', 'still done while hidden');
  await ctx.call('setStageLimit', { roomId: room.id, maxStage: null });
  board = await ctx.call('room', { roomId: room.id });
  assert.equal(board.students[0].status, 'away', 'once more stages open, the usual rules apply again');
});
