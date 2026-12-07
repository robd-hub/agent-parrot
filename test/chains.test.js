import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { checkChain, chainResult, planError, refQuery, scoreStep, CAP, MAX_STEPS } from '../src/chains.js';
import { workedExample } from '../src/chain-views.js';
import { JOBS, rankJob } from '../src/jobs.js';

const DAY = 864e5;
const at = (agent, days) => new Date(agent.gradedAt).getTime() + days * DAY;
const pick = (fn) => allAgents().find(fn);
const outside = (fn = () => true) => pick((a) => !a.ownAgent && a.honesty !== 'failed' && fn(a));

export async function start(config = {}) {
  const db = await connect();
  const cfg = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {}, ...config };
  const server = createApp({ db, config: cfg, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const read = async (res) => ({ status: res.status, headers: res.headers, body: (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : await res.text() });
  const get = async (path, headers = {}) => read(await fetch(base + path, { headers }));
  const post = async (path, body, headers = {}) => read(await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
  return { db, get, post, close: () => server.close() };
}

test('the worked example on the spec page matches the design doc: 67.5, caution, weakest step 2', () => {
  const ex = workedExample();
  assert.deepEqual(ex.rows.map((r) => r.score), [88, 70.3, 81.9]);
  assert.equal(ex.score, 67.5);
  assert.equal(ex.verdict, 'caution');
  assert.equal(ex.weakest.step, 2);
});

test('a step ref can be our id, a web address, an MCP name or an ERC-8004 id', () => {
  assert.deepEqual(refQuery('coder'), { id: 'coder' });
  assert.deepEqual(refQuery('https://x.example/a'), { url: 'https://x.example/a' });
  assert.deepEqual(refQuery('mcp:io.github.a/b'), { mcp: 'io.github.a/b' });
  assert.deepEqual(refQuery('erc8004:8453:7'), { erc8004: '8453:7' });
  assert.deepEqual(refQuery({ id: 'coder', junk: 1 }), { id: 'coder' });
});

test('a step scores grade x age x handoff, with the hard cap at 40', () => {
  const a = outside((x) => Number(x.score) > 60);
  const fresh = scoreStep({ agent: a.id }, 1, { now: at(a, 10) });
  assert.equal(fresh.score, Number(a.score));
  assert.equal(fresh.working.gradeFrom, 'overall');
  assert.equal(scoreStep({ agent: a.id }, 1, { now: at(a, 100) }).score, Math.round(Number(a.score) * 0.95 * 10) / 10);
  assert.equal(scoreStep({ agent: a.id }, 1, { now: at(a, 200) }).score, Math.round(Number(a.score) * 0.85 * 10) / 10);
  assert.equal(scoreStep({ agent: a.id, handoff: 'tweak' }, 1, { now: at(a, 10) }).score, Math.round(Number(a.score) * 0.9 * 10) / 10);
  assert.equal(scoreStep({ agent: a.id, handoff: 'no-fit' }, 1, { now: at(a, 10) }).score, CAP);
  assert.equal(scoreStep({ agent: a.id, down: true }, 1, { now: at(a, 10) }).score, CAP);
});

test('a job uses the per-job score when the agent did that job', () => {
  const job = JOBS.find((j) => rankJob(j).some((r) => !r.agent.ownAgent && !r.baseline));
  const row = rankJob(job).find((r) => !r.agent.ownAgent && !r.baseline);
  const s = scoreStep({ agent: row.agent.id, job: job.id }, 1, { now: at(row.agent, 1) });
  assert.equal(s.working.gradeFrom, 'job');
  assert.equal(s.working.grade, row.score);
});

test('failed honesty checks cap a step', () => {
  const liar = pick((x) => x.honesty === 'failed' && !x.ownAgent);
  if (!liar) return;
  assert.ok(scoreStep({ agent: liar.id }, 1, { now: at(liar, 1) }).score <= CAP);
});

test('the chain is the weakest step trimmed 2% per extra step', () => {
  const steps = [{ step: 1, status: 'scored', score: 88 }, { step: 2, status: 'scored', score: 70.3 }, { step: 3, status: 'scored', score: 81.9 }];
  const r = chainResult(steps);
  assert.equal(r.score, 67.5);
  assert.equal(r.verdict, 'caution');
  assert.equal(r.weakestStep, 2);
  assert.equal(chainResult([{ step: 1, status: 'scored', score: 70 }]).verdict, 'pass');
  assert.equal(chainResult([{ step: 1, status: 'scored', score: 49.9 }]).verdict, 'fail');
});

test('an untested step means no number for the chain, and it is named', () => {
  const a = outside();
  const out = checkChain({ steps: [{ agent: a.id }, { agent: 'https://nobody-tested-this.example/agent' }] }, { now: at(a, 1) });
  assert.equal(out.chain.score, null);
  assert.equal(out.chain.verdict, 'not-fully-tested');
  assert.deepEqual(out.chain.untestedSteps, [2]);
  assert.equal(out.stepResults[1].score, null);
});

test('our own agents are not judged and the chain is labelled partly checked', () => {
  const own = pick((x) => x.ownAgent);
  const a = outside();
  const out = checkChain({ steps: [{ agent: a.id }, { agent: own.id }] }, { now: at(a, 1) });
  assert.equal(out.stepResults[1].status, 'not-judged');
  assert.equal(out.stepResults[1].score, null);
  assert.equal(out.chain.partlyChecked, true);
  assert.equal(typeof out.chain.score, 'number');
  assert.equal(checkChain({ steps: [{ agent: own.id }] }).chain.verdict, 'not-judged');
});

test('plans are checked for shape', () => {
  assert.match(planError(null), /steps/);
  assert.match(planError({ steps: [] }), /at least one/);
  assert.match(planError({ steps: Array(MAX_STEPS + 1).fill({ agent: 'coder' }) }), /up to/);
  assert.match(planError({ steps: [{}] }), /needs an "agent"/);
  assert.match(planError({ steps: [{ agent: 'coder', handoff: 'maybe' }] }), /handoff/);
  assert.equal(planError({ steps: [{ agent: 'coder' }] }), null);
});

test('/trust-chains is a public draft spec in the sitemap, without Stripe in the copy', async () => {
  const app = await start();
  try {
    const page = await app.get('/trust-chains');
    assert.equal(page.status, 200);
    assert.match(page.body, /Polly Trust Chains/);
    assert.match(page.body, /Draft spec/);
    assert.match(page.body, /Polly-Chain: &lt;chain id&gt;; step=&lt;n&gt;/);
    assert.match(page.body, /67\.5/);
    assert.doesNotMatch(page.body, /stripe/i);
    assert.match((await app.get('/sitemap-pages.xml')).body, /\/trust-chains</);
    assert.match((await app.get('/check')).body, /href="\/trust-chains"/);
  } finally {
    app.close();
  }
});

// ---- Stage 1: the plan check ----
test('POST /api/chains/check scores a plan, from any website, and saves nothing', async () => {
  const app = await start();
  try {
    const a = outside((x) => Number(x.score) >= 60);
    const res = await app.post('/api/chains/check', { job: 'Research report', steps: [{ agent: a.id, label: 'Find sources' }, { agent: a.id, handoff: 'tweak' }] }, { origin: 'https://someone-else.example' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.body.check, 'chain-check');
    assert.equal(res.body.saved, false);
    assert.equal(res.body.early, true);
    assert.equal(res.body.steps.length, 2);
    assert.equal(res.body.steps[0].label, 'Find sources');
    assert.equal(typeof res.body.chain.score, 'number');
    assert.equal(res.body.source.name, 'Agent Report Card');
    assert.doesNotMatch(JSON.stringify(res.body), /Polly|Parrot|Squawk/, 'parrot names stay on this site');
  } finally {
    app.close();
  }
});

test('the plan check refuses a bad plan, and a caller cannot mark steps down or checked', async () => {
  const app = await start();
  try {
    assert.equal((await app.post('/api/chains/check', { steps: [] })).status, 400);
    assert.equal((await app.post('/api/chains/check', { steps: [{ agent: 'coder', handoff: 'meh' }] })).status, 400);
    assert.equal((await app.get('/api/chains/check')).status, 405);
    const a = outside((x) => Number(x.score) > 60);
    const res = await app.post('/api/chains/check', { steps: [{ agent: a.id, down: true, workCheck: 'fail' }] });
    assert.ok(res.body.steps[0].score > 40);
  } finally {
    app.close();
  }
});

test('a tested agent found down at its last health check is capped at 40', async () => {
  const app = await start();
  try {
    const a = outside((x) => Number(x.score) > 60);
    const down = { testedDown: async (ids) => ids.filter((id) => id === a.id) };
    const { withHealth } = await import('../src/chain-routes.js');
    const plan = await withHealth({ steps: [{ agent: a.id }] }, { chains: down });
    assert.equal(plan.steps[0].down, true);
    assert.equal(checkChain(plan).stepResults[0].score, CAP);
  } finally {
    app.close();
  }
});

test('/trust-chains/check is a form that shows the answer, and /hire links to it', async () => {
  const app = await start();
  try {
    const a = outside();
    const empty = await app.get('/trust-chains/check');
    assert.equal(empty.status, 200);
    assert.match(empty.body, /Check the chain/);
    const page = await app.get(`/trust-chains/check?agent=${encodeURIComponent(a.id)}&agent=&other=&other=${encodeURIComponent('https://untested.example/x')}`);
    assert.match(page.body, /Not fully tested/);
    assert.match(page.body, /Nothing was saved/);
    assert.match((await app.get('/hire')).body, /href="\/trust-chains\/check"/);
    assert.match((await app.get('/robots.txt')).body, /Disallow: \/trust-chains\/check/);
    assert.match((await app.get('/trust-chains')).body, /Live, early/);
  } finally {
    app.close();
  }
});
