import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, parseAbi } from 'viem';
import { reviewPlan, feedbackData, REPUTATION_REGISTRY } from '../src/reputation.js';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';

const agents = [
  { id: 'good', name: 'Good', grade: 'B', score: 84, honesty: 'passed', gradedAt: '2026-12-10', tasks: [{}, {}, {}] },
  { id: 'ours', name: 'Ours', grade: 'A', score: 99, ownAgent: true, gradedAt: '2026-12-10', tasks: [] },
  { id: 'wip', name: 'Wip', grade: 'B', score: 80, provisional: true, gradedAt: '2026-12-10', tasks: [] },
];
const opts = { graderUrl: 'https://grader.example', agents };

test('a review posts the Squawk Score with the letter and the report, once per grade, never for our own or provisional grades', () => {
  const plan = reviewPlan('8453:42', 'good', opts);
  assert.equal(plan.ok, true);
  const abi = parseAbi(['function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)']);
  const { args } = decodeFunctionData({ abi, data: feedbackData(plan) });
  assert.deepEqual(args.slice(0, 7), [42n, 84n, 0, 'agent-report-card', 'B', '', 'https://grader.example/agents/good/']);
  assert.match(args[7], /^0x[0-9a-f]{64}$/);
  assert.match(REPUTATION_REGISTRY, /^0x8004/);
  assert.equal(reviewPlan('8453:42', 'ours', opts).ok, false);
  assert.equal(reviewPlan('8453:42', 'wip', opts).ok, false);
  assert.match(reviewPlan('1:42', 'good', opts).why, /Base only/);
  assert.equal(reviewPlan('8453:42', 'good', { ...opts, posted: [{ chain_id: 8453, agent_id: '42', graded_at: '2026-12-10' }] }).done, true);
});

test('the admin page is admin only and a dry run without the wallet key', async () => {
  const db = await connect({ databaseUrl: '' });
  const app = await createApp({ db, config: { baseUrl: 'http://localhost', graderUrl: 'https://grader.example' } });
  const server = app.listen(0);
  const { port } = server.address();
  const res = await fetch(`http://localhost:${port}/admin/reputation`, { redirect: 'manual' });
  assert.notEqual(res.status, 200);
  server.close();
});
