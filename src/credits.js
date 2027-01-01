// Prepaid credits (Rob, 1 Jan 2027; scope https://claude.ai/artifact/1bEtaKnYbXLk5SKMVSFQRx). A builder adds money by
// card, then pays for Full Polly Tests, retests and Cost Checks from that balance, by hand or automatically before a
// grade turns 90 days old. Off until CREDITS_ON=1 and the card checkout are both set (docs/credits.md).
//
// How the money moves (src/db.js `credits`, one SQL statement each, so nothing can half-happen):
//   top-up     a paid Stripe payment adds to the balance, once per payment (the ledger key is the payment's id)
//   hold       starting a test sets its price aside and marks the order paid
//   spent      the grade is published (the grade request closes) or the Cost Check report is sent
//   return     the test couldn't be finished (the request closes as "not planned", or the grader never took it)
//   refund     unspent credits back to the card, pressed by Rob at /admin/credits
// The balance belongs to the member, not to a listing: a claim can lapse or move, the money stays theirs.
//
// Credits buy the run, never the letter. The grader is told a test is paid (a cr_ reference it checks at
// /api/credits/payment/<ref>) and nothing about balances or top-ups. An automatic retest starts on the grade's date
// alone, and its result replaces the old grade whether it went up or down.
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { allAgents, agentById } from './agents.js';
import { BASELINE_AGENT_ID } from './provenance.js';
import { claimsForMember } from './claims.js';
import { gradeAge, DUE_DAYS } from './freshness.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, COST_CHECK_PRICE_USD, usd } from './prices.js';
import { creditsPage, adminCreditsPage, payFromBalance, creditEmail, consentText } from './credit-views.js';
import { pageNotFound } from './views.js';

export const MIN_TOPUP_USD = 10;
export const MAX_TOPUP_USD = 200;
export const TOPUP_CHOICES = [10, 25, 50];
export const DEFAULT_LIMIT_USD = 30;
export const MAX_LIMIT_USD = 500;
export const REFUND_MONTHS = 12;
// Automatic retests run a week before the 90 days are up, so a blue check doesn't lapse, and are announced a week ahead.
export const RETEST_DAY = DUE_DAYS - 7;
export const NOTICE_DAY = RETEST_DAY - 7;
export const CREDIT_REF = /^cr_[A-Za-z0-9]{24}$/;
const DAY = 864e5;
const cents = (dollars) => Math.round(dollars * 100);
export const money = (c) => `${c < 0 ? '-' : ''}${usd(Math.abs(c) / 100)}`;
const newId = () => randomBytes(12).toString('hex');

// The switch. Credits need the card checkout, its webhook and the secret shared with the grader to work at all.
export const creditsOn = (config) => Boolean(config.creditsOn && config.stripeSecretKey && config.stripeWebhookSecret && config.parrotGraderSecret);

// Whole dollars between min and max, or null. Forms send text, and it may be empty or nonsense.
export function wholeDollars(value, min = MIN_TOPUP_USD, max = MAX_TOPUP_USD) {
  const t = String(value ?? '').trim().replace(/^\$/, '');
  const n = /^\d{1,4}$/.test(t) ? Number(t) : NaN;
  return n >= min && n <= max ? n : null;
}

export const monthStart = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
export const retestDate = (gradedAt, day = RETEST_DAY) => new Date(new Date(gradedAt).getTime() + day * DAY);
// Grades old enough for `day`, never our own agents, the baseline or a grade still being scored.
export const gradesDue = (day, now, agents = allAgents()) => agents.filter((a) => a.gradedAt && !a.ownAgent && !a.provisional && a.id !== BASELINE_AGENT_ID
  && gradeAge(a.gradedAt, now.getTime()).days >= day);

export function makeCredits({ db, config, sendEmail = null, now = () => new Date(), pay, readRequest, prepareRetest, agents = allAgents }) {
  const base = config.baseUrl;
  const on = creditsOn(config);
  const page = `${base}/me/credits`;
  const mail = async (msg) => {
    if (!sendEmail || !msg.to) return false;
    try {
      await sendEmail(msg);
      return true;
    } catch (err) {
      console.error('Credits email failed:', err);
      return false;
    }
  };
  const toRob = (subject, lines) => mail({ to: config.adminEmail, subject, text: lines.join('\n') });
  const toMember = async (memberId, o) => {
    const m = await db.get(memberId);
    return m?.email && m.email_verified ? mail(creditEmail({ to: m.email, firstName: m.first_name, page, ...o })) : false;
  };
  // An email that goes out once per key. If sending fails, the next run tries again.
  const onceTo = async (key, send) => {
    if (!(await db.once.claim(key))) return false;
    if (await send()) return true;
    await db.once.forget(key);
    return false;
  };
  const account = (memberId) => db.credits.open(memberId, newId());

  // ----- Money in -----
  async function startTopup({ member, amountUsd, saveCard = false, back = '/me/credits' }) {
    const acc = await account(member.id);
    return pay().start({ kind: 'credits', id: acc.id, amountUsd, name: 'Agent Parrot credits', email: member.email, back, extra: { saveCard, customer: acc.customer ?? undefined } });
  }

  async function addTopup({ acc, paymentIntent, amount, auto = false }) {
    const entry = await db.credits.add({ id: newId(), memberId: acc.member_id, key: `topup:${paymentIntent}`, kind: 'topup', cents: amount,
      label: auto ? 'Automatic top-up' : 'Credits added', auto, paymentIntent });
    if (entry && entry !== 'seen') {
      await db.credits.topupWorked(acc.member_id);
      return true;
    }
    return false;
  }

  // Which card it was. Stripe keeps the card; we keep its reference and a label like "Visa ending 4242".
  async function keepCard(acc, paymentIntent) {
    const pi = await pay().stripe(`/payment_intents/${encodeURIComponent(paymentIntent)}?expand[]=payment_method`);
    const pm = pi?.payment_method;
    if (!pi?.customer || !pm?.id) return;
    const label = pm.card ? `${String(pm.card.brand ?? 'Card').replace(/^./, (c) => c.toUpperCase())} ending ${pm.card.last4}` : 'Saved payment method';
    await db.credits.saveCard(acc.member_id, { customer: typeof pi.customer === 'string' ? pi.customer : pi.customer.id, paymentMethod: pm.id, label, from: paymentIntent });
  }

  // A paid Stripe checkout for credits (called by checkout.js, from the webhook or the builder coming back).
  async function toppedUp({ session, paidUsd, paymentIntent }) {
    const acc = await db.credits.byId(String(session.metadata?.id ?? ''));
    if (!acc || !paymentIntent) {
      await toRob('Credits paid for, but no account found', [`Stripe checkout ${session.id} ($${paidUsd}) has no matching credits account. Refund it in Stripe.`]);
      return { ignored: 'no such credits account' };
    }
    const first = await addTopup({ acc, paymentIntent, amount: cents(paidUsd) });
    if (session.metadata?.save_card === '1' && (first || !acc.card_from)) {
      await keepCard(acc, paymentIntent).catch((err) => console.error('Saving the card reference failed:', err));
    }
    if (first) {
      const fresh = await db.credits.account(acc.member_id);
      await toMember(acc.member_id, { subject: `${usd(paidUsd)} added to your credits`, lines: [`Your ${usd(paidUsd)} payment went through. Your balance is ${money(fresh.balance_cents)}.`], link: 'Your credits' });
      await toRob(`Credits added: ${usd(paidUsd)}`, [`Balance now ${money(fresh.balance_cents)}.`, `${base}/admin/credits`]);
    }
    return { kind: 'credits', first };
  }

  // Charges the saved card while the builder is away. 'ok', 'failed' (the bank said no or wants the builder there) or
  // 'later' (Stripe couldn't be reached: the next run asks again with the same key, so it can't charge twice).
  async function autoTopup(acc, reason) {
    const key = `auto:${createHash('sha256').update([acc.id, reason, acc.topup_cents, acc.payment_method, acc.topup_failures].join('|')).digest('hex').slice(0, 40)}`;
    try {
      const pi = await pay().stripe('/payment_intents', { method: 'POST', idempotencyKey: key, body: {
        amount: acc.topup_cents, currency: 'usd', customer: acc.customer, payment_method: acc.payment_method, off_session: true, confirm: true,
        description: 'Agent Parrot credits (automatic top-up)', metadata: { source: 'agent-parrot', kind: 'credits', id: acc.id, auto: '1' } } });
      if (pi?.status === 'succeeded') {
        const first = await addTopup({ acc, paymentIntent: pi.id, amount: Number(pi.amount_received ?? pi.amount), auto: true });
        if (first) await toMember(acc.member_id, { subject: `Automatic top-up: ${money(acc.topup_cents)}`, lines: [`We charged ${money(acc.topup_cents)} to your ${acc.card_label ?? 'saved card'} because a retest is due.`], link: 'Your credits' });
        return 'ok';
      }
      if (pi?.status === 'processing') return 'later';
    } catch (err) {
      if (err.status !== 402) {
        console.error('Automatic top-up failed:', err);
        if (err.status && err.status < 500) await onceTo(`autotopup-error:${now().toISOString().slice(0, 10)}`, () => toRob('Automatic top-up refused by Stripe', [err.message, 'Check the permissions of the Stripe key (docs/credits.md).']));
        return 'later';
      }
    }
    // Nothing more is tried until the builder adds credits or saves their settings again.
    await db.credits.topupFailed(acc.member_id);
    await toMember(acc.member_id, { subject: 'Your automatic top-up needs you', lines: [`Your bank didn't let us charge ${money(acc.topup_cents)} to your ${acc.card_label ?? 'saved card'}. Nothing was charged and no retest was started.`, 'Add credits yourself and the retest starts within the hour.'], link: 'Add credits' });
    return 'failed';
  }

  // ----- Money out to tests -----
  // Pays for an order from the balance. test is a test_requests row, costCheck a cost_checks row; a bundle has both.
  async function payFor({ memberId, test = null, costCheck = null, auto = false }) {
    const parts = [
      ...(test ? [{ id: newId(), kind: 'test', forId: test.id, cents: cents(costCheck ? GRADE_PRICE_USD : Number(test.price_usd)), label: `${test.check_note?.regrade ? 'Retest' : 'Full Polly Test'}: ${test.name || test.agent}${auto ? ' (automatic)' : ''}`.slice(0, 200) }] : []),
      ...(costCheck ? [{ id: newId(), kind: 'costcheck', forId: costCheck.id, cents: cents(COST_CHECK_PRICE_USD), label: `Cost Check: ${costCheck.agent_name || 'your agent'}`.slice(0, 200) }] : []),
    ];
    if (!parts.length || parts.some((p) => !(p.cents > 0))) return { status: 'seen' };
    const creditRef = test ? `cr_${randomBytes(12).toString('hex')}` : null;
    const status = await db.credits.setAside({ memberId, parts, creditRef, paidBy: costCheck ? 'bundle' : 'credits' });
    if (status !== 'paid') return { status };
    let row = null;
    if (test) {
      row = await db.testRequests.get(test.id);
      row = await pay().sendTest(row, row.credit_ref, row.paid_by);
    }
    if (costCheck) await toRob(`Paid from credits: Cost Check for ${costCheck.agent_name || 'an agent'}`, ['The order is now "Paid, in the queue". Run the pilot by hand (docs/cost-check.md, always --dry-run first).', `${base}/admin/cost-checks/${encodeURIComponent(costCheck.id)}`]);
    await lowBalance(memberId);
    return { status, row };
  }

  async function lowBalance(memberId) {
    const acc = await db.credits.account(memberId);
    if (!acc?.alerts || acc.balance_cents >= cents(REGRADE_PRICE_USD)) return;
    const last = (await db.credits.entries(memberId, 200)).find((e) => e.kind === 'topup');
    await onceTo(`low:${last?.id ?? memberId}`, () => toMember(memberId, { subject: `Your credits are down to ${money(acc.balance_cents)}`, lines: [`Your balance is ${money(acc.balance_cents)}. A retest costs ${usd(REGRADE_PRICE_USD)}.`], link: 'Add credits' }));
  }

  async function giveBack(kind, forId, { evenSpent = false } = {}) {
    const back = await db.credits.giveBack(newId(), kind, forId, { evenSpent });
    if (back?.member_id) await toMember(back.member_id, { subject: `${money(back.cents)} is back in your credits`, lines: [`${back.label}: it couldn't be finished, so ${money(back.cents)} went back to your balance.`], link: 'Your credits' });
    return back ?? null;
  }

  // Hourly: tests and Cost Checks paid from a balance, now that their outcome can be read.
  async function settle() {
    let spent = 0;
    let returned = 0;
    for (const e of await db.credits.held()) {
      let outcome = null;
      if (e.for_kind === 'costcheck') outcome = e.cost_status === 'delivered' ? 'spent' : e.cost_status === 'cancelled' ? 'returned' : null;
      else if (e.request_url) {
        const issue = await readRequest(e.request_url);
        if (issue?.state === 'closed') outcome = issue.reason === 'not_planned' ? 'returned' : 'spent';
      } else if (Number(e.send_attempts) >= pay().maxSends) outcome = 'returned';
      if (outcome === 'spent' && (await db.credits.spent(e.for_kind, e.for_id))) spent += 1;
      if (outcome === 'returned' && (await giveBack(e.for_kind, e.for_id))) returned += 1;
    }
    return { spent, returned };
  }

  // ----- Automatic retests -----
  async function autoRetests() {
    const t = now();
    const due = gradesDue(RETEST_DAY, t, agents());
    const owners = await db.credits.autoRetests(due.map((a) => a.id));
    let started = 0;
    for (const o of owners) {
      try {
        if (await autoRetest(o, due.find((a) => a.id === o.agent_ref), t)) started += 1;
      } catch (err) {
        console.error(`Automatic retest of ${o.agent_ref} failed:`, err);
      }
    }
    return { due: owners.length, started };
  }

  async function autoRetest(owner, agent, t) {
    const memberId = owner.member_id;
    const grade = `${agent.id}:${agent.gradedAt}`;
    // One automatic retest per grade: the order's id is worked out from the agent and the grade's date.
    const id = `auto_${createHash('sha256').update(grade).digest('hex').slice(0, 24)}`;
    const existing = await db.testRequests.get(id);
    if (existing?.paid_at || (await db.credits.underWay(agent.id, agent.gradedAt))) return false;
    const price = cents(REGRADE_PRICE_USD);
    let acc = await account(memberId);
    const month = await db.credits.month(memberId, monthStart(t));
    const topupNeeded = acc.balance_cents < price;
    const canTopup = acc.auto_topup && acc.payment_method && !acc.topup_failed_at;
    if (month.spent + price > acc.limit_cents || (topupNeeded && canTopup && month.charged + acc.topup_cents > acc.limit_cents)) {
      await onceTo(`limit:${memberId}:${monthStart(t).slice(0, 7)}`, () => toMember(memberId, { subject: 'Your monthly limit is reached', lines: [`${agent.name} is due a retest, and your monthly limit of ${money(acc.limit_cents)} is reached. The retest runs next month, or sooner if you raise the limit.`], link: 'Change your limit' }));
      return false;
    }
    if (topupNeeded && !canTopup) {
      if (!acc.topup_failed_at) await onceTo(`short:${grade}`, () => toMember(memberId, { subject: `Add credits to retest ${agent.name}`, lines: [`${agent.name}'s retest is due and costs ${money(price)}. Your balance is ${money(acc.balance_cents)}. Add credits and it starts within the hour.`], link: 'Add credits' }));
      return false;
    }
    // Ask the grader if the agent can be tested before any money moves, at most once a day.
    let row = existing;
    if (!row) {
      if (!(await db.once.claim(`retest-check:${grade}:${t.toISOString().slice(0, 10)}`))) return false;
      const ready = await prepareRetest({ id, ref: agent.id, memberId });
      if (!ready.row) {
        await onceTo(`retest-blocked:${grade}`, () => toMember(memberId, { subject: `We couldn't start ${agent.name}'s retest`, lines: [`Polly couldn't reach ${agent.name} properly: ${ready.error}`, 'Nothing was charged. Polly tries again every day.'], link: 'Your credits' }));
        return false;
      }
      row = ready.row;
    }
    if (topupNeeded) {
      if ((await autoTopup(acc, grade)) !== 'ok') return false;
      acc = await db.credits.account(memberId);
    }
    const paid = await payFor({ memberId, test: row, auto: true });
    if (paid.status !== 'paid') return false;
    await toMember(memberId, { subject: `${agent.name}'s retest has started`, lines: [`${money(price)} came from your credits. The new grade replaces the old one when it's in, usually within a day.`], link: 'Follow the retest', url: `${base}/request/${encodeURIComponent(id)}` });
    return true;
  }

  // ----- Money back -----
  // Rob's refund button: unspent credits back to the card they came from, newest top-up first.
  async function refundOut(memberId, amount) {
    const since = new Date(now());
    since.setUTCMonth(since.getUTCMonth() - REFUND_MONTHS);
    let left = amount;
    for (const t of await db.credits.refundable(memberId, since.toISOString())) {
      const part = Math.min(left, t.left_cents);
      if (part <= 0) continue;
      const id = newId();
      // Off the balance first, so it can't be spent while Stripe is asked.
      const line = await db.credits.add({ id, memberId, key: `refund:${id}`, kind: 'refund', cents: -part, label: 'Refunded to your card', paymentIntent: t.payment_intent });
      if (!line || line === 'seen') return { ok: false, refunded: amount - left, error: 'The balance is smaller than that.' };
      const ask = () => pay().stripe('/refunds', { method: 'POST', idempotencyKey: `credit-refund-${id}`, body: { payment_intent: t.payment_intent, amount: part, metadata: { source: 'agent-parrot', kind: 'credits' } } });
      try {
        await ask().catch((err) => (err.status && err.status < 500 ? Promise.reject(err) : ask()));
      } catch (err) {
        if (err.status && err.status < 500) {
          await db.credits.add({ id: newId(), memberId, key: `refund-undone:${id}`, kind: 'refund-undone', cents: part, label: "Refund didn't go through", paymentIntent: t.payment_intent });
          return { ok: false, refunded: amount - left, error: err.message };
        }
        return { ok: false, refunded: amount - left, error: `Stripe didn't answer about ${money(part)} of payment ${t.payment_intent}. It is off the balance: check in Stripe whether the refund is there.` };
      }
      left -= part;
      if (!left) break;
    }
    if (left < amount) {
      await db.credits.askRefund(memberId, false);
      await toMember(memberId, { subject: `${money(amount - left)} refunded`, lines: [`We refunded ${money(amount - left)} of unspent credits to your card. Banks take a few days to show it.`], link: 'Your credits' });
    }
    return left ? { ok: false, refunded: amount - left, error: `Only ${money(amount - left)} could go back to a card.` } : { ok: true, refunded: amount };
  }

  // A refund made in Stripe's dashboard, or the echo of our own. Null when it isn't about credits.
  async function refundSeen(charge) {
    const pi = typeof charge?.payment_intent === 'string' ? charge.payment_intent : null;
    if (!pi) return null;
    const topup = await db.credits.topup(pi);
    if (!topup) {
      if (charge.metadata?.source === 'agent-parrot' && charge.metadata?.kind === 'credits') throw new Error(`Refund of ${pi} came before its top-up`); // Stripe sends it again
      return null;
    }
    const extra = Number(charge.amount_refunded || 0) - (await db.credits.refundedOf(pi));
    if (extra <= 0 || !topup.member_id) return { refunded: 0 };
    await db.credits.add({ id: newId(), memberId: topup.member_id, key: `refund:${charge.id}:${charge.amount_refunded}`, kind: 'refund', cents: -extra, label: 'Refunded to your card', paymentIntent: pi, belowZero: true });
    await toRob(`Credits refund recorded: ${money(extra)}`, [`${base}/admin/credits`]);
    return { refunded: 1 };
  }

  // The other Stripe events about credits. Null when the event isn't ours.
  async function stripeEvent(type, obj) {
    if (type === 'payment_intent.succeeded' && obj?.metadata?.source === 'agent-parrot' && obj.metadata.kind === 'credits' && obj.metadata.auto === '1') {
      const acc = await db.credits.byId(String(obj.metadata.id ?? ''));
      return acc ? { kind: 'credits', first: await addTopup({ acc, paymentIntent: obj.id, amount: Number(obj.amount_received ?? obj.amount), auto: true }) } : { ignored: 'no such credits account' };
    }
    if (type === 'charge.dispute.funds_withdrawn' || type === 'charge.dispute.funds_reinstated') {
      const pi = typeof obj?.payment_intent === 'string' ? obj.payment_intent : null;
      const topup = pi ? await db.credits.topup(pi) : null;
      if (!topup?.member_id) return null;
      const won = type.endsWith('reinstated');
      const line = await db.credits.add({ id: newId(), memberId: topup.member_id, key: `${won ? 'dispute-won' : 'dispute'}:${obj.id}`, kind: won ? 'dispute-won' : 'dispute', cents: (won ? 1 : -1) * Number(obj.amount),
        label: won ? 'Card dispute closed' : 'Card payment disputed', paymentIntent: pi, belowZero: true });
      if (!won) await db.credits.stopAuto(topup.member_id);
      if (line && line !== 'seen') await toRob(won ? 'Card dispute won' : 'Card dispute on a credits payment', [`${money(Number(obj.amount))}, payment ${pi}.`, ...(won ? [] : ['The amount came off the balance and automatic top-ups are off. Answer the dispute in Stripe.']), `${base}/admin/credits`]);
      return { dispute: true };
    }
    return null;
  }

  // Once a day: every credits payment Stripe took in the last three days must be in our ledger. A missing one is added.
  async function checkAgainstStripe() {
    const t = now();
    if (!(await db.once.claim(`credits-check:${t.toISOString().slice(0, 10)}`))) return null;
    let after = null;
    let seen = 0;
    let added = 0;
    for (let i = 0; i < 10; i++) {
      const list = await pay().stripe(`/payment_intents?limit=100&created[gte]=${Math.floor(t.getTime() / 1000) - 3 * 86400}${after ? `&starting_after=${after}` : ''}`);
      for (const pi of list?.data ?? []) {
        if (pi.status !== 'succeeded' || pi.metadata?.source !== 'agent-parrot' || pi.metadata?.kind !== 'credits') continue;
        seen += 1;
        const acc = (await db.credits.topup(pi.id)) ? null : await db.credits.byId(String(pi.metadata.id ?? ''));
        if (acc && (await addTopup({ acc, paymentIntent: pi.id, amount: Number(pi.amount_received), auto: pi.metadata.auto === '1' }))) added += 1;
      }
      after = list?.data?.at(-1)?.id;
      if (!list?.has_more || !after) break;
    }
    if (added) await toRob(`Credits check: ${added} missing payment${added === 1 ? '' : 's'} added`, ["Stripe had taken a payment our ledger didn't have. It is on the builder's balance now. Check the webhook in Stripe.", `${base}/admin/credits`]);
    return { seen, added };
  }

  // Part of the hourly payments cron. Settling runs even with the switch off, so money already in is always finished.
  async function hourly() {
    const out = await settle();
    if (!on) return out.spent || out.returned ? out : null;
    const check = await checkAgainstStripe().catch((err) => (console.error('Credits check failed:', err), null));
    return { ...out, retests: await autoRetests(), ...(check ? { check } : {}) };
  }

  // The "pay from your balance" box for an order page; empty when credits are off or nobody is signed in.
  async function payBox({ member, amountUsd, action, back }) {
    if (!on || !member?.consent_at) return '';
    const acc = await db.credits.account(member.id);
    return payFromBalance({ balance: acc?.balance_cents ?? 0, amount: cents(amountUsd), action, back });
  }

  return { on, account, startTopup, toppedUp, payFor, giveBack, settle, autoRetests, autoTopup, refundOut, refundSeen, stripeEvent, checkAgainstStripe, hourly, payBox, toRob };
}

const BACK = /^\/(request|cost-check)\/[\w-]{6,40}$/;

export function creditRoutes({ db, config, credits, adminOnly, pay, now = () => new Date() }) {
  const app = express.Router();
  const member = async (req, res, next) => {
    req.member = (req.session.uid && (await db.get(req.session.uid))) || null;
    res.set('Cache-Control', 'private, no-store');
    if (!req.member) return res.redirect(303, '/signin?next=%2Fme%2Fcredits');
    if (!req.member.consent_at) return res.redirect(303, '/join');
    next();
  };
  const back = (res, saved) => res.redirect(303, `/me/credits?saved=${saved}`);

  // The grader asks here whether a cr_ reference is paid, before it opens a request and again before it grades. The
  // reference is on the public grade request, so the answer says only what that page already shows. Stays up when the
  // switch is off, so a test already paid for still runs.
  app.get('/api/credits/payment/:ref', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ref = String(req.params.ref);
    const row = CREDIT_REF.test(ref) ? await db.credits.byRef(ref) : null;
    if (!row) return res.status(404).json({ status: 'unknown' });
    const paid = ['held', 'spent'].includes(row.state) && !row.refunded_at;
    res.json({ status: paid ? 'paid' : 'returned', amountUsd: -row.cents / 100, currency: 'usd', paidAt: row.paid_at, agent: row.agent, test: /_test_/.test(String(config.stripeSecretKey ?? '')) });
  });

  if (credits.on) {
    app.get('/me/credits', member, async (req, res) => {
      if (req.query.paid) {
        const acc = await db.credits.account(req.member.id);
        if (acc) await pay.cameBack(String(req.query.paid), 'credits', acc.id);
      }
      const acc = await credits.account(req.member.id);
      const t = now();
      const [month, entries, claims] = await Promise.all([db.credits.month(req.member.id, monthStart(t)), db.credits.entries(req.member.id), claimsForMember(db, req.member)]);
      const listings = claims.mine.map((c) => {
        const a = c.agent.tested;
        const canAuto = Boolean(a && !a.ownAgent && !a.provisional);
        return { ref: c.agent_ref, name: c.agent.name, path: c.agent.path, grade: a?.grade ?? null, age: a ? gradeAge(a.gradedAt, t.getTime()) : null, canAuto, auto: canAuto && c.auto_retest,
          next: canAuto ? retestDate(a.gradedAt) : null, overdue: canAuto && retestDate(a.gradedAt) <= t };
      });
      const carryOn = BACK.test(String(req.query.for ?? '')) ? String(req.query.for) : null;
      res.send(creditsPage({ account: acc, month, entries, listings, saved: req.query.paid ? 'paid' : String(req.query.saved ?? ''), carryOn, choices: TOPUP_CHOICES, min: MIN_TOPUP_USD, max: MAX_TOPUP_USD, maxLimit: MAX_LIMIT_USD }));
    });

    app.post('/me/credits/add', member, async (req, res) => {
      const amountUsd = wholeDollars(req.body?.amount === 'other' ? req.body?.other : req.body?.amount);
      if (!amountUsd) return back(res, 'badamount');
      const carryOn = BACK.test(String(req.body?.for ?? '')) ? `?for=${encodeURIComponent(req.body.for)}` : '';
      const url = await credits.startTopup({ member: req.member, amountUsd, saveCard: req.body?.save === 'yes', back: `/me/credits${carryOn}` });
      if (!url) return back(res, 'payfailed');
      res.redirect(303, url);
    });

    app.post('/me/credits/settings', member, async (req, res) => {
      const acc = await credits.account(req.member.id);
      const topup = wholeDollars(req.body?.topup ?? acc.topup_cents / 100);
      const limit = wholeDollars(req.body?.limit, GRADE_PRICE_USD, MAX_LIMIT_USD);
      if (!topup || !limit) return back(res, 'badsettings');
      const on = req.body?.auto === 'yes' && Boolean(acc.payment_method);
      await db.credits.setAuto(req.member.id, { on, cents: cents(topup), limitCents: cents(limit), alerts: req.body?.alerts === 'yes', consent: consentText({ topup: cents(topup), limit: cents(limit) }) });
      back(res, 'settings');
    });

    app.post('/me/credits/card/remove', member, async (req, res) => {
      const acc = await db.credits.account(req.member.id);
      if (acc?.payment_method) {
        await db.credits.dropCard(req.member.id); // ours first: whatever Stripe says, the card is never charged again
        await pay.stripe(`/payment_methods/${encodeURIComponent(acc.payment_method)}/detach`, { method: 'POST' }).catch((err) => console.error('Detaching a card failed:', err));
      }
      back(res, 'cardgone');
    });

    app.post('/me/credits/refund', member, async (req, res) => {
      const acc = await db.credits.account(req.member.id);
      if (!(acc?.balance_cents > 0)) return back(res, 'nothing');
      if (!acc.refund_asked_at) {
        await db.credits.askRefund(req.member.id, true);
        await credits.toRob(`Refund asked for: ${money(acc.balance_cents)} of credits`, [`${req.member.name} (${req.member.email ?? 'no email'}) asked for their unspent credits back.`, `${config.baseUrl}/admin/credits`]);
      }
      back(res, 'refundasked');
    });

    app.post('/me/credits/auto-retest', member, async (req, res) => {
      const ref = String(req.body?.ref ?? '');
      const a = agentById(ref);
      const claim = a ? await db.claims.get(ref) : null;
      if (claim?.member_id !== req.member.id || a.ownAgent) return back(res, 'notyours');
      const want = req.body?.on === 'yes';
      await db.claims.setAutoRetest(ref, req.member.id, want);
      back(res, want ? 'autoon' : 'autooff');
    });

    // Pay for a saved order from the balance. Anyone signed in may pay for an order they can open, with their own credits.
    app.post('/request/:id/credits', member, async (req, res) => {
      const row = /^[\w-]{6,40}$/.test(req.params.id) ? await db.testRequests.get(req.params.id) : null;
      if (!row) return res.status(404).send(pageNotFound());
      const here = `/request/${encodeURIComponent(row.id)}`;
      if (row.paid_at || row.request_url || row.plan === 'bundle') return res.redirect(303, here);
      const out = await credits.payFor({ memberId: req.member.id, test: row });
      res.redirect(303, out.status === 'short' ? `/me/credits?saved=short&for=${encodeURIComponent(here)}` : here);
    });
  }

  app.get('/admin/credits', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const [accounts, entries, held] = await Promise.all([db.credits.accounts(), db.credits.recent(), db.credits.held()]);
    res.send(adminCreditsPage({ on: credits.on, accounts, entries, held, notice: String(req.query.notice ?? '').slice(0, 300), error: String(req.query.error ?? '').slice(0, 300) }));
  });
  app.post('/admin/credits/refund', adminOnly, async (req, res) => {
    const memberId = String(req.body?.member ?? '');
    const t = String(req.body?.amount ?? '').trim();
    const amount = /^\d{1,5}(\.\d{1,2})?$/.test(t) ? cents(Number(t)) : 0;
    const out = amount > 0 ? await credits.refundOut(memberId, amount) : { ok: false, refunded: 0, error: 'Type an amount in dollars.' };
    res.redirect(303, `/admin/credits?${new URLSearchParams(out.ok ? { notice: `Refunded ${money(out.refunded)}.` } : { error: `${out.refunded ? `Refunded ${money(out.refunded)}. ` : ''}${out.error}` })}`);
  });
  app.post('/admin/credits/return', adminOnly, async (req, res) => {
    const out = await credits.giveBack(String(req.body?.kind ?? ''), String(req.body?.forId ?? ''), { evenSpent: true });
    res.redirect(303, `/admin/credits?${new URLSearchParams(out ? { notice: `${money(out.cents)} went back to the builder's balance.` } : { error: 'Nothing to give back.' })}`);
  });
  return app;
}
