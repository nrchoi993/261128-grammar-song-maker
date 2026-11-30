// 학생 참여 상태 판정. 서버(교사 대시보드)와 학생 화면이 같은 기준을 써요.
import { STAGE } from './stages.js';

export const PRESENCE = Object.freeze({
  HEARTBEAT_MS: 25000,      // 화면을 보고 있을 때 연결 신호 간격
  IDLE_AFTER_MS: 90000,     // 입력·스크롤이 이만큼 없으면 ‘반응 없음’
  AWAY_MIN_MS: 30000,       // 30초 미만의 짧은 이동은 이탈로 세지 않아요.
  HIDDEN_AWAY_MS: 90000,    // 다른 창으로 간 지 1분 30초가 넘으면 ‘이탈 중’
  IDLE_AWAY_MS: 180000,     // 반응 없음이 3분 더 이어지면 ‘이탈 중’
  LOST_SUSPECT_MS: 70000,   // 연결 신호가 끊긴 지 70초 → 이탈 의심
  LOST_AWAY_MS: 150000,     // 2분 30초 → 이탈 중
  OFFLINE_MS: 30 * 60000,   // 30분 넘게 소식이 없으면 접속 종료로 봐요.
});

export const STATUS = Object.freeze({
  done: { label: '활동 완료', tone: 'done', order: 3 },
  active: { label: '활동 중', tone: 'active', order: 2 },
  suspect: { label: '이탈 의심', tone: 'suspect', order: 0 },
  away: { label: '이탈 중', tone: 'away', order: 1 },
  offline: { label: '접속 종료', tone: 'offline', order: 4 },
});

export const REASON = Object.freeze({ hidden: '다른 창·앱으로 이동', idle: '입력 없음', lost: '연결 끊김', left: '나가기', back: '돌아옴', join: '입장' });

/** @returns {{status:keyof STATUS, reason:string, since:number}} */
/**
 * Board status. `finished` marks a learner who has done everything the teacher opened for this lesson
 * (e.g. all of step 2 when only steps 1–2 are open): shown as done, never as away.
 */
export function presenceStatus(student, presence, now = Date.now(), { finished = false } = {}) {
  const done = finished || (student?.stage ?? 0) >= STAGE.SUBMIT;
  if (!presence) return { status: done ? 'done' : 'offline', reason: '', since: 0 };
  const silent = now - (presence.at || 0);
  if (presence.state === 'left' || silent > PRESENCE.OFFLINE_MS) return { status: done ? 'done' : 'offline', reason: presence.state === 'left' ? 'left' : 'lost', since: presence.since || presence.at || 0 };
  if (done) return { status: 'done', reason: '', since: presence.since || 0 };
  if (silent > PRESENCE.LOST_AWAY_MS) return { status: 'away', reason: presence.state === 'hidden' ? 'hidden' : 'lost', since: presence.at };
  const span = now - (presence.since || presence.at || now);
  if (presence.state === 'hidden') {
    if (span < PRESENCE.AWAY_MIN_MS) return { status: 'active', reason: '', since: presence.since };
    return { status: span >= PRESENCE.HIDDEN_AWAY_MS ? 'away' : 'suspect', reason: 'hidden', since: presence.since };
  }
  if (presence.state === 'idle') return { status: span >= PRESENCE.IDLE_AWAY_MS ? 'away' : 'suspect', reason: 'idle', since: presence.since };
  if (silent > PRESENCE.LOST_SUSPECT_MS) return { status: 'suspect', reason: 'lost', since: presence.at };
  return { status: 'active', reason: '', since: presence.since || presence.at };
}

/**
 * Next presence record after a heartbeat. Trips away shorter than AWAY_MIN_MS are not counted or logged.
 * Returns the event to log, if any.
 */
export function nextPresence(previous, state, now) {
  const prev = previous || null;
  if (!prev) return { presence: { state, since: now, at: now, away: 0, awayMs: 0 }, event: { type: state === 'active' ? 'join' : state, at: now } };
  if (prev.state === state) return { presence: { ...prev, at: now }, event: null };
  const isAway = value => ['hidden', 'idle'].includes(value);
  const presence = { ...prev, state, since: now, at: now };
  if (isAway(state) && !isAway(prev.state)) presence.tripStart = now;
  if (state === 'idle') return { presence, event: { type: 'idle', at: now } };
  if (state === 'left') { delete presence.tripStart; return { presence, event: { type: 'left', at: now } }; }
  if (state === 'active' && isAway(prev.state)) {
    const ms = Math.max(0, now - (prev.tripStart ?? prev.since ?? now));
    delete presence.tripStart;
    if (ms >= PRESENCE.AWAY_MIN_MS || prev.state === 'idle') {
      presence.away = (prev.away || 0) + 1;
      presence.awayMs = (prev.awayMs || 0) + ms;
      return { presence, event: { type: 'back', at: now, ms, from: prev.state } };
    }
    return { presence, event: null };
  }
  if (state === 'active') return { presence, event: { type: 'join', at: now } };
  return { presence, event: null };
}
