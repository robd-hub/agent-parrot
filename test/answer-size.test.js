import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens, answerSizeOf, answerMsOf, sizeBand, tokensText, secondsText } from '../src/answer-size.js';
import { ratingFactors } from '../src/rating-report.js';
import { readFileSync } from 'node:fs';

const DATA = JSON.parse(readFileSync(new URL('../data/agents.json', import.meta.url), 'utf8'));

test('answer size is the middle of the full answers, in tokens', () => {
  assert.equal(estimateTokens('abcd'.repeat(100)), 100);
  assert.equal(estimateTokens(null), 0);
  assert.deepEqual(answerSizeOf(['a'.repeat(400), 'a'.repeat(40_000), 'a'.repeat(4000)]), { tokens: 1000, tasks: 3 });
  assert.equal(answerSizeOf([]), null);
});

test('response time is the middle of the timed tasks, and null for untimed runs', () => {
  assert.equal(answerMsOf([{ answerMs: 900 }, {}, { answerMs: 300 }, { answerMs: 2000 }]), 900);
  assert.equal(answerMsOf([{}, {}]), null);
});

test('bands and wording', () => {
  assert.equal(sizeBand(400), 'light');
  assert.equal(sizeBand(1000), 'medium');
  assert.equal(sizeBand(5000), 'heavy');
  assert.equal(sizeBand(undefined), null);
  assert.equal(tokensText(401), 'about 400 tokens');
  assert.equal(tokensText(5516), 'about 5,500 tokens');
  assert.equal(tokensText(3), 'about 10 tokens');
  assert.equal(secondsText(2340), '2.3 seconds');
  assert.equal(secondsText(14_400), '14 seconds');
  assert.equal(secondsText(65_000), '1 min 5 s');
  assert.equal(secondsText(undefined), null);
});

test('every synced tested agent carries its answer size', () => {
  for (const a of DATA.agents) {
    assert.ok(Number.isInteger(a.answerSize?.tokens) && a.answerSize.tokens > 0, `${a.id} has an answer size`);
    assert.equal(a.answerSize.tasks, a.tasks.length, `${a.id} counted every task`);
  }
});

test('the rating report shows answer size and response time as key factors, and leaves them out when missing', () => {
  const base = { id: 'x', grade: 'A', score: 95, gradedAt: new Date().toISOString(), adapter: 'mcp', tasks: [], history: [] };
  const names = (a) => ratingFactors(a).map((f) => f.name);
  assert.ok(!names(base).includes('Answer size'));
  assert.ok(!names(base).includes('Response time'));
  const f = ratingFactors({ ...base, answerSize: { tokens: 9978, tasks: 8 }, answerMs: 2300 });
  const size = f.find((x) => x.name === 'Answer size');
  assert.equal(size.result, 'About 10,000 tokens');
  assert.equal(size.assess, 'watch');
  const time = f.find((x) => x.name === 'Response time');
  assert.equal(time.result, '2.3 seconds');
  assert.equal(time.assess, 'strength');
});
