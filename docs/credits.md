# Prepaid credits and retest reminders: switching them on

Builders add money by card once, then pay for Full Polly Tests, retests and Cost Checks from that balance, by hand or
automatically a week before a grade turns 90 days old. The code is in `src/credits.js`. Two switches, both off:

| Switch in Vercel (agent-parrot, Production) | What it turns on |
| --- | --- |
| `RETEST_REMINDERS_ON=1` | One email per grade, on day 76, to the builder who claimed the agent, with the retest link. Needs nothing else. |
| `CREDITS_ON=1` | Credits: `/me/credits`, "Pay from credits" on order pages, automatic retests and top-ups. Needs the steps below. |

With `CREDITS_ON` unset no page, button or wording about credits shows, and no card is charged.

`/admin/builders` counts the live builders who have paid, and one email goes to `CONTACT_EMAIL` when it reaches five. It
has no switch. A live builder holds a claimed listing and has paid for a test, a retest or a Cost Check that wasn't refunded.

## Before CREDITS_ON=1

1. **Merge the grader's half first** (agent-report-card, "Accept tests paid from Agent Parrot credits").
2. **Stripe key.** Dashboard → Developers → API keys → edit "Agent Parrot checkout". Set to Write: Checkout Sessions (already
   set), PaymentIntents, PaymentMethods, Customers and Refunds.
3. **Stripe webhook.** Developers → Webhooks → the agentparrot.app endpoint → add these events:
   `payment_intent.succeeded`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.
   (`checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded` are already there.)
4. **Practice run, free.** `STRIPE_TEST_KEY=<a Stripe test key> node scripts/credits-practice.mjs` uses Stripe's test mode
   and its pretend cards. It refuses a live key. Every line should say OK.
5. Set `CREDITS_ON=1`, redeploy, open `/me/credits` and `/admin/credits` (it says "Switch: On").

## Running it

- `/admin/credits`: balances, what is set aside, refunds ("Refund to card") and "Give back" for a test that can't be finished.
  Closing a grade request on GitHub as **not planned** gives the money back too. Closing it as completed spends it.
- Refund from `/admin/credits`, not from Stripe. A refund made in Stripe is recorded on the balance as well.
- A card dispute takes the amount off the balance, switches that builder's automatic top-ups off and emails Rob.
- Once a day the site compares three days of Stripe payments with its own ledger, adds anything missing and emails Rob.
- To switch off: delete `CREDITS_ON` and redeploy. Tests already paid for still finish, and refunds still work.

## The rules built in

| Rule | Value |
| --- | --- |
| Smallest and largest top-up | $10 and $200, whole dollars ($10, $25, $50 buttons) |
| Extra credits for a bigger top-up | None |
| Expiry | Never |
| Refund of unspent credits | On request, to the same card, within 12 months of the top-up |
| What a test costs | The price on the day (`src/prices.js`) |
| Automatic retest | Off until the builder turns it on for that agent. Email on day 76, retest on day 83, once per grade |
| Automatic top-up | Off until the builder saves a card and ticks the agreement. Only when an automatic retest is due and the balance is short |
| Monthly limit | $30 to start. Covers what tests cost, and separately what automatic top-ups charge |

Credits buy the run, never the letter: the grader sees a `cr_` reference and whether it is paid, nothing else, and a
finished retest replaces the old grade whether it went up or down.
