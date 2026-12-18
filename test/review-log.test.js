import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewEntries, REVIEW_ACTIONS } from '../src/review-log.js';
import { ratingActionsPage, ratingActionsJson } from '../src/rulebook-views.js';

const log = { entries: [
  { agentId: 'gone', action: 'withdrawn', at: '2026-12-16T16:20:50.000Z', score: 26, grade: 'F', reason: 'Empty <test> workspace.' },
  { agentId: 'known', action: 'held', at: '2026-12-18T04:34:45.648Z', issue: 147, score: 14, reason: 'Held low.' },
  { agentId: 'known', action: 'nonsense', at: '2026-12-18T05:00:00.000Z', reason: 'ignored' },
] };

test('review log entries come newest first, with names where the agent is listed and unknown actions left out', () => {
  const rows = reviewEntries([{ id: 'known', name: 'Known Agent' }], log);
  assert.deepEqual(rows.map((r) => [r.agentName, r.label, r.listed]), [['Known Agent', REVIEW_ACTIONS.held, true], ['gone', 'Withdrawn', false]]);
  assert.deepEqual(reviewEntries([], null), []);
});

test('/rating-actions shows held, dropped and withdrawn runs, escaped, and the JSON carries them', () => {
  const html = ratingActionsPage({ agents: [{ id: 'known', name: 'Known Agent', history: [] }], reviewLog: log });
  assert.match(html, /id="not-published"/);
  assert.match(html, /href="\/agents\/known">Known Agent</);
  assert.match(html, /Empty &lt;test&gt; workspace/);
  assert.doesNotMatch(html, /href="\/agents\/gone"/);
  const json = ratingActionsJson({ agents: [], reviewLog: log });
  assert.deepEqual(json.notPublished.map((e) => e.action), ['held', 'withdrawn']);
  assert.equal(json.notPublished[1].grade, 'F');
  assert.doesNotMatch(ratingActionsPage({ agents: [], reviewLog: { entries: [] } }), /id="not-published"/);
});
