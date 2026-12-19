import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { checkForm, formFrom, looksLikeMcp, asMcp, issueOf, testedFor } from '../src/test-requests.js';
import { fromMcp, prepare } from '../src/directories.js';
import { allAgents } from '../src/agents.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', cardPaymentLink: 'https://buy.stripe.example/x', linkedin: {}, google: {}, github: {} };
const TX = `0x${'ab'.repeat(32)}`;
const ISSUE = 'https://github.com/robd-hub/agent-report-card/issues/42';
const META = 'io.modelcontextprotocol.registry/official';

async function start(extra = {}) {
  const db = await connect();
  const sent = [];
  let clock = Date.now();
  let issue = { state: 'open', comments: 0, closed_at: null };
  const fetchFn = async (url, init = {}) => {
    url = String(url);
    if (url === 'https://grader.example/api/request/') {
      const body = JSON.parse(init.body);
      sent.push(body);
      if (body.check && /locked/.test(body.agent)) return Response.json({ status: 'invalid', field: 'agent', error: 'That MCP server asks for a key, so Polly can\'t test it.' }, { status: 400 });
      if (body.check && /^mcp:|\/mcp/.test(body.agent)) return Response.json({ status: 'ok', priceUsd: 2.5, regrade: false, agentType: 'mcp', mcp: { name: 'weather', tools: 3, usableTools: ['get_forecast', 'get_alerts'] } });
      if (body.check) return Response.json({ status: 'ok', priceUsd: 2.5, regrade: false });
      if (body.payment.includes('dead')) return Response.json({ status: 'invalid', field: 'payment', error: "That transaction wasn't found on Base." }, { status: 400 });
      return Response.json({ status: 'opened', request: ISSUE, priceUsd: 2.5 }, { status: 201 });
    }
    if (url === 'https://api.github.com/repos/robd-hub/agent-report-card/issues/42') return Response.json(issue);
    return new Response('nope', { status: 404 });
  };
  await db.listed.save(prepare([fromMcp({
    server: { name: 'com.acme/weather', description: 'Weather forecasts for anywhere', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://weather.acme.example/mcp' }] },
    _meta: { [META]: { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
  })]));
  const app = createApp({ db, config: { ...config, ...extra }, fetchFn, now: () => new Date(clock), lookup: async () => [{ address: '93.184.216.34', family: 4 }], getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (path, { form } = {}) => {
    const res = await fetch(base + path, form ? { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(), redirect: 'manual' } : { redirect: 'manual' });
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
  return { db, sent, req, base, setIssue: (i) => (issue = i), tick: (ms) => (clock += ms), close: () => server.close() };
}

const good = { agent: 'https://my-agent.example/api', whatItDoes: 'Answers questions about invoices.', name: 'Invoice Bot', payment: `https://basescan.org/tx/${TX}` };

test('checkForm allows MCP servers and stops bad links and missing payments before anyone pays', () => {
  assert.equal(checkForm(formFrom(good)), null);
  assert.equal(checkForm(formFrom({ ...good, agent: 'https://platform.openserv.ai/agents/39' })), null);
  assert.equal(checkForm(formFrom({ ...good, agent: 'http://my-agent.example/api' })).field, 'agent');
  assert.equal(checkForm(formFrom({ ...good, agent: 'https://x.example/mcp' })), null);
  assert.equal(checkForm(formFrom({ ...good, agent: 'mcp:https://x.example/rpc' })), null);
  assert.equal(checkForm(formFrom({ ...good, agent: 'mcp:http://x.example/rpc' })).field, 'agent');
  assert.equal(asMcp('https://x.example/rpc'), 'mcp:https://x.example/rpc');
  assert.equal(asMcp('https://x.example/mcp/v1'), 'https://x.example/mcp/v1');
  assert.ok(looksLikeMcp('https://mcp.x.example/') && looksLikeMcp('mcp:https://x.example/'));
  assert.equal(checkForm(formFrom({ ...good, agent: 'https://x.example/v1/chat/completions' })).field, 'model');
  assert.equal(checkForm(formFrom({ ...good, whatItDoes: 'short' })).field, 'whatItDoes');
  assert.equal(checkForm(formFrom({ ...good, payment: 'paid!' })).field, 'payment');
  assert.equal(checkForm(formFrom({ ...good, payment: '' }), { needPayment: false }), null);
  assert.ok(looksLikeMcp('https://a.example/sse') && !looksLikeMcp('https://a.example/api'));
  assert.deepEqual(issueOf(ISSUE), { owner: 'robd-hub', repo: 'agent-report-card', number: 42 });
  assert.equal(issueOf('https://evil.example/issues/1'), null);
  const mcp = allAgents().find((a) => a.adapter === 'mcp');
  assert.equal(testedFor(mcp.endpoint)?.id, mcp.id);
});

test('the /request meta description shows the live Polly Test price', async () => {
  const s = await start();
  try {
    const page = await s.req('/request');
    const desc = 'Request a Full Polly Test for your AI agent: real tasks, two independent judges and a public grade. $2.50, retests too.';
    for (const tag of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
      assert.ok(page.text.includes(`<meta ${tag} content="${desc}">`), tag);
    }
    assert.doesNotMatch(page.text, /\$\{usd\(/);
  } finally { s.close(); }
});

test('the form is prefilled from a listing, MCP servers included', async () => {
  const s = await start();
  try {
    const page = await s.req(`/request?ref=${encodeURIComponent('mcp:com.acme/weather')}`);
    assert.equal(page.status, 200);
    assert.match(page.text, /Request a Full Polly Test/);
    assert.match(page.text, /value="https:\/\/weather\.acme\.example\/mcp"/);
    assert.match(page.text, /Weather forecasts for anywhere<\/textarea>/);
    assert.match(page.text, /It(&#39;|')s an MCP server/);
    assert.match(page.text, /Continue to payment/);
    assert.match(page.text, /Just check it \(free\)/);
    assert.doesNotMatch(page.text, /name="payment"/, 'payment comes after the details');
    const mcp = allAgents().find((a) => a.adapter === 'mcp');
    const retest = await s.req(`/request?ref=${encodeURIComponent(mcp.id)}`);
    assert.match(retest.text, /<b>retest<\/b> \(\$2\.50\)/);
    // An agent tested at its own address is prefilled with that address, which is what the grader prices as a retest.
    const own = await s.req('/request?ref=cheap-first');
    assert.match(own.text, /value="https:\/\/cheap-first\.vercel\.app\/api\/ask"/);
    assert.match(own.text, /<b>retest<\/b> \(\$2\.50\)/);
    const listed = await s.req('/listed');
    assert.match(listed.text, /href="\/request\?ref=mcp%3Acom.acme%2Fweather">Is this yours\? Get it graded/);
  } finally {
    s.close();
  }
});

test('a request goes to the grader, gets a status page, and shows the grade request state', async () => {
  const s = await start();
  try {
    // "Check it first" asks the grader to look at the MCP server, with no payment, and shows what it found.
    const check = await s.req('/request', { form: { ...good, payment: '', agent: 'https://weather.acme.example/mcp', intent: 'check' } });
    assert.equal(check.status, 200);
    assert.match(check.text, /Polly can test it/);
    assert.match(check.text, /<code>get_forecast<\/code>/);
    assert.equal(s.sent.at(-1).check, true);
    assert.equal(s.sent.at(-1).payment, undefined);
    // Checking a tested agent at another address says it counts as a new test, and which address counts as a retest.
    const other = await s.req('/request', { form: { ...good, payment: '', agent: 'https://cheap-first.vercel.app/', intent: 'check' } });
    assert.match(other.text, /priced as a new test/);
    // Its new web address is recognised too.
    const newer = await s.req('/request', { form: { ...good, payment: '', agent: 'https://cheapfirst.designimp.com/', intent: 'check' } });
    assert.match(newer.text, /priced as a new test/);
    assert.match(other.text, /<code>https:\/\/cheap-first\.vercel\.app\/api\/ask<\/code>/);
    const locked = await s.req('/request', { form: { ...good, payment: '', agent: 'https://locked.example/mcp', intent: 'check' } });
    assert.equal(locked.status, 400);
    assert.match(locked.text, /Check failed, nothing was paid/);
    assert.match(locked.text, /asks for a key/);

    const bad = await s.req('/request', { form: { ...good, payment: `0xdead${'0'.repeat(60)}` } });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /wasn(&#39;|')t found on Base/);
    assert.match(bad.text, /value="Invoice Bot"/, 'the form keeps what was typed');

    const sent = await s.req('/request', { form: good });
    assert.equal(sent.status, 303);
    assert.match(sent.location, /^\/request\/[\w-]+$/);
    const last = s.sent.at(-1);
    assert.equal(last.agent, good.agent);
    assert.equal(last.whatItDoes, good.whatItDoes);
    assert.match(last.payment, new RegExp(TX));

    const status = await s.req(sent.location);
    assert.equal(status.status, 200);
    assert.match(status.text, /Polly is testing it/);
    assert.match(status.text, new RegExp(ISSUE.replace(/[/.]/g, '\\$&')));

    // Same payment again: same status page, no second row.
    const again = await s.req('/request', { form: good });
    assert.equal(again.location.split('?')[0], sent.location);

    // Three minutes on, the page reads GitHub again and sees the request closed (graded).
    s.setIssue({ state: 'closed', comments: 2, closed_at: '2026-11-22T12:00:00Z' });
    s.tick(3 * 60 * 1000);
    const graded = await s.req(sent.location);
    assert.match(graded.text, /rq-step done"><b>✓ Graded/);
    assert.match(graded.text, /2 replies so far/);
    assert.equal((await s.req('/request/nope')).status, 404);
  } finally {
    s.close();
  }
});

test('the wallet quote asks the grader for the price without a payment', async () => {
  const s = await start();
  try {
    const res = await s.req('/request/quote', { form: { agent: good.agent, whatItDoes: good.whatItDoes } });
    const body = JSON.parse(res.text);
    assert.equal(body.status, 'ok');
    assert.equal(body.priceUsd, 2.5);
    assert.match(body.payTo, /^0x[0-9a-fA-F]{40}$/);
    assert.equal(s.sent.at(-1).check, true);
    assert.equal(s.sent.at(-1).payment, undefined);
    const mcp = await s.req('/request/quote', { form: { agent: 'https://x.example/mcp', whatItDoes: good.whatItDoes } });
    assert.equal(mcp.status, 200);
    assert.deepEqual(JSON.parse(mcp.text).mcp, { name: 'weather', tools: 3, usable: ['get_forecast', 'get_alerts'] });
  } finally {
    s.close();
  }
});

test('details first: saved before payment, then card, USDC or edit from the payment page', async () => {
  const s = await start();
  try {
    const details = { agent: good.agent, whatItDoes: good.whatItDoes, name: good.name, email: 'ada@example.com', contact: '@ada' };
    // A bad email is caught before the grader is asked.
    const badEmail = await s.req('/request', { form: { ...details, email: 'nope' } });
    assert.equal(badEmail.status, 400);
    assert.match(badEmail.text, /email doesn(&#39;|')t look right/);
    // An agent Polly can't reach is not saved and nothing is paid.
    const locked = await s.req('/request', { form: { ...details, agent: 'https://locked.example/mcp' } });
    assert.equal(locked.status, 400);
    assert.match(locked.text, /Check failed, nothing was paid/);

    const saved = await s.req('/request', { form: details });
    assert.equal(saved.status, 303);
    const id = saved.location.split('/').pop();
    const check = s.sent.at(-1);
    assert.equal(check.check, true);
    assert.equal(check.email, undefined, 'the private email never goes to the grader');
    assert.equal(check.plan, undefined);
    const row = await s.db.testRequests.get(id);
    assert.equal(row.request_url, null);
    assert.equal(row.email, 'ada@example.com');
    assert.equal(row.what_it_does, good.whatItDoes);
    assert.equal(row.plan, 'test');
    assert.equal(Number(row.price_usd), 2.5);

    const pay = await s.req(saved.location);
    assert.equal(pay.status, 200);
    assert.match(pay.text, /Choose how to pay/);
    assert.match(pay.text, /Polly can reach it/);
    assert.match(pay.text, new RegExp(`/request/${id}/card`));
    assert.match(pay.text, /id="request-pay-form"/);

    // Card: goes to Stripe with our id as the client reference and the email filled in.
    const card = await s.req(`/request/${id}/card`);
    assert.equal(card.status, 303);
    const stripe = new URL(card.location);
    assert.equal(stripe.origin + stripe.pathname, 'https://buy.stripe.example/x');
    assert.equal(stripe.searchParams.get('client_reference_id'), id);
    assert.equal(stripe.searchParams.get('prefilled_email'), 'ada@example.com');
    assert.ok((await s.db.testRequests.get(id)).card_started_at);

    // Edit keeps the same row.
    const edit = await s.req(`/request?edit=${id}`);
    assert.match(edit.text, new RegExp(`name="draftId" value="${id}"`));
    assert.match(edit.text, /value="ada@example.com"/);
    const edited = await s.req('/request', { form: { ...details, name: 'Invoice Bot 2', draftId: id } });
    assert.equal(edited.location, `/request/${id}`);
    assert.equal((await s.db.testRequests.get(id)).name, 'Invoice Bot 2');

    // The wallet quote works from the saved id alone.
    const quote = JSON.parse((await s.req('/request/quote', { form: { id } })).text);
    assert.equal(quote.status, 'ok');
    assert.equal(s.sent.at(-1).agent, good.agent);

    // USDC: a bad transaction stays on the payment page; a good one sends the saved details to the grader.
    const dead = await s.req(`/request/${id}/pay`, { form: { payment: `0xdead${'0'.repeat(60)}` } });
    assert.equal(dead.status, 400);
    assert.match(dead.text, /wasn(&#39;|')t found on Base/);
    const paid = await s.req(`/request/${id}/pay`, { form: { payment: good.payment } });
    assert.equal(paid.location, `/request/${id}`);
    const sent = s.sent.at(-1);
    assert.equal(sent.whatItDoes, good.whatItDoes);
    assert.equal(sent.contact, '@ada');
    assert.equal(sent.email, undefined);
    assert.match(sent.payment, new RegExp(TX));
    const after = await s.db.testRequests.get(id);
    assert.equal(after.request_url, ISSUE);
    assert.equal(after.paid_by, 'usdc');
    const status = await s.req(`/request/${id}`);
    assert.match(status.text, /Polly is testing it/);
    // Once sent, it can't be edited or paid again.
    assert.doesNotMatch((await s.req(`/request?edit=${id}`)).text, /name="draftId"/);
    assert.equal((await s.req(`/request/${id}/card`)).location, `/request/${id}`);
  } finally {
    s.close();
  }
});

test('Rob sees every request at /admin/requests and links a card payment to its grade request', async () => {
  const s = await start();
  try {
    const saved = await s.req('/request', { form: { agent: good.agent, whatItDoes: good.whatItDoes, name: 'Lead Bot', email: 'lead@example.com' } });
    const id = saved.location.split('/').pop();
    const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
    const page = async (path, opts = {}) => {
      const res = await fetch(`${s.base}${path}`, { redirect: 'manual', ...opts, headers: { ...admin, ...(opts.headers ?? {}) } });
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    };
    assert.equal((await fetch(`${s.base}/admin/requests`)).status, 401);
    const list = await page('/admin/requests');
    assert.equal(list.status, 200);
    assert.match(list.text, /Lead Bot/);
    assert.match(list.text, /lead@example\.com/);
    assert.match(list.text, /Details only/);
    const bad = await page(`/admin/requests/${id}/link`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'requestUrl=nope' });
    assert.match(bad.location, /error=/);
    const linked = await page(`/admin/requests/${id}/link`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `requestUrl=${encodeURIComponent(ISSUE)}` });
    assert.equal(linked.location, '/admin/requests?saved=1');
    const row = await s.db.testRequests.get(id);
    assert.equal(row.request_url, ISSUE);
    assert.equal(row.paid_by, 'card');
    assert.match((await s.req(`/request/${id}`)).text, /Polly is testing it/);
  } finally {
    s.close();
  }
});

test('the bundle option (Polly Test + Cost Check) carries on to the Cost Check order and is recorded', async () => {
  const s = await start({ costCheckBundleLink: 'https://buy.stripe.example/bundle' });
  try {
    const page = await s.req('/request');
    // Two plan cards side by side: the Full Polly Test (picked first) and the gold bundle, priced as the sum of the two.
    assert.match(page.text, /class="rq-plan rq-plan-test"><input type="radio" name="plan" value="test" checked>/);
    assert.match(page.text, /class="rq-plan rq-plan-bundle"><input type="radio" name="plan" value="bundle">[\s\S]*?Full Polly Test \+ Cost Check[\s\S]*?\$7\.50/);
    // Not offered for a retest of an agent Polly already tested.
    assert.doesNotMatch((await s.req('/request?ref=cheap-first')).text, /rq-plan-bundle/);

    const saved = await s.req('/request', { form: { agent: good.agent, whatItDoes: good.whatItDoes, name: 'Bundle Bot', email: 'b@example.com', plan: 'bundle' } });
    const id = saved.location.split('/').pop();
    const row = await s.db.testRequests.get(id);
    assert.equal(row.plan, 'bundle');
    assert.equal(Number(row.price_usd), 7.5);
    const pay = await s.req(saved.location);
    assert.match(pay.text, /Add your Cost Check questions/);
    assert.match(pay.text, new RegExp(`/cost-check/order\\?bundle=1&amp;request=${id}`));
    assert.doesNotMatch(pay.text, /\/card"/, 'no test-only card link for the bundle');
    assert.equal((await s.req(`/request/${id}/card`)).location, `/request/${id}`);
    // The Cost Check order page picks up the saved details.
    const order = await s.req(`/cost-check/order?bundle=1&request=${id}`);
    assert.match(order.text, /Polly Test \+ Cost Check · \$7\.50/);
    assert.match(order.text, new RegExp(`name="requestId" value="${id}"`));
    assert.match(order.text, /value="Bundle Bot"/);
    assert.match(order.text, /value="b@example.com"/);
  } finally {
    s.close();
  }
});
