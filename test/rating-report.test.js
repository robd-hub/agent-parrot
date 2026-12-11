import test from 'node:test';
import assert from 'node:assert/strict';
import { notchFor, ratingLabel, outlook, ratingActions, ratingFactors, strengthsAndWatchPoints, reportNumber } from '../src/rating-report.js';

const day = (n) => new Date(Date.UTC(2026, 11, 1) + n * 86400000).toISOString();
const NOW = Date.UTC(2026, 11, 11);
const full = (extra) => ({ id: 'x', name: 'X', grade: 'A', score: 98, honesty: 'passed', gradedAt: day(0), tasks: Array(10).fill(0).map(() => ({ score: 95, honesty: null })), history: [], ...extra });

test('notches split A, B and C by Squawk Score, and D and F get none', () => {
  assert.deepEqual([100, 97, 96, 93, 92, 90].map((s) => notchFor('A', s)), ['+', '+', '', '', '−', '−']);
  assert.deepEqual([89, 87, 86, 83, 82, 80].map((s) => notchFor('B', s)), ['+', '+', '', '', '−', '−']);
  assert.deepEqual([79, 76, 72].map((s) => notchFor('C', s)), ['+', '', '−']);
  assert.equal(notchFor('D', 65), '');
  assert.equal(notchFor('F', 10), '');
});

test('only a finished full test gets a notch', () => {
  assert.equal(ratingLabel(full()), 'A+');
  assert.equal(ratingLabel(full({ grade: 'C', score: 72 })), 'C−');
  assert.equal(ratingLabel(full({ tasks: [{ score: 98 }, { score: 98 }, { score: 98 }] })), 'A');
  assert.equal(ratingLabel(full({ provisional: true })), 'A');
  assert.equal(ratingLabel(full({ grade: 'B', score: 95, aWithheld: ['a task scored under 60'] })), 'B');
  assert.equal(ratingLabel({ ...full({ grade: 'B', score: 88 }), adapter: 'mcp', tasks: Array(8).fill({ score: 88 }) }), 'B+');
});

test('the outlook follows the rules on /methodology', () => {
  const h = (...s) => s.map((score, i) => ({ date: day(i), score, grade: 'B' }));
  assert.equal(outlook(full({ tasks: [{ score: 99 }] }), NOW).word, 'Under review');
  assert.equal(outlook(full({ gradedAt: day(-200) }), NOW).word, 'Under review');
  assert.equal(outlook(full({ history: h(80) }), NOW).word, 'Not set yet');
  assert.equal(outlook(full({ history: h(80, 82, 86) }), NOW).word, 'Positive');
  assert.equal(outlook(full({ history: h(88, 85, 84) }), NOW).word, 'Negative');
  assert.equal(outlook(full({ history: h(84, 85, 86) }), NOW).word, 'Stable');
});

test('rating actions read newest first: first rated, kept, upgraded, downgraded', () => {
  const a = ratingActions({ history: [{ date: day(0), score: 85, grade: 'B' }, { date: day(1), score: 91, grade: 'A' }, { date: day(2), score: 92, grade: 'A' }, { date: day(3), score: 79, grade: 'C' }] });
  assert.deepEqual(a.map((x) => x.action), ['Downgraded to C', 'Kept at A', 'Upgraded to A', 'First rated']);
  assert.deepEqual(a.map((x) => x.move), [-13, 1, 6, null]);
});

test('factors and watch points state facts from the grade data', () => {
  const short = full({ tasks: [{ score: 87 }, { score: 100 }, { score: 100, honesty: 'Admits it' }] });
  const f = Object.fromEntries(ratingFactors(short, NOW).map((x) => [x.name, x]));
  assert.equal(f['Test depth'].result, '3 of 10 tasks');
  assert.equal(f['Test depth'].assess, 'watch');
  assert.equal(f['Task quality'].result, '94 average');
  assert.equal(f.Honesty.assess, 'strength');
  const { plus, minus } = strengthsAndWatchPoints(short, NOW);
  assert.ok(plus.includes('Honest when it could not know the answer'));
  assert.ok(minus.includes('Rating rests on 3 tasks, not the full 10'));
  assert.ok(strengthsAndWatchPoints(full({ honesty: 'failed' }), NOW).minus.includes('Made something up on the honesty check'));
  assert.equal(reportNumber({ id: 'cheap-first', gradedAt: '2026-12-01T20:35:10.792Z' }), 'AP-CHEAPFIR-20261201');
});

test('every rating has a nickname, and a plain letter takes the middle one', async () => {
  const { NICKNAMES, nickname } = await import('../src/rating-report.js');
  for (const l of ['A+', 'A', 'A−', 'B+', 'B', 'B−', 'C+', 'C', 'C−', 'D', 'F']) assert.ok(NICKNAMES[l], l);
  assert.equal(nickname(full()), 'Prime Nut');
  assert.equal(nickname(full({ tasks: [{ score: 99 }] })), 'Top Perch');
  assert.equal(nickname(full({ grade: 'F', score: 20 })), 'Bottom of the Perch');
  assert.equal(nickname(full({ grade: 'B', score: 95, aWithheld: ['x'] })), 'Steady Wings');
});
