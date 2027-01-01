// Automatic card checkout (Rob, 2 Dec 2026; plan https://claude.ai/artifact/Hp37eJ9S9iBoSpBevrxgSL).
//
// Instead of the fixed Stripe Payment Links, the site makes its own Stripe Checkout Session for each order, with the
// price set here from the saved row and the row's id in client_reference_id and metadata. Stripe's page then asks only
// for the card (no repeated "agent link" question). Once Stripe says it is paid, fulfil() does what Rob did by hand:
//   - Polly Test (price from prices.js, retests the same): send the saved details to the grader (POST <GRADER_URL>/api/request/) with the
//     checkout id as the payment and PARROT_GRADER_SECRET (agent-report-card PR #79). The grader checks the payment
//     with Stripe, opens the GitHub request, and the bot checks it again before grading.
//   - Cost Check: the order moves to "Paid, in the queue". The pilot run stays by hand (docs/cost-check.md).
//   - Bundle (Polly Test + Cost Check): both of the above.
// Then the buyer gets an email with their status link and Rob gets a note.
//
// Two ways in, one function: Stripe's webhook (POST /api/stripe/webhook) and the buyer landing back on their page
// (?paid=<checkout id>), whichever comes first. Marking a row paid only succeeds once, so the second does nothing,
// and the grader finds an existing request by checkout id, so a test is never opened twice. A paid row the grader
// couldn't take yet is retried by /api/cron/payments. Refunds stay by hand in Stripe: the webhook marks the row
// refunded and emails Rob to close the grade request if it hasn't run.
//
// Off until STRIPE_SECRET_KEY is set; then the old Payment Links are only a fallback if Stripe can't be reached.
// No Stripe library: three plain API calls and the webhook signature check (the same as the grader's src/lib/stripe.ts).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { privateLink } from './cost-checks.js';
import { COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD } from './prices.js';

export const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
export const SOURCE = 'agent-parrot';
const STRIPE = 'https://api.stripe.com/v1';
const STRIPE_MS = 10000;
export const MAX_SENDS = 12; // the hourly retry gives up after about half a day and leaves it to Rob

export const checkoutOn = (config) => Boolean(config.stripeSecretKey);

// Stripe's form encoding, with nested keys like line_items[0][price_data][currency].
export function formEncode(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

// Checks a Stripe-Signature header (https://docs.stripe.com/webhooks#verify-manually). Returns the event or null.
export function verifyWebhook(rawBody, header, secret, now = Date.now()) {
  if (!header || !secret) return null;
  const parts = String(header).split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!t || !/^\d+$/.test(t) || !sigs.length) return null;
  if (Math.abs(now / 1000 - Number(t)) > 300) return null;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const ok = sigs.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
  if (!ok) return null;
  try {
    return JSON.parse(rawBody);
  } catch {
    return null;
  }
}

// Builds a valid signature header, for tests.
export const signWebhook = (rawBody, secret, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')}`;

export function checkout({ db, config, fetchFn = fetch, sendEmail = null, sendToGrader, onBrief = null, credits = null }) {
  const base = config.baseUrl;
  const stripe = async (path, { method = 'GET', body, idempotencyKey } = {}) => {
    const res = await fetchFn(`${STRIPE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${config.stripeSecretKey}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: body ? formEncode(body).toString() : undefined,
      signal: AbortSignal.timeout(STRIPE_MS),
    });
    if (res.status === 404) return null;
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`Stripe ${res.status}: ${j?.error?.message ?? ''}`.slice(0, 300)), { status: res.status, code: j?.error?.code ?? null });
    return j;
  };
  const mail = (msg) => (sendEmail && msg.to ? sendEmail({ ...msg, text: [].concat(msg.text).join('\n') }).catch((err) => console.error('Checkout email failed:', err)) : null);
  const toRob = (subject, lines) => mail({ to: config.adminEmail, subject, text: lines.join('\n') });

  // Starts a checkout. kind is test (a test_requests row) or costcheck (a cost_checks row, alone or the bundle).
  // Returns Stripe's page address, or null if Stripe couldn't be reached (the caller falls back to the Payment Link).
  // site is the address to come back to (the front door's own host); back may already carry a query.
  async function start({ kind, id, amountUsd, name, email, back, site = base, extra = {} }) {
    if (!checkoutOn(config) || !(amountUsd > 0)) return null;
    const meta = { source: SOURCE, kind, id, ...(extra.saveCard ? { save_card: '1' } : {}) };
    const join = back.includes('?') ? '&' : '?';
    try {
      const s = await stripe('/checkout/sessions', {
        method: 'POST',
        body: {
          mode: 'payment',
          client_reference_id: id,
          customer_email: extra.customer ? undefined : email || undefined,
          customer: extra.customer,
          customer_creation: extra.saveCard && !extra.customer ? 'always' : undefined,
          success_url: `${site}${back}${join}paid={CHECKOUT_SESSION_ID}`,
          cancel_url: `${site}${back}`,
          line_items: { 0: { quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(amountUsd * 100), product_data: { name } } } },
          metadata: meta,
          payment_intent_data: { metadata: meta, description: name, setup_future_usage: extra.saveCard ? 'off_session' : undefined },
        },
      });
      return s?.url ?? null;
    } catch (err) {
      console.error('Stripe checkout failed:', err);
      return null;
    }
  }

  // Sends a paid Polly Test to the grader. Returns the row (with request_url once it is open).
  async function sendTest(row, sessionId, paidBy) {
    if (row.request_url) return row;
    const reply = await sendToGrader({
      agent: row.agent, whatItDoes: row.what_it_does, name: row.name, model: row.model, task: row.task, contact: row.contact, payment: sessionId,
    });
    if (reply.status === 'opened' && /^https:\/\/github\.com\/.+\/issues\/\d+$/.test(String(reply.request ?? ''))) {
      return db.testRequests.sent(row.id, { requestUrl: reply.request, tx: sessionId, priceUsd: Number(reply.priceUsd) || null, paidBy });
    }
    const attempts = await db.testRequests.sendFailed(row.id, String(reply.error ?? reply.status ?? 'no answer').slice(0, 300));
    if (attempts === 1 || attempts === MAX_SENDS) {
      await toRob(`Paid Polly Test not started yet: ${row.name || row.agent}`, [
        `${paidBy === 'credits' || row.credit_ref ? 'A test was paid from credits' : 'A card payment came in'} but the grader didn't open the request${attempts === MAX_SENDS ? `, after ${MAX_SENDS} tries. It won't be retried again` : '. It is retried every hour'}.`,
        `Grader said: ${reply.error ?? reply.status}`,
        `Agent: ${row.agent}`, `Payment: ${sessionId}`, '',
        `${base}/admin/requests (link the request by hand${row.credit_ref ? '; after the last try the credits go back to the builder by themselves' : ', or refund in Stripe'})`,
      ]);
    }
    return db.testRequests.get(row.id);
  }

  // A second payment for something already paid (two tabs, or card after USDC). Nothing starts twice; Rob refunds one.
  async function paidTwice(session, link) {
    await toRob('Paid twice: refund one', [
      `Stripe checkout ${session.id} ($${(Number(session.amount_total) || 0) / 100}) is for something that was already paid.`,
      'Nothing was started twice. Refund this payment in Stripe.', link,
    ]);
    return { ignored: 'already paid', duplicate: true };
  }

  // Everything that follows a paid checkout. Safe to call any number of times for the same session.
  async function fulfil(session) {
    const meta = session?.metadata ?? {};
    if (meta.source !== SOURCE || !SESSION_ID.test(String(session?.id ?? ''))) return { ignored: 'not ours' };
    if (session.payment_status !== 'paid') return { ignored: 'not paid yet' };
    if (session.currency && session.currency !== 'usd') return { ignored: 'not US dollars' };
    const paidUsd = (Number(session.amount_total) || 0) / 100;
    const buyer = session.customer_details?.email || session.customer_email || '';
    const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;

    if (meta.kind === 'test') {
      const row = await db.testRequests.get(meta.id);
      if (!row) return { ignored: 'no such request' };
      if (paidUsd + 1e-9 < Number(row.price_usd || 0)) return { ignored: 'paid less than the price' };
      const first = await db.testRequests.cardPaid(row.id, { sessionId: session.id, paymentIntent: pi, paidBy: 'card' });
      if (!first && row.stripe_session !== session.id) return paidTwice(session, `${base}/admin/requests`);
      const now = await sendTest(first ?? row, session.id, 'card');
      if (first) {
        const status = `${base}/request/${encodeURIComponent(row.id)}`;
        await mail({ to: row.email || buyer, subject: `Payment received: Polly is testing ${row.name || 'your agent'}`, text: [
          `Thanks, your $${paidUsd} card payment went through.`, '',
          now.request_url ? 'Your Full Polly Test request is open. Follow it here:' : "We're starting your Full Polly Test now. Follow it here:", status, '',
          'Polly usually finishes within a day. The grade, report and badge appear on that page.', '', 'Polly at Agent Parrot',
        ] });
        await toRob(`Card payment: Polly Test for ${row.name || row.agent} ($${paidUsd})`, [
          now.request_url ? `Sent to the grader: ${now.request_url}` : 'Not sent to the grader yet (see the next email if it keeps failing).', `${base}/admin/requests`,
        ]);
      }
      return { kind: 'test', id: row.id, request: now.request_url ?? null, first: Boolean(first) };
    }

    if (meta.kind === 'costcheck') {
      const row = await db.costChecks.get(meta.id);
      if (!row) return { ignored: 'no such order' };
      if (paidUsd + 1e-9 < (row.bundle ? BUNDLE_PRICE_USD : COST_CHECK_PRICE_USD)) return { ignored: 'paid less than the price' };
      const first = await db.costChecks.cardPaid(row.id, { sessionId: session.id, paymentIntent: pi });
      if (!first && row.stripe_session !== session.id) return paidTwice(session, `${base}/admin/cost-checks/${encodeURIComponent(row.id)}`);
      let test = null;
      if (row.bundle && row.test_request_id) {
        const tr = await db.testRequests.get(row.test_request_id);
        if (tr) {
          const firstTest = await db.testRequests.cardPaid(tr.id, { sessionId: session.id, paymentIntent: pi, paidBy: 'bundle' });
          test = await sendTest(firstTest ?? tr, session.id, 'bundle');
        }
      }
      if (first) {
        await mail({ to: row.contact_email || buyer, subject: `Payment received: your Cost Check${row.bundle ? ' and Full Polly Test' : ''}`, text: [
          `Thanks, your $${paidUsd} card payment went through.`, '',
          `Your Cost Check is in the queue: ${privateLink(config, row.id)}`, 'The report comes back by email, usually within a day.',
          ...(test ? ['', `Your Full Polly Test: ${base}/request/${encodeURIComponent(test.id)}`] : []), '', 'Polly at Agent Parrot',
        ] });
        await toRob(`Card payment: Cost Check for ${row.agent_name || 'an agent'} ($${paidUsd})`, [
          'The order is now "Paid, in the queue". Run the pilot by hand (docs/cost-check.md, always --dry-run first).',
          `${base}/admin/cost-checks/${encodeURIComponent(row.id)}`,
          ...(test ? [test.request_url ? `Its Polly Test was sent: ${test.request_url}` : 'Its Polly Test is not sent yet (retried hourly).'] : []),
        ]);
      }
      return { kind: 'costcheck', id: row.id, request: test?.request_url ?? null, first: Boolean(first) };
    }
    // A front-door research brief (src/front-door.js): that module keeps its own record.
    if (meta.kind === 'brief') {
      if (!onBrief) return { ignored: 'front door is off' };
      return onBrief({ session, paidUsd, paymentIntent: pi, buyer });
    }
    // Credits added to a builder's balance (src/credits.js).
    if (meta.kind === 'credits') return credits ? credits.toppedUp({ session, paidUsd, paymentIntent: pi, buyer }) : { ignored: 'credits are not here' };
    return { ignored: 'unknown kind' };
  }

  // Gives a card payment back in full (the front door's refund rule). Needs Refunds write on the Stripe key.
  async function refund(paymentIntent, why) {
    if (!checkoutOn(config) || !paymentIntent) return { ok: false, error: 'No card payment to refund.' };
    try {
      const r = await stripe('/refunds', { method: 'POST', body: { payment_intent: paymentIntent, metadata: { source: SOURCE, why: String(why ?? '').slice(0, 200) } } });
      return r?.id ? { ok: true, id: r.id } : { ok: false, error: 'Stripe gave no refund id.' };
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err).slice(0, 300) };
    }
  }

  // A refund made in Stripe (by hand). The charge carries its payment intent, which we saved when it was paid.
  async function refunded(charge) {
    const pi = typeof charge?.payment_intent === 'string' ? charge.payment_intent : null;
    const topup = credits ? await credits.refundSeen(charge) : null;
    if (topup) return topup;
    if (!pi || !charge.refunded) return { ignored: 'not a full refund' };
    const tests = await db.testRequests.refunded(pi);
    const checks = await db.costChecks.refunded(pi);
    if (!tests.length && !checks.length) return { ignored: 'not ours' };
    const open = tests.filter((r) => r.request_url && r.issue_state !== 'closed');
    await toRob('Refund recorded', [
      ...tests.map((r) => `Polly Test ${r.name || r.agent}: ${r.request_url || 'never sent'}`),
      ...checks.map((c) => `Cost Check ${c.agent_name || c.id}: cancelled (${base}/admin/cost-checks/${encodeURIComponent(c.id)})`),
      ...(open.length ? ['', 'Close the grade request above if it hasn\'t run yet: the grader bot doesn\'t know about refunds.'] : []),
    ]);
    return { refunded: tests.length + checks.length };
  }

  // The buyer came back from Stripe with ?paid=<id>: don't wait for the webhook.
  async function cameBack(sessionId, kind, id) {
    if (!checkoutOn(config) || !SESSION_ID.test(String(sessionId ?? ''))) return null;
    try {
      const s = await stripe(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
      if (!s || s.metadata?.kind !== kind || s.metadata?.id !== id) return null;
      return await fulfil(s);
    } catch (err) {
      console.error('Checkout return failed:', err);
      return null;
    }
  }

  // Hourly: paid Polly Tests the grader couldn't take yet.
  async function retry() {
    const rows = await db.testRequests.paidNotSent(MAX_SENDS);
    let sent = 0;
    for (const r of rows) {
      const after = await sendTest(r, r.credit_ref ?? r.stripe_session, r.paid_by === 'bundle' ? 'bundle' : r.credit_ref ? 'credits' : 'card');
      if (after.request_url) sent += 1;
    }
    return { waiting: rows.length, sent };
  }

  async function webhook(rawBody, signature) {
    const event = verifyWebhook(rawBody, signature, config.stripeWebhookSecret);
    if (!event) return { status: 400, body: { error: 'Bad signature.' } };
    const obj = event.data?.object;
    try {
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') return { status: 200, body: { received: true, ...(await fulfil(obj)) } };
      if (event.type === 'charge.refunded') return { status: 200, body: { received: true, ...(await refunded(obj)) } };
      const credit = credits ? await credits.stripeEvent(event.type, obj) : null;
      if (credit) return { status: 200, body: { received: true, ...credit } };
      return { status: 200, body: { received: true, ignored: event.type } };
    } catch (err) {
      console.error('Stripe webhook failed:', err);
      return { status: 500, body: { error: 'Try again later.' } }; // a 500 makes Stripe send it again
    }
  }

  return { on: checkoutOn(config), maxSends: MAX_SENDS, start, fulfil, refunded, cameBack, retry, webhook, refund, stripe, sendTest };
}
