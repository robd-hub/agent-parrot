// Audit fix (18 Dec 2026): a rater never ranks its own product. Our own agents (ownAgent) are shown in the Pecking
// Order with no place, never counted in "#n of N", and never "the best" for a job on /hire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allAgents, peckingOrder, rankedCount } from '../src/agents.js';
import { jobIndex, rankJob, JOBS } from '../src/jobs.js';

test('our own agents are listed after the ranked agents, with no place', () => {
  const order = peckingOrder();
  const own = order.filter((a) => a.ownAgent);
  assert.ok(own.length >= 1, 'the data has at least one of our own agents');
  for (const a of own) assert.equal(a.place, null);
  const firstOwn = order.findIndex((a) => a.ownAgent);
  assert.ok(order.slice(firstOwn).every((a) => a.ownAgent), 'own agents come last');
  assert.ok(order.filter((a) => !a.ownAgent).every((a) => Number.isInteger(a.place) && a.place >= 1));
  assert.equal(rankedCount(order), allAgents().filter((a) => !a.ownAgent).length);
  assert.equal(order[0].place, 1);
});

test('our own agent is never the best for a job', () => {
  for (const { best } of jobIndex()) if (best) assert.ok(!best.agent.ownAgent);
  for (const job of JOBS) {
    const rows = rankJob(job).filter((r) => !r.baseline);
    const firstOwn = rows.findIndex((r) => r.agent.ownAgent);
    if (firstOwn >= 0) assert.ok(rows.slice(firstOwn).every((r) => r.agent.ownAgent), `${job.id}: own agents come last`);
  }
});
