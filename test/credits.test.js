import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { signWebhook } from '../src/checkout.js';
import { allAgents } from '../src/agents.js';
import { creditsOn, wholeDollars, gradesDue, CREDIT_REF, RETEST_DAY, NOTICE_DAY } from '../src/credits.js';
import { BASELINE_AGENT_ID } from '../src/provenance.js';

// Prepaid credits with a pretend Stripe and a pretend grader: no network, no real money.
const WHSEC = 'whsec_test_secret';
const DAY = 864e5;
const config = {
  baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', adminEmail: 'rob@example.com', contactEmail: 'rob@example.com',
  stripeSecretKey: 'rk_test_x', stripeWebhookSecret: WHSEC, parrotGraderSecret: 'parrot-grader-secret-0123', creditsOn: true, linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' },
};
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
// A graded agent that isn't ours, and a day on which its automatic retest is due.
const AGENT = allAgents().find((a) => a.adapter === 'mcp' && !a.ownAgent && !a.provisional && a.id !== BASELINE_AGENT_ID && a.endpoint);
const onDay = (n) => new Date(new Date(AGENT.gradedAt).getTime() + n * DAY + 3600e3);

async function start(extra = {}, at = new Date()) {
  const db = await connect();
  const s = { db, emails: [], graderCalls: [], stripe: [], sessions: new Map(), issue: { state: 'open', comments: 0, closed_at: null }, graderDown: false, checkFails: false, charge: 'ok', refund: 'ok', now: at };
  let n = 0;
  const keys = new Map(); // idempotency key -> answer, as Stripe does it
  const fetchFn = async (url, init = {}) => {
    url = String(url);
    if (url === 'https://grader.example/api/request/') {
      const body = JSON.parse(init.body);
      s.graderCalls.push({ body, auth: init.headers?.Authorization ?? null });
      if (body.check) return s.checkFails ? Response.json({ status: 'invalid', error: 'it did not answer' }, { status: 400 }) : Response.json({ status: 'ok', priceUsd: 5, regrade: true });
      if (s.graderDown) return Response.json({ status: 'unavailable', error: 'down' }, { status: 503 });
      return Response.json({ status: 'opened', request: `https://github.com/robd-hub/agent-report-card/issues/${700 + s.graderCalls.length}`, priceUsd: 5 }, { status: 201 });
    }
    if (url.startsWith('https://api.github.com/')) return Response.json(s.issue);
    if (!url.startsWith('https://api.stripe.com/v1')) return new Response('nope', { status: 404 });
    const path = url.slice('https://api.stripe.com/v1'.length);
    const form = new URLSearchParams(init.body ?? '');
    const key = init.headers['Idempotency-Key'];
    s.stripe.push({ path, method: init.method, form, key });
    if (key && keys.has(key)) return Response.json(keys.get(key));
    const answer = (j) => (key && keys.set(key, j), Response.json(j));
    if (path === '/checkout/sessions') {
      const id = `cs_test_session${String(++n).padStart(6, '0')}`;
      s.sessions.set(id, { id, payment_status: 'unpaid', currency: 'usd', amount_total: Number(form.get('line_items[0][price_data][unit_amount]')), payment_intent: `pi_${n}`,
        metadata: Object.fromEntries(['source', 'kind', 'id', 'save_card'].map((k) => [k, form.get(`metadata[${k}]`)]).filter(([, v]) => v)), url: `https://checkout.stripe.example/${id}` });
      return Response.json(s.sessions.get(id));
    }
    if (path.startsWith('/checkout/sessions/')) return Response.json(s.sessions.get(path.split('/').pop()) ?? {}, { status: s.sessions.has(path.split('/').pop()) ? 200 : 404 });
    if (path.startsWith('/payment_intents/')) return Response.json({ id: 'pi_x', customer: 'cus_1', payment_method: { id: 'pm_1', card: { brand: 'visa', last4: '4242' } } });
    if (path.startsWith('/payment_intents?')) return Response.json({ data: s.listed ?? [], has_more: false });
    if (path === '/payment_intents') {
      if (s.charge === 'lost') { s.charge = 'ok'; answer({ id: `pi_auto_${++n}`, status: 'succeeded', amount: Number(form.get('amount')) }); throw new Error('connection lost'); }
      if (s.charge !== 'ok') return Response.json({ error: { code: s.charge, message: s.charge } }, { status: 402 });
      return answer({ id: `pi_auto_${++n}`, status: 'succeeded', amount: Number(form.get('amount')) });
    }
    if (path === '/refunds') return s.refund === 'ok' ? answer({ id: `re_${++n}` }) : Response.json({ error: { message: 'no refund for you' } }, { status: 400 });
    if (path.endsWith('/detach')) return Response.json({ id: 'pm_1' });
    return Response.json({ error: { message: 'unknown' } }, { status: 404 });
  };
  const fetchProfile = async (_p, { code }) => ({ id: `github:${code}`, name: code, given_name: code, family_name: '', email: `${code}@example.com`, email_verified: true, github_login: code });
  const app = createApp({ db, config: { ...config, ...extra }, fetchFn, fetchProfile, now: () => s.now, lookup: async () => [{ address: '93.184.216.34', family: 4 }], getHeadlines: async () => [], writeStories: null, sendEmail: async (m) => { if (s.mailDown) throw new Error('mail down'); s.emails.push(m); } });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    const jar = new Map();
    return async (path, { form, raw, headers = {} } = {}) => {
      const h = { ...headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      if (form) h['content-type'] = 'application/x-www-form-urlencoded';
      const res = await fetch(base + path, { method: form || raw !== undefined ? 'POST' : 'GET', headers: h, body: form ? new URLSearchParams(form).toString() : raw, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) { const [p] = c.split(';'); const i = p.indexOf('='); jar.set(p.slice(0, i), p.slice(i + 1)); }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    };
  };
  s.anon = client();
  s.join = async (who = 'ada') => {
    const c = client();
    const go = await c('/auth/github');
    await c(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    await c('/join', { form: { consent: 'yes', role: 'builder' } });
    return c;
  };
  s.hook = (type, object) => {
    const raw = JSON.stringify({ type, data: { object } });
    return s.anon('/api/stripe/webhook', { raw, headers: { 'content-type': 'application/json', 'stripe-signature': signWebhook(raw, WHSEC) } });
  };
  s.topup = async (c, amount = 10, form = {}) => {
    const go = await c('/me/credits/add', { form: { amount: String(amount), ...form } });
    const session = s.sessions.get(go.location.split('/').pop());
    session.payment_status = 'paid';
    await s.hook('checkout.session.completed', session);
    return session;
  };
  s.request = async (c, over = {}) => {
    const r = await c('/request', { form: { agent: 'https://my-agent.example/api', whatItDoes: 'Answers questions about invoices.', name: 'Invoice Bot', ...over } });
    assert.equal(r.status, 303);
    return decodeURIComponent(r.location.split('/').pop());
  };
  s.cron = async () => JSON.parse((await s.anon('/api/cron/payments')).text);
  s.balance = async (who = 'ada') => (await db.credits.account(`github:${who}`))?.balance_cents;
  s.check = async () => { for (const a of await db.credits.accounts()) assert.equal(a.balance_cents, a.ledger_cents, 'the balance is the sum of the ledger'); };
  s.close = () => server.close();
  return s;
}
const run = (name, fn, extra, at) => test(name, async () => {
  const s = await start(extra, at);
  try { await fn(s); await s.check(); } finally { s.close(); }
});

test('the switch needs every setting, and amounts are whole dollars in range', () => {
  assert.equal(creditsOn(config), true);
  for (const k of ['creditsOn', 'stripeSecretKey', 'stripeWebhookSecret', 'parrotGraderSecret']) assert.equal(creditsOn({ ...config, [k]: undefined }), false, k);
  assert.deepEqual(['10', '$25', ' 200 '].map((v) => wholeDollars(v)), [10, 25, 200]);
  for (const v of ['', null, undefined, '9', '201', '-10', '10.5', '1e2', 'ten', '😀', '99999', ['10', '20']]) assert.equal(wholeDollars(v), null, String(v));
});

run('switched off: no page, no button, no new wording, and the cron answers as before', async (s) => {
  const ada = await s.join();
  assert.equal((await ada('/me/credits')).status, 404);
  assert.equal((await ada('/me/credits/add', { form: { amount: '10' } })).status, 404);
  const id = await s.request(ada);
  const page = (await ada(`/request/${id}`)).text;
  assert.doesNotMatch(page, /From your credits/);
  assert.equal((await ada(`/request/${id}/credits`, { form: {} })).status, 404);
  assert.doesNotMatch((await ada('/me')).text, /Your credits/);
  for (const p of ['/terms', '/refunds', '/privacy']) assert.doesNotMatch((await s.anon(p)).text, /your credits|credits are|<h2>Credits|save a card/i, p);
  assert.deepEqual(await s.cron(), { waiting: 0, sent: 0 });
  assert.match((await s.anon('/admin/credits', { headers: admin })).text, /Switch: <b>Off/);
  assert.equal((await s.anon('/admin/credits')).status, 401);
}, { creditsOn: false });

run('a top-up counts once, however many times Stripe or the builder says it', async (s) => {
  const ada = await s.join();
  assert.equal((await s.anon('/me/credits')).status, 303, 'signed out goes to sign-in');
  const session = await s.topup(ada, 25);
  await Promise.all([s.hook('checkout.session.completed', session), s.hook('checkout.session.completed', session), ada(`/me/credits?paid=${session.id}`)]);
  assert.equal(await s.balance(), 2500);
  const created = s.stripe.find((x) => x.path === '/checkout/sessions').form;
  assert.equal(created.get('line_items[0][price_data][unit_amount]'), '2500');
  assert.match(created.get('client_reference_id'), /^[a-f0-9]{24}$/, 'Stripe gets a random account name, not the member id');
  assert.equal(created.get('payment_intent_data[setup_future_usage]'), null, 'the card is not kept unless asked');
  assert.equal(s.emails.filter((e) => e.to === 'ada@example.com').length, 1);
  assert.match((await ada('/me/credits')).text, /\$25/);
  // Empty and broken amounts never reach Stripe.
  const before = s.stripe.length;
  for (const form of [{}, { amount: '' }, { amount: 'other', other: '' }, { amount: '5' }, { amount: '1000' }]) assert.match((await ada('/me/credits/add', { form: { x: '1', ...form } })).location, /badamount/);
  assert.equal(s.stripe.length, before);
});

run('a test paid from the balance is set aside, sent, and spent when the grade is out', async (s) => {
  const ada = await s.join();
  const id = await s.request(ada);
  assert.match((await ada(`/request/${id}`)).text, /Add credits/);
  assert.match((await ada(`/request/${id}/credits`, { form: {} })).location, /saved=short/);
  assert.equal((await s.db.testRequests.get(id)).paid_at, null, 'too little balance changes nothing');
  await s.topup(ada, 10);
  assert.match((await ada(`/request/${id}`)).text, /Pay \$5 from credits/);
  await ada(`/request/${id}/credits`, { form: {} });
  const row = await s.db.testRequests.get(id);
  assert.match(row.credit_ref, CREDIT_REF);
  const sent = s.graderCalls.filter((c) => !c.body.check);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.payment, row.credit_ref);
  assert.equal(sent[0].auth, `Bearer ${config.parrotGraderSecret}`);
  assert.doesNotMatch(JSON.stringify(sent[0].body), /balance|credit|top.?up|ada/i, 'the grader learns only that it is paid');
  assert.equal(await s.balance(), 500);
  const answer = JSON.parse((await s.anon(`/api/credits/payment/${row.credit_ref}`)).text);
  assert.deepEqual({ ...answer, paidAt: 'x' }, { status: 'paid', amountUsd: 5, currency: 'usd', paidAt: 'x', agent: 'https://my-agent.example/api', test: true });
  for (const bad of ['cr_x', `cr_${'0'.repeat(24)}`, '%F0%9F%98%80']) assert.equal((await s.anon(`/api/credits/payment/${bad}`)).status, 404);
  await s.cron();
  assert.equal((await s.db.credits.hold('test', id)).state, 'held', 'still being tested');
  s.issue = { state: 'closed', state_reason: 'completed', comments: 1, closed_at: '2027-01-02T00:00:00Z' };
  assert.equal((await s.cron()).credits.spent, 1);
  assert.equal((await s.db.credits.hold('test', id)).state, 'spent');
  assert.equal(await s.balance(), 500);
});

run('two tests can\'t spend the same $5, and one test is never paid twice', async (s) => {
  const ada = await s.join();
  await s.topup(ada, 10);
  const ids = [];
  for (const k of ['a', 'b', 'c']) ids.push(await s.request(ada, { agent: `https://${k}.example/api` }));
  await Promise.all([...ids, ids[0]].map((id) => ada(`/request/${id}/credits`, { form: {} })));
  assert.equal(await s.balance(), 0);
  const paid = (await Promise.all(ids.map((id) => s.db.testRequests.get(id)))).filter((r) => r.paid_at);
  assert.equal(paid.length, 2);
  assert.equal(s.graderCalls.filter((c) => !c.body.check).length, 2);
  // A test already paid by card leaves the balance alone.
  await s.topup(ada, 10);
  const left = ids.find((id) => !paid.some((p) => p.id === id));
  await s.db.testRequests.cardPaid(left, { sessionId: 'cs_test_abcdefghij', paymentIntent: 'pi_card' });
  assert.equal(await s.db.credits.setAside({ memberId: 'github:ada', parts: [{ id: 'x1', kind: 'test', forId: left, cents: 500, label: 'x' }], creditRef: 'cr_x', paidBy: 'credits' }), 'seen');
  assert.equal(await s.balance(), 1000);
});

run('the money comes back when the test can\'t be finished: request closed as not planned, or the grader never took it', async (s) => {
  const ada = await s.join();
  await s.topup(ada, 10);
  const one = await s.request(ada);
  await ada(`/request/${one}/credits`, { form: {} });
  s.issue = { state: 'closed', state_reason: 'not_planned', comments: 1, closed_at: '2027-01-02T00:00:00Z' };
  await s.cron();
  assert.equal(await s.balance(), 1000);
  const ref = (await s.db.testRequests.get(one)).credit_ref;
  assert.equal(JSON.parse((await s.anon(`/api/credits/payment/${ref}`)).text).status, 'returned');
  s.graderDown = true;
  const two = await s.request(ada, { agent: 'https://two.example/api' });
  await ada(`/request/${two}/credits`, { form: {} });
  assert.equal(await s.balance(), 500);
  for (let i = 0; i < 13; i++) await s.cron();
  assert.equal(await s.balance(), 1000);
  assert.match((await ada(`/request/${two}`)).text, /Back in your credits/);
  // Rob's button works once.
  const form = { kind: 'test', forId: two };
  assert.match((await s.anon('/admin/credits/return', { form, headers: admin })).location, /error/);
  assert.equal(await s.balance(), 1000);
});

run('a Cost Check and the bundle are paid from the balance, and a cancelled one comes back', async (s) => {
  const ada = await s.join();
  await s.topup(ada, 25);
  const order = (id, o = {}) => s.db.costChecks.create({ id, memberId: 'github:ada', agentRef: null, agentName: 'X', contactEmail: 'ada@example.com', currentModel: 'm', priceIn: null, priceOut: null, monthlyVolume: null,
    systemPrompt: '', questions: 'a', fileName: 'q.txt', questionCount: 1, draftSample: false, whatItDoes: '', bundle: false, shareOk: false, createdAt: new Date().toISOString(), ...o });
  await order('cc_single_1');
  assert.match((await ada('/cost-check/cc_single_1')).text, /Pay \$5 from credits/);
  await ada('/cost-check/cc_single_1/credits', { form: {} });
  assert.equal((await s.db.costChecks.get('cc_single_1')).status, 'paid');
  const tid = await s.request(ada);
  await order('cc_bundle_1', { bundle: true, testRequestId: tid });
  await ada('/cost-check/cc_bundle_1/credits', { form: {} });
  assert.equal(await s.balance(), 1000);
  assert.ok((await s.db.testRequests.get(tid)).request_url);
  await s.db.costChecks.setStatus('cc_single_1', 'delivered');
  await s.db.costChecks.setStatus('cc_bundle_1', 'cancelled');
  const out = (await s.cron()).credits;
  assert.deepEqual([out.spent, out.returned], [1, 1]);
  assert.equal(await s.balance(), 1500, 'the bundle\'s test still runs');
  const bob = await s.join('bob');
  assert.equal((await bob('/cost-check/cc_single_1/credits', { form: {} })).status, 404, 'someone else\'s order');
});

run('refunds: Rob\'s button, Stripe\'s echo, a refund by hand, a refusal and a dispute', async (s) => {
  const ada = await s.join();
  const first = await s.topup(ada, 10);
  const second = await s.topup(ada, 25);
  await ada('/me/credits/refund', { form: {} });
  assert.ok(s.emails.some((e) => /Refund asked for: \$35/.test(e.subject)));
  const refund = (amount) => s.anon('/admin/credits/refund', { form: { member: 'github:ada', amount }, headers: admin });
  assert.match((await refund('30')).location, /notice=Refunded/);
  assert.deepEqual(s.stripe.filter((x) => x.path === '/refunds').map((x) => [x.form.get('payment_intent'), x.form.get('amount')]), [[second.payment_intent, '2500'], [first.payment_intent, '500']], 'newest first, never more than was paid');
  assert.equal(await s.balance(), 500);
  await s.hook('charge.refunded', { id: 'ch_2', payment_intent: second.payment_intent, amount_refunded: 2500, refunded: true });
  await s.hook('charge.refunded', { id: 'ch_1', payment_intent: first.payment_intent, amount_refunded: 500, refunded: false });
  assert.equal(await s.balance(), 500, 'the echo changes nothing');
  await s.hook('charge.refunded', { id: 'ch_1', payment_intent: first.payment_intent, amount_refunded: 700, refunded: false });
  await s.hook('charge.refunded', { id: 'ch_1', payment_intent: first.payment_intent, amount_refunded: 700, refunded: false });
  assert.equal(await s.balance(), 300);
  for (const bad of ['', 'abc', '-3', '0', '50']) assert.match((await refund(bad)).location, /error/, bad);
  assert.equal(await s.balance(), 0, 'asking for more than is left refunds what is left');
  const third = await s.topup(ada, 10);
  s.refund = 'no';
  assert.match((await refund('10')).location, /error/);
  assert.equal(await s.balance(), 1000, 'Stripe said no, so it is back');
  await s.hook('charge.dispute.funds_withdrawn', { id: 'dp_1', payment_intent: third.payment_intent, amount: 1000 });
  await s.hook('charge.dispute.funds_withdrawn', { id: 'dp_1', payment_intent: third.payment_intent, amount: 1000 });
  assert.equal(await s.balance(), 0);
  await s.hook('charge.dispute.funds_reinstated', { id: 'dp_1', payment_intent: third.payment_intent, amount: 1000 });
  assert.equal(await s.balance(), 1000);
  // A refund that arrives before its top-up is asked for again; someone else's is ignored.
  assert.equal((await s.hook('charge.refunded', { id: 'ch_9', payment_intent: 'pi_9', amount_refunded: 1, metadata: { source: 'agent-parrot', kind: 'credits' } })).status, 500);
  assert.equal((await s.hook('charge.refunded', { id: 'ch_8', payment_intent: 'pi_8', amount_refunded: 1, refunded: true })).status, 200);
});

run('an account with credits can\'t be removed until the money is back', async (s) => {
  const ada = await s.join();
  await s.topup(ada, 10);
  assert.equal((await ada('/remove', { form: {} })).status, 409);
  assert.equal(await s.balance(), 1000);
  await s.anon('/admin/credits/refund', { form: { member: 'github:ada', amount: '10' }, headers: admin });
  assert.equal((await ada('/remove', { form: {} })).status, 200);
  assert.equal(await s.db.get('github:ada'), undefined);
  assert.equal((await s.db.credits.recent()).length, 2, 'the ledger stays, without the name');
});

const autoOn = async (s, { card = true, amount = 10, limit = 30 } = {}) => {
  const ada = await s.join();
  await s.db.claims.save(AGENT.id, 'github:ada', 'github', 'x');
  if (card) {
    await s.topup(ada, 10, { save: 'yes' });
    await ada('/me/credits/settings', { form: { topup: String(amount), limit: String(limit), auto: 'yes', alerts: 'yes' } });
  }
  assert.match((await ada('/me/credits/auto-retest', { form: { ref: AGENT.id, on: 'yes' } })).location, /autoon/);
  return ada;
};

run('an automatic retest runs once per grade, from the balance, on the grade\'s date alone', async (s) => {
  const ada = await autoOn(s);
  assert.equal(s.stripe.find((x) => x.path === '/checkout/sessions').form.get('payment_intent_data[setup_future_usage]'), 'off_session');
  const acc = await s.db.credits.account('github:ada');
  assert.equal(acc.card_label, 'Visa ending 4242');
  assert.match(acc.consent_text, /\$10 when an automatic retest is due.*\$30 a month/);
  assert.ok(acc.consent_at);
  s.now = onDay(RETEST_DAY - 1);
  assert.equal((await s.cron()).credits.retests.due, 0);
  s.now = onDay(RETEST_DAY);
  await Promise.all([s.cron(), s.cron()]);
  await s.cron();
  assert.equal(await s.balance(), 500);
  const sent = s.graderCalls.filter((c) => !c.body.check);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body.agent, new RegExp(AGENT.endpoint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(s.stripe.filter((x) => x.path === '/payment_intents').length, 0, 'there was enough balance');
  assert.ok(s.emails.some((e) => /retest has started/.test(e.subject)));
  assert.match((await ada('/me/credits')).text, /\(automatic\)/);
  const bob = await s.join('bob');
  assert.match((await bob('/me/credits/auto-retest', { form: { ref: AGENT.id, on: 'no' } })).location, /notyours/);
});

run('automatic top-up charges the saved card once, even when Stripe\'s answer is lost', async (s) => {
  await autoOn(s);
  await s.db.credits.add({ id: 'use', memberId: 'github:ada', key: 'use', kind: 'refund', cents: -1000 });
  s.now = onDay(RETEST_DAY);
  s.charge = 'lost';
  await s.cron();
  assert.equal(await s.balance(), 0);
  await s.cron();
  assert.equal(await s.balance(), 500, '$10 in, $5 set aside');
  const asks = s.stripe.filter((x) => x.path === '/payment_intents');
  assert.equal(asks.length, 2);
  assert.equal(asks[0].key, asks[1].key);
  assert.equal(asks[0].form.get('off_session'), 'true');
  // Stripe's own message about the same charge adds nothing.
  const pi = (await s.db.credits.entries('github:ada')).find((e) => e.auto).payment_intent;
  await s.hook('payment_intent.succeeded', { id: pi, amount: 1000, metadata: { source: 'agent-parrot', kind: 'credits', id: (await s.db.credits.account('github:ada')).id, auto: '1' } });
  assert.equal(await s.balance(), 500);
});

for (const code of ['authentication_required', 'card_declined']) {
  run(`a charge the bank refuses (${code}) starts nothing, emails the builder once and is not tried again by itself`, async (s) => {
    const ada = await autoOn(s);
    await s.db.credits.add({ id: 'use', memberId: 'github:ada', key: 'use', kind: 'refund', cents: -1000 });
    s.now = onDay(RETEST_DAY);
    s.charge = code;
    await s.cron();
    await s.cron();
    assert.equal(s.stripe.filter((x) => x.path === '/payment_intents').length, 1);
    assert.equal(s.graderCalls.filter((c) => !c.body.check).length, 0);
    assert.equal(s.emails.filter((e) => /needs you/.test(e.subject)).length, 1);
    await s.topup(ada, 10);
    await s.cron();
    assert.equal(await s.balance(), 500, 'adding credits starts the waiting retest');
  });
}

run('the monthly limit stops automatic charges and retests, with one email', async (s) => {
  await autoOn(s, { amount: 25, limit: 20 });
  await s.db.credits.add({ id: 'use', memberId: 'github:ada', key: 'use', kind: 'refund', cents: -1000 });
  s.now = onDay(RETEST_DAY);
  await s.cron();
  await s.cron();
  assert.equal(s.stripe.filter((x) => x.path === '/payment_intents').length, 0);
  assert.equal(s.emails.filter((e) => /limit is reached/.test(e.subject)).length, 1);
  assert.equal(await s.balance(), 0);
});

run('no card and no balance: one email and nothing else; an agent that won\'t answer costs nothing', async (s) => {
  const ada = await autoOn(s, { card: false });
  s.now = onDay(RETEST_DAY);
  await s.cron();
  await s.cron();
  assert.equal(s.emails.filter((e) => /Add credits to retest/.test(e.subject)).length, 1);
  assert.equal(s.graderCalls.length, 0);
  await s.topup(ada, 10);
  s.checkFails = true;
  await s.cron();
  await s.cron();
  assert.equal(await s.balance(), 1000);
  assert.equal(s.graderCalls.length, 1, 'asked once a day');
  assert.equal(s.emails.filter((e) => /couldn't start/.test(e.subject)).length, 1);
});

run('removing the card switches automatic top-ups off', async (s) => {
  const ada = await autoOn(s);
  await ada('/me/credits/card/remove', { form: {} });
  const acc = await s.db.credits.account('github:ada');
  assert.deepEqual([acc.payment_method, acc.auto_topup], [null, false]);
  assert.ok(s.stripe.some((x) => x.path === '/payment_methods/pm_1/detach'));
  await ada('/me/credits/settings', { form: { topup: '10', limit: '30', auto: 'yes' } });
  assert.equal((await s.db.credits.account('github:ada')).auto_topup, false, 'no card, no automatic top-up');
  for (const form of [{ limit: '' }, { limit: '0' }, { limit: '30', topup: 'x' }]) assert.match((await ada('/me/credits/settings', { form })).location, /badsettings/);
});

run('the daily check adds a payment the webhook never told us about', async (s) => {
  const ada = await s.join();
  await ada('/me/credits');
  const id = (await s.db.credits.account('github:ada')).id;
  s.listed = [{ id: 'pi_lost', status: 'succeeded', amount_received: 2500, metadata: { source: 'agent-parrot', kind: 'credits', id } }, { id: 'pi_other', status: 'succeeded', amount_received: 500, metadata: { source: 'agent-parrot', kind: 'test', id: 'x' } }];
  assert.deepEqual((await s.cron()).credits.check, { seen: 1, added: 1 });
  assert.equal(await s.balance(), 2500);
  assert.equal((await s.cron()).credits.check, undefined, 'once a day');
});

// ----- Retest reminders, separate from credits -----
run('retest reminders: off by default', async (s) => {
  await s.join();
  await s.db.claims.save(AGENT.id, 'github:ada', 'github', 'x');
  s.now = onDay(NOTICE_DAY);
  await s.cron();
  assert.equal(s.emails.length, 0);
}, { creditsOn: false });

run('retest reminders: one email per grade, only to the claimed listing\'s owner, with a stop link', async (s) => {
  await s.join();
  await s.join('bob'); // a member with no claimed listing
  await s.db.claims.save(AGENT.id, 'github:ada', 'github', 'x');
  s.now = onDay(NOTICE_DAY - 1);
  await s.cron();
  assert.equal(s.emails.length, 0);
  s.now = onDay(NOTICE_DAY);
  s.mailDown = true;
  await s.cron();
  s.mailDown = false;
  await Promise.all([s.cron(), s.cron()]);
  await s.cron();
  assert.deepEqual(s.emails.map((e) => e.to), ['ada@example.com']);
  assert.match(s.emails[0].text, new RegExp(`/request\\?ref=${AGENT.id}`));
  assert.doesNotMatch(s.emails[0].text, /credits/i);
  const stop = new URL(/Stop these emails: (\S+)/.exec(s.emails[0].text)[1]);
  const path = stop.pathname + stop.search;
  assert.match((await s.anon(path)).text, /Yes, stop these emails/);
  assert.equal((await s.db.claims.get(AGENT.id)).retest_emails, true, 'opening the link changes nothing');
  assert.equal((await s.anon(path.replace(/t=.{4}/, 't=xxxx'), { form: {} })).status, 400);
  await s.anon(path, { form: {} });
  assert.equal((await s.db.claims.get(AGENT.id)).retest_emails, false);
}, { creditsOn: false, retestRemindersOn: true });

run('with an automatic retest on, the email names the date and the balance instead', async (s) => {
  await autoOn(s);
  s.now = onDay(NOTICE_DAY);
  s.emails.length = 0;
  await s.cron();
  assert.match(s.emails[0].text, /automatic retest runs on .*\$5 from your credits\. Your balance is \$10/s);
});

test('grades due: never our own agents, the baseline or a grade still being scored', () => {
  const far = new Date('2030-01-01');
  assert.ok(gradesDue(NOTICE_DAY, far).length > 3);
  assert.ok(gradesDue(NOTICE_DAY, far).every((a) => !a.ownAgent && !a.provisional && a.id !== BASELINE_AGENT_ID));
  assert.equal(gradesDue(NOTICE_DAY, new Date('2020-01-01')).length, 0);
});

// ----- The paying builders count, with credits off -----
run('paying builders: claimed listing plus a real payment, each person once, one email at five', async (s) => {
  const draft = (id, o) => s.db.testRequests.draft({ id, memberId: null, agentRef: null, agent: 'https://x.example', name: 'X', whatItDoes: 'x', model: '', task: '', contact: '', email: '', plan: 'test', checkNote: null, priceUsd: 5, ...o });
  const card = (id, session = `cs_live_${id}abcdefgh`) => s.db.testRequests.cardPaid(id, { sessionId: session, paymentIntent: `pi_${id}` });
  const who = ['b1', 'b2', 'b3', 'b4', 'b5'];
  for (const w of who) { await s.join(w); await s.db.claims.save(`mcp:io.github.${w}/x`, `github:${w}`, 'github', 'x'); }
  await s.join('robd-hub'); await s.db.claims.save('mcp:com.rob/x', 'github:robd-hub', 'github', 'x');
  await draft('r_rob', { memberId: 'github:robd-hub' }); await card('r_rob');
  await s.join('noclaim'); await draft('r_noclaim', { memberId: 'github:noclaim' }); await card('r_noclaim');
  await draft('r1', { memberId: 'github:b1' }); await card('r1');
  await draft('r1b', { memberId: 'github:b1' }); await card('r1b');
  await draft('r2', { email: 'B2@example.com' }); await card('r2'); // ordered before signing in
  await draft('r3', { memberId: 'github:b3' }); await s.db.testRequests.sent('r3', { requestUrl: 'https://github.com/a/b/issues/3', tx: '0xabc', paidBy: 'usdc' });
  await draft('r4', { memberId: 'github:b4' }); await card('r4'); await s.db.testRequests.refunded('pi_r4');
  await draft('r5', { memberId: 'github:b5' }); await card('r5', 'cs_test_practice12345');
  const page = async () => (await s.anon('/admin/builders', { headers: admin })).text;
  assert.match(await page(), /<b>3<\/b> of 5/);
  await s.cron();
  assert.equal(s.emails.length, 0);
  await draft('r4b', { memberId: 'github:b4' }); await card('r4b');
  await draft('r5b', { memberId: 'github:b5' }); await card('r5b');
  s.mailDown = true; await s.cron(); s.mailDown = false;
  await s.cron();
  await s.cron();
  assert.equal(s.emails.length, 1);
  assert.equal(s.emails[0].to, 'rob@example.com');
  assert.match(s.emails[0].subject, /^5 live builders have paid/);
  assert.match(await page(), /has been emailed/);
}, { creditsOn: false });
