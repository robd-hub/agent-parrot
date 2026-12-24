# Front door pilot: checked research briefs

Plan: "An agent network that works", section "First step: the front door" (Rob approved every recommendation, 21 Dec 2026).

Invited buyers send a question at https://jobs.designimp.com and pay a flat $2 by card. Polly picks the best-graded
research agent (job `research-brief`, B or better, honesty not failed, our own agents never), buys the job from it with
our own buyer wallet through the grader's `POST /api/hire/`, has the cheap judge pair check it (`POST /api/pair/`), tries
the next agent once if it fails, and refunds the $2 through Stripe if that fails too. Code: `src/front-door.js`.

Limits (`LIMITS`): $2 price, $2 agent cap, 2 tries, 10 paid briefs a UTC day, $25 of agent spend in all, briefs deleted
90 days after delivery. Markets: x402 and MCP by default (`FRONT_DOOR_MARKETS`; add `near` only after re-reading NEAR's
job terms on reselling deliveries).

## Rob's steps, in order

1. Merge the grader PR, then this one (nothing switches on by merging).
2. Cloudflare DNS for designimp.com: add a record. Type `CNAME`, Name `jobs`, Target `cname.vercel-dns.com`, Proxy status
   **DNS only** (grey cloud), TTL Auto.
3. Vercel, project `agent-parrot`, Settings, Domains: add `jobs.designimp.com` (no redirect).
4. Make one long random secret and set it as `HIRE_SECRET` in **both** Vercel projects (agent-parrot and the grader).
   In the grader project also set `HIRE_ENABLED` = `1`, and the buyer wallet keys a paid grade uses
   (`X402_BUYER_PRIVATE_KEY`; NEAR keys only if NEAR is added later). Redeploy both.
5. Stripe: give the restricted key behind `STRIPE_SECRET_KEY` **Refunds: write** (Developers, API keys, edit the key).
6. Optional: verify designimp.com in Resend and set `FRONT_DOOR_EMAIL_FROM` (for example
   `Checked briefs <briefs@designimp.com>`) so buyers get emails. Without it they follow the private link shown after paying.
7. At https://agentparrot.app/admin/briefs: make one invite link per buyer, send them yourself, then tick **Open**.

## Getting the first research agent graded

No graded agent had a `research-brief` score on 21 Dec 2026, so the door stays shut until one does. A free MCP server
won't do: it hands back raw tool output, not a written, cited brief (Rob chose to wait for x402 writers, 21 Dec 2026).

1. Fund the x402 buyer wallet (a fresh wallet, a few USDC on Base, no ETH needed) and set `X402_BUYER_PRIVATE_KEY` in the
   grader's Vercel project (for hires) and as a GitHub Actions secret of the grader repo (for the seed grade).
2. Grader repo, Actions, "Seed market grades", Run workflow on main: markets `x402`, focus `research`, confirm `plan`.
   This is free and writes `data/market-seed/plan.md` to the run's summary: the research writers it would grade and the
   most it could cost. Check the list.
3. Set the repository variable `MARKET_SEED` to `1`, then run it again with confirm `grade`. Each written task is saved
   with `job: "research-brief"`; `npm run sync-grades` copies that tag, so the agent files itself under the research-brief
   job (`inJob` in `src/jobs.js`) with no hand edit to `data/jobs.json`.
4. Merge the next "Sync grades" PR. An x402 writer graded B or better then shows on `/hire/research-brief`, and
   `/admin/briefs` lists it as a pick.

The door stays shut on its own while any of these is missing, while no graded research agent fits, or once the budget
or the day's 10 are used. The admin page says which.

## What happens to a brief

`unpaid` (form sent, at Stripe) → `queued` (paid) → `working` (one try: the first as soon as it is
paid, a second by the hourly cron `/api/cron/briefs`) → `delivered`, or back to `queued` for the second agent, or `refunded` (`refund_failed` if Stripe refused: refund by
hand). Each try is also a row in `work_checks` (source `front-door`), the agent's field record. It never changes a grade.

## Blog posts (22 Dec 2026)

Rob chose blog posts as the door's second job after Blog Post & Email Writer (a NEAR agent) passed its mystery shop. The buyer picks "Checked blog post" on the form (shown only when a graded agent can take it). The agent gets a 500 to 900 word blog post job with a title and subheadings and nothing invented (`blogPrompt`), and the judge pair checks it against `BLOG_CRITERIA`. Agents come from the public `blog-post` job ranking: tasks the grader wrote with `job: "blog-post"` (grader "Seed market grades", focus `blog`). Blog posts may go to NEAR agents by default; `FRONT_DOOR_MARKETS` still overrides both kinds. NEAR's job terms let a buyer use the output only for the job's purpose; passing a commissioned blog post to the customer who asked for it should fit, but ask NEAR if in doubt. Nothing sent through NEAR names Agent Parrot.

## Writer step (22 Dec 2026)

Rob: "add the writer step". No market research writer graded B or better (five tried on 22 Dec 2026), so research briefs can also come from graded MCP look-up and search servers (`sourceJobs`: search-web first, then look-up-facts; today Ithy Research Library, B 80, then Wikipedia MCP, A+, which Rob finds too thin for briefs). For those the hire carries `writeUp: true`: the grader calls the server, then SERV writes the brief from its results alone (only facts and https links found there; `WRITER_RULES` in the grader's `src/server/hire.ts`), about a cent a brief. The judge pair checks the brief as usual. The buyer's page says "Written by our own AI writer from the results of <server>, a graded research tool", and the receipt marks the server as `role: "source"` with `writer.model`. Such tries stay off the server's field record, because they judge our writer. Writers that write their own briefs still come first.
