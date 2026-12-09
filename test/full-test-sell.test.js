// Selling the Full Polly Test: every figure and promise must come from the code or the grade data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTestedPage, gradeProof, SAMPLE_REPORT, testReassurance } from '../src/views.js';
import { fullTestOffer, nextSteps } from '../src/lite-check-views.js';
import { stats, allAgents } from '../src/agents.js';

test('the grade figures come from the live grade data', () => {
  const s = stats();
  const line = gradeProof();
  assert.ok(line.startsWith(`Only ${s.grades.A} of ${s.count} tested agents have an A`));
  if (s.honestyFailed.length) assert.match(line, new RegExp(`${s.honestyFailed.length} got caught making something up`));
});

test('the sample report card is a real tested agent', () => {
  const id = SAMPLE_REPORT.split('/').pop();
  assert.ok(allAgents().some((a) => a.id === id));
});

test('Get Polly Tested sells the full test with the figures, a sample and the reassurance line', () => {
  const page = getTestedPage({ peekOpen: true });
  assert.ok(page.includes(gradeProof().replace(/'/g, '&#39;')) || page.includes(gradeProof()));
  assert.match(page, new RegExp(`href="${SAMPLE_REPORT}"`));
  assert.match(page, /Polly checks it can reach your agent before you pay/);
  assert.match(page, /href="\/methodology#money">Money never buys a grade/);
  assert.match(page, /class="btn gold" href="\/request">Request a Full Polly Test/);
  assert.doesNotMatch(page, /half an hour/);
});

test('a Peek result compares the Peek with the full test, by band, and says nothing when it could not check', () => {
  const row = { id: 'pk1', agent: 'https://a.example/api', agent_ref: 'mcp:com.a/x', name: 'A', result: { band: 'mixed' } };
  const offer = fullTestOffer(row);
  assert.match(offer, /class="peek-vs-full"/);
  assert.match(offer, /Your Polly Peek<\/th><th>Full Polly Test/);
  assert.match(offer, /Get a Full Polly Test \(\$10\)/);
  assert.match(offer, /href="\/request\?ref=mcp%3Acom\.a%2Fx&amp;peek=pk1"/);
  assert.doesNotMatch(offer, /half an hour/);
  assert.equal(fullTestOffer({ ...row, result: { band: 'couldnt-check' } }), '');
  // A tested agent's Peek offers the $5 retest instead.
  assert.match(fullTestOffer({ ...row, agent_ref: 'cheap-first' }), /Request a retest \(\$5\)/);
});

test('the "What next?" card sells the full test with true points and a sample report', () => {
  const html = nextSteps({ id: 'pk1', agent: 'https://a.example/api', agent_ref: '', name: 'A' });
  assert.match(html, /class="next-full"/);
  assert.match(html, /findings report once you claim it/);
  assert.match(html, new RegExp(`href="${SAMPLE_REPORT}"`));
  assert.match(html, /Cost Check \(\$19\)/);
});

test('the reassurance line only promises USDC where USDC is taken', () => {
  assert.match(testReassurance(), /Card or USDC on Base/);
  assert.doesNotMatch(testReassurance({ usdc: false }), /USDC/);
});
