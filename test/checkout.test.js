import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { signWebhook, verifyWebhook, formEncode } from '../src/checkout.js';
import { orderKey } from '../src/cost-checks.js';

// Automatic card checkout: our own Stripe Checkout Sessions, the webhook, and what follows a payment.
const WHSEC = 'whsec_test_secret';
const GRADER_SECRET = 'parrot-grader-secret-0123';
const ISSUE = 'https://github.com/robd-hub/agent-report-card/issues/77';
const config = {
  baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', cardPaymentLink: 'https://buy.stripe.example/x',
  costCheckLink: 'https://buy.stripe.example/cc', costCheckBundleLink: 'https://buy.stripe.example/bundle', adminEmail: 'rob@example.com',
  stripeSecretKey: 'rk_test_x', stripeWebhookSecret: WHSEC, parrotGraderSecret: GRADER_SECRET, linkedin: {}, google: {}, github: {},
};
const good = { agent: 'https://my-agent.example/api', whatItDoes: 'Answers questions about invoices.', name: 'Invoice Bot', email: 'buyer@example.com' };

async function start(extra = {}) {
  const db = await connect();
  const graderCalls = [];
  const stripeCreates = [];
  const sessions = new Map();
  const emails = [];
  let graderDown = false;
  let stripeDown = false;
  let n = 0;
  const fetchFn = async (url, init = {}) => {
    url = String(url);
    if (url === 'https://grader.example/api/request/') {
      const body = JSON.parse(init.body);
      graderCalls.push({ body, auth: init.headers?.Authorization ?? null });
      if (body.check) return Response.json({ status: 'ok', priceUsd: 2.5, regrade: false });
      if (graderDown) return Response.json({ status: 'unavailable', error: 'down for a moment' }, { status: 503 });
      return Response.json({ status: 'opened', request: ISSUE, priceUsd: 2.5 }, { status: 201 });
    }
    if (url === 'https://api.stripe.com/v1/checkout/sessions' && init.method === 'POST') {
      if (stripeDown) return Response.json({ error: { message: 'down' } }, { status: 500 });
      const form = new URLSearchParams(init.body);
      stripeCreates.push({ form, auth: init.headers.Authorization });
      const id = `cs_test_session${String(++n).padStart(6, '0')}`;
      sessions.set(id, {
        id, object: 'checkout.session', payment_status: 'unpaid', currency: 'usd', amount_total: Number(form.get('line_items[0][price_data][unit_amount]')),
        metadata: { source: form.get('metadata[source]'), kind: form.get('metadata[kind]'), id: form.get('metadata[id]') }, customer_email: form.get('customer_email'),
        payment_intent: `pi_${n}`, url: `https://checkout.stripe.example/${id}`,
      });
      return Response.json(sessions.get(id));
    }
    const m = /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions\/(.+)$/.exec(url);
    if (m) return sessions.has(m[1]) ? Response.json(sessions.get(m[1])) : Response.json({ error: { message: 'No such session' } }, { status: 404 });
    if (url.startsWith('https://api.github.com/')) return Response.json({ state: 'open', comments: 0, closed_at: null });
    return new Response('nope', { status: 404 });
  };
  const sendEmail = async (msg) => emails.push(msg);
  const app = createApp({ db, config: { ...config, ...extra }, fetchFn, lookup: async () => [{ address: '93.184.216.34', family: 4 }], getHeadlines: async () => [], writeStories: null, sendEmail });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (path, { form, raw, headers = {} } = {}) => {
    const init = form ? { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() }
      : raw !== undefined ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw } : {};
    const res = await fetch(base + path, { ...init, redirect: 'manual' });
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
  const pay = (id) => {
    const s = sessions.get(id);
    s.payment_status = 'paid';
    s.customer_details = { email: s.customer_email };
    return s;
  };
  const hook = (type, object) => {
    const raw = JSON.stringify({ type, data: { object } });
    return req('/api/stripe/webhook', { raw, headers: { 'stripe-signature': signWebhook(raw, WHSEC) } });
  };
  return { db, req, pay, hook, graderCalls, stripeCreates, sessions, emails, setGraderDown: (v) => (graderDown = v), setStripeDown: (v) => (stripeDown = v), close: () => server.close() };
}

// Fills in /request and returns the saved row's id.
async function saveRequest(s, form = good) {
  const saved = await s.req('/request', { form });
  assert.equal(saved.status, 303);
  return decodeURIComponent(saved.location.split('/').pop());
}

test('Stripe signatures and form encoding', () => {
  const raw = JSON.stringify({ type: 'x', data: {} });
  assert.deepEqual(verifyWebhook(raw, signWebhook(raw, 'k'), 'k'), { type: 'x', data: {} });
  assert.equal(verifyWebhook(raw, signWebhook(raw, 'other'), 'k'), null);
  assert.equal(verifyWebhook(raw, signWebhook(raw, 'k', 1000), 'k'), null, 'too old');
  assert.equal(formEncode({ a: { 0: { b: 1 } }, c: '', d: undefined, e: 'x' }).toString(), 'a%5B0%5D%5Bb%5D=1&e=x');
});

test('card checkout: Stripe asks only for the card, and the paid test starts by itself, once', async () => {
  const s = await start();
  try {
    const id = await saveRequest(s);
    const page = await s.req(`/request/${id}`);
    assert.match(page.text, /Stripe only asks for your card/);
    assert.doesNotMatch(page.text, /asks for your agent's link once more/);

    const go = await s.req(`/request/${id}/card`);
    assert.equal(go.status, 303);
    assert.match(go.location, /^https:\/\/checkout\.stripe\.example\/cs_test_/);
    const { form, auth } = s.stripeCreates[0];
    assert.equal(auth, 'Bearer rk_test_x');
    assert.equal(form.get('line_items[0][price_data][unit_amount]'), '250', 'price from the saved row');
    assert.equal(form.get('client_reference_id'), id);
    assert.equal(form.get('metadata[source]'), 'agent-parrot');
    assert.equal(form.get('customer_email'), 'buyer@example.com');
    assert.equal(form.get('success_url'), `http://localhost/request/${id}?paid={CHECKOUT_SESSION_ID}`);
    assert.equal(form.get('custom_fields[0][key]'), null, 'no extra questions on Stripe\'s page');

    const sessionId = go.location.split('/').pop();
    const paid = s.pay(sessionId);
    const first = await s.hook('checkout.session.completed', paid);
    assert.equal(first.status, 200);
    const sent = s.graderCalls.filter((c) => !c.body.check);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.payment, sessionId);
    assert.equal(sent[0].auth, `Bearer ${GRADER_SECRET}`);
    assert.equal(sent[0].body.whatItDoes, good.whatItDoes);
    assert.equal(sent[0].body.email, undefined, 'the private email never goes to the grader');

    const row = await s.db.testRequests.get(id);
    assert.equal(row.request_url, ISSUE);
    assert.equal(row.paid_by, 'card');
    assert.equal(row.payment_intent, 'pi_1');
    assert.ok(s.emails.some((e) => e.to === 'buyer@example.com' && e.text.includes(`/request/${id}`)), 'buyer gets the status link');
    assert.ok(s.emails.some((e) => e.to === 'rob@example.com'));

    // Stripe retries, and the buyer comes back: nothing happens twice.
    const mails = s.emails.length;
    await s.hook('checkout.session.completed', paid);
    const back = await s.req(`/request/${id}?paid=${sessionId}`);
    assert.match(back.text, /See the full request/);
    assert.equal(s.graderCalls.filter((c) => !c.body.check).length, 1);
    assert.equal(s.emails.length, mails);

    // A bad signature is refused.
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: paid } });
    assert.equal((await s.req('/api/stripe/webhook', { raw, headers: { 'stripe-signature': signWebhook(raw, 'wrong') } })).status, 400);
  } finally {
    s.close();
  }
});

test('coming back from Stripe starts the test even before the webhook arrives', async () => {
  const s = await start();
  try {
    const id = await saveRequest(s);
    const sessionId = (await s.req(`/request/${id}/card`)).location.split('/').pop();
    assert.match((await s.req(`/request/${id}?paid=${sessionId}`)).text, /Choose how to pay/, 'not paid yet: nothing starts');
    s.pay(sessionId);
    const back = await s.req(`/request/${id}?paid=${sessionId}`);
    assert.match(back.text, /See the full request/);
    assert.equal((await s.db.testRequests.get(id)).request_url, ISSUE);
    // Someone else's checkout id does nothing.
    const other = await saveRequest(s, { ...good, name: 'Other Bot' });
    await s.req(`/request/${other}?paid=${sessionId}`);
    assert.equal((await s.db.testRequests.get(other)).paid_at, null);
  } finally {
    s.close();
  }
});

test('a paid test the grader can\'t take yet waits, shows as paid, and the hourly retry sends it', async () => {
  const s = await start();
  try {
    const id = await saveRequest(s);
    const sessionId = (await s.req(`/request/${id}/card`)).location.split('/').pop();
    s.setGraderDown(true);
    await s.hook('checkout.session.completed', s.pay(sessionId));
    let row = await s.db.testRequests.get(id);
    assert.ok(row.paid_at && !row.request_url);
    assert.equal(row.send_attempts, 1);
    assert.match((await s.req(`/request/${id}`)).text, /Paid. Starting your test/);
    assert.ok(s.emails.some((e) => e.to === 'rob@example.com' && /not started yet/.test(e.subject)));
    assert.match((await s.req('/admin/requests', { headers: {} })).text, /./);

    s.setGraderDown(false);
    const cron = JSON.parse((await s.req('/api/cron/payments')).text);
    assert.deepEqual(cron, { waiting: 1, sent: 1 });
    row = await s.db.testRequests.get(id);
    assert.equal(row.request_url, ISSUE);
    assert.equal(s.graderCalls.filter((c) => !c.body.check).at(-1).body.payment, sessionId);
  } finally {
    s.close();
  }
});

test('Cost Check and bundle payments move the order to the queue and send the Polly Test', async () => {
  const s = await start();
  try {
    const id = await saveRequest(s, { ...good, plan: 'bundle' });
    const cc = await s.db.costChecks.create({
      id: 'cc_bundle_1', memberId: null, agentRef: null, agentName: 'Invoice Bot', contactEmail: 'buyer@example.com', currentModel: 'big-model',
      priceIn: null, priceOut: null, monthlyVolume: null, systemPrompt: '', questions: 'a\nb', fileName: 'q.txt', questionCount: 2, draftSample: false,
      whatItDoes: good.whatItDoes, bundle: true, shareOk: false, createdAt: new Date().toISOString(), testRequestId: id,
    });
    const session = {
      id: 'cs_test_bundlepay000001', payment_status: 'paid', currency: 'usd', amount_total: 750, payment_intent: 'pi_bundle',
      metadata: { source: 'agent-parrot', kind: 'costcheck', id: cc.id }, customer_details: { email: 'buyer@example.com' },
    };
    await s.hook('checkout.session.completed', session);
    const order = await s.db.costChecks.get(cc.id);
    assert.equal(order.status, 'paid');
    assert.equal(order.payment_intent, 'pi_bundle');
    const tr = await s.db.testRequests.get(id);
    assert.equal(tr.request_url, ISSUE);
    assert.equal(tr.paid_by, 'bundle');
    assert.equal(s.graderCalls.filter((c) => !c.body.check).length, 1);
    assert.ok(s.emails.some((e) => e.to === 'buyer@example.com' && e.text.includes(`/cost-check/cc_bundle_1?key=${orderKey(config.sessionSecret, 'cc_bundle_1')}`) && e.text.includes(`/request/${id}`)));

    // Paid too little: nothing moves.
    const cheap = await s.db.costChecks.create({ id: 'cc_cheap_1', memberId: null, agentRef: null, agentName: 'X', contactEmail: '', currentModel: 'm', priceIn: null, priceOut: null,
      monthlyVolume: null, systemPrompt: '', questions: 'a', fileName: 'q.txt', questionCount: 1, draftSample: false, whatItDoes: '', bundle: false, shareOk: false, createdAt: new Date().toISOString() });
    await s.hook('checkout.session.completed', { ...session, id: 'cs_test_cheappay0000001', amount_total: 400, metadata: { source: 'agent-parrot', kind: 'costcheck', id: cheap.id } });
    assert.equal((await s.db.costChecks.get(cheap.id)).status, 'new');

    // A refund made in Stripe cancels the order, marks the test and tells Rob to close the request.
    await s.hook('charge.refunded', { object: 'charge', refunded: true, payment_intent: 'pi_bundle' });
    assert.equal((await s.db.costChecks.get(cc.id)).status, 'cancelled');
    assert.ok((await s.db.testRequests.get(id)).refunded_at);
    assert.ok(s.emails.some((e) => e.subject === 'Refund recorded' && e.text.includes(ISSUE)));
  } finally {
    s.close();
  }
});

test('checkouts that aren\'t ours, and a second payment for the same thing, start nothing', async () => {
  const s = await start();
  try {
    const id = await saveRequest(s);
    const out = await s.hook('checkout.session.completed', { id: 'cs_live_graderlink00001', payment_status: 'paid', amount_total: 250, currency: 'usd', metadata: {} });
    assert.match(out.text, /not ours/);
    const a = (await s.req(`/request/${id}/card`)).location.split('/').pop();
    await s.hook('checkout.session.completed', s.pay(a));
    // The first paid checkout went to the grader; a second one (another tab) only gets Rob a refund note.
    await s.db.testRequests.get(id);
    const second = { ...s.sessions.get(a), id: 'cs_test_secondtab000001', payment_intent: 'pi_second' };
    const dup = await s.hook('checkout.session.completed', second);
    assert.match(dup.text, /already paid/);
    assert.equal(s.graderCalls.filter((c) => !c.body.check).length, 1);
    assert.ok(s.emails.some((e) => /Paid twice/.test(e.subject)));
  } finally {
    s.close();
  }
});

test('without a Stripe key, the fixed Payment Links stay', async () => {
  const s = await start({ stripeSecretKey: undefined, stripeWebhookSecret: undefined });
  try {
    const id = await saveRequest(s);
    assert.match((await s.req(`/request/${id}`)).text, /asks for your agent's link once more/);
    const go = await s.req(`/request/${id}/card`);
    assert.match(go.location, /^https:\/\/buy\.stripe\.example\/x\?client_reference_id=/);
    assert.equal(s.stripeCreates.length, 0);
    assert.equal((await s.req('/api/stripe/webhook', { raw: '{}' })).status, 503);
  } finally {
    s.close();
  }
});

test('if our checkout can\'t start, a Cost Check never falls back to the fixed (possibly old-price) Payment Link', async () => {
  const s = await start();
  try {
    const cc = await s.db.costChecks.create({ id: 'cc_down_1', memberId: null, agentRef: null, agentName: 'X', contactEmail: 'buyer@example.com', currentModel: 'm', priceIn: null, priceOut: null,
      monthlyVolume: null, systemPrompt: '', questions: 'a', fileName: 'q.txt', questionCount: 1, draftSample: false, whatItDoes: '', bundle: false, shareOk: false, createdAt: new Date().toISOString() });
    s.setStripeDown(true);
    const r = await s.req(`/cost-check/${cc.id}/pay?key=${orderKey(config.sessionSecret, cc.id)}`);
    assert.equal(r.status, 303);
    assert.equal(r.location, `/cost-check/${cc.id}?saved=payfailed`);
    assert.ok(!r.location.includes('buy.stripe.example'));
  } finally {
    s.close();
  }
});
