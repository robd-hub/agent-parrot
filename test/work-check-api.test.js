import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTypedData, keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { JOB_TYPES, SIGNING_DOMAIN, SIGNING_TYPES, jobFrom, recordCounts } from '../src/work-check-api.js';
import { workerKey } from '../src/work-checks.js';

// A throwaway test key (never used anywhere else).
const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const SIGNER = privateKeyToAccount(KEY).address;
const BUYER_WALLET = '0x1111111111111111111111111111111111111111';
const WORKER_WALLET = '0x2222222222222222222222222222222222222222';
const base = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {},
  x402Facilitator: 'https://facilitator.example', contactEmail: 'rob@example.com' };
const READY = { ...base, pairSecret: 'p'.repeat(32), x402PayTo: '0x57dE743368Ef3cf200ea6295Ab4981C8784a1054', workCheckKey: KEY, workCheckUsd: 0.25 };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const job = (over = {}) => ({
  jobType: 'docs-answer', ref: 'acp-1', usd: 2, buyer: BUYER_WALLET, worker: 'https://docs-agent.example.com/mcp/',
  question: 'How do I set a request timeout with fetch?', docs: 'AbortSignal.timeout(ms) returns a signal that aborts after ms.',
  criteria: 'Uses AbortSignal.timeout passed as the signal option.', answer: 'Pass { signal: AbortSignal.timeout(5000) } to fetch.', ...over,
});
const payment = (from = BUYER_WALLET) => Buffer.from(JSON.stringify({ x402Version: 1, scheme: 'exact', network: 'base', payload: { signature: '0xsig', authorization: { from, to: READY.x402PayTo, value: '250000' } } })).toString('base64');
const sure = (verdict = 'pass') => ({ status: 'ok', verdict, final: true, judges: [{ model: 'judge-a', score: 91, summary: '' }, { model: 'judge-b', score: 94, summary: '' }], reasons: ['Both judges passed the work.'], fullCheck: { full: false, why: [] } });
const unsure = { status: 'ok', verdict: 'pass', final: false, judges: [{ model: 'judge-a', score: 90, summary: '' }, { model: 'judge-b', score: 88, summary: '' }], reasons: [], fullCheck: { full: true, why: ['Jobs of $5 or more get the full check.'] } };

// A pretend grader and x402 facilitator.
function world({ grader = [sure()], valid = true, settles = true } = {}) {
  const calls = { pair: [], verify: 0, settle: 0, emails: [] };
  const fetchFn = async (url, init) => {
    const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (url === 'https://grader.example/api/pair/') {
      calls.pair.push(JSON.parse(init.body));
      const r = grader[Math.min(calls.pair.length - 1, grader.length - 1)];
      if (r === 'down') throw new Error('down');
      return json(r);
    }
    if (url === 'https://facilitator.example/verify') {
      calls.verify++;
      return json(valid ? { isValid: true } : { isValid: false, invalidReason: 'insufficient_funds' });
    }
    if (url === 'https://facilitator.example/settle') {
      calls.settle++;
      return json(settles ? { success: true, transaction: '0xtx', network: 'base', payer: BUYER_WALLET } : { success: false, errorReason: 'nope' });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const sendEmail = async (m) => calls.emails.push(m);
  return { fetchFn, sendEmail, calls };
}

async function start(config, w, clock = { t: new Date('2026-12-08T10:00:00Z') }) {
  const db = await connect();
  const server = createApp({ db, config, fetchFn: w.fetchFn, sendEmail: w.sendEmail, now: () => clock.t, getHeadlines: async () => [], writeStories: null }).listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const send = (body, pay = payment()) => fetch(`${url}/api/work-check`, { method: 'POST', headers: { 'content-type': 'application/json', ...(pay ? { 'X-PAYMENT': pay } : {}) }, body: JSON.stringify(body) });
  const form = (path, body) => fetch(`${url}${path}`, { method: 'POST', headers: { ...admin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), redirect: 'manual' });
  return { db, url, send, form, clock, close: () => server.close() };
}
// Opens the service charging the fee, as the paid tests need. Free mode has its own test.
const open = async (s, extra = { charge: '1' }) => assert.equal((await s.form('/admin/work-checks/service', { open: '1', ...extra })).status, 303);

test('the paid service is shut by default, and cannot open until everything it needs is set', async (t) => {
  const w = world();
  const s = await start(base, w);
  t.after(s.close);
  assert.equal((await (await fetch(`${s.url}/api/work-check`)).json()).open, false);
  assert.equal((await s.send(job())).status, 503);
  assert.equal((await fetch(`${s.url}/work-check`)).status, 401);
  assert.match(await (await fetch(`${s.url}/work-check`, { headers: admin })).text(), /Preview: the paid service is not open yet/);
  const page = await (await s.form('/admin/work-checks/service', { open: '1' })).text();
  assert.match(page, /can&#39;t open yet|can't open yet/);
  assert.match(page, /WORK_CHECK_SIGNING_KEY/);
  assert.equal((await s.send(job())).status, 503);
  assert.equal(w.calls.pair.length + w.calls.verify, 0);
});

test('set up but not opened by Rob, it still refuses work', async (t) => {
  const s = await start(READY, world());
  t.after(s.close);
  assert.equal((await s.send(job())).status, 503);
  await open(s);
  const info = await (await fetch(`${s.url}/api/work-check`)).json();
  assert.equal(info.open, true);
  assert.equal(info.signer, SIGNER);
  assert.equal((await fetch(`${s.url}/work-check`)).status, 200);
});

test('asks for payment last, and only for a job it would take', async (t) => {
  const w = world();
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  assert.equal((await s.send(job({ jobType: 'code-review' }), null)).status, 400);
  assert.equal((await s.send(job({ usd: 30 }), null)).status, 400);
  assert.deepEqual(await (await s.send(job({ answer: '' }), null)).json(), { field: 'answer', error: 'Paste the work to check.' });
  const own = allAgents().find((a) => a.ownAgent);
  assert.equal((await s.send(job({ worker: own.id }), null)).status, 409);
  const r = await s.send(job(), null);
  assert.equal(r.status, 402);
  const body = await r.json();
  assert.equal(body.accepts[0].maxAmountRequired, '250000');
  assert.equal(body.accepts[0].resource, 'https://agentparrot.example/api/work-check');
  assert.equal(w.calls.verify + w.calls.pair.length, 0);
});

test('never takes payment from the agent being checked', async (t) => {
  const w = world();
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const r = await s.send(job({ worker: WORKER_WALLET }), payment(WORKER_WALLET.toUpperCase().replace('0X', '0x')));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /never take payment from the agent we check/);
  assert.equal(w.calls.verify + w.calls.settle + w.calls.pair.length, 0);
});

test('a bad payment is turned down before any judge runs', async (t) => {
  const w = world({ valid: false });
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const r = await s.send(job());
  assert.equal(r.status, 402);
  assert.match((await r.json()).error, /insufficient_funds/);
  assert.equal(w.calls.settle + w.calls.pair.length, 0);
  assert.equal((await s.db.workChecks.recent()).length, 0);
});

test('a clear result comes back signed, and is safe to release once the objection window closes', async (t) => {
  const w = world();
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const r = await s.send(job());
  assert.equal(r.status, 200);
  assert.ok(r.headers.get('x-payment-response'));
  const c = await r.json();
  assert.equal(c.verdict, 'pass');
  assert.equal(c.stage, 'window');
  assert.equal(c.safeToRelease, false);
  assert.match(c.note, /evidence, not a guarantee/);
  // The judges got our rubric and the documentation, and the job's own fields.
  assert.match(w.calls.pair[0].criteria, /^This is an answer to a documentation question/);
  assert.match(w.calls.pair[0].criteria, /Agreed pass criteria:\nUses AbortSignal\.timeout/);
  assert.match(w.calls.pair[0].task, /AbortSignal\.timeout\(ms\) returns a signal/);
  // The signature checks out, and its hashes are of exactly what the buyer sent.
  const sig = c.signed;
  assert.equal(sig.signer, SIGNER);
  const message = { ...sig.message, objectionEnds: BigInt(sig.message.objectionEnds) };
  assert.equal(await verifyTypedData({ address: SIGNER, domain: SIGNING_DOMAIN, types: SIGNING_TYPES, primaryType: 'WorkCheck', message, signature: sig.signature }), true);
  assert.equal(sig.message.deliverable, keccak256(toBytes(job().answer)));
  assert.equal(sig.message.jobRef, keccak256(toBytes('acp-1')));
  assert.equal(sig.message.verdict, 1);
  assert.equal(sig.message.objectionEnds, String(Date.parse('2026-12-08T12:00:00Z') / 1000));
  // The record keeps who paid.
  const [row] = await s.db.workChecks.recent();
  assert.equal(row.source, 'api');
  assert.equal(row.payer, BUYER_WALLET);
  assert.equal(row.worker_key, 'docs-agent.example.com/mcp');
  // A second job with the same reference is refused before payment.
  assert.equal((await s.send(job(), null)).status, 409);
  s.clock.t = new Date('2026-12-08T12:00:01Z');
  const later = await (await fetch(c.status.replace('https://agentparrot.example', s.url))).json();
  assert.equal(later.stage, 'settled');
  assert.equal(later.safeToRelease, true);
  assert.equal(later.signed.signature, sig.signature);
});

test('bigger jobs and close calls wait for a person, who is emailed; the verdict is signed once recorded', async (t) => {
  const w = world({ grader: [unsure] });
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const r = await s.send(job({ usd: 8 }));
  assert.equal(r.status, 202);
  const c = await r.json();
  assert.equal(c.verdict, 'needs-human');
  assert.equal(c.signed, null);
  assert.deepEqual(c.whyHuman, ['Jobs of $5 or more get the full check.']);
  assert.equal(w.calls.emails.length, 1);
  assert.equal(w.calls.emails[0].to, 'rob@example.com');
  const adminPage = await (await fetch(`${s.url}/admin/work-checks`, { headers: admin })).text();
  assert.match(adminPage, /Record your review/);
  assert.match(adminPage, /Paid check \(\$0\.25\)/);
  assert.equal((await s.form(`/admin/work-checks/${c.id}/full`, { verdict: 'fail', note: 'Uses a made-up timeout option.' })).status, 200);
  const after = await (await fetch(`${s.url}/api/work-check/${c.id}`)).json();
  assert.equal(after.verdict, 'fail');
  assert.equal(after.humanReviewed, true);
  assert.equal(after.signed.message.verdict, 2);
});

test('if the judges cannot run after payment, the job is kept for a person', async (t) => {
  const w = world({ grader: ['down'] });
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const r = await s.send(job());
  assert.equal(r.status, 202);
  assert.match((await r.json()).whyHuman[0], /judges could not run/);
  assert.equal(w.calls.settle, 1);
});

test("an agent's page shows its record only when Rob makes it public, and only verdicts that stand", async (t) => {
  const w = world({ grader: [sure('pass'), sure('fail')] });
  const s = await start(READY, w);
  t.after(s.close);
  await open(s);
  const agent = allAgents().find((a) => !a.ownAgent && (a.url || a.endpoint));
  await s.send(job({ worker: agent.url || agent.endpoint }));
  await s.send(job({ ref: 'acp-2', worker: agent.id }));
  const page = async () => (await fetch(`${s.url}/agents/${encodeURIComponent(agent.id)}`)).text();
  assert.doesNotMatch(await page(), /Independent work checks/);
  await s.form('/admin/work-checks/service', { open: '1', charge: '1', record: '1' });
  assert.doesNotMatch(await page(), /Independent work checks/, 'nothing has settled yet');
  s.clock.t = new Date('2026-12-08T13:00:00Z');
  const html = await page();
  assert.match(html, /Independent work checks/);
  assert.match(html, /1 passed<\/strong> and <strong>1 failed<\/strong> of 2 paid jobs/);
});

test('helpers: job building, worker keys and counts', () => {
  assert.equal(jobFrom({ jobType: 'docs-answer', question: 'x'.repeat(JOB_TYPES['docs-answer'].limits.question + 1) }).field, 'question');
  assert.equal(jobFrom({ question: 'short' }).field, 'question');
  assert.equal(workerKey('https://WWW.Example.com/a/'), 'example.com/a');
  assert.equal(workerKey(' 0xABC '), '0xabc');
  const now = new Date('2026-12-09T00:00:00Z');
  const rows = [
    { final_verdict: 'pass', window_ends: '2026-12-08T00:00:00Z', created_at: '2026-12-07T22:00:00Z' },
    { final_verdict: 'fail', window_ends: '2026-12-09T01:00:00Z', created_at: '2026-12-08T23:00:00Z' },
    { final_verdict: 'fail', window_ends: '2026-12-08T00:00:00Z', objected_at: '2026-12-08T01:00:00Z', created_at: '2026-12-07T22:00:00Z' },
  ];
  assert.deepEqual(recordCounts(rows, now), { checked: 1, pass: 1, fail: 0, cannot: 0, last: '2026-12-07T22:00:00Z' });
});

test('free mode (the default): no payment asked for, no fee wallet needed, and charging needs the wallet', async (t) => {
  const w = world();
  const { x402PayTo, ...noWallet } = READY;
  const s = await start(noWallet, w);
  t.after(s.close);
  assert.equal((await s.form('/admin/work-checks/service', { open: '1', charge: '1' })).status, 409);
  await open(s, {});
  const info = await (await fetch(`${s.url}/api/work-check`)).json();
  assert.equal(info.open, true);
  assert.equal(info.priceUsd, 0);
  assert.match(await (await fetch(`${s.url}/work-check`)).text(), /Free while we start/);
  const r = await s.send(job(), null);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-payment-response'), null);
  const c = await r.json();
  assert.equal(c.verdict, 'pass');
  assert.ok(c.signed.signature);
  assert.equal(w.calls.verify + w.calls.settle, 0);
  const [row] = await s.db.workChecks.recent();
  assert.equal(Number(row.paid_usd), 0);
  assert.equal(row.payer, null);
});
