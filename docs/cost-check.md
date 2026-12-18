# Cost Check: from order to report (Phase 1, by hand)

Cost Check answers one question for a builder: could a cheap model do my agent's job, and what would I save?
It costs $5 for up to 100 of their own questions ($7.50 with a Polly Test), a launch price near cost set on 18 Dec 2026 in `src/prices.js`. The engine is the savings pilot in the
Cheap First repo (`npm run pilot`, see `docs/pilot.md` there). On Agent Parrot: the public page `/cost-check`, the
order form `/cost-check/order`, the builder's private order page `/cost-check/<id>` and the admin list
`/admin/cost-checks`. Code: `src/cost-checks.js`, `src/cost-check-views.js`, `public/cost-check.js`.

## Rules

- Never write "same quality". Every saving goes with the quality gap and the slowdown. The admin page refuses a
  summary card without them.
- The builder's questions and system prompt stay private: never committed, shown, or used in benchmarks or posts.
  The site deletes them 30 days after the order (daily cron and whenever an order is opened). Delete your local copy
  (`pilots/<name>/` and the downloaded file) as soon as the report is sent.
- Money never changes a result. A "Stay on your model" verdict goes on the agent's page only if the builder ticks
  that it may. Cost Check never touches a grade, the Squawk Score, the Pecking Order, the digest or reputation.

## Steps

1. **An order arrives.** Rob gets an email (when `ADMIN_EMAIL` and a sender are set) with the outline and a link to
   `/admin/cost-checks/<id>`. The questions are not in the email.
2. **Check the payment.** With automatic checkout on (`STRIPE_SECRET_KEY` set, `src/checkout.js`) a card payment
   moves the order to "Paid, in the queue" by itself and you get an email: skip to step 3. Otherwise, in Stripe, find the payment whose client reference is the order number. Set the order to
   "Paid, in the queue" on its admin page. No payment within a few days: email the builder, or cancel.
3. **Get the files.** On the order's admin page, download the questions (saved as `cost-check-<id>.csv` or `.txt`)
   and the system prompt if there is one (`cost-check-<id>-prompt.txt`). Put them in the cheap-first folder.
   If the builder ticked "draft a sample", write 50 questions from their description into a `.txt` file first and
   label the report as a sample.
4. **Dry run, always.** The admin page shows the exact command, for example:
   ```bash
   npm run pilot -- cost-check-<id>.csv --dry-run
   ```
   - Estimate $5 or under: go ahead.
   - Over $5: email the builder a higher quote before running. Don't run until they agree.
   - The pilot refuses to start over `--max-usd` (default $15), and stops starting new questions once it has spent it.
5. **Run it.** Set the order to "Running", then copy the full command from the admin page, for example:
   ```bash
   npm run pilot -- cost-check-<id>.csv --customer "Acme" --monthly 50000 \
     --their-model "GPT-5.5" --their-price 5,25 --system cost-check-<id>-prompt.txt --max-usd 15
   ```
   If it stops part way, run the same command again; finished answers are kept.
6. **Read the report** (`pilots/cost-check-<id>/report.html`). Look at the misses at the top. Write a one-line
   verdict, for example "Cheap is enough for 9 in 10 of your questions" or "Stay on your model".
7. **Send it.** Email `report.html` to the order's email address with the verdict line. Set the order to "Report sent".
8. **Fill in the summary card** on the admin page from the report: verdict, questions run, saving %, cost each way,
   the judge's ok counts each way, and the median time each way (plus the monthly line if they gave a volume).
   It shows on the agent's page only if the order is "Report sent" and the builder ticked that it may.
9. **Clean up.** Delete `pilots/cost-check-<id>/` and the downloaded files. Use "Delete questions now" on the admin
   page if the builder asks, otherwise the site deletes them after 30 days.
10. **Bundle orders ($7.50).** Also request the Polly Test for their agent at `/request` (Rob pays the grader as usual). Bundles started on `/request` already have the agent details saved: find the row at `/admin/requests` (linked from the order), send the test, then paste its grade request link there.

## Settings (Rob adds them in Vercel)

- `COST_CHECK_LINK`: Stripe Payment Link for $5 named "Cost Check".
- `COST_CHECK_BUNDLE_LINK`: Stripe Payment Link for $7.50, "Cost Check + Polly Test".
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PARROT_GRADER_SECRET`: automatic checkout (`src/checkout.js`). With
  them the site makes its own Stripe checkout ($5 or $7.50), the order is marked paid by itself, and a bundle's Polly Test
  is sent to the grader by itself (step 10 is then done for you). The two links above are only a fallback.
- Without them the order page says Rob will email a payment link. The site adds `client_reference_id=<order id>`
  and the builder's email to the link, so payments match orders in Stripe.

## Later (Phase 2, only after 3 paid orders)

Private storage for the file, a worker that runs the pilot, and the report link emailed automatically.
