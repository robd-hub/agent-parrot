# Automatic card checkout: switching it on

What it does (`src/checkout.js`): Agent Parrot makes its own Stripe checkout for a Polly Test (price in `src/prices.js`, a
retest costs the same), a Cost Check ($19) or the bundle ($25). Stripe's page asks only for the card. Once it's paid, the Polly Test
goes to the grader by itself, a Cost Check moves to "Paid, in the queue", and the buyer gets an email with their
status link. Until the settings below are set, nothing changes: the fixed Payment Links keep working as before.

The grader half is agent-report-card PR #79. Merge that one first.

## 1. Stripe (about 10 minutes)

1. **A key for the site.** Stripe Dashboard → Developers → API keys → Create restricted key. Name it "Agent Parrot
   checkout". Set **Checkout Sessions: Write** and leave everything else as None. Copy the key (starts `rk_live_`).
   If the first checkout later fails with a missing permission, also set Products and Prices to Write.
2. **A webhook.** Developers → Webhooks → Add endpoint:
   - URL: `https://agentparrot.app/api/stripe/webhook`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`
   - After saving, reveal the **Signing secret** (starts `whsec_`).

   The grader's own webhook (`grader.designimp.com/api/stripe-webhook/`) stays as it is. It ignores Agent Parrot's
   checkouts, and Agent Parrot ignores the grader's.

## 2. Vercel (about 5 minutes)

Never paste these into chat. Settings → Environment Variables, Production only, "Sensitive" ticked:

| Project | Name | Value |
| --- | --- | --- |
| agent-parrot | `STRIPE_SECRET_KEY` | the restricted key from step 1.1 |
| agent-parrot | `STRIPE_WEBHOOK_SECRET` | the signing secret from step 1.2 |
| agent-parrot | `PARROT_GRADER_SECRET` | a long random value (32+ characters) |
| agent-report-card | `PARROT_GRADER_SECRET` | the **same** value |

Then redeploy both projects (Deployments → latest → Redeploy) so they pick the values up.

## 3. Check it

- Open any agent's Polly Test page on agentparrot.app, fill in the details, and look at the payment step. The card
  option should say "Stripe only asks for your card". Click it and check Stripe's page shows the right price and no
  agent-link box. You can stop there without paying.
- For a full run without spending Reppo credits: order a $19 Cost Check for one of your own agents, pay, check the
  order says "Paid, in the queue" and the email arrives, then refund it in Stripe (the order turns to Cancelled and you
  get a "Refund recorded" email). Stripe keeps its fee on a refunded payment.
- The Polly Test path is covered by the automated tests on both sides; the first real card buyer will be its live run.

## If something goes wrong

- Paid but the grader didn't open the request: the row shows "Paid, not sent yet" in `/admin/requests`, it's retried
  every hour (12 times), and you get an email. You can still paste the grade request link there by hand, or refund.
- Paid twice (two tabs, or card after USDC): nothing starts twice; you get a "Paid twice: refund one" email.
- To switch it off: delete `STRIPE_SECRET_KEY` in Vercel and redeploy. The Payment Links come back.
