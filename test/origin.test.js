import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originOf, originLabel, testCount } from '../src/origin.js';
import { allAgents } from '../src/agents.js';

test('own agents are always marked as ours', () => {
  assert.equal(originOf({ ownAgent: true, origin: 'requested' }), 'own');
});

test('origin comes from the grader, or null when not recorded', () => {
  assert.equal(originOf({ origin: 'unsolicited' }), 'unsolicited');
  assert.equal(originOf({}), null);
  assert.equal(originOf({ origin: 'paid-for-a-grade' }), null);
  assert.equal(originLabel('requested'), 'Requested');
});

test('every tested agent has an origin', () => {
  for (const a of allAgents()) assert.ok(originOf(a), `${a.id} has no origin`);
});

test('test count counts every run', () => {
  assert.equal(testCount({ history: [{}, {}, {}] }), 3);
  assert.equal(testCount({}), 1);
});
