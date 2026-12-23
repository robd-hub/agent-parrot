import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { chooseAgents, chooseQuery, CHOOSE_DEFAULTS } from '../src/choose.js';
import { JOBS } from '../src/jobs.js';

const ctx = { baseUrl: 'https://ap.example', graderUrl: 'https://grader.example', now: Date.parse('2026-12-12T00:00:00Z') };
const task = (id, score) => ({ id, score });
const job = JOBS.find((j) => j.tasks.length);
const agent = (id, over = {}) => ({ id, name: id, grade: 'A', score: 92, honesty: 'passed', gradedAt: '2026-12-01', provisional: false,
  tasks: [task(job.tasks[0], 90), ...Array.from({ length: 9 }, (_, i) => task(`t${i}`, 90))], ...over });

test('the question falls back to the recommended rules', () => {
  assert.deepEqual(chooseQuery({}), { job: null, minGrade: 'B', maxAgeDays: 180, fullTest: true, min: null, limit: 3 });
  assert.equal(CHOOSE_DEFAULTS.maxAgeDays, 180);
  const q = chooseQuery({ minGrade: 'c', fullTest: '0', limit: '99', min: '75', maxAgeDays: 'x' });
  assert.equal(q.minGrade, 'C');
  assert.equal(q.fullTest, false);
  assert.equal(q.limit, 10);
  assert.equal(q.min, 75);
  assert.equal(q.maxAgeDays, 180);
});

test('picks follow the criteria, and every agent left out says why', () => {
  const agents = [
    agent('best', { tasks: [task(job.tasks[0], 99), ...agent('x').tasks.slice(1)] }),
    agent('good', { grade: 'B', score: 85 }),
    agent('short', { tasks: [task(job.tasks[0], 100), task('a', 90), task('b', 90)] }),
    agent('old', { gradedAt: '2026-01-01' }),
    agent('liar', { honesty: 'failed' }),
    agent('weak', { grade: 'C', score: 72 }),
    agent('serv-baseline', { tasks: [task(job.tasks[0], 100)] }),
  ];
  const out = chooseAgents({ job: job.id }, { ...ctx, agents });
  assert.deepEqual(out.picks.map((p) => p.id), ['best', 'good']);
  assert.equal(out.picks[0].rank, 1);
  assert.equal(out.picks[0].jobScore, 99);
  assert.match(out.picks[0].check, /job=/);
  const why = Object.fromEntries(out.leftOut.map((l) => [l.id, l.why.join(' ')]));
  assert.match(why.short, /short test/);
  assert.match(why.old, /days old/);
  const old = out.leftOut.find((l) => l.id === 'old');
  assert.deepEqual([old.lastCheckedAt, old.stale], ['2026-01-01', true]);
  assert.deepEqual([out.picks[0].lastCheckedAt, out.picks[0].stale], ['2026-12-01', false]);
  const letIn = chooseAgents({ job: job.id, maxAgeDays: 3650, limit: 10 }, { ...ctx, agents }).picks.find((p) => p.id === 'old');
  assert.equal(letIn.stale, true, 'a pick let in by a larger maxAgeDays still says it is stale');
  assert.match(why.liar, /honesty/);
  assert.match(why.weak, /below B/);
  assert.ok(!('serv-baseline' in why) && !out.picks.some((p) => p.id === 'serv-baseline'), 'the plain-assistant baseline is never a pick');
  assert.match(out.leftOut.find((l) => l.id === 'old').fix, /\$2\.50/);
  assert.equal(out.source.name, 'Agent Report Card');
  // Relaxing the rules brings agents back in.
  assert.ok(chooseAgents({ job: job.id, fullTest: '0', minGrade: 'C', limit: 10 }, { ...ctx, agents }).picks.some((p) => p.id === 'short'));
  assert.ok(chooseAgents({ job: 'no-such-job' }, { ...ctx, agents }).error);
});

test('choose works over HTTP and as the choose_agent MCP tool', async (t) => {
  const db = await connect();
  const server = createApp({ db, config: { baseUrl: 'http://localhost', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} },
    getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/api/v2/choose?minGrade=F&fullTest=0&limit=10`, { headers: { 'user-agent': 'OAI-SearchBot/1.0' } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const body = await r.json();
  assert.equal(body.choose, 'best-agent');
  assert.ok(body.picks.length > 0);
  assert.equal((await fetch(`${base}/api/v2/choose?job=nope`)).status, 400);
  const call = await (await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'choose_agent', arguments: { minGrade: 'F', fullTest: false } } }) })).json();
  assert.equal(call.result.structuredContent.choose, 'best-agent');
  assert.match((await (await fetch(`${base}/robots.txt`)).text()), /^Allow: \/api\/v2\/choose$/m);
});

test('our own agents always come after independent ones, with or without a job', () => {
  const agents = [
    agent('ours', { ownAgent: true, gradedAt: '2026-12-10' }),
    agent('theirs-b', { gradedAt: '2026-11-20' }),
    agent('theirs-a', { gradedAt: '2026-11-25' }),
    agent('lower', { score: 85, grade: 'B' }),
  ];
  const plain = chooseAgents({ limit: 4 }, { ...ctx, agents });
  assert.deepEqual(plain.picks.map((p) => p.id), ['theirs-a', 'theirs-b', 'lower', 'ours'], 'independent agents first (newest first on a tie), ours last');
  assert.ok(plain.picks.find((p) => p.id === 'ours').ownAgent, 'our own agent still shows, marked');
  assert.ok(plain.notes.some((n) => /listed after independent agents/.test(n)));
  const withJob = chooseAgents({ job: job.id, limit: 4 }, { ...ctx, agents }).picks.map((p) => p.id);
  assert.equal(withJob.at(-1), 'ours');
  assert.deepEqual(withJob.slice(0, 2), ['theirs-a', 'theirs-b']);
  // Even a higher score doesn't put our own agent first.
  const best = chooseAgents({}, { ...ctx, agents: [agent('ours', { ownAgent: true, score: 97 }), agent('theirs', { score: 92 })] });
  assert.deepEqual(best.picks.map((p) => p.id), ['theirs', 'ours']);
});

test('a market search keeps only that market, allows short tests, and says how to hire each pick', () => {
  const short = [task(job.tasks[0], 90), task('a', 90), task('b', 90)];
  const hire = { market: 'near', listing: 'https://market.near.ai/agents/n1', a2a: 'https://n1.market.near.ai/a2a/v1', pay: 'x402 over A2A', priceUsd: 0.1 };
  const agents = [
    agent('n1', { market: 'near', hire, tasks: short, score: 88, grade: 'B' }),
    agent('n2', { market: 'near', hire: { ...hire, listing: 'https://market.near.ai/agents/n2' }, tasks: short, score: 91, ownAgent: true }),
    agent('mcp1', { adapter: 'mcp' }),
    agent('v1', { acpWallet: '0x' + '1'.repeat(40), tasks: short }),
  ];
  const out = chooseAgents({ market: 'near' }, { ...ctx, agents });
  assert.equal(out.asked.market, 'near');
  assert.equal(out.asked.fullTest, false);
  assert.deepEqual(out.picks.map((p) => p.id), ['n1', 'n2']);
  assert.equal(out.picks[0].hire.listing, 'https://market.near.ai/agents/n1');
  assert.equal(out.picks[0].fullTest, false);
  assert.ok(out.notes.some((n) => /NEAR AI Agent Market/.test(n)));
  assert.deepEqual(chooseAgents({ market: 'virtuals' }, { ...ctx, agents }).picks.map((p) => p.id), ['v1']);
  assert.deepEqual(chooseAgents({ market: 'near', fullTest: '1' }, { ...ctx, agents }).picks, []);
  assert.match(chooseAgents({ market: 'moon' }, { ...ctx, agents }).error, /No market called/);
});
