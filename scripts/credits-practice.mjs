// A free practice run of prepaid credits against Stripe's own test mode: no real card, no real money, nothing saved.
//   STRIPE_TEST_KEY=... node scripts/credits-practice.mjs
// The key must be a Stripe TEST key (sk_test_ or rk_test_); anything else is refused before a single call. The database
// is a throwaway one in memory and the grader is pretend. Run it before CREDITS_ON=1 is set (docs/credits.md).
import { connect } from '../src/db.js';
import { checkout } from '../src/checkout.js';
import { makeCredits } from '../src/credits.js';

const key = process.env.STRIPE_TEST_KEY ?? '';
if (!/^(sk|rk)_test_\w{5,}$/.test(key)) {
  console.error('Refused: STRIPE_TEST_KEY must be a Stripe test key (it starts sk_test_ or rk_test_). Nothing was called.');
  process.exit(1);
}
const db = await connect();
const config = { baseUrl: 'https://practice.example', stripeSecretKey: key, stripeWebhookSecret: 'x', parrotGraderSecret: 'x', creditsOn: true };
let pay;
const credits = makeCredits({ db, config, sendEmail: null, pay: () => pay, readRequest: async () => null, prepareRetest: async () => ({ error: 'practice' }) });
pay = checkout({ db, config, credits, sendToGrader: async () => ({ status: 'opened', request: 'https://github.com/practice/practice/issues/1', priceUsd: 5 }) });
let bad = 0;
const step = async (name, job) => {
  try {
    const ok = await job();
    if (!ok) bad += 1;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
  } catch (err) {
    bad += 1;
    console.log(`FAIL ${name}: ${err.message}`);
  }
};
const member = await db.get(await db.memberForEmail('practice@example.com'));
const acc = await credits.account(member.id);
const balance = async () => (await db.credits.account(member.id)).balance_cents;
const useCard = async (pm) => {
  const c = await pay.stripe('/customers', { method: 'POST', body: { description: 'Agent Parrot practice' } });
  const a = await pay.stripe(`/payment_methods/${pm}/attach`, { method: 'POST', body: { customer: c.id } });
  await db.credits.saveCard(member.id, { customer: c.id, paymentMethod: a.id, label: 'Practice card', from: 'practice' });
  return db.credits.account(member.id);
};
const round = Date.now(); // a new round, so Stripe doesn't repeat yesterday's answers

await step('a checkout page opens for $10 of credits, with the card saved', async () => /^https:\/\//.test(await credits.startTopup({ member, amountUsd: 10, saveCard: true }) ?? ''));
await step('a good card is charged $10 while nobody is there', async () => (await credits.autoTopup(await useCard('pm_card_visa'), `good-${round}`)) === 'ok' && (await balance()) === 1000);
await step('asking again for the same retest charges nothing more', async () => (await credits.autoTopup(await db.credits.account(member.id), `good-${round}`)) === 'ok' && (await balance()) === 1000);
await step('$4 goes back to the card', async () => (await credits.refundOut(member.id, 400)).ok && (await balance()) === 600);
await step('a card that wants its owner there is not charged', async () => (await credits.autoTopup(await useCard('pm_card_authenticationRequired'), `auth-${round}`)) === 'failed' && (await balance()) === 600);
await step('a card that is declined is not charged', async () => (await credits.autoTopup(await useCard('pm_card_chargeCustomerFail'), `fail-${round}`)) === 'failed' && (await balance()) === 600);
await step("Stripe's list and our ledger agree", async () => (await credits.checkAgainstStripe())?.added === 0);
console.log(bad ? `${bad} failed.` : 'All good. No real money moved.');
await db.close?.();
process.exit(bad ? 1 : 0);
