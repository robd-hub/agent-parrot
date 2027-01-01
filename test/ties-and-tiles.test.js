import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byPlace, byStanding, peckingOrder } from '../src/agents.js';
import { isEarlierTest } from '../src/freshness.js';
import { gradeMoves } from '../src/digest.js';
import { digestIssue } from '../src/squawk.js';
import { listedAgentPage } from '../src/directory-views.js';
import { peekedStrongNote } from '../src/batch-peeks.js';

test('a tie on score goes to the earlier test, then the name, never to whoever retested last', () => {
  const list = [
    { name: 'Zed', score: 99, gradedAt: '2026-12-15T10:00:00Z' },
    { name: 'Bee', score: 99, gradedAt: '2026-12-07T10:00:00Z' },
    { name: 'Ant', score: 99, gradedAt: '2026-12-07T10:00:00Z' },
    { name: 'Top', score: 100, gradedAt: '2026-12-15T12:00:00Z' },
  ].sort(byPlace);
  assert.deepEqual(list.map((a) => a.name), ['Top', 'Ant', 'Bee', 'Zed']);
});

test('the Pecking Order lists tied agents by earlier test and they share the place', () => {
  const order = peckingOrder().filter((a) => a.place !== null); // our own agents follow, unranked
  for (let i = 1; i < order.length; i++) {
    const [a, b] = [order[i - 1], order[i]];
    assert.ok(byStanding(a, b) <= 0);
    if (a.score === b.score && isEarlierTest(a) === isEarlierTest(b)) {
      assert.equal(a.place, b.place);
      assert.ok(Date.parse(a.gradedAt) <= Date.parse(b.gradedAt), `${a.name} before ${b.name}`);
    }
  }
});

test('the digest top 3 leaves our own agents out', () => {
  const run = (date) => [{ date, score: 99, grade: 'A' }];
  const { top } = gradeMoves([
    { id: 'own', name: 'Own', ownAgent: true, history: run('2026-12-09T00:00:00Z') },
    { id: 'other', name: 'Other', history: run('2026-12-01T00:00:00Z') },
  ], '2026-12-07');
  assert.deepEqual(top.map((a) => a.id), ['other']);
});

test('Squawk issue #1 dates its Pecking Order and links to today\'s', () => {
  const html = digestIssue({ week: '2026-12-07', content: { to: '2026-12-14T00:00:00.000Z', gains: [], drops: [], counts: {}, top: [{ id: 'x', name: 'X', score: 100 }] } });
  assert.match(html, /Top of the Pecking Order as of 13 December 2026:/);
  assert.match(html, /href="\/agents">Today's Pecking Order/);
});

test('a listed agent page shows the initials tile, and a Peeked Strong line comes first with no "No grade yet"', () => {
  const r = { source: 'mcp', source_id: 'io.github.x/sosumi', name: 'Sosumi', description: 'Apple docs', maker_key: 'github:x', details: {} };
  const html = listedAgentPage({ r, peeked: peekedStrongNote('2026-12-11', r.source_id), quickChecked: true });
  assert.match(html, /<span class="agent-avatar xl" aria-hidden="true">SO<\/span>/);
  assert.doesNotMatch(html, /grade-none xl/);
  assert.doesNotMatch(html, /No grade yet\./);
  const status = html.slice(html.indexOf('listed-status'));
  assert.ok(status.indexOf('Peeked Strong') < status.indexOf('The details below'));
});

test('a grade held at B comes after every A, whatever its score or test', () => {
  const old = { id: 'o', name: 'Old', score: 95, grade: 'A', adapter: 'mcp', gradedAt: '2026-12-20T00:00:00Z', rulebook: '4.0', tasks: [] };
  const held = { id: 'h', name: 'Held', score: 97, grade: 'B', adapter: 'mcp', gradedAt: '2027-01-01T00:00:00Z', rulebook: '5.0', tasks: [] };
  const b = { id: 'b', name: 'Plain', score: 86, grade: 'B', adapter: 'mcp', gradedAt: '2027-01-01T00:00:00Z', rulebook: '5.0', tasks: [] };
  assert.deepEqual(peckingOrder(null, [b, held, old]).map((a) => a.id), ['o', 'h', 'b']);
});
