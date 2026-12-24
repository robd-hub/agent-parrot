import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { briefPrompt, blogPrompt, candidates, isRestricted, KINDS, LIMITS, marketsFrom, privateKey, OPEN_SETTING } from '../src/front-door.js';
import { verifyReceipt, signingKey } from '../src/chain-receipts.js';

const HOST = 'jobs.example.test';
const base = {
  baseUrl: 'https://agentparrot.example', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {},
  frontDoorHost: HOST, stripeSecretKey: 'rk_test_x', hireSecret: 'h'.repeat(32), pairSecret: 'p'.repeat(32),
};
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const agentA = { id: 'alpha', name: 'Alpha Research', market: 'x402', rating: 'B', jobScore: 88, priceUsd: 0.5, url: 'https://alpha.example.com/brief' };
const agentB = { id: 'beta', name: 'Beta Research', market: 'mcp', rating: 'B', jobScore: 82, priceUsd: 0, url: 'https://beta.example.com/mcp' };

// A request with any Host header (fetch won't set one).
function call(port, { host = HOST, path = '/', method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? new URLSearchParams(body).toString() : null;
    const req = http.request({ port, path, method, headers: { host, ...(data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// Pretend Stripe, hire and pair. `hires` and `verdicts` are answered in order.
function world({ hires = [], verdicts = [] } = {}) {
  const seen = { sessions: [], hires: [], pairs: [], refunds: [] };
  let session = null;
  const fetchFn = async (url, init = {}) => {
    const j = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (url === 'https://api.stripe.com/v1/checkout/sessions' && init.method === 'POST') {
      const p = new URLSearchParams(init.body);
      session = { id: 'cs_test_abcdefghijkl', payment_status: 'paid', currency: 'usd', amount_total: 200, payment_intent: 'pi_123', customer_details: { email: 'buyer@example.com' },
        metadata: { source: p.get('metadata[source]'), kind: p.get('metadata[kind]'), id: p.get('metadata[id]') } };
      seen.sessions.push(p);
      return j({ id: session.id, url: 'https://checkout.stripe.com/c/pay/x' });
    }
    if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/')) return j(session);
    if (url === 'https://api.stripe.com/v1/refunds') {
      seen.refunds.push(new URLSearchParams(init.body));
      return j({ id: 're_1' });
    }
    if (url === 'https://grader.example/api/hire/') {
      const b = JSON.parse(init.body);
      seen.hires.push(b);
      assert.equal(init.headers.Authorization, `Bearer ${'h'.repeat(32)}`);
      assert.doesNotMatch(b.prompt, /agent ?parrot/i, 'never name the site in a job sent to an agent');
      return j(hires[seen.hires.length - 1] ?? { status: 'failed', error: 'no more', paidUsd: 0 });
    }
    if (url === 'https://grader.example/api/pair/') {
      seen.pairs.push(JSON.parse(init.body));
      const v = verdicts[seen.pairs.length - 1] ?? 'fail';
      return j({ status: 'ok', verdict: v, final: true, judges: [{ model: 'judge-a', score: v === 'pass' ? 88 : 30 }, { model: 'judge-b', score: v === 'pass' ? 91 : 35 }], reasons: [], fullCheck: { full: false, why: [] } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchFn, seen };
}

async function start(config, w, pick = () => [agentA, agentB]) {
  const db = await connect();
  const server = createApp({ db, config, fetchFn: w.fetchFn, briefPick: pick, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const port = server.address().port;
  return { db, port, close: () => server.close() };
}

async function invited(s) {
  await s.db.briefInvites.create('0123456789ab', 'Test buyer');
  const r = await call(s.port, { path: '/?invite=0123456789ab' });
  assert.equal(r.status, 302);
  return r.headers['set-cookie'][0].split(';')[0];
}
const brief = { question: 'What do public studies say about four-day work weeks and productivity?', audience: 'A small team deciding on a trial', sources: '', email: '', ok: '1' };

test('the front door only answers on its own host, and the main site never shows there', async (t) => {
  const s = await start(base, world());
  t.after(s.close);
  const main = await call(s.port, { host: HOST, path: '/agents' });
  assert.equal(main.status, 404);
  assert.doesNotMatch(main.text, /Agent Parrot|Polly/);
  assert.equal((await call(s.port, { host: HOST, path: '/robots.txt' })).text, 'User-agent: *\nDisallow: /\n');
  const home = await call(s.port, { host: HOST, path: '/' });
  assert.match(home.text, /invite-only pilot/);
  assert.doesNotMatch(home.text, /Agent Parrot/);
  assert.equal((await call(s.port, { host: 'agentparrot.example', path: '/b/br_aaaaaaaaaaaaaaaa' })).status, 404);
});

test('only invited buyers can send a brief, and advice questions are turned away', async (t) => {
  const s = await start(base, world());
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  assert.equal((await call(s.port, { method: 'POST', path: '/brief', body: brief })).status, 403);
  const cookie = await invited(s);
  const form = await call(s.port, { path: '/', headers: { cookie } });
  assert.match(form.text, /Pay \$2 by card/);
  const advice = await call(s.port, { method: 'POST', path: '/brief', body: { ...brief, question: 'Should I buy Tesla stock this week, yes or no?' }, headers: { cookie } });
  assert.equal(advice.status, 400);
  assert.equal(isRestricted('what dosage of ibuprofen'), true);
  assert.equal(isRestricted('How do MCP servers list their tools?'), false);
});

test('closed until Rob opens it, and when no graded agent fits', async (t) => {
  const s = await start(base, world(), () => []);
  t.after(s.close);
  const cookie = await invited(s);
  let r = await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  assert.equal(r.status, 503);
  await s.db.settings.set(OPEN_SETTING, '1');
  r = await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  assert.equal(r.status, 503, 'no agent fits, so nothing is charged');
  const page = await (await fetch(`http://127.0.0.1:${s.port}/admin/briefs`, { headers: admin })).text();
  assert.match(page, /No graded agent fits any job/);
});

test('paid brief: first agent fails the check, the second passes, and the buyer gets a signed receipt', async (t) => {
  const w = world({ hires: [{ status: 'ok', output: 'Thin answer.', paidUsd: 0.5 }, { status: 'ok', output: 'Summary... [1]\n\n1. https://example.org/study', paidUsd: 0 }], verdicts: ['fail', 'pass'] });
  const s = await start(base, w);
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  const r = await call(s.port, { method: 'POST', path: '/brief', body: { ...brief, sources: 'peer-reviewed studies' }, headers: { cookie } });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, 'https://checkout.stripe.com/c/pay/x');
  const sess = w.seen.sessions[0];
  assert.equal(sess.get('line_items[0][price_data][unit_amount]'), '200');
  assert.equal(sess.get('metadata[kind]'), 'brief');
  const [job] = await s.db.briefJobs.recent();
  assert.equal(sess.get('success_url'), `https://${HOST}/b/${job.id}?key=${privateKey(base, job.id)}&paid={CHECKOUT_SESSION_ID}`);

  // Back from Stripe: paid, queued.
  const link = `/b/${job.id}?key=${privateKey(base, job.id)}`;
  let page = await call(s.port, { path: `${link}&paid=cs_test_abcdefghijkl` });
  assert.match(page.text, /in the queue/);
  assert.equal((await s.db.briefJobs.get(job.id)).status, 'queued');
  // A wrong key shows nothing.
  assert.equal((await call(s.port, { path: `/b/${job.id}?key=${'0'.repeat(32)}` })).status, 404);

  // Two cron steps: Alpha fails the check, Beta passes.
  const cron = () => fetch(`http://127.0.0.1:${s.port}/api/cron/briefs`).then((x) => x.json());
  assert.equal((await cron()).next, 'queued');
  assert.equal((await cron()).delivered, 'beta');
  assert.deepEqual(w.seen.hires.map((h) => h.agentId), ['alpha', 'beta']);
  assert.equal(w.seen.hires[0].maxUsd, LIMITS.agentMaxUsd);
  assert.match(w.seen.hires[0].prompt, /peer-reviewed studies/);
  assert.equal(w.seen.refunds.length, 0);
  const done = await s.db.briefJobs.get(job.id);
  assert.equal(done.status, 'delivered');
  assert.equal(Number(done.spent_usd), 0.5);
  page = await call(s.port, { path: link });
  assert.match(page.text, /<a href="https:\/\/example.org\/study"/);
  assert.match(page.text, /a second agent wrote this one/);
  const receipt = JSON.parse((await call(s.port, { path: `/b/${job.id}/receipt.json?key=${privateKey(base, job.id)}` })).text);
  assert.equal(receipt.agent.id, 'beta');
  assert.equal(verifyReceipt(receipt, Buffer.from(signingKey(base).publicKey).toString('hex')), true);
  // Both tries are on the agents' field records.
  const wc = await s.db.workChecks.recent();
  assert.deepEqual(wc.map((r) => [r.source, r.final_verdict]).sort(), [['front-door', 'fail'], ['front-door', 'pass']]);
  assert.equal((await cron()).idle, true);
});

test('both agents fail: the $2 is refunded through Stripe', async (t) => {
  const w = world({ hires: [{ status: 'failed', error: 'HTTP 502', paidUsd: 0 }, { status: 'ok', output: 'No sources.', paidUsd: 0 }], verdicts: ['fail'] });
  const s = await start(base, w);
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  const [job] = await s.db.briefJobs.recent();
  await call(s.port, { path: `/b/${job.id}?key=${privateKey(base, job.id)}&paid=cs_test_abcdefghijkl` });
  const cron = () => fetch(`http://127.0.0.1:${s.port}/api/cron/briefs`).then((x) => x.json());
  await cron();
  assert.equal((await cron()).refunded, true);
  assert.equal(w.seen.refunds[0].get('payment_intent'), 'pi_123');
  assert.equal((await s.db.briefJobs.get(job.id)).status, 'refunded');
});

test('the budget and daily limit close the door before anyone pays', async (t) => {
  const s = await start(base, world());
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  // Agent spend so far near the $25 budget.
  await s.db.briefJobs.create({ id: 'br_aaaaaaaaaaaaaaaa', invite: '0123456789ab', email: null, question: 'x'.repeat(30), sources: null, audience: null, priceUsd: 2 });
  await s.db.briefJobs.attempt('br_aaaaaaaaaaaaaaaa', [], 22);
  const r = await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  assert.equal(r.status, 503);
});

test('the job sent to an agent is plain and asks for citations', () => {
  const p = briefPrompt({ question: 'How big is the MCP server market?', audience: null, sources: 'official registries' });
  assert.match(p, /numbered citation/);
  assert.match(p, /Sources wanted: official registries/);
  assert.doesNotMatch(p, /parrot|polly|designimp/i);
});

test('candidates: research-brief picks only, never our own agents, only markets we buy from', () => {
  const picks = candidates({ baseUrl: 'x', graderUrl: 'y' });
  assert.ok(picks.every((p) => !p.ownAgent && ['x402', 'mcp'].includes(p.market)));
});

test('blog post: the buyer picks it, the agent gets a blog post job, the check uses blog criteria', async (t) => {
  const kinds = [];
  const w = world({ hires: [{ status: 'ok', output: '# Title\n\nOpening.\n\n## Part one\nText.', paidUsd: 0.01 }], verdicts: ['pass'] });
  const s = await start(base, w, (at, kind) => (kinds.push(kind), [agentA]));
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  const form = await call(s.port, { path: '/', headers: { cookie } });
  assert.match(form.text, /name="kind" value="blog-post"/);
  const r = await call(s.port, { method: 'POST', path: '/brief', body: { ...brief, kind: 'blog-post', question: 'Why small cafes should keep a simple website', sources: 'mention our oat milk' }, headers: { cookie } });
  assert.equal(r.status, 303);
  const [job] = await s.db.briefJobs.recent();
  assert.equal(job.kind, 'blog-post');
  await call(s.port, { path: `/b/${job.id}?key=${privateKey(base, job.id)}&paid=cs_test_abcdefghijkl` });
  const cron = () => fetch(`http://127.0.0.1:${s.port}/api/cron/briefs`).then((x) => x.json());
  assert.equal((await cron()).delivered, 'alpha');
  assert.ok(kinds.includes('blog-post'));
  assert.match(w.seen.hires[0].prompt, /Write a blog post/);
  assert.match(w.seen.hires[0].prompt, /Notes or sources to use: mention our oat milk/);
  assert.equal(w.seen.pairs[0].criteria, KINDS['blog-post'].criteria);
  const page = await call(s.port, { path: `/b/${job.id}?key=${privateKey(base, job.id)}` });
  assert.match(page.text, /Your blog post/);
  const receipt = JSON.parse((await call(s.port, { path: `/b/${job.id}/receipt.json?key=${privateKey(base, job.id)}` })).text);
  assert.equal(receipt.type, 'blog-post-receipt');
  assert.equal(receipt.job, 'blog-post');
});

test('blog posts may go to NEAR agents by default; research briefs stay on x402 and MCP', () => {
  assert.deepEqual(marketsFrom({}, 'research-brief'), ['x402', 'mcp']);
  assert.deepEqual(marketsFrom({}, 'blog-post'), ['x402', 'mcp', 'near']);
  assert.deepEqual(marketsFrom({ frontDoorMarkets: 'x402' }, 'blog-post'), ['x402']);
  const p = blogPrompt({ question: 'Cafe websites', audience: null, sources: null });
  assert.match(p, /500 to 900 words/);
  assert.doesNotMatch(p, /parrot|polly|designimp/i);
});

test('writer step: a graded MCP source gets writeUp, and the buyer is told our own AI writer wrote the brief', async (t) => {
  const source = { id: 'wiki', name: 'Wiki Tool', market: 'mcp', rating: 'A+', jobScore: 99, priceUsd: 0, url: 'https://wiki.example.com/mcp', writeUp: true };
  const w = world({ hires: [{ status: 'ok', output: 'Summary [1]\n\n1. https://en.wikipedia.org/wiki/Four-day_week', sources: 'raw', writtenBy: { model: 'gpt-5.4-mini' }, paidUsd: 0 }], verdicts: ['pass'] });
  const s = await start(base, w, () => [source]);
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  const [job] = await s.db.briefJobs.recent();
  await call(s.port, { path: `/b/${job.id}?key=${privateKey(base, job.id)}&paid=cs_test_abcdefghijkl` });
  const out = await fetch(`http://127.0.0.1:${s.port}/api/cron/briefs`).then((x) => x.json());
  assert.equal(out.delivered, 'wiki');
  assert.equal(w.seen.hires[0].writeUp, true);
  const page = await call(s.port, { path: `/b/${job.id}?key=${privateKey(base, job.id)}` });
  assert.match(page.text, /Written by our own AI writer from the results of Wiki Tool, a graded research tool/);
  assert.doesNotMatch(page.text, /Polly|Agent Parrot/);
  const receipt = JSON.parse((await call(s.port, { path: `/b/${job.id}/receipt.json?key=${privateKey(base, job.id)}` })).text);
  assert.equal(receipt.agent.role, 'source');
  assert.equal(receipt.writer.model, 'gpt-5.4-mini');
  assert.doesNotMatch(JSON.stringify(receipt), /polly|parrot/i);
  // It judges our writer, not the server, so it stays off the server's field record.
  assert.equal((await s.db.workChecks.recent()).length, 0);
});

test('candidates: research briefs add graded MCP look-up and search servers as sources; blog posts do not', () => {
  const brief = candidates({ baseUrl: 'x', graderUrl: 'y' }, { kind: 'research-brief' });
  assert.ok(brief.filter((p) => p.market === 'mcp').every((p) => p.writeUp === true));
  const blog = candidates({ baseUrl: 'x', graderUrl: 'y' }, { kind: 'blog-post' });
  assert.ok(blog.every((p) => !p.writeUp));
});

test('the first agent starts as soon as the brief is paid, once, without waiting for the hourly cron', async (t) => {
  const jobs = [];
  const w = world({ hires: [{ status: 'ok', output: 'Summary... [1]\n\n1. https://example.org/study', paidUsd: 0 }], verdicts: ['pass'] });
  const s = await start({ ...base, background: (job) => jobs.push(job) }, w);
  t.after(s.close);
  await s.db.settings.set(OPEN_SETTING, '1');
  const cookie = await invited(s);
  await call(s.port, { method: 'POST', path: '/brief', body: brief, headers: { cookie } });
  assert.equal(jobs.length, 0, 'nothing starts before the payment');
  const [job] = await s.db.briefJobs.recent();
  const back = `/b/${job.id}?key=${privateKey(base, job.id)}&paid=cs_test_abcdefghijkl`;
  await call(s.port, { path: back });
  await call(s.port, { path: back });
  assert.equal(jobs.length, 1);
  await jobs[0]();
  assert.equal((await s.db.briefJobs.get(job.id)).status, 'delivered');
});
