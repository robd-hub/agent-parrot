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
  return { db, base, get, post, close: () => server.close() };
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

// ---- Stage 2: receipts ----
import { canonical, signingKey, verifyReceipt, stepFrom, adminChainsPage } from '../src/chain-receipts.js';

const fp = (c) => `sha256:${c.repeat(64)}`;
let keyNo = 0;
async function withKey(app) {
  const { newKey, hashKey } = await import('../src/api-keys.js');
  const raw = newKey();
  await app.db.apiKeys.create({ id: `k${++keyNo}${Date.now()}`, memberId: null, keyHash: hashKey(raw), prefix: raw.slice(0, 10), label: 'test' });
  return raw;
}

test('receipts are signed over sorted JSON, and a changed receipt fails the check', () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), '{"a":[{"c":3,"d":2}],"b":1}');
  const k = signingKey({ sessionSecret: 'x' });
  assert.equal(signingKey({ sessionSecret: 'x' }).keyId, k.keyId, 'the derived key is stable');
  assert.notEqual(signingKey({ sessionSecret: 'y' }).keyId, k.keyId);
  assert.equal(signingKey({ sessionSecret: 'x', chainsSigningKey: 'ab'.repeat(32) }).keyId.length, 16);
});

test('a step must send fingerprints, never content', () => {
  assert.match(stepFrom({ step: 1, agent: 'coder', input: 'the whole document' }).error, /fingerprint/);
  assert.match(stepFrom({ step: 0, agent: 'coder' }).error, /step/);
  assert.match(stepFrom({ step: 2, parent: 2, agent: 'coder' }).error, /parent/);
  assert.equal(stepFrom({ step: 2, parent: 1, agent: 'coder', input: fp('a'), output: fp('b'), ms: 10, costUsd: 0.01 }).error, undefined);
});

test('recording is off until the organiser opens it, and needs a free key', async () => {
  const app = await start();
  try {
    assert.equal((await app.post('/api/chains', { job: 'x' })).status, 401);
    const key = await withKey(app);
    const off = await app.post('/api/chains', { job: 'x' }, { 'x-api-key': key });
    assert.equal(off.status, 503);
    assert.match((await app.get('/trust-chains')).body, /Being built/);
  } finally {
    app.close();
  }
});

test('a chain is opened, steps are recorded with grade snapshots, and the closed receipt is signed', async () => {
  const app = await start();
  try {
    await app.db.settings.set('chains_receipts_open', '1');
    const key = await withKey(app);
    const other = await withKey(app);
    const a = outside((x) => Number(x.score) >= 60);
    const opened = await app.post('/api/chains', { job: 'Research report', steps: [{ agent: a.id }, { agent: a.id }] }, { 'x-api-key': key, origin: 'https://builder.example' });
    assert.equal(opened.status, 201);
    assert.match(opened.body.id, /^ch_/);
    assert.equal(opened.body.header, `Polly-Chain: ${opened.body.id}; step=1`);
    assert.equal(typeof opened.body.planCheck.score, 'number');
    const id = opened.body.id;

    const s1 = await app.post(`/api/chains/${id}/steps`, { step: 1, agent: a.id, input: fp('a'), output: fp('b'), ms: 1200, costUsd: 0.02 }, { 'x-api-key': key });
    assert.equal(s1.status, 201);
    assert.equal(s1.body.stepScore, Number(a.score));
    // Another agent in the chain records the next step with its own key.
    const s2 = await app.post(`/api/chains/${id}/steps`, { step: 2, parent: 1, agent: 'https://untested.example/x', input: fp('b'), output: fp('c') }, { 'x-api-key': other });
    assert.equal(s2.status, 201);
    assert.equal(s2.body.chainSoFar.verdict, 'not-fully-tested');
    assert.equal((await app.post(`/api/chains/${id}/steps`, { step: 2, agent: a.id }, { 'x-api-key': key })).status, 409, 'a step number is recorded once');
    assert.equal((await app.post(`/api/chains/${id}/steps`, { step: 3, agent: a.id, output: 'raw text' }, { 'x-api-key': key })).status, 400);

    assert.equal((await app.post(`/api/chains/${id}/close`, {}, { 'x-api-key': other })).status, 403, 'only the opener closes it');
    const closed = await app.post(`/api/chains/${id}/close`, {}, { 'x-api-key': key });
    assert.equal(closed.body.status, 'done');
    assert.equal(closed.body.steps.length, 2);
    assert.equal(closed.body.steps[0].gradeThen, Number(a.score));
    assert.equal(closed.body.steps[0].selfReported, true);
    assert.equal(closed.body.chain.verdict, 'not-fully-tested');
    assert.equal((await app.post(`/api/chains/${id}/steps`, { step: 3, agent: a.id }, { 'x-api-key': key })).status, 409, 'closed chains take no more steps');

    const pub = (await app.get('/api/chains/key')).body.publicKey;
    const receipt = (await app.get(`/api/chains/${id}`)).body;
    assert.equal(verifyReceipt(receipt, pub), true);
    assert.equal(verifyReceipt({ ...receipt, job: 'Changed' }, pub), false);
    assert.doesNotMatch(JSON.stringify(receipt), /Polly|Parrot|Squawk/, 'parrot names stay on this site');
    assert.doesNotMatch(JSON.stringify(receipt), /raw text/);

    const page = await app.get(`/r/${id}`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex');
    assert.match(page.body, /Chain receipt/);
    assert.equal((await app.get('/r/ch_nope')).status, 404);
    assert.match((await app.get('/robots.txt')).body, /Disallow: \/r\//);
    assert.match((await app.get('/trust-chains')).body, /Live, early/);
  } finally {
    app.close();
  }
});

test('the admin page shows the switch and the counts', () => {
  const html = adminChainsPage({ open: false, stats: { chains: 2, done: 1, steps: 5, builders: 1 }, recent: [], keyId: 'abc', ownKey: false });
  assert.match(html, /Open receipts to builders/);
  assert.doesNotMatch(html, /checked>/);
  assert.match(html, /derived from SESSION_SECRET/);
});

// ---- Stage 3: MCP tools and the SDK ----
import { TrustChains, fingerprint, chainHeader, parseChainHeader } from '../sdk/agentparrot-trust/index.js';

test('the chain tools work over MCP: plan without a key, record with one', async () => {
  const app = await start();
  try {
    const a = outside((x) => Number(x.score) >= 60);
    const mcp = (method, params, headers = {}) => app.post('/mcp', { jsonrpc: '2.0', id: 1, method, params }, headers);
    const plan = await mcp('tools/call', { name: 'plan_chain', arguments: { steps: [{ agent: a.id }, { agent: a.id, handoff: 'tweak' }] } });
    assert.equal(plan.body.result.structuredContent.check, 'chain-check');
    assert.equal(typeof plan.body.result.structuredContent.chain.score, 'number');
    assert.equal((await mcp('tools/call', { name: 'plan_chain', arguments: { steps: [] } })).body.result.isError, true);
    const noKey = (await mcp('tools/call', { name: 'open_chain', arguments: {} })).body.result;
    assert.equal(noKey.isError, true);
    assert.match(noKey.content[0].text, /X-API-Key/);
    assert.match(noKey.content[0].text, /free: get one at https?:\/\/[^ ]+\/api-keys/, 'says where the free key comes from');
    assert.match((await mcp('tools/call', { name: 'record_step', arguments: { chain_id: 'ch_x', step: 1, agent: a.id } })).body.result.content[0].text, /\/api-keys/);
    assert.match((await mcp('tools/call', { name: 'chain_receipt', arguments: { chain_id: 'ch_x', close: true } })).body.result.content[0].text, /free at https?:\/\/[^ ]+\/api-keys/);

    await app.db.settings.set('chains_receipts_open', '1');
    const key = await withKey(app);
    const opened = (await mcp('tools/call', { name: 'open_chain', arguments: { job: 'MCP job' } }, { 'x-api-key': key })).body.result.structuredContent;
    assert.match(opened.id, /^ch_/);
    const rec = await mcp('tools/call', { name: 'record_step', arguments: { chain_id: opened.id, step: 1, agent: a.id, output: fp('d') } }, { 'x-api-key': key });
    assert.equal(rec.body.result.structuredContent.recorded, 1);
    const receipt = (await mcp('tools/call', { name: 'chain_receipt', arguments: { chain_id: opened.id, close: true } }, { 'x-api-key': key })).body.result.structuredContent;
    assert.equal(receipt.status, 'done');
    assert.equal(receipt.steps.length, 1);
  } finally {
    app.close();
  }
});

test('the SDK plans, records and verifies a receipt end to end', async () => {
  const app = await start();
  try {
    await app.db.settings.set('chains_receipts_open', '1');
    const key = await withKey(app);
    const a = outside((x) => Number(x.score) >= 60);
    const tc = new TrustChains({ apiKey: key, baseUrl: app.base });
    const plan = await tc.planChain([{ agent: a.id }], { job: 'SDK job' });
    assert.equal(plan.chain.verdict, 'pass');
    const chain = await tc.openChain({ job: 'SDK job' });
    assert.deepEqual(parseChainHeader(chainHeader(chain.id, 2)), { chainId: chain.id, step: 2 });
    const f = await fingerprint('hello');
    assert.equal(f, 'sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    await tc.recordStep(chain.id, { step: 1, agent: a.id, input: f, output: await fingerprint('world') });
    const receipt = await tc.receipt(chain.id, { close: true });
    assert.equal(await tc.verify(receipt), true);
    assert.equal(await tc.verify({ ...receipt, status: 'open' }), false);
    await assert.rejects(new TrustChains({ baseUrl: app.base }).openChain({}), (e) => e.status === 401);
  } finally {
    app.close();
  }
});

test('the spec page shows the drop-in example and the MCP tools as live', async () => {
  const app = await start();
  try {
    const page = (await app.get('/trust-chains')).body;
    assert.match(page, /agentparrot-trust/);
    assert.match(page, /npm i agentparrot-trust/);
    assert.match(page, /open_chain/);
  } finally {
    app.close();
  }
});

test('npm client package is ready to publish: MIT licence file included, repo link set', async () => {
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(new URL('../sdk/agentparrot-trust/package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.name, 'agentparrot-trust');
  assert.equal(pkg.license, 'MIT');
  assert.ok(pkg.files.includes('LICENSE'));
  assert.equal(pkg.repository.directory, 'sdk/agentparrot-trust');
  const lic = await readFile(new URL('../sdk/agentparrot-trust/LICENSE', import.meta.url), 'utf8');
  assert.match(lic, /MIT License/);
});

test('MCP Registry listing: right name, address and tools, no parrot names', async () => {
  const { readFile } = await import('node:fs/promises');
  const s = JSON.parse(await readFile(new URL('../registry/server.json', import.meta.url), 'utf8'));
  assert.match(s.name, /^io\.github\.robd-hub\//);
  assert.ok(s.description.length <= 100);
  assert.equal(s.remotes[0].url, 'https://agentparrot.app/mcp');
  assert.equal(s.remotes[0].headers[0].isRequired, false);
  assert.doesNotMatch(s.title + s.description + s.name, /Polly|Parrot|Squawk/i);
});
