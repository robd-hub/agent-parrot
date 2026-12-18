// Selling the Full Polly Test: every figure and promise must come from the code or the grade data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTestedPage, gradeProof, SAMPLE_REPORT, testReassurance } from '../src/views.js';
import { fullTestOffer, nextSteps } from '../src/lite-check-views.js';
import { stats, allAgents } from '../src/agents.js';

test('the grade figures come from the live grade data', () => {
  const s = stats();
  const line = gradeProof();
  assert.ok(line.startsWith(`An A is hard to earn: ${s.grades.A} of ${s.count} tested agents have one`));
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
  assert.match(page, /href="\/methodology">How a grade is made/);
  assert.match(page, /class="btn gold" href="\/request">Request a Full Polly Test/);
  assert.doesNotMatch(page, /half an hour/);
});

test('a Peek result compares the Peek with the full test, by band, and says nothing when it could not check', () => {
  const row = { id: 'pk1', agent: 'https://a.example/api', agent_ref: 'mcp:com.a/x', name: 'A', result: { band: 'mixed' } };
  const offer = fullTestOffer(row);
  assert.match(offer, /class="peek-vs-full"/);
  assert.match(offer, /Your Polly Peek<\/th><th>Full Polly Test/);
  assert.match(offer, /Get a Full Polly Test \(\$2\.50\)/);
  assert.match(offer, /href="\/request\?ref=mcp%3Acom\.a%2Fx&amp;peek=pk1"/);
  assert.doesNotMatch(offer, /half an hour/);
  assert.equal(fullTestOffer({ ...row, result: { band: 'couldnt-check' } }), '');
  // A tested agent's Peek offers the $5 retest instead.
  assert.match(fullTestOffer({ ...row, agent_ref: 'cheap-first' }), /Request a retest \(\$2\.50\)/);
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

test('the example badge is the sample agent\'s real badge, in every look, and needs no claim', async () => {
  const { connect } = await import('../src/db.js');
  const { createApp } = await import('../src/routes.js');
  const { SAMPLE_BADGE_AGENT } = await import('../src/claims.js');
  const { agentById } = await import('../src/agents.js');
  const db = await connect();
  const app = createApp({ db, config: { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', linkedin: {}, google: {}, github: {} }, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const agent = agentById(SAMPLE_BADGE_AGENT);
    assert.equal(`/agents/${SAMPLE_BADGE_AGENT}`, SAMPLE_REPORT, 'the badge and the sample report card are the same agent');
    const flat = await fetch(`${base}/badge-example.svg`);
    assert.equal(flat.status, 200);
    assert.match(flat.headers.get('content-type'), /image\/svg\+xml/);
    assert.ok((await flat.text()).includes(`Polly Tested · ${agent.grade} · Squawk ${agent.score}`));
    const rosette = await (await fetch(`${base}/badge-example.svg?style=rosette`)).text();
    assert.match(rosette, /AGENT PARROT/);
    assert.ok(rosette.includes(`>${agent.grade}</text>`) && rosette.includes(`Squawk ${agent.score}`), 'the rosette shows the real grade and score');
    for (const style of ['dark', 'light']) {
      const card = await (await fetch(`${base}/badge-example.svg?style=${style}`)).text();
      assert.match(card, /AGENT PARROT/);
      assert.ok(card.includes(`Squawk ${agent.score}`));
    }
    // The real badge still needs a claim.
    assert.equal((await fetch(`${base}/badge.svg?ref=${SAMPLE_BADGE_AGENT}`)).status, 404);
  } finally { server.close(); }
});

test('the selling spots show the example badge and say a claim is needed for your own', () => {
  const html = getTestedPage({ peekOpen: true }) + fullTestOffer({ id: 'p', agent: 'https://a.example', agent_ref: '', name: 'A', result: { band: 'strong' } });
  assert.match(html, /src="\/badge-example\.svg\?style=dark"/);
  assert.match(html, /src="\/badge-example\.svg\?style=rosette"/);
  assert.match(html, /Example badges\. Claim your agent to put yours in your README/);
  assert.ok(!/Cheap First|Cloudflare/.test(html.slice(html.indexOf('badge-example'), html.indexOf('</figure>', html.indexOf('badge-example')))), 'the example is labelled as an example, not as one named agent');
});

test('"See a full report card" is a clear preview card and button, with the sample agent\'s real grade', async () => {
  const { sampleReportCard } = await import('../src/views.js');
  const a = allAgents().find((x) => `/agents/${x.id}` === SAMPLE_REPORT);
  const card = sampleReportCard();
  assert.match(card, new RegExp(`class="sample-report" href="${SAMPLE_REPORT}"`));
  assert.match(card, new RegExp(`grade-${a.grade}`));
  assert.match(card, new RegExp(`Squawk ${a.score}`));
  assert.match(card, /See a full report card/);
  const offer = fullTestOffer({ id: 'pk1', agent: 'https://a.example/api', agent_ref: '', name: 'A', result: { band: 'mixed' } });
  assert.match(offer, /class="sample-report"/);
  assert.match(nextSteps({ id: 'pk1', agent: 'x', agent_ref: '', name: 'A' }), /class="btn ghost" href="\/agents\/[^"]+">See a full report card/);
});

test('a Peek result makes the likely grade stand out', () => {
  const row = { id: 'pk1', agent: 'https://a.example/api', agent_ref: '', name: 'A' };
  assert.match(fullTestOffer({ ...row, result: { band: 'mixed' } }), /<mark class="likely-grade">C or D<\/mark>/);
  assert.match(fullTestOffer({ ...row, result: { band: 'strong' } }), /an <mark class="likely-grade">A or B<\/mark>/);
  assert.match(fullTestOffer({ ...row, result: { band: 'weak' } }), /an <mark class="likely-grade">F<\/mark>/);
});
