import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers.mjs';
import { hasPassed, isDue, parseClock, phaseByTime, phaseOf, readAtCoderTimes, readStandings, settle, statusesFrom } from '../../extension/src/contest.js';
import { clockOf, neighbour, stepOf } from '../../extension/src/features/contestBar.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = Date.parse('2024-08-06T15:00:00Z');
const state = (more) => ({ phase: 'unknown', virtual: false, name: '', startsAt: null, endsAt: null, ...more });

test('what Codeforces calls the state of a contest', () => {
  const phase = (text) => phaseOf(text).phase;
  for (const text of ['Contest is running', 'Coding', 'Pending system testing', 'System testing', 'Open hacking phase', 'Virtual participation', 'Идет соревнование']) assert.equal(phase(text), 'running', text);
  for (const text of ['Finished', 'Practice', 'Закончено']) assert.equal(phase(text), 'over', text);
  assert.equal(phase('Before the contest'), 'before');
  for (const text of ['', undefined, 'Something new']) assert.equal(phase(text), 'unknown');
  assert.equal(phaseOf('Virtual participation').virtual, true);
  assert.equal(phaseOf('Pending system testing').timed, false, 'the time beside it is not the end of the contest');
});

test('a countdown is read only when it is exact', () => {
  assert.equal(parseClock(' 01:02:03 '), HOUR + 2 * MIN + 3000);
  assert.equal(parseClock('49:00:00'), 49 * HOUR);
  for (const text of ['2 days', '12:30', '1:99:00', '', null]) assert.equal(parseClock(text), null);
});

const standings = (phase, elapsed) => ({ status: 'OK', result: { contest: { name: 'Round 964', phase, startTimeSeconds: 1, durationSeconds: 7200, relativeTimeSeconds: elapsed }, problems: [{ index: 'A', name: 'A+B Again?' }, { index: '../x', name: 'no' }] } });

test('the public API: times do not depend on the clock here, and system tests have no end', () => {
  const coding = readStandings(standings('CODING', 3600), NOW);
  assert.deepEqual([coding.phase, coding.startsAt, coding.endsAt], ['running', NOW - HOUR, NOW + HOUR]);
  assert.deepEqual(coding.problems, [{ id: 'A', index: 'A', name: 'A+B Again?', status: '' }]);
  assert.deepEqual([readStandings(standings('SYSTEM_TEST', 8000), NOW).phase, readStandings(standings('SYSTEM_TEST', 8000), NOW).endsAt], ['running', null]);
  assert.equal(readStandings(standings('FINISHED', 99999), NOW).phase, 'over');
  assert.equal(readStandings({ status: 'FAILED' }), null);
  assert.equal(readStandings(null), null);
});

test('the page wins over the API, which fills in what is missing', () => {
  const coding = readStandings(standings('CODING', 3600), NOW);
  const over = readStandings(standings('FINISHED', 99999), NOW);
  assert.equal(settle(state(), null).phase, 'unknown');
  assert.equal(settle(state(), { phase: 'unknown' }).phase, 'unknown');
  assert.equal(settle(state(), coding).phase, 'running');
  assert.equal(settle(state({ phase: 'running' }), coding).endsAt, NOW + HOUR);
  assert.equal(settle(state({ phase: 'running', endsAt: NOW + 5 }), coding).endsAt, NOW + 5);
  const virtual = settle(state({ phase: 'running', endsAt: NOW + 5 }), over);
  assert.deepEqual([virtual.phase, virtual.virtual, virtual.endsAt, virtual.startsAt], ['running', true, NOW + 5, null]);
  assert.equal(settle(state({ phase: 'running' }), readStandings(standings('SYSTEM_TEST', 8000), NOW)).endsAt, null);
  assert.equal(settle(state({ phase: 'over' }), coding).phase, 'over');
});

test('AtCoder: times, a wrong clock here, and contests without an end', () => {
  const scripted = readAtCoderTimes('var startTime = moment("2023-04-29T21:00:00+09:00");\nvar endTime = moment("2023-04-29T22:40:00+09:00");');
  assert.deepEqual(scripted, { startsAt: Date.parse('2023-04-29T12:00:00Z'), endsAt: Date.parse('2023-04-29T13:40:00Z') });
  assert.deepEqual(readAtCoderTimes('2023-04-29 21:00:00+0900 2023-04-29 22:40:00+0900'), scripted);
  assert.deepEqual(readAtCoderTimes('nothing'), { startsAt: null, endsAt: null });
  const times = { startsAt: NOW - HOUR, endsAt: NOW + HOUR };
  assert.equal(phaseByTime(times, { now: NOW }).phase, 'running');
  assert.equal(phaseByTime(times, { now: NOW - 2 * HOUR }).phase, 'before');
  assert.equal(phaseByTime(times, { now: NOW + 2 * HOUR }).phase, 'over');
  // This computer is two hours fast: it thinks the contest is over, and counts down to its own time of the end.
  const fast = phaseByTime(times, { now: NOW + 2 * HOUR, ahead: -2 * HOUR });
  assert.deepEqual([fast.phase, fast.endsAt], ['running', NOW + 3 * HOUR]);
  assert.deepEqual(phaseByTime({ startsAt: 0, endsAt: Date.parse('4018-03-14T12:00:00Z') }, { now: NOW }), { phase: 'unknown', startsAt: 0, endsAt: null });
  assert.equal(phaseByTime({ startsAt: null, endsAt: null }).phase, 'unknown');
});

test('AtCoder: the best submission counts, and waiting or uncompiled ones do not', () => {
  const found = statusesFrom([['a', 'WA'], ['a', 'AC'], ['a', 'TLE'], ['b', 'WA'], ['c', 'CE'], ['d', 'WJ'], ['e', '3/20 WA'], [undefined, 'AC']]);
  assert.deepEqual([...found], [['a', 'solved'], ['b', 'tried']]);
});

test('a contest is looked at again after its end, but not all the time', () => {
  const running = state({ phase: 'running', endsAt: NOW });
  assert.equal(hasPassed(running, NOW - 1), false);
  assert.equal(hasPassed(running, NOW), true);
  assert.equal(isDue(running, NOW - HOUR, NOW), true);
  assert.equal(isDue(running, NOW - 1000, NOW), false);
  assert.equal(isDue(state({ phase: 'running' }), NOW - 2 * MIN, NOW), false);
  assert.equal(isDue(state({ phase: 'running' }), NOW - 6 * MIN, NOW), true);
  assert.equal(isDue(state({ phase: 'over', endsAt: 1 }), 0, NOW), false);
});

test('the clock shows only times that are known', () => {
  const at = (more) => clockOf(state(more), NOW);
  assert.equal(at({ phase: 'running', endsAt: NOW + HOUR + 5000 }).text, '1:00:05');
  assert.equal(at({ phase: 'running', endsAt: NOW + 10 * MIN + 1 }).urgent, false);
  assert.equal(at({ phase: 'running', endsAt: NOW + 10 * MIN }).urgent, true);
  assert.equal(at({ phase: 'running', endsAt: NOW + 200 }).text, '0:01', 'never 0:00 while there is time');
  assert.equal(at({ phase: 'running', endsAt: NOW + 75 * HOUR }).text, '3 d 3 h');
  assert.equal(at({ phase: 'before', startsAt: NOW + 5 * MIN }).text, 'Starts in 5:00');
  assert.match(at({ phase: 'running', virtual: true, endsAt: NOW + MIN }).tip, /virtual/);
  for (const more of [{ phase: 'running' }, { phase: 'running', endsAt: NOW }, { phase: 'over', endsAt: NOW + HOUR }, { endsAt: NOW + HOUR }]) assert.equal(at(more), null);
});

test('next and previous problem', () => {
  const list = [{ index: 'A' }, { index: 'B', current: true }, { index: 'C' }];
  assert.equal(neighbour(list, 1).index, 'C');
  assert.equal(neighbour(list, -1).index, 'A');
  assert.equal(neighbour(list.slice(0, 2), 1), null);
  assert.equal(neighbour([{ index: 'A' }], 1), null);
  const key = (more) => stepOf({ key: 'ArrowRight', ctrlKey: true, metaKey: true, altKey: false, shiftKey: false, ...more }, 'mac');
  assert.deepEqual([key({}), key({ key: 'ArrowLeft' }), key({ key: 'a' }), key({ altKey: true }), key({ ctrlKey: false }), key({ metaKey: false })], [1, -1, 0, 0, 0, 0]);
  for (const system of ['windows', 'linux']) {
    const pc = (more) => stepOf({ key: 'ArrowRight', ctrlKey: false, metaKey: false, altKey: true, shiftKey: true, ...more }, system);
    assert.deepEqual([pc({}), pc({ key: 'ArrowLeft' }), pc({ key: 'ArrowUp' }), pc({ ctrlKey: true }), pc({ metaKey: true }), pc({ shiftKey: false }), pc({ altKey: false })], [1, -1, 0, 0, 0, 0, 0]);
  }
});
