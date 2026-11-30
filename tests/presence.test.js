import test from 'node:test';
import assert from 'node:assert/strict';
import { presenceStatus, nextPresence, PRESENCE } from '../shared/presence.js';
import { lyricsHash, helpLevel, grammarCheckState, ruleCheck, RULES } from '../shared/grammar-check.js';
import { STAGE } from '../shared/stages.js';
import grammar from '../content/grammar.json' with {type:'json'};

const T = 1_000_000;
test('status thresholds follow the documented rules', () => {
  const s = { stage: 2 };
  assert.equal(presenceStatus(s, null, T).status, 'offline');
  assert.equal(presenceStatus(s, { state: 'active', since: T - 9e5, at: T - 1000 }, T).status, 'active');
  assert.equal(presenceStatus(s, { state: 'hidden', since: T - 10000, at: T - 10000 }, T).status, 'active', 'under 30 seconds away is not flagged');
  assert.equal(presenceStatus(s, { state: 'hidden', since: T - PRESENCE.AWAY_MIN_MS, at: T - 1000 }, T).status, 'suspect');
  assert.equal(presenceStatus(s, { state: 'hidden', since: T - PRESENCE.HIDDEN_AWAY_MS, at: T - 1000 }, T).status, 'away');
  assert.equal(presenceStatus(s, { state: 'idle', since: T - 60000, at: T - 1000 }, T).status, 'suspect');
  assert.equal(presenceStatus(s, { state: 'idle', since: T - PRESENCE.IDLE_AWAY_MS, at: T - 1000 }, T).status, 'away');
  assert.deepEqual(presenceStatus(s, { state: 'active', since: T - 1e5, at: T - PRESENCE.LOST_SUSPECT_MS - 1 }, T), { status: 'suspect', reason: 'lost', since: T - PRESENCE.LOST_SUSPECT_MS - 1 });
  assert.equal(presenceStatus(s, { state: 'active', since: T - 1e6, at: T - PRESENCE.LOST_AWAY_MS - 1 }, T).status, 'away');
  assert.equal(presenceStatus(s, { state: 'active', since: 0, at: T - PRESENCE.OFFLINE_MS - 1 }, T).status, 'offline');
  assert.equal(presenceStatus(s, { state: 'left', since: T, at: T }, T).status, 'offline');
  assert.equal(presenceStatus({ stage: STAGE.SUBMIT }, { state: 'hidden', since: T - 9e5, at: T }, T).status, 'done');
});
test('presence transitions count trips away and their length', () => {
  let { presence, event } = nextPresence(null, 'active', 0);
  assert.equal(event.type, 'join');
  ({ presence, event } = nextPresence(presence, 'hidden', 1000));
  assert.equal(presence.away, 0); assert.equal(event, null);
  ({ presence, event } = nextPresence(presence, 'active', 9000));
  assert.equal(event, null, 'an 8-second trip is ignored'); assert.equal(presence.away, 0);
  ({ presence, event } = nextPresence(presence, 'hidden', 10000));
  ({ presence, event } = nextPresence(presence, 'idle', 20000));
  assert.equal(event.type, 'idle');
  ({ presence, event } = nextPresence(presence, 'active', 50000));
  assert.equal(event.type, 'back'); assert.equal(presence.away, 1); assert.equal(presence.awayMs, 40000, 'hidden → idle → back is one trip');
  ({ presence, event } = nextPresence(presence, 'active', 50500));
  assert.equal(event, null); assert.equal(presence.at, 50500);
});
test('grammar check state follows the lyrics fingerprint and the selected set', () => {
  const lyrics = 'I sing so that you can hear\nline two\nline three\nline four';
  const student = { selectedGrammar: ['a', 'b'], englishLyrics: lyrics, grammarCheck: { hash: lyricsHash(lyrics), ids: ['a', 'b'], passed: true } };
  assert.equal(grammarCheckState(student).status, 'passed');
  assert.equal(lyricsHash(lyrics), lyricsHash(`  ${lyrics.replace(/\n/g, '\n  ')}  \n\n`), 'spacing does not matter');
  assert.equal(grammarCheckState({ ...student, englishLyrics: `${lyrics}!` }).status, 'edited');
  assert.equal(grammarCheckState({ ...student, selectedGrammar: ['a', 'c'] }).status, 'changed');
  assert.equal(grammarCheckState({ ...student, grammarCheck: null }).status, 'none');
});
test('help level rises with each missed round up to four', () => {
  const miss = { targets: [{ id: 'a', pass: false }, { id: 'b', pass: true }] };
  assert.equal(helpLevel([], 'a'), 1);
  assert.equal(helpLevel([miss], 'a'), 2);
  assert.equal(helpLevel([miss, miss, miss, miss, miss], 'a'), 4);
  assert.equal(helpLevel([miss, miss], 'b'), 1);
});
test('Korean words count as ordinary words in the rule check', () => {
  const [cleft] = ruleCheck('It is 박지훈 that looks great in 왕사남\nline\nline\nline', ['l3-cleft']);
  assert.equal(cleft.used, true); assert.match(cleft.line, /박지훈/);
  const [forOf] = ruleCheck('It is kind of 민수 to help me', ['l8-for-of']);
  assert.equal(forOf.used, true);
});
test('rule check recognises every unit’s own lyric example and rejects unrelated lines', () => {
  for (const unit of grammar) {
    assert.ok(RULES[unit.id], unit.id);
    const [found] = ruleCheck(unit.lyricExample.en, [unit.id]);
    assert.equal(found.used, true, `${unit.id}: ${unit.lyricExample.en}`);
    const [none] = ruleCheck('We walk together\nUnder the blue sky\nWe smile again\nHappy days', [unit.id]);
    assert.equal(none.used, false, `${unit.id} false positive`);
  }
});

test('a learner who finished every stage the teacher opened is shown as done, never as away', async () => {
  const { presenceStatus, PRESENCE } = await import('../shared/presence.js');
  const now = 10_000_000;
  const hidden = { state: 'hidden', since: now - PRESENCE.HIDDEN_AWAY_MS - 1000, at: now - 1000 };
  assert.equal(presenceStatus({ stage: 1 }, hidden, now).status, 'away');
  assert.equal(presenceStatus({ stage: 1 }, hidden, now, { finished: true }).status, 'done');
  assert.equal(presenceStatus({ stage: 1 }, { state: 'left', at: now }, now, { finished: true }).status, 'done');
});
