# Agent Parrot handover (30 Nov 2026)

Where the project stands, for whoever picks it up next (Claude Code, Antigravity or a person).
Rules and commands are in `CLAUDE.md`. Update this file when something below changes.

## Live now

- Repo `robd-hub/agent-parrot`, default branch `main`. `npm test`: 122 tests, all pass. GitHub Actions
  (`.github/workflows/test.yml`) runs them on every PR and push to `main`. The old lite-checks failure was the database
  stamping Polly Peeks with the real time while the test moved a fake clock; checks now use the app's clock.
- Vercel project `agent-parrot` (team designimp-projects, **Pro plan** since 30 Nov 2026), linked to the repo,
  deploys `main` automatically. Main address https://agentparrot.app (`BASE_URL` set to it and redeployed
  30 Nov 2026). https://parrot.designimp.com still serves the site as a second address, but GitHub sign-in only
  works on agentparrot.app now. https://agent-parrot.vercel.app stays behind Vercel's login.
- Neon Postgres connected through Vercel. Set in Vercel by Rob: `SESSION_SECRET`, `DATABASE_URL`, `BASE_URL`,
  `ADMIN_PASSWORD`, `CRON_SECRET`, `GRAPH_API_KEY`, `GITHUB_TOKEN`, `ANTHROPIC_API_KEY`, `LITE_SECRET`, `X402_PAY_TO`, and Google,
  GitHub and LinkedIn sign-in keys. Not set yet: email (`BREVO_API_KEY` or `RESEND_API_KEY`, `EMAIL_FROM`,
  `ADMIN_EMAIL`), `API_DEVELOPER_LINK`, `API_BUSINESS_LINK`, `COST_CHECK_LINK`, `COST_CHECK_BUNDLE_LINK`. Every name is in `.env.example`.
- Database traffic: /compare (one page per pair of agents) is what crawlers and scrapers walk. Named crawlers get a 403
  on robots.txt-disallowed pages (`src/crawlers.js`); /compare pages that read the database also need the `ap_js` cookie,
  which every page sets with one line of script. On 10 Dec 2026 an unnamed client fetched about 177,000 pairs in a day,
  used up Neon's free monthly quota and took the whole site down (every page showed "Squawk!").
- Crons (`vercel.json`, times UTC): `/api/cron/health` 01:00 and 13:00, `/api/cron/directories` 05:00,
  `/api/cron/webhooks` 05:30, `/api/cron/hallucination` 06:00, `/api/cron/digest` Mondays 07:00. On Vercel they need
  `CRON_SECRET` (Vercel sends it as a Bearer token); without it they refuse to run (503), so nobody outside can start them.

## Sibling repos

- **robd-hub/agent-report-card**: the grader (https://grader.designimp.com, `GRADER_URL`). Every grade on this site
  comes from it via `npm run sync-grades` (both repos side by side). It also runs paid Polly Tests (`/api/request/`),
  Polly Peek (`/api/lite/`, called Lite Check there, needs the same `LITE_SECRET`) and tests remote MCP servers.
- **robd-hub/cheap-first**: Rob's own agent (https://cheap-first.vercel.app/, grade A, 98). Shows our badge.
- Both link back here with a banner using one `PARROT_URL` constant (grader PR #71, Cheap First PR #46). Both now
  point at https://agentparrot.app (grader commit 38ff87c on main, Cheap First PR #47, 30 Nov 2026).

## Done (all merged with Rob's OK)

| PR | What it did |
| --- | --- |
| #1 | First version of the site: directory, Pecking Order, agent pages, Daily Hallucination, Spot the Hallucination game, articles, The Squawk, sign-in, admin |
| #2 | Lighter, CoinGecko-style home page with every agent ranked |
| #3, #4 | `/listed`: agents pulled in from the Official MCP Registry (no key) and ERC-8004 (via The Graph, needs `GRAPH_API_KEY`); "Also listed on" badges from `data/listed-on.json`; `/admin/directories`. #4 made the copy faster |
| #5 | Free grades feed: `/api/grades.json`, `/api/grades/<id>.json`, `/api/grades/lookup`, and the `/feed` page |
| #6, #9 | `CLAUDE.md` and this file, for Claude Code and Antigravity |
| #7, #8 | Top bar with dark mode toggle, Sign in and Sign up; light by default (dark only when someone clicks the moon); `/news` split by day |
| #10 | Key details on every agent page, pages for each `/listed` agent and maker, maker reputation score (`src/makers.js`) |
| #11, #12 | Health checks (`src/health.js`): Up/Down, response time, uptime %, tools; twice a day |
| #13 | Grade history chart and a Security section on agent pages |
| #14 | Real x402 price per call (read, never paid), GitHub code activity, on-chain activity for ERC-8004 agents |
| #15 | Compare two agents (`/compare`), Licence and Data privacy rows (`src/openness.js`) |
| #16 | Member reviews and ratings: 1 to 5 stars, one per member per agent. Never changes grades, the Pecking Order or maker reputation. `/admin/reviews` |
| #17 | Weekly top-movers digest: `/digest`, `/digest/<monday>`, `/admin/digest` (text to copy; nothing is auto-posted) |
| #18 | Report an agent: `/admin/reports` to confirm or dismiss; confirmed reports show as community flags. Agents are never hidden |
| #19 | Claim your listing: `/claim?ref=<ref>`, "Claimed by its maker" tick, free basic check, badge `/badge.svg?ref=<ref>`, `/admin/claims` |
| #20 | Maker reviews: all reviews of a maker's agents together on their page. Still not counted in reputation |
| #21 | Site logo swapped to the Polly head |
| #22, #23 | Request a Polly Test on our own page, `/request` (wallet or card), status page `/request/<id>`, MCP servers too, "Check it first (free)" |
| #24, #25, #27 | Free Polly Peek (grader calls it Lite Check): `/lite` (`/peek` redirects), private results, limits, `/admin/lite`. Open to members since 23 Nov 2026 |
| #101 | Polly Peek without signing in first: visitors start one (3 a month per network address; the member limit still applies once it's theirs) |
| (this PR) | Polly Peek result shown free with no sign-in, only to the browser that ran it; signing in just keeps it in the account |
| #26 | Full findings report for paid Polly Tests: `/agents/<id>/findings` (claimed owner only) |
| #28, #29, #30 | Menu reaches every part of the site, page caching (signed-in members always get their own copy) |
| #31 | Tailored badges: `&style=dark|light` and `&accent=<hex>` (maker's colour) |
| #32 | Layout tidy: Squawk Score column, home cards, footer, Compare picker, claim card |
| #33, #35 | Home page with real agents and two judges; article "Why you can trust a Polly grade" |
| #34, #36, #37 | Pre-launch fixes: sign-in returns you where you were, retest price matches the grader, tested and claimed agents health-checked first, Pecking Order fits a phone |
| #39 | Paid grades API (live 24 Nov 2026): keys at `/api-keys`, Starter (free), Developer ($29), Business ($99), grade history and webhooks for paid keys, pay-per-call over x402 (paid to the Polly Test wallet), `/admin/api`. Rob switches plans on by hand after a Stripe payment; Stripe links not set yet |
| #40 | `/about`: how Agent Parrot, Agent Report Card and Cheap First fit together |
| #41 | agentparrot.app as the main domain in docs and settings |

## Open

- SEO (15 Dec 2026): audit and plan https://claude.ai/artifact/KRqUTm214Me1mEF8Y61hXE. Branch `claude/seo-fixes` (`src/seo.js`): clean-address redirects, noindex on `/listed?q=` and 404s, `/feed.xml`, IndexNow after the daily directory sync. Google Search Console and Bing Webmaster Tools are Rob's own steps (Domain property via a TXT record in Vercel DNS, then Bing's "Import from Google Search Console"). Signed-out pages were already CDN-cached; members' pages stay private.
- 90-day reviews / surveillance (11 Dec 2026, site #136 and grader #117 merged; branch `claude/surveillance-paid` makes retests paid). Retests are paid ($5, Rob 11 Dec 2026); the grader only re-rates for free within a Reppo budget it is given (none by default), and stays OFF and dry run until the grader's repo variable `SURVEILLANCE` is 1. Site side is display only: `src/surveillance.js` (log copied by sync-grades to `data/surveillance.json`), `reviewUnderWay` on an agent puts its outlook Under review, a test stamped `trigger: surveillance` shows as a "90-day review" rating action, and `reviewOutcome` shows how the outlook moved. `/methodology#surveillance`.
- Rulebook and rating actions log: merged and live 11 Dec 2026 (site #129, grader #103). Hidden tasks (grader #104)
  switched on 11 Dec 2026, rulebook 3.2.
- Grades API v2 and the judge check (11 Dec 2026, merged and live, site #133 and #135, grader #115 and #116): `/api/v2/grades*`
  (notch, status, rulebook version, judges, consistency, outlook, rating actions; v1 and badges unchanged) and the
  quarterly judge check line on `/methodology#judge-check` (grader PR #115; shows a plan until the first full run is synced
  into `data/judge-check.json`). Judges and stamped rulebook versions appear after the next `npm run sync-grades`.
  Peeked Strong (PR #128) and share cards (PR #110) are merged and live. Wave 5 of batch Peeks added 18 Dec 2026
  (data/batch-peeks.json: 3,310 peeked, 1,396 Strong; band lists in project files peek-batch/; remake the file with
  `node scripts/make-batch-peeks.mjs` from all five wave files, dated 10, 11, 11, 11 and 18 Dec).

- Hire an agent by job, stage 1 (1 Dec 2026, branch `claude/hire-by-job`, PR waiting on Rob): `/hire` and
  `/hire/<job>`, "Hire an agent" first in the menu. Jobs are hand-kept in `data/jobs.json`: add new task ids there
  when new agents are graded. Later stages (not built): run SERV Baseline on every job's tasks (grader change),
  `/api/jobs/<job>.json` and an MCP `find_agents` tool.

- Cost Check, Phase 1 (1 Dec 2026): `/cost-check`, order form, private order pages, `/admin/cost-checks`, the
  "Cost Checked" card (builder's OK only) and a Cost Check button on every agent page. Run by hand with the Cheap First
  pilot: **runbook in `docs/cost-check.md`** (always `--dry-run` first, quote higher over $5, hard cap $15).
  Rob creates the $5 and $7.50 Stripe links and sets `COST_CHECK_LINK` / `COST_CHECK_BUNDLE_LINK` in Vercel.
  No sign-in needed to order since 9 Dec 2026: the buyer gets a private order link by email (changing
  `SESSION_SECRET` would break old links). Visitor orders show as "visitor" in `/admin/cost-checks`.
- Automatic card checkout (built 2 Dec 2026, PR on top of #69, plan https://claude.ai/artifact/Hp37eJ9S9iBoSpBevrxgSL):
  `src/checkout.js`. Our own Stripe Checkout Sessions for Polly Test, Cost Check and the bundle; webhook
  `/api/stripe/webhook`; paid tests go to the grader with `PARROT_GRADER_SECRET` (grader PR #79); emails to buyer and
  Rob; hourly retry `/api/cron/payments`; refunds by hand in Stripe. Off until Rob sets `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET` and `PARROT_GRADER_SECRET` (setup steps in `docs/card-checkout.md`).
  Phase 2 (automatic runs) only after 3 paid orders.

- Launch story (1 Dec 2026): `/articles/the-agent-economy-is-full-of-fake-numbers`, pinned (`pinned: true` in
  `src/articles.js`), linked from a strip under the home headline and "Our launch story" in the footer. Every number
  links its source. Merged with Rob's OK. Keep the numbers sourced; fix any reported correction quickly.
- Peeked by Polly badge (1 Dec 2026, PR waiting on Rob): opt-in badge and agent-page line after a Polly Peek. See `src/peek-badges.js`.

- PR #38: fill in missing maker, links and version on older listings. Waiting on Rob.

- Methodology page `/methodology`, grade age ("Due a retest" at 90 days, "Stale" at 180) and the third-judge
  sync fix (1 Dec 2026, branch `claude/polly-methodology`). The PR description holds the proposal for making an A
  harder to earn (full 10-task test, fresh unseen tasks, gates). Waiting on Rob's decisions.

- Site videos (7 Dec 2026): `data/videos.json` puts a video on home, `/about`, `/lite`, `/methodology`, `/cost-check`
  and three articles, plus `/videos`. All seven are self-hosted in `public/video/` (Rob doesn't want YouTube embeds).
  How to swap in a new cut: `docs/videos.md`.

## The domain (done 30 Nov 2026)

- Rob owns **agentparrot.app** (free with Vercel Pro). Callbacks for all three sign-ins added, `BASE_URL` set and
  redeployed, all three sign-ins tested by Rob. The GitHub OAuth app now only allows agentparrot.app; Google and
  LinkedIn keep the parrot.designimp.com callbacks too.
- The site builds every link to itself from `BASE_URL`, so never hardcode a domain. Badge and embed snippets copied
  before 30 Nov still point at parrot.designimp.com, which keeps working.
- agentparrot.ai and agentparrots.com were not bought. Don't buy domains; Rob does that.

## Waiting on Rob

1. OK to merge agent-parrot #38.
2. Email settings (sign-in by email, The Squawk, admin alerts) and the Stripe links for API plans. Rob adds values
   in Vercel himself. Never ask for them in chat and never put them in a file or PR.
3. 20 launch builders (shortlist of 40 made, nobody contacted yet) and a launch date.

## Paused or parked

- The Daily Hallucination run is paused on purpose (Rob, 22 Nov 2026). The Claude key is set; resume it at
  `/admin/news` before launch.
- Claim your listing: all planned extras are built. ERC-8004 agents are claimed by signing a message with the owner wallet
  (personal_sign, checked with @noble/curves; smart-contract wallets can't sign this way, so they use the file proof).
  Claim upkeep is built (daily, after the directory sync): a claim moves to the tested agent when its listing gets
  matched; proof is looked for again weekly, the owner gets one email if it's gone, and the claim lapses after 30 days without it.
  "Your agent is down" emails are built: the twice-daily health run emails owners (alerts on, confirmed email) when a
  claimed agent goes down or comes back, at most once a day per agent and 40 per run; owners switch them off on the claim page.
  Owner edits are built: the owner of a claimed listed agent can replace its description, website and logo (plain text,
  https only) on the claim page; the listing says they came from its maker; Rob clears them at `/admin/claims`.
  Never email addresses taken from GitHub or open automated GitHub issues.
  The public page at `/claim` (no listing chosen, or a ref Polly doesn't know) is live, so outreach links to it work for logged-out makers. A chosen listing still uses `/claim?ref=<ref>`.
- Claim-your-listing growth plan parked until 21 Dec 2026.
- Polly Peek buttons: "Free Polly Peek" on listed and tested agent pages (PR "Free Polly Peek button"); not on the `/listed` cards yet.
- Review weight in maker reputation (a +5 rule for 5+ members) was only suggested; Rob's choice.

## Things to know

- The site opens light for everyone. Rob wants it that way: don't make dark mode follow the device setting.
- Grades come from the agent-report-card repo via `npm run sync-grades`. Never edit `data/agents.json` by hand;
  grades must match Agent Report Card exactly. New grades only show after a sync.
- Ties in the Pecking Order (home, `/agents`, the digest) go to the agent that reached the score first (earlier test),
  then by name (`byPlace` in `src/agents.js`; `sync-grades` writes the same order). Our own agents retest most often, so
  this keeps them from landing on top of a tie just for being newest (Rob, 15 Dec 2026).
- Paid tests ($2.50 launch price from 18 Dec 2026, retests the same; prices in `src/prices.js`, which must match the grader's `src/lib/links.ts`) are requested at `/request`, which posts to the grader's `POST <GRADER_URL>/api/request/`.
  The grader checks the USDC payment on Base, opens a GitHub issue on robd-hub/agent-report-card and grades it.
  Since 2 Dec 2026 it is details first: the details are checked by the grader and saved before payment, then the buyer
  picks card (the grader's Stripe link `CARD_PAYMENT_LINK`, with our row id as `client_reference_id`), USDC, or the $7.50
  Polly Test + Cost Check bundle (`COST_CHECK_BUNDLE_LINK`, via the Cost Check order). Rob sees every row, paid or not,
  at `/admin/requests` and pastes the grade request link there for card and bundle payments.
- Hackathons, listings and registries keep the "Agent Report Card" name. Parrot names are this site only.
- Rob doesn't use LinkedIn. Don't suggest it for posts or outreach (the digest's copy text works on X, Hacker News,
  Reddit or the site itself).
- Where Rob's own agents are registered is kept in `data/listed-on.json`. Current focus (29 Nov 2026): the Virtuals ACP
  (Agent Report Card) and NEAR AI Agent Market (Cheap First) listings.
- No public listing API was found for OpenServ, NEAR AI Market, Concordium or mcptry. x402 Bazaar is a possible
  third directory source.
- Business plan: https://claude.ai/artifact/Cgr4y3TzZiDA9FfHg3SAwE
- Polly Check (`/check`, `/api/check`, MCP tool at `/mcp`; PR "Polly Check", 6 Dec 2026) is step 1 of the agent-to-agent
  verification idea: https://claude.ai/artifact/RxBNQRetn5QpHMuj8A3i1H. Step 2 is built but switched off (`src/validations.js`, `/admin/validations`): answering ERC-8004
  Validation Registry requests on Base. The agent's owner must ask first, so we cannot write grades unasked. To switch on,
  Rob makes a wallet for this only and sets `VALIDATOR_ADDRESS` (dry run), then `VALIDATOR_PRIVATE_KEY` plus a few cents of
  ETH on Base (sending, one button press at a time). Not checked against the live contract yet: do one small real answer
  first. Step 3, the neutral-checker pilot, is built by hand and switched off (`src/work-checks.js`, `/admin/work-checks`,
  7 Dec 2026): Rob enters a job, the grader's cheap judge pair judges it (`POST /api/pair/`, grader PRs #81 and #82), and the
  page keeps the record, limits, objection window and appeals. Rules: https://claude.ai/artifact/T72hZopJhzpp6s2xaw4TtV.
  To switch on: the same `PAIR_SECRET` in both Vercel projects and `PAIR_ENABLED=1` on the grader. Not built: running the
  full check (Reppo) from the page (its result is typed in), any marketplace link (Virtuals ACP). Polly must
  never evaluate jobs that involve Cheap First or the grader itself.
- The paid work-check service (`src/work-check-api.js`, 7 Dec 2026; runbook `docs/work-check-service.md`) opens the pilot to
  buyer agents and escrows: `POST /api/work-check` for documentation answers only, paid per check over x402
  (`WORK_CHECK_USD`, default $0.25, only once "Charge" is ticked; free until then), verdicts signed as EIP-712 with `WORK_CHECK_SIGNING_KEY`, human review at
  `/admin/work-checks`, optional track record on agent pages. Shut until Rob ticks "Open the service" there, which needs
  `PAIR_SECRET` and `WORK_CHECK_SIGNING_KEY` (plus `X402_PAY_TO` to charge). Never takes payment from the worker's wallet.
