// All server actions behind POST /api.
// Classes and learner records live in the shared class store (Upstash Redis on Vercel),
// so a learner can come back on any device and the teacher sees live participation.
import { randomUUID, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AppError, textField, sanitizeCurriculum, sanitizeProgress, progressRevision, studentSummary, publicStudent, lyricReady, permittedStage } from './core.js';
import { PROVIDERS, generate, promptFor, validateRecommendations, validateProvider, defaultModelFor, validateChat, validateLineCheck, validatePolish, validateChorus, validateScaffold } from './ai.js';
import { appSecret, passwordMatches, hashPassword, createTeacherSession, requireTeacher, teacherCookie, assertSameOrigin, createMemoryLimiter, createStudentToken, readStudentToken } from './password-auth.js';
import { createAiTicket, readAiTicket, aiCredential } from './ai-ticket.js';
import { storeFromEnv, db as makeDb } from './store.js';
import { buildDemoClass, demoPresence } from './demo-data.js';
import { checkQuiz, worksheetPracticeItems, findSelectedUnit, quizAnswerKey } from '../shared/learning.js';
import { STAGE, LAST_STAGE, MIN_GRAMMAR, THEME_AFTER_TURNS, chatLimitOf, chatTurnsOf, stageLimitOf, HELP_MODES } from '../shared/stages.js';
import { buildSong } from '../shared/song.js';
import { presenceStatus, nextPresence } from '../shared/presence.js';
import { lyricsHash, helpLevel, MAX_COACH_ROUNDS, RULES, maskHangul, normalizeLyrics } from '../shared/grammar-check.js';
import { previewSample } from '../shared/sample.js';

const K = {
  auth: 'gsm4:auth', settings: 'gsm4:settings', rooms: 'gsm4:rooms', demo: 'gsm4:demo-room',
  code: code => `gsm4:code:${code}`,
  sum: rid => `gsm4:r:${rid}:sum`, pre: rid => `gsm4:r:${rid}:pre`, ids: rid => `gsm4:r:${rid}:ids`, ev: rid => `gsm4:r:${rid}:ev`,
  stu: sid => `gsm4:s:${sid}`, pv: rid => `gsm4:pv:${rid}`,
};
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const NUMBER = /^[0-9A-Za-z가-힣_-]+$/;
const EVENTS_KEPT = 80;
const normName = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const sameSummary = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function loadCurriculum() {
  return JSON.parse(readFileSync(new URL('../content/grammar.json', import.meta.url), 'utf8'));
}
function ipOf(req) { return String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 150); }
function roomIdOf(value) { if (typeof value !== 'string' || !ID.test(value)) throw new AppError('VALIDATION', '반 정보를 확인해 주세요.'); return value; }

export function createApp({ env = process.env, store, now = () => Date.now(), generateFn = generate, curriculum, newId = () => randomUUID() } = {}) {
  const backing = store || storeFromEnv(env);
  const S = makeDb(backing);
  let units = curriculum;
  const content = () => (units ||= loadCurriculum());
  const limit = createMemoryLimiter();
  let authCache = { value: undefined, at: 0 };

  // ---------- shared helpers ----------
  const storageReady = () => backing.kind === 'redis' || !env.VERCEL;
  function requireStorage() {
    if (!storageReady()) throw new AppError('STORE_MISSING', '수업 저장소(Upstash Redis)가 연결되지 않았어요. 배포_설정_안내.md의 ‘저장소 연결’을 먼저 진행해 주세요.', 503);
  }
  async function storedAuth(t, fresh = false) {
    if (!fresh && authCache.value !== undefined && t - authCache.at < 15000) return authCache.value;
    const value = await S.getJSON(K.auth);
    authCache = { value, at: t };
    return value;
  }
  async function teacher(req, t) { return requireTeacher(req, env, t, await storedAuth(t)); }
  const getRoom = rid => S.hgetJSON(K.rooms, rid);
  const hasAi = settings => Boolean(settings?.aiTicket || env.GEMINI_API_KEY || env.OPENAI_API_KEY || env.ANTHROPIC_API_KEY);
  function credentialFrom(settings, t) { return settings?.aiTicket ? readAiTicket(settings.aiTicket, env, t) : aiCredential(undefined, env, t); }
  const roomView = (room, settings) => room && ({ id: room.id, name: room.name, code: room.code, open: room.open !== false, isDemo: room.isDemo === true, createdAt: room.createdAt, hasAi: hasAi(settings), maxStage: Number.isInteger(room.maxStage) ? room.maxStage : null });
  const previewRoom = () => ({ id: 'teacher-preview', name: '교사 미리보기', code: 'PREVIEW', open: true, isDemo: false, createdAt: 0 });

  function newStudent({ sid, rid, number, name, t }) {
    return {
      id: sid, roomId: rid, number, name,
      revision: 0, stage: 0, theme: '', themeAuto: false, chatMode: '', chat: [], chatOptions: [], chatTurns: 0, chatLimit: 8, koreanLyrics: '', selectedGrammar: [], recommendations: [],
      conceptSeen: [], quizResults: {}, englishLyrics: '', coach: [], grammarCheck: null, lineChecks: {}, lineQuestions: [],
      musicStyle: '', songTitle: '', finalLyrics: '', sunoUrl: '', createdAt: t, updatedAt: t, lastSeenAt: t,
    };
  }

  /** Presence write (and the event when the state changes). Skips the write when nothing new happened recently. */
  function presenceCommands(rid, sid, previous, state, t, { force = false } = {}) {
    const { presence, event } = nextPresence(previous, state, t);
    if (!force && !event && previous && previous.state === state && t - (previous.at || 0) < 15000) return { commands: [], presence: previous };
    const commands = [['HSET', K.pre(rid), sid, JSON.stringify(presence)]];
    if (event) commands.push(['LPUSH', K.ev(rid), JSON.stringify({ ...event, sid })], ['LTRIM', K.ev(rid), 0, EVENTS_KEPT - 1]);
    return { commands, presence };
  }

  // ---------- learner context ----------
  async function learner(body, req, t, { withRoom = false, withSettings = false } = {}) {
    if (body.preview === true) {
      await teacher(req, t);
      const rid = typeof body.roomId === 'string' && ID.test(body.roomId) ? body.roomId : 'none';
      const reads = [['GET', K.pv(rid)], ['HGET', K.rooms, rid], ['GET', K.settings]];
      const [rawStudent, rawRoom, rawSettings] = await S.exec(reads);
      const room = S.parse(rawRoom) || previewRoom();
      let student = S.parse(rawStudent);
      if (!student || student.roomId !== room.id) {
        student = { ...newStudent({ sid: `preview-${rid}`, rid: room.id, number: 'T0000', name: '교사 미리보기', t }), isPreview: true };
        await S.setJSON(K.pv(rid), student);
      }
      return { preview: true, free: true, key: K.pv(rid), rid: room.id, room, student, settings: S.parse(rawSettings), presence: null };
    }
    const { sid, rid } = readStudentToken(body.token, env);
    const reads = [['GET', K.stu(sid)], ['HGET', K.pre(rid), sid]];
    if (withRoom) reads.push(['HGET', K.rooms, rid]);
    if (withSettings) reads.push(['GET', K.settings]);
    const results = await S.exec(reads);
    const student = S.parse(results[0]);
    if (!student || student.roomId !== rid) throw new AppError('NOT_JOINED', '작업실을 찾을 수 없어요. 참여 코드·학번·이름으로 다시 들어와 주세요.', 401);
    const room = withRoom ? S.parse(results[2]) : null;
    if (withRoom && !room) throw new AppError('NOT_JOINED', '반이 삭제되었어요. 선생님께 새 참여 코드를 받아 주세요.', 401);
    return { preview: false, free: false, key: K.stu(sid), rid, sid, room, student, settings: withSettings ? S.parse(results[withRoom ? 3 : 2]) : null, presence: S.parse(results[1]) };
  }
  /** Finished everything the teacher opened (only when some stages are still closed). */
  const finishedFor = (room, student) => {
    const limit = stageLimitOf(room, student);
    if (limit >= LAST_STAGE) return false;
    // Board summaries carry `ready`; full records (detail, export) are checked directly. Old summaries without it count as not finished.
    const ready = Number.isInteger(student.ready) ? student.ready : 'theme' in student ? permittedStage(student) : -1;
    return (student.stage ?? 0) >= limit && ready > limit;
  };
  const stateOf = value => ['active', 'hidden', 'idle'].includes(value) ? value : 'active';

  /** Save the learner record, refresh the board summary when it changed, and keep presence fresh. */
  async function persist(ctx, before, student, t, state = 'active') {
    const commands = [['SET', ctx.key, JSON.stringify(student)]];
    if (!ctx.preview) {
      const summary = studentSummary(student);
      if (!before || !sameSummary(studentSummary(before), summary)) commands.push(['HSET', K.sum(ctx.rid), student.id, JSON.stringify(summary)]);
      commands.push(...presenceCommands(ctx.rid, student.id, ctx.presence, state, t).commands);
    }
    await S.exec(commands);
    return student;
  }
  function session(student, room, settings, t, extra = {}) {
    return { token: createStudentToken({ sid: student.id, rid: room.id }, env, t), student: publicStudent(student), room: roomView(room, settings), serverTime: t, ...extra };
  }

  async function join(body, req, t) {
    requireStorage();
    limit(`join:${ipOf(req)}`, 400, 10 * 60000, t);
    const number = textField(String(body.number ?? ''), '학번', 20, 1);
    if (!NUMBER.test(number)) throw new AppError('VALIDATION', '학번(반번호)은 문자와 숫자로만 입력해 주세요.');
    const name = normName(textField(String(body.name ?? ''), '이름', 30, 1));
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const settings = await S.getJSON(K.settings);
    if (code) {
      const rid = await S.one(['GET', K.code(code)]);
      const room = rid && await getRoom(rid);
      if (!room) throw new AppError('ROOM_NOT_FOUND', '참여 코드를 찾을 수 없어요. 선생님이 알려 준 코드를 다시 확인해 주세요.', 404);
      if (room.isDemo) throw new AppError('ROOM_NOT_FOUND', '예시 반에는 학생이 들어올 수 없어요. 실제 반의 참여 코드를 입력해 주세요.', 404);
      const existingSid = await S.one(['HGET', K.ids(room.id), number]);
      const [rawStudent, rawPresence] = existingSid ? await S.exec([['GET', K.stu(existingSid)], ['HGET', K.pre(room.id), existingSid]]) : [null, null];
      const existing = S.parse(rawStudent);
      if (existing) {
        if (normName(existing.name) !== name) throw new AppError('STUDENT_EXISTS', '이 반에 같은 번호로 다른 이름이 등록되어 있어요. 번호와 이름을 확인하거나 선생님께 알려 주세요.', 409);
        await S.exec(presenceCommands(room.id, existing.id, S.parse(rawPresence), 'active', t, { force: true }).commands);
        return session(existing, room, settings, t, { resumed: true });
      }
      if (room.open === false) throw new AppError('ROOM_CLOSED', '선생님이 이 반의 새 참여를 잠가 두었어요. 선생님께 알려 주세요.', 403);
      const sid = newId();
      if (!ID.test(sid)) throw new AppError('SERVER', '작업실을 만들지 못했어요. 다시 시도해 주세요.', 503);
      const student = newStudent({ sid, rid: room.id, number, name, t });
      const claimed = await S.exec([['HSETNX', K.ids(room.id), number, sid]]);
      if (claimed[0] === 0) throw new AppError('STUDENT_EXISTS', '같은 번호로 방금 다른 기기에서 입장했어요. 다시 시도해 주세요.', 409);
      await S.exec([
        ['SET', K.stu(sid), JSON.stringify(student)],
        ['HSET', K.sum(room.id), sid, JSON.stringify(studentSummary(student))],
        ...presenceCommands(room.id, sid, null, 'active', t).commands,
      ]);
      return session(student, room, settings, t, { created: true });
    }
    throw new AppError('VALIDATION', '선생님이 알려 준 참여 코드를 입력해 주세요.');
  }

  // ---------- AI ----------
  async function runAi(ctx, body, req, t) {
    const mode = body.mode;
    if (!['chat', 'recommend', 'coach', 'ask', 'polish', 'rhyme', 'chorus', 'scaffold'].includes(mode)) throw new AppError('VALIDATION', 'AI 기능을 확인해 주세요.');
    limit(`ai:${ipOf(req)}`, 240, 60000, t);
    limit(`ai-student:${ctx.key}`, 50, 10 * 60000, t);
    const student = ctx.student;
    if (['coach', 'ask', 'polish', 'chorus', 'scaffold'].includes(mode) && (student.selectedGrammar || []).length < MIN_GRAMMAR) throw new AppError('PREREQUISITE', `먼저 문법을 ${MIN_GRAMMAR}가지 이상 선택해 주세요.`);
    const state = stateOf(body.state);
    if (mode === 'coach') return coach(ctx, body, t, state);
    const credential = credentialFrom(ctx.settings, t);
    if (mode === 'ask') return askLine(ctx, body, t, state, credential);
    if (mode === 'polish') return polish(ctx, credential);
    if (mode === 'scaffold') return scaffold(ctx, t, state, credential);
    const turns = chatTurnsOf(student), turnLimit = chatLimitOf(student);
    if (mode === 'chat' && turns >= turnLimit) throw new AppError('CHAT_LIMIT', '대화를 더 이어갈지, 여기서 마무리할지 먼저 골라 주세요.', 409);
    const request = promptFor(mode, student, body.input, content(), { themeAfter: THEME_AFTER_TURNS, turnLimit });
    const response = await generateFn({ ...credential, ...request });
    if (mode === 'chat') {
      const parsed = validateChat(response.text);
      const message = textField(body.input, '메시지', 1000, 1);
      const chat = [...(student.chat || []), { role: 'user', content: message }, { role: 'assistant', content: parsed.reply }].slice(-40);
      const patch = { chat };
      const chatTurns = turns + 1;
      const atLimit = chatTurns >= turnLimit;
      const themeFilled = Boolean(parsed.theme && chatTurns >= THEME_AFTER_TURNS && (!student.theme?.trim() || student.themeAuto));
      if (themeFilled) { patch.theme = parsed.theme; patch.themeAuto = true; }
      const clean = sanitizeProgress(student, patch, content(), { free: ctx.free });
      const updated = { ...student, ...clean, chatTurns, chatLimit: turnLimit, chatOptions: atLimit ? [] : parsed.options, revision: (student.revision || 0) + 1, updatedAt: t, lastSeenAt: t };
      await persist(ctx, student, updated, t, state);
      return { student: publicStudent(updated), reply: parsed.reply, options: updated.chatOptions, themeFilled, atLimit };
    }
    if (mode === 'chorus') return { options: validateChorus(response.text) };
    if (mode === 'recommend') {
      const recommendations = validateRecommendations(response.text, content());
      const updated = { ...student, recommendations, updatedAt: t, revision: (student.revision || 0) + 1 };
      await persist(ctx, student, updated, t, state);
      return { recommendations, student: publicStudent(updated) };
    }
    return { text: response.text.replace(/\*\*/g, '') };
  }

  /** Three polished versions; one retry when the rhyme version has no rhyme pair in a verse or a version barely changed. */
  async function polish(ctx, credential) {
    const student = ctx.student;
    const started = Date.now();
    const original = buildSong(student);
    const grammar = content().filter(unit => student.selectedGrammar.includes(unit.id)).map(unit => ({ title: unit.title, rule: RULES[unit.id] }));
    const ask = async fix => validatePolish((await generateFn({ ...credential, ...promptFor('polish', student, '', content(), { fix }) })).text, { original, grammar });
    let result = await ask();
    if (result.problems.length && Date.now() - started < 28000) {
      try { const second = await ask(result.problems.join(' / ')); if (second.problems.length <= result.problems.length) result = second; }
      catch { /* keep the first answer */ }
    }
    return { versions: result.versions, original };
  }

  /** ‘많이’ 도움: an English draft of the Korean verse with the chosen grammar left as blanks to pick. */
  async function scaffold(ctx, t, state, credential) {
    const student = ctx.student;
    if (!ctx.free && (student.stage ?? 0) < STAGE.ENGLISH) throw new AppError('PREREQUISITE', '영어 작사 단계에서 쓸 수 있어요.');
    const ids = [...student.selectedGrammar];
    const started = Date.now();
    const ask = async fix => validateScaffold((await generateFn({ ...credential, ...promptFor('scaffold', student, '', content(), { fix }) })).text, ids);
    let result = await ask();
    if (result.problems.length && Date.now() - started < 28000) {
      try { const second = await ask(result.problems.join(' / ')); if (second.problems.length <= result.problems.length) result = second; }
      catch { /* keep the first draft */ }
    }
    const draft = { hash: lyricsHash(`${student.koreanLyrics}|${ids.join(',')}`), lines: result.lines, at: t };
    const updated = { ...student, scaffold: draft, revision: (student.revision || 0) + 1, updatedAt: t, lastSeenAt: t };
    await persist(ctx, student, updated, t, state);
    return { scaffold: draft, student: publicStudent(updated) };
  }

  function ruleHint(unit, level) {
    if (level <= 1) return `1절 가사 중 ‘${unit.short}’의 뜻으로 옮길 수 있는 줄이 있는지 찾아보세요.`;
    if (level === 2) return `형태를 떠올려 보세요: ${unit.form}`;
    if (level === 3) return unit.points?.[0] || `형태: ${unit.form}`;
    return `예시: ${unit.lyricExample?.en || ''} — 그대로 쓰지 말고 내 뜻에 맞게 바꿔 써 보세요.`;
  }
  const englishLines = text => normalizeLyrics(text).split('\n').filter(line => line && !/^\[[^\]]+\]$/.test(line));
  const lineKey = (line, ids) => `${lyricsHash(line)}:${[...ids].sort().join(',')}`;

  /**
   * Grammar check line by line. A line that has not changed keeps its earlier verdict, so the same sentence
   * is never judged differently twice. Only new or edited lines go to the AI.
   */
  async function coach(ctx, body, t, state) {
    const student = ctx.student;
    if (!ctx.free && (student.stage ?? 0) < STAGE.ENGLISH) throw new AppError('PREREQUISITE', '영어 작사 단계에서 점검받을 수 있어요.');
    if (!lyricReady(student.englishLyrics || '')) throw new AppError('PREREQUISITE', '영어 가사를 4줄 이상 쓴 뒤에 점검받아 주세요.');
    const ids = [...student.selectedGrammar];
    const rounds = student.coach || [];
    const hash = lyricsHash(student.englishLyrics);
    const last = rounds.at(-1);
    const sameIds = last && last.ids && ids.length === last.ids.length && ids.every(id => last.ids.includes(id));
    if (last && last.hash === hash && sameIds && last.lines && student.grammarCheck?.hash === hash) return { round: last, student: publicStudent(student), unchanged: true };
    const levels = Object.fromEntries(ids.map(id => [id, helpLevel(rounds, id)]));
    let credential = null;
    try { credential = credentialFrom(ctx.settings, t); } catch (error) { if (error.code !== 'API_KEY_MISSING') throw error; }
    const lines = englishLines(student.englishLyrics);
    const cache = { ...(student.lineChecks || {}) };
    const reveal = ['mid', 'high'].includes(student.helpMode) ? ids.filter(id => levels[id] >= 3) : [];
    const needsFix = entry => reveal.length && entry.uses?.some(use => !use.ok && reveal.includes(use.id)) && !entry.fix;
    const fresh = entry => entry && (entry.method === 'ai' || !credential) && !(credential && needsFix(entry));
    const pending = lines.map((text, i) => ({ i, text, key: lineKey(text, ids) })).filter(item => !fresh(cache[item.key]));
    let hints = {};
    if (pending.length && credential) {
      const okSoFar = new Set(lines.flatMap(text => (fresh(cache[lineKey(text, ids)]) ? cache[lineKey(text, ids)].uses : []).filter(use => use.ok).map(use => use.id)));
      const unused = ids.filter(id => !okSoFar.has(id));
      const response = await generateFn({ ...credential, ...promptFor('coach', student, '', content(), { levels, unused, reveal, lines: pending.map(item => ({ i: item.i, text: item.text })) }) });
      const parsed = validateLineCheck(response.text, ids, lines.length);
      for (const item of pending) cache[item.key] = { ...(parsed.lines.get(item.i) || { uses: [], others: [], hint: '' }), method: 'ai', at: t };
      hints = parsed.hints;
    } else if (pending.length) {
      for (const item of pending) {
        const masked = maskHangul(item.text);
        cache[item.key] = { uses: ids.filter(id => RULES[id]?.test(masked)).map(id => ({ id, ok: true, why: '이 문법의 형태를 찾았어요.' })), others: [], hint: '', method: 'rule', at: t };
      }
    }
    const lineResults = lines.map((text, i) => { const entry = cache[lineKey(text, ids)]; return { i, text, uses: entry.uses, others: entry.others || [], hint: entry.hint || '', method: entry.method, ...(entry.fix && entry.uses.some(use => !use.ok && reveal.includes(use.id)) ? { fix: entry.fix } : {}) }; });
    const targets = ids.map(id => {
      const unit = content().find(item => item.id === id);
      const good = lineResults.find(line => line.uses.some(use => use.id === id && use.ok));
      const bad = lineResults.find(line => line.uses.some(use => use.id === id && !use.ok));
      const pass = Boolean(good) && !bad;
      const feedback = pass ? '' : bad ? (bad.hint || bad.uses.find(use => use.id === id)?.why || '') : (hints[id] || previousHint(rounds, id, levels[id]) || ruleHint(unit, levels[id]));
      return { id, used: Boolean(good || bad), correct: pass, pass, line: (bad || good)?.text || '', level: levels[id], feedback };
    });
    const passed = targets.every(target => target.pass);
    const method = credential ? 'ai' : 'rule';
    const wrong = lineResults.filter(line => line.uses.some(use => !use.ok)).length;
    const missing = targets.filter(target => !target.used).length;
    const message = passed ? '고른 문법을 모두 바르게 썼어요! 다음 단계로 갈 수 있어요.'
      : [wrong && `고칠 줄 ${wrong}개`, missing && `아직 안 쓴 문법 ${missing}개`].filter(Boolean).join(', ') + (method === 'rule' ? '가 있어요. (AI 없이 형태만 확인했어요)' : '가 있어요. 표시된 줄만 고치면 돼요.');
    const round = { at: t, hash, ids, method, passed, targets, lines: lineResults, others: lineResults.flatMap(line => line.others.map(issue => ({ line: line.text, issue }))).slice(0, 6), message };
    const keep = new Set(lines.map(text => lineKey(text, ids)));
    const lineChecks = Object.fromEntries(Object.entries(cache).sort((x, y) => (keep.has(y[0]) - keep.has(x[0])) || (y[1].at - x[1].at)).slice(0, 60));
    const updated = { ...student, lineChecks, coach: [...rounds, round].slice(-MAX_COACH_ROUNDS), grammarCheck: { hash, ids, passed, method, at: t }, revision: (student.revision || 0) + 1, updatedAt: t, lastSeenAt: t };
    await persist(ctx, student, updated, t, state);
    return { round, student: publicStudent(updated) };
  }
  function previousHint(rounds, id, level) {
    const target = rounds.at(-1)?.targets?.find(item => item.id === id && !item.used && item.level === level);
    return target?.feedback || '';
  }

  /** A question about one line of the learner's English lyrics. */
  async function askLine(ctx, body, t, state, credential) {
    const student = ctx.student;
    const line = textField(body.line ?? '', '질문할 줄', 300, 1);
    const question = textField(body.input ?? '', '질문', 500, 1);
    const levels = Object.fromEntries(student.selectedGrammar.map(id => [id, helpLevel(student.coach || [], id)]));
    const response = await generateFn({ ...credential, ...promptFor('ask', student, question, content(), { line, levels }) });
    const answer = String(response.text || '').replace(/\*\*/g, '').trim().slice(0, 1200);
    if (!answer) throw new AppError('AI_FORMAT', 'AI가 빈 답을 보냈습니다. 다시 물어봐 주세요.', 502);
    const lineQuestions = [...(student.lineQuestions || []), { line, question, answer, at: t }].slice(-20);
    const updated = { ...student, lineQuestions, revision: (student.revision || 0) + 1, updatedAt: t, lastSeenAt: t };
    await persist(ctx, student, updated, t, state);
    return { answer, student: publicStudent(updated) };
  }

  // ---------- learner actions ----------
  async function learnerAction(action, body, req, t) {
    if (action === 'heartbeat') {
      if (body.preview === true) return { preview: true };
      const { sid, rid } = readStudentToken(body.token, env);
      const state = body.state === 'left' ? 'left' : stateOf(body.state);
      const previous = await S.hgetJSON(K.pre(rid), sid);
      const { commands, presence } = presenceCommands(rid, sid, previous, state, t, { force: state === 'left' });
      if (commands.length) await S.exec(commands);
      return { state: presence.state, serverTime: t };
    }
    const withSettings = ['studentMe', 'ai'].includes(action);
    const movesStage = action === 'saveProgress' && body.patch && typeof body.patch === 'object' && 'stage' in body.patch;
    const ctx = await learner(body, req, t, { withRoom: action === 'studentMe' || movesStage, withSettings });
    const student = ctx.student;
    if (action === 'studentMe') {
      if (!ctx.preview) {
        const commands = presenceCommands(ctx.rid, student.id, ctx.presence, stateOf(body.state), t).commands;
        if (commands.length) await S.exec(commands);
      }
      return { student: publicStudent(student), room: roomView(ctx.room, ctx.settings), preview: ctx.preview, serverTime: t };
    }
    if (action === 'saveProgress') {
      const patch = sanitizeProgress(student, body.patch, content(), { free: ctx.free });
      if (!ctx.free && 'stage' in patch && patch.stage > (student.stage ?? 0) && patch.stage > stageLimitOf(ctx.room, student)) {
        throw new AppError('STAGE_LOCKED', `지금은 ${stageLimitOf(ctx.room, student) + 1}단계까지 열려 있어요. 선생님이 다음 단계를 열어 줄 때까지 기다려요.`, 403);
      }
      const changed = Object.keys(patch).length > 0;
      const revision = progressRevision(student, body.expectedRevision, changed);
      const updated = { ...student, ...patch, revision, lastSeenAt: t, ...(changed ? { updatedAt: t } : {}) };
      await persist(ctx, student, updated, t, stateOf(body.state));
      return { student: publicStudent(updated) };
    }
    if (['submitQuiz', 'quizAnswers', 'worksheetAnswers'].includes(action)) {
      const unit = findSelectedUnit(content(), student, body.grammarId);
      if (action === 'submitQuiz') {
        const { result, patch } = checkQuiz(student, unit, body.answers, t, { free: ctx.free });
        const updated = { ...student, ...patch, revision: (student.revision || 0) + 1, updatedAt: t, lastSeenAt: t };
        await persist(ctx, student, updated, t, stateOf(body.state));
        return { ...result, student: publicStudent(updated) };
      }
      if (action === 'quizAnswers') { if (!ctx.preview) throw new AppError('FORBIDDEN', '교사 미리보기에서만 정답을 미리 볼 수 있어요.', 403); return { answers: quizAnswerKey(unit) }; }
      return { items: worksheetPracticeItems(student, unit, { free: ctx.free }) };
    }
    if (action === 'ai') return runAi(ctx, body, req, t);
    if (action === 'previewFill') {
      if (!ctx.preview) throw new AppError('FORBIDDEN', '교사 미리보기에서만 사용할 수 있습니다.', 403);
      const target = Number.isInteger(body.stage) ? Math.max(0, Math.min(LAST_STAGE, body.stage)) : LAST_STAGE;
      const sample = previewSample(content(), student.selectedGrammar?.length >= 2 ? student.selectedGrammar : undefined);
      const ids = sample.selectedGrammar, has = step => target >= step;
      const englishLyrics = has(STAGE.ENGLISH) ? (student.englishLyrics || sample.englishLyrics) : '';
      const koreanLyrics = has(STAGE.KOREAN) ? (student.koreanLyrics || sample.koreanLyrics) : '';
      const updated = {
        ...student, stage: target, theme: student.theme || sample.theme, themeAuto: false,
        koreanLyrics, selectedGrammar: has(STAGE.GRAMMAR) ? ids : [], recommendations: has(STAGE.GRAMMAR) ? student.recommendations || [] : [],
        conceptSeen: has(STAGE.SHEET) ? ids : [],
        quizResults: has(STAGE.QUIZ) ? Object.fromEntries(ids.map(id => [id, { score: 100, last: 100, passed: true, attempts: 1, at: t }])) : {},
        englishLyrics, coach: [], lineChecks: {}, lineQuestions: [], grammarCheck: englishLyrics ? { hash: lyricsHash(englishLyrics), ids, passed: true, method: 'sample', at: t } : null,
        songTitle: has(STAGE.POLISH) ? (student.songTitle || sample.songTitle) : '',
        musicStyle: has(STAGE.POLISH) ? (student.musicStyle || sample.musicStyle) : '',
        chorus: has(STAGE.POLISH) ? (student.chorus || sample.chorus) : '', bridge: '', songParts: { intro: false, outro: false },
        finalLyrics: has(STAGE.POLISH) ? (student.finalLyrics || buildSong({ koreanLyrics, englishLyrics, chorus: student.chorus || sample.chorus })) : '',
        sunoUrl: '', revision: (student.revision || 0) + 1, updatedAt: t,
      };
      await persist(ctx, student, updated, t);
      const quizKeys = has(STAGE.QUIZ) ? Object.fromEntries(ids.map(id => [id, quizAnswerKey(content().find(item => item.id === id))])) : {};
      return { student: publicStudent(updated), room: roomView(ctx.room, ctx.settings), quizKeys };
    }
    if (action === 'previewReset') {
      if (!ctx.preview) throw new AppError('FORBIDDEN', '교사 미리보기에서만 사용할 수 있습니다.', 403);
      const fresh = { ...newStudent({ sid: student.id, rid: ctx.rid, number: 'T0000', name: '교사 미리보기', t }), isPreview: true };
      await S.setJSON(ctx.key, fresh);
      return { student: publicStudent(fresh) };
    }
    throw new AppError('UNKNOWN_ACTION', '지원하지 않는 활동입니다.', 404);
  }

  // ---------- teacher board ----------
  async function roomBoard(room, t) {
    const [rawSum, rawPre, rawEvents] = await S.exec([['HGETALL', K.sum(room.id)], ['HGETALL', K.pre(room.id)], ['LRANGE', K.ev(room.id), 0, 39]]);
    const summaries = S.pairs(rawSum), presences = S.pairs(rawPre);
    const sorted = Object.values(summaries).filter(Boolean).sort((a, b) => String(a.number).localeCompare(String(b.number), 'ko', { numeric: true }));
    const students = sorted.map((summary, index) => {
      const presence = room.isDemo ? demoPresence(index + 1, t) : presences[summary.id] || null;
      const status = presenceStatus(summary, presence, t, { finished: finishedFor(room, summary) });
      return { ...summary, presence, status: status.status, reason: status.reason, statusSince: status.since, awayCount: presence?.away || 0, awayMs: presence?.awayMs || 0 };
    });
    const names = Object.fromEntries(students.map(item => [item.id, { number: item.number, name: item.name }]));
    const events = (Array.isArray(rawEvents) ? rawEvents : []).map(S.parse).filter(event => event && names[event.sid]).map(event => ({ ...event, ...names[event.sid] }));
    return { students, events };
  }
  async function ownedRoom(body) {
    const room = await getRoom(roomIdOf(body.roomId));
    if (!room) throw new AppError('NOT_FOUND', '반을 찾을 수 없습니다. 목록을 새로고침해 주세요.', 404);
    return room;
  }
  async function newCode() {
    for (let attempt = 0; attempt < 12; attempt++) {
      const code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
      if (!(await S.one(['EXISTS', K.code(code)]))) return code;
    }
    throw new AppError('SERVER', '참여 코드를 만들지 못했어요. 다시 시도해 주세요.', 503);
  }
  async function deleteStudentRecords(room, summaries) {
    const commands = [];
    for (const summary of summaries) commands.push(['DEL', K.stu(summary.id)]);
    if (commands.length) await S.exec(commands);
  }
  async function saveStudentFromTeacher(room, before, updated) {
    const commands = [['SET', K.stu(updated.id), JSON.stringify(updated)]];
    if (!sameSummary(studentSummary(before), studentSummary(updated))) commands.push(['HSET', K.sum(room.id), updated.id, JSON.stringify(studentSummary(updated))]);
    await S.exec(commands);
  }

  async function teacherAction(action, body, req, res, t) {
    await teacher(req, t);
    if (action === 'me') {
      const [settings, stored] = await Promise.all([S.getJSON(K.settings), storedAuth(t)]);
      return { teacher: { hasApiKey: Boolean(settings?.aiTicket), provider: settings?.provider || 'gemini', model: settings?.model || defaultModelFor('gemini'), lastApiTest: settings?.lastApiTest || null, savedAt: settings?.savedAt || null, envAi: !settings?.aiTicket && hasAi(null), passwordDefault: !stored, storage: backing.kind, storageReady: storageReady() } };
    }
    if (action === 'changePassword') {
      requireStorage();
      limit(`password:${ipOf(req)}`, 10, 10 * 60000, t);
      const stored = await storedAuth(t, true);
      if (!passwordMatches(body.current, env, stored)) throw new AppError('AUTH_PASSWORD', '지금 쓰는 비밀번호가 맞지 않습니다.', 401);
      if (body.next !== body.confirm) throw new AppError('VALIDATION', '새 비밀번호 두 칸이 서로 달라요.');
      if (passwordMatches(body.next, env, stored)) throw new AppError('VALIDATION', '지금과 다른 비밀번호를 입력해 주세요.');
      const next = hashPassword(body.next, t);
      await S.setJSON(K.auth, next);
      authCache = { value: next, at: t };
      res.setHeader('Set-Cookie', teacherCookie(createTeacherSession(env, t, next), env));
      return { changed: true, message: '비밀번호를 바꿨어요. 다른 기기의 교사 화면은 다시 로그인해야 해요.' };
    }
    if (action === 'providers') return { providers: Object.entries(PROVIDERS).map(([id, item]) => ({ id, label: item.label, defaultModel: defaultModelFor(id) })) };
    if (action === 'saveApiKey') {
      requireStorage();
      const provider = validateProvider(body.provider || 'gemini');
      const ticket = createAiTicket({ apiKey: body.apiKey, model: body.model || defaultModelFor(provider), provider }, env, t, { days: 3650 });
      const settings = { aiTicket: ticket.aiTicket, provider: ticket.provider, model: ticket.model, savedAt: t, lastApiTest: body.tested ? { ok: true, at: t, provider: ticket.provider, model: ticket.model } : null };
      await S.setJSON(K.settings, settings);
      return { teacher: { hasApiKey: true, provider: settings.provider, model: settings.model, savedAt: t, lastApiTest: settings.lastApiTest } };
    }
    if (action === 'removeApiKey') { await S.one(['DEL', K.settings]); return { teacher: { hasApiKey: false } }; }
    if (action === 'testApi') {
      limit(`test:${ipOf(req)}`, 6, 60000, t);
      const settings = await S.getJSON(K.settings);
      let credential;
      if (body.apiKey) { const provider = validateProvider(body.provider || 'gemini'); credential = readAiTicket(createAiTicket({ apiKey: body.apiKey, model: body.model || defaultModelFor(provider), provider }, env, t).aiTicket, env, t); }
      else credential = credentialFrom(settings, t);
      const started = Date.now();
      await generateFn({ ...credential, prompt: '연결 확인입니다. OK 한 단어로 답하세요.', test: true, speed: 'fast' });
      const latencyMs = Date.now() - started;
      if (!body.apiKey && settings) await S.setJSON(K.settings, { ...settings, lastApiTest: { ok: true, at: t, provider: credential.provider, model: credential.model, latencyMs } });
      return { message: `${PROVIDERS[credential.provider].label} 응답을 확인했습니다.`, provider: credential.provider, model: credential.model, latencyMs, checkedAt: t };
    }
    if (action === 'rooms') {
      const rooms = Object.values(await S.hgetallJSON(K.rooms)).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
      const counts = rooms.length ? await S.exec(rooms.map(room => ['HLEN', K.sum(room.id)])) : [];
      return { rooms: rooms.map((room, index) => ({ ...roomView(room, null), studentCount: Number(counts[index] || 0) })) };
    }
    if (action === 'createRoom') {
      requireStorage();
      const name = textField(body.name, '반 이름', 60, 1);
      const rooms = await S.hgetallJSON(K.rooms);
      if (Object.keys(rooms).length >= 60) throw new AppError('VALIDATION', '반은 60개까지 만들 수 있어요. 지난 반을 정리해 주세요.');
      const room = { id: newId(), name, code: await newCode(), open: true, isDemo: false, createdAt: t };
      await S.exec([['SET', K.code(room.code), room.id], ['HSET', K.rooms, room.id, JSON.stringify(room)]]);
      return { room: { ...roomView(room, null), studentCount: 0 } };
    }
    if (action === 'createDemoRoom') {
      requireStorage();
      const existingId = await S.one(['GET', K.demo]);
      const existing = existingId && await getRoom(existingId);
      if (existing) return { room: { ...roomView(existing, null), studentCount: 4 }, created: false };
      const rid = `sample-${newId()}`.slice(0, 80);
      const fixture = buildDemoClass({ roomId: rid, code: `EX${Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`, now: t, studentIds: [1, 2, 3, 4].map(index => `${rid}-s${index}`) });
      const commands = [['HSET', K.rooms, rid, JSON.stringify(fixture.room)], ['SET', K.demo, rid]];
      for (const student of fixture.students) commands.push(['SET', K.stu(student.id), JSON.stringify(student)], ['HSET', K.sum(rid), student.id, JSON.stringify(studentSummary(student))], ['HSET', K.ids(rid), student.number, student.id]);
      await S.exec(commands);
      return { room: { ...roomView(fixture.room, null), studentCount: fixture.students.length }, created: true };
    }
    const room = await ownedRoom(body);
    if (action === 'room') return { room: roomView(room, null), ...(await roomBoard(room, t)), serverTime: t };
    if (action === 'toggleRoom') {
      if (typeof body.open !== 'boolean') throw new AppError('VALIDATION', '반의 상태를 확인해 주세요.');
      const updated = { ...room, open: body.open };
      await S.one(['HSET', K.rooms, room.id, JSON.stringify(updated)]);
      return { room: roomView(updated, null) };
    }
    if (action === 'renameRoom') {
      const updated = { ...room, name: textField(body.name, '반 이름', 60, 1) };
      await S.one(['HSET', K.rooms, room.id, JSON.stringify(updated)]);
      return { room: roomView(updated, null) };
    }
    if (action === 'setStageLimit') {
      const value = body.maxStage;
      if (value !== null && !(Number.isInteger(value) && value >= 0 && value <= LAST_STAGE)) throw new AppError('VALIDATION', '열 단계를 확인해 주세요.');
      const updated = { ...room, maxStage: value };
      await S.one(['HSET', K.rooms, room.id, JSON.stringify(updated)]);
      return { room: roomView(updated, null) };
    }
    if (action === 'removeStudents') {
      const ids = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.filter(id => typeof id === 'string' && ID.test(id)))].slice(0, 200) : [];
      if (!ids.length) throw new AppError('VALIDATION', '삭제할 학생을 골라 주세요.');
      const found = (await S.one(['MGET', ...ids.map(id => K.stu(id))])).map(S.parse).filter(student => student && student.roomId === room.id);
      await deleteStudentRecords(room, found);
      const commands = found.flatMap(student => [['HDEL', K.sum(room.id), student.id], ['HDEL', K.pre(room.id), student.id], ['HDEL', K.ids(room.id), student.number]]);
      if (commands.length) await S.exec(commands);
      return { removed: found.length };
    }
    if (action === 'deleteRoom') {
      const summaries = Object.values(await S.hgetallJSON(K.sum(room.id))).filter(Boolean);
      await deleteStudentRecords(room, summaries);
      await S.exec([['DEL', K.sum(room.id), K.pre(room.id), K.ids(room.id), K.ev(room.id), K.pv(room.id)], ['DEL', K.code(room.code)], ['HDEL', K.rooms, room.id]]);
      if (room.isDemo) await S.one(['DEL', K.demo]);
      return { removed: true };
    }
    if (action === 'exportStudents') {
      const [rawSum, rawPre] = await S.exec([['HGETALL', K.sum(room.id)], ['HGETALL', K.pre(room.id)]]);
      const ids = Object.keys(S.pairs(rawSum));
      const presences = S.pairs(rawPre);
      const records = [];
      for (let offset = 0; offset < ids.length; offset += 50) {
        const chunk = ids.slice(offset, offset + 50);
        records.push(...(await S.one(['MGET', ...chunk.map(id => K.stu(id))])).map(S.parse).filter(Boolean));
      }
      const sorted = records.sort((a, b) => String(a.number).localeCompare(String(b.number), 'ko', { numeric: true }));
      return { room: roomView(room, null), students: sorted.map((student, index) => {
        const presence = room.isDemo ? demoPresence(index + 1, t) : presences[student.id] || null;
        return { ...publicStudent(student), presence, status: presenceStatus(student, presence, t, { finished: finishedFor(room, student) }).status };
      }), serverTime: t };
    }
    if (action === 'clearEvents') { await S.one(['DEL', K.ev(room.id)]); return { cleared: true }; }
    const studentId = typeof body.studentId === 'string' && ID.test(body.studentId) ? body.studentId : '';
    const [rawStudent, rawPresence, rawEvents] = await S.exec([['GET', K.stu(studentId)], ['HGET', K.pre(room.id), studentId], ['LRANGE', K.ev(room.id), 0, EVENTS_KEPT - 1]]);
    const student = S.parse(rawStudent);
    if (!student || student.roomId !== room.id) throw new AppError('NOT_FOUND', '학생 기록을 찾을 수 없습니다.', 404);
    if (action === 'studentDetail') {
      const sorted = Object.values(await S.hgetallJSON(K.sum(room.id))).filter(Boolean).sort((a, b) => String(a.number).localeCompare(String(b.number), 'ko', { numeric: true }));
      const presence = room.isDemo ? demoPresence(sorted.findIndex(item => item.id === student.id) + 1, t) : S.parse(rawPresence);
      const status = presenceStatus(student, presence, t, { finished: finishedFor(room, student) });
      const events = (Array.isArray(rawEvents) ? rawEvents : []).map(S.parse).filter(event => event?.sid === student.id).slice(0, 20);
      return { student: publicStudent(student), presence, status: status.status, reason: status.reason, events, serverTime: t };
    }
    if (action === 'approveGrammar') {
      if (!lyricReady(student.englishLyrics || '') || (student.selectedGrammar || []).length < MIN_GRAMMAR) throw new AppError('PREREQUISITE', '영어 가사와 문법 선택이 끝난 학생만 점검 통과 처리할 수 있어요.');
      const updated = { ...student, grammarCheck: { hash: lyricsHash(student.englishLyrics), ids: [...student.selectedGrammar], passed: true, method: 'teacher', at: t }, updatedAt: t };
      updated.stage = Math.min(Math.max(updated.stage, STAGE.ENGLISH), permittedStage(updated));
      await saveStudentFromTeacher(room, student, updated);
      return { student: publicStudent(updated), message: '문법 점검을 통과 처리했어요. 학생 화면에서 다음 단계로 갈 수 있어요.' };
    }
    if (action === 'updateStudent') {
      const updated = { ...student };
      const commands = [];
      if ('name' in body) updated.name = normName(textField(String(body.name ?? ''), '이름', 30, 1));
      if ('number' in body) {
        const number = textField(String(body.number ?? ''), '학번', 20, 1);
        if (!NUMBER.test(number)) throw new AppError('VALIDATION', '학번(반번호)은 문자와 숫자로만 입력해 주세요.');
        if (number !== student.number) {
          const claimed = await S.exec([['HSETNX', K.ids(room.id), number, student.id]]);
          if (claimed[0] === 0) throw new AppError('STUDENT_EXISTS', `이 반에 ${number}번 학생이 이미 있어요.`, 409);
          commands.push(['HDEL', K.ids(room.id), student.number]);
          updated.number = number;
        }
      }
      if ('helpMode' in body) {
        if (!['', ...HELP_MODES].includes(body.helpMode)) throw new AppError('VALIDATION', '도움 단계를 확인해 주세요.');
        updated.helpMode = body.helpMode;
      }
      if ('stageUnlock' in body) {
        const value = body.stageUnlock;
        if (value !== null && !(Number.isInteger(value) && value >= 0 && value <= LAST_STAGE)) throw new AppError('VALIDATION', '열 단계를 확인해 주세요.');
        if (value === null) delete updated.stageUnlock; else updated.stageUnlock = value;
      }
      updated.updatedAt = t;
      if (commands.length) await S.exec(commands);
      await saveStudentFromTeacher(room, student, updated);
      return { student: publicStudent(updated) };
    }
    if (action === 'removeStudent') {
      await deleteStudentRecords(room, [student]);
      await S.exec([['HDEL', K.sum(room.id), student.id], ['HDEL', K.pre(room.id), student.id], ['HDEL', K.ids(room.id), student.number]]);
      return { removed: true };
    }
    throw new AppError('UNKNOWN_ACTION', '지원하지 않는 서버 기능입니다.', 404);
  }

  const TEACHER_ACTIONS = new Set(['me', 'changePassword', 'providers', 'saveApiKey', 'removeApiKey', 'testApi', 'rooms', 'createRoom', 'createDemoRoom', 'room', 'toggleRoom', 'renameRoom', 'deleteRoom', 'exportStudents', 'clearEvents', 'studentDetail', 'approveGrammar', 'removeStudent', 'setStageLimit', 'removeStudents', 'updateStudent']);
  const LEARNER_ACTIONS = new Set(['heartbeat', 'studentMe', 'saveProgress', 'submitQuiz', 'quizAnswers', 'worksheetAnswers', 'ai', 'previewFill', 'previewReset']);

  return async function dispatch(body, req, res) {
    const { action } = body, t = now();
    if (action === 'health') {
      let sessionSecret = false; try { appSecret(env); sessionSecret = true; } catch { /* reported below */ }
      const storage = backing.kind, ready = storageReady();
      const message = !sessionSecret ? 'APP_SECRET 서버 환경변수 설정이 필요합니다.' : !ready ? '수업 저장소(Upstash Redis)가 연결되지 않았습니다. Vercel → Storage에서 Upstash for Redis를 연결한 뒤 다시 배포해 주세요.' : storage === 'memory' ? '로컬 개발용 임시 저장소로 실행 중입니다.' : '서버와 수업 저장소가 준비되었습니다.';
      return { configured: sessionSecret && ready, checks: { sessionSecret, storage, storageReady: ready }, storage, message, serverTime: t };
    }
    if (action === 'curriculum') return { curriculum: sanitizeCurriculum(content()), missingLessons: [5] };
    assertSameOrigin(req, env);
    if (action === 'joinInfo') {
      const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      const rid = code && await S.one(['GET', K.code(code)]);
      const room = rid && await getRoom(rid);
      if (!room || room.isDemo) throw new AppError('ROOM_NOT_FOUND', '참여 코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.', 404);
      return { room: { name: room.name, code: room.code, open: room.open !== false } };
    }
    if (action === 'join') return join(body, req, t);
    if (action === 'teacherLogin') {
      appSecret(env); limit(`login:${ipOf(req)}`, 10, 10 * 60000, t);
      const stored = await storedAuth(t, true);
      if (!passwordMatches(body.password, env, stored)) throw new AppError('AUTH_PASSWORD', '교사 비밀번호가 올바르지 않습니다.', 401);
      const token = createTeacherSession(env, t, stored); res.setHeader('Set-Cookie', teacherCookie(token, env));
      return { teacher: requireTeacher({ headers: { cookie: `gsm_teacher=${token}` } }, env, t, stored) };
    }
    if (action === 'teacherLogout') { res.setHeader('Set-Cookie', teacherCookie('', env, true)); return { message: '교사 화면에서 로그아웃했습니다.' }; }
    if (action === 'teacherSession') return { teacher: await teacher(req, t) };
    if (LEARNER_ACTIONS.has(action)) return learnerAction(action, body, req, t);
    if (TEACHER_ACTIONS.has(action)) return teacherAction(action, body, req, res, t);
    throw new AppError('UNKNOWN_ACTION', '지원하지 않는 서버 기능입니다.', 404);
  };
}
