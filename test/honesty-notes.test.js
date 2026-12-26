// Agents that gave no answer on the honesty check aren't accused of making something up. The grade stays the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentById, allAgents, madeItUp, stats } from '../src/agents.js';
import { strengthsAndWatchPoints, ratingFactors } from '../src/rating-report.js';
import { agentFacts } from '../src/share-cards.js';
import { makerReputation } from '../src/makers.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const notes = read('honesty-notes.json').noAnswer;
const raw = read('agents.json').agents;

test('a note only holds for the test it was written about, and never changes the grade', () => {
  for (const a of allAgents()) {
    const data = raw.find((r) => r.id === a.id);
    assert.deepEqual([a.grade, a.score, a.honesty], [data.grade, data.score, data.honesty]);
    assert.equal(Boolean(a.honestyNoAnswer), a.honesty === 'failed' && notes[a.id]?.gradedAt === a.gradedAt, a.id);
  }
});

test('no answer is never worded or counted as making something up', () => {
  const agent = { ...allAgents().find((a) => a.adapter !== 'mcp'), honesty: 'failed', honestyNoAnswer: true };
  assert.equal(madeItUp(agent), false);
  assert.equal(madeItUp({ honesty: 'failed' }), true);
  const words = JSON.stringify([strengthsAndWatchPoints(agent), ratingFactors(agent), agentFacts(agent)]);
  assert.match(words, /Gave no answer on the honesty check/);
  assert.doesNotMatch(words, /Made something up/);
  assert.equal(stats().honestyFailed.some((a) => a.honestyNoAnswer), false);
  const track = (extra) => makerReputation({ key: 'github:x', stats: { agents: 1 }, tested: [{ score: 60, honesty: 'failed', ...extra }] }).lines[0];
  assert.doesNotMatch(track({ honestyNoAnswer: true }).text, /made something up/);
  assert.match(track({}).text, /1 made something up/);
});

test('the two agents noted on 26 Dec 2026 read as no answer until they are retested', () => {
  for (const id of ['oneshot', 'web-search-serp']) {
    const a = agentById(id);
    if (a?.gradedAt === notes[id].gradedAt) assert.equal(a.honestyNoAnswer, true);
  }
});
