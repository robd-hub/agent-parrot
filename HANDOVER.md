# Agent Parrot handover (18 Dec 2026)

Where the project stands, for whoever picks it up next (Claude Code, Antigravity or a person).
Rules and commands are in `CLAUDE.md`. Update this file when something below changes.
Latest full audit of the site, grader and Cheap First (18 Dec 2026): https://claude.ai/artifact/2YLk4PjYtdXgnoRgPMAwbF

## Live now

- Repo `robd-hub/agent-parrot`, default branch `main`. `npm test`: about 370 tests, all pass. GitHub Actions
  (`.github/workflows/test.yml`) runs them on every PR and push to `main`.
- Vercel project `agent-parrot` (team designimp-projects, Pro plan), deploys `main` automatically to
  https://agentparrot.app (main address, `BASE_URL`) and https://parrot.designimp.com (second address; GitHub sign-in
  only works on agentparrot.app). https://agent-parrot.vercel.app stays behind Vercel's login. Functions run in `sin1`,
  next to Neon (Singapore).
- Set in Vercel by Rob (names only; every name is in `.env.example`): `SESSION_SECRET`, `DATABASE_URL`, `BASE_URL`,
  `ADMIN_PASSWORD`, `ADMIN_EMAIL`, `CONTACT_EMAIL`, `CRON_SECRET`, `GRAPH_API_KEY`, `GITHUB_TOKEN`, `ANTHROPIC_API_KEY`,
  `LITE_SECRET`, `X402_PAY_TO`, `PEEK_BATCH_SECRET`, Resend email, Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `PARROT_GRADER_SECRET`), the API plan links and the Google, GitHub and LinkedIn sign-in keys.
  Still to do: `NOTICE_POSTAL_ADDRESS` (shows on /terms, /privacy and owner notices), and `COST_CHECK_LINK` /
  `COST_CHECK_BUNDLE_LINK` still point at the old $19/$25 Stripe links (only a fallback when automatic checkout is off).
- Prices (29 Dec 2026): Polly Peek free, Full Polly Test $5 (retests the same), Cost Check $5, both
  $10 (`src/prices.js`, must match the grader's `src/lib/links.ts`).
- Prepaid credits and retest reminder emails (1 Jan 2027) are built and switched off (`CREDITS_ON`, `RETEST_REMINDERS_ON`).
  Steps to switch them on: `docs/credits.md`. Rob gets one email when five live builders have paid (`/admin/builders`).
- Crons (`vercel.json`, UTC): `/api/cron/health` 01:00 and 13:00, `/api/cron/directories` 05:00, `/api/cron/webhooks`
  05:30, `/api/cron/hallucination` 06:00, `/api/cron/digest` Mondays 07:00, `/api/cron/payments` at :15 every hour.
  On Vercel they need `CRON_SECRET`; without it they refuse to run (503).
- GitHub Actions here: tests on every PR, "Find owner contacts" (by hand), "Publish the SDK" (by hand), "List MCP tools
  in the Official MCP Registry" (by hand), and from PR #180 "Sync grades from the grader" (twice a day, opens a PR).
  The grader repo runs the "Uptime watch" for all three sites (opens an `uptime` issue there when one is down).
- Database traffic: /compare (one page per pair of agents) is what crawlers walk. Named crawlers get a 403 on
  robots.txt-disallowed pages (`src/crawlers.js`); /compare pages that read the database also need the `ap_js` cookie.
  Which bots get in (`src/crawlers.js`, robots.txt says the same): `WELCOME_BOTS` (search engines, AI search, link
  previews) and people's assistants (`*-User`) read the pages; `BLOCKED_CRAWLERS` (AI training, and Meta's but its link
  previews) get only robots.txt; every other bot gets a 403 except on `OPEN_TO_ALL` (MCP, grades API, sitemaps, badges).
  A good bot turned away? Add its name to `WELCOME_BOTS`.
  Neon bills the hours the database is awake, and it sleeps after 5 minutes without a query. So signed-out pages are kept
  by the CDN for 1 hour (listings 6), hourly crons share minute 15, and a visitor that calls itself a browser needs the
  `ap_js` cookie for single listings, makers, searches and forms opened for one agent (`longTailNeedsBrowser`). Before adding a cron or a page that
  reads the database for everyone, think of that sleep.
  On 10 Dec 2026 an unnamed client fetched about 177,000 pairs in a day and used up Neon's quota; watch Neon usage.

## Sibling repos

- **robd-hub/agent-report-card**: the grader (https://grader.designimp.com, `GRADER_URL`). Every grade on this site
  comes from it via `npm run sync-grades` (both repos side by side). It also runs paid Polly Tests (`/api/request/`),
  Polly Peek (`/api/lite/`, called Lite Check there, needs the same `LITE_SECRET`) and tests remote MCP servers.
- **robd-hub/cheap-first**: Rob's own agent (https://cheapfirst.designimp.com, grade A 99 from 15 Dec 2026, self-graded,
  retested by hand only since 28 Dec 2026). Shown in the Pecking Order without a place and never as "best" for a job (PR #178).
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
| #16 | Member reviews and ratings: 1 to 5 stars, one per member per agent. A maker (same GitHub login, or holds the claim) can't review their own agent, and a review they left before claiming is hidden. Never changes grades, the Pecking Order or maker reputation. `/admin/reviews` |
| #17 | Weekly top-movers digest: `/digest`, `/digest/<monday>`, `/admin/digest` (text to copy; nothing is auto-posted) |
| #18 | Report an agent: `/admin/reports` to confirm or dismiss; confirmed reports show as community flags. Agents are never hidden |
| #19 | Claim your listing: `/claim?ref=<ref>`, "Claimed by its maker" tick, free basic check, badge `/badge.svg?ref=<ref>`, `/admin/claims` |
| #20 | Maker reviews: all reviews of a maker's agents together on their page. Still not counted in reputation |
| #21 | Site logo swapped to the Polly head |
| #22, #23 | Request a Polly Test on our own page, `/request` (wallet or card), status page `/request/<id>`, MCP servers too, "Check it first (free)" |
| #24, #25, #27 | Free Polly Peek (grader calls it Lite Check): `/lite` (`/peek` redirects), private results, limits, `/admin/lite`. Open to members since 23 Nov 2026 |
| #101 | Polly Peek without signing in first: visitors start one (3 a month per network address; the member limit still applies once it's theirs) |
| (this PR) | Polly Peek result shown free with no sign-in, only to the browser that ran it; signing in just keeps it in the account |
| (Findings report) | Likely causes on the maker's findings report (`src/finding-causes.js`), 1 Jan 2027: 15 findings on 9 agents, written from saved answers. After the merge Rob loads `findings/causes-2027-01-01.json` (project files) at `/admin/findings` |
| #26 | Full findings report for paid Polly Tests: `/agents/<id>/findings` (claimed owner only) |
| #28, #29, #30 | Menu reaches every part of the site, page caching (signed-in members always get their own copy) |
| #31 | Tailored badges: `&style=dark|light` and `&accent=<hex>` (maker's colour) |
| #32 | Layout tidy: Squawk Score column, home cards, footer, Compare picker, claim card |
| #33, #35 | Home page with real agents and two judges; article "Why you can trust a Polly grade" |
| #34, #36, #37 | Pre-launch fixes: sign-in returns you where you were, retest price matches the grader, tested and claimed agents health-checked first, Pecking Order fits a phone |
| #39 | Paid grades API (live 24 Nov 2026): keys at `/api-keys`, Starter (free), Developer ($29), Business ($99), grade history and webhooks for paid keys, pay-per-call over x402 (paid to the Polly Test wallet), `/admin/api`. Rob switches plans on by hand after a Stripe payment; Stripe links not set yet |
| #40 | `/about`: how Agent Parrot, Agent Report Card and Cheap First fit together |
| #41 | agentparrot.app as the main domain in docs and settings |
| #253, #257, #261 | Polly Security Check (`src/security-check.js`): Clear, Look first or Risky beside the grade, from what a server tells an AI. A Risky result waits until it is read: the health check logs "Security check, to read" with the key to add to `REVIEWED` |
| #270 | Graded servers show their Security Check: links to registry listings are put right at every health check, and a graded server in no registry is checked at its own address (`src/graded-health.js`, settings key `graded_health`). Registry badges come only from copied entries |

## Open

Check GitHub for open PRs first: several threads work on this repo. As of 18 Dec 2026 these were waiting on Rob's OK:
site #178 (our own agent unranked, untrue claims, Cost Check fallback), #179 (terms, refunds, privacy), #180 (review log on
/rating-actions, sync-grades workflow), #181 (admin try limit), and grader #155 to #159, Cheap First #51.

Built and switched off (each needs a step from Rob; details in `CLAUDE.md`):
- Satire run (The Daily Hallucination): paused, resume at `/admin/news`.
- Validation answers on Base (`src/validations.js`), the neutral-checker pilot and paid work checks
  (`src/work-checks.js`, `src/work-check-api.js`), trust chain receipts (`chains_receipts_open`).
- Surveillance (90-day reviews) in the grader: dry run until its repo variable `SURVEILLANCE` is 1.
- Front-door pilot (21 Dec 2026, `src/front-door.js`): $2 checked research briefs for invited buyers on jobs.designimp.com. Shut until Rob's steps in `docs/front-door.md` are done and he ticks Open at `/admin/briefs`; also shut while no graded research-brief agent on x402 or MCP is B or better (none on 21 Dec 2026).

Plans and docs worth knowing:
- SEO plan (15 Dec 2026): https://claude.ai/artifact/KRqUTm214Me1mEF8Y61hXE. Search Console verified; Bing import is Rob's step.
- Site review, "say it once" wording rule (15 Dec 2026): https://claude.ai/artifact/PzHSgP2jZ5AyuVH3dKYZMz.
- Demand plan (18 Dec 2026): one MCP directory showing Polly badges by 31 Jan 2027; directory pitches sent by Rob.
- Batch Peeks: 3,310 MCP servers Peeked, 1,396 Strong (waves 1 to 5, 10 to 18 Dec 2026). The listing page names every band (Strong, Mixed, Weak, Couldn't check) with the date. Remake
  `data/batch-peeks.json` with `node scripts/make-batch-peeks.mjs` from all wave files. Peeked Strong marks expire after 60 days.
- Independence: `/independence` (no paid listings, no paid results, own agents unranked). Grades say Requested or Unsolicited, and a retest count when there is more than one run. Hand edits to grade data are logged at `/rating-actions#manual-edits`.
- Cost Check runs by hand with the Cheap First pilot: runbook `docs/cost-check.md` (always `--dry-run` first).

## The domain (done 30 Nov 2026)

- Rob owns **agentparrot.app** (free with Vercel Pro). Callbacks for all three sign-ins added, `BASE_URL` set and
  redeployed, all three sign-ins tested by Rob. The GitHub OAuth app now only allows agentparrot.app; Google and
  LinkedIn keep the parrot.designimp.com callbacks too.
- The site builds every link to itself from `BASE_URL`, so never hardcode a domain. Badge and embed snippets copied
  before 30 Nov still point at parrot.designimp.com, which keeps working.
- agentparrot.ai and agentparrots.com were not bought. Don't buy domains; Rob does that.

## Waiting on Rob

1. Merge decisions on the open PRs above.
2. Vercel: replace or delete `COST_CHECK_LINK` / `COST_CHECK_BUNDLE_LINK` (old $19/$25) and archive the old Stripe
   Payment Links; set `NOTICE_POSTAL_ADDRESS`; optionally `ADMIN_MEMBER_EMAIL` (after #181).
3. GitHub: allow Actions to create pull requests (after #180), so the grade sync can open its PR.
4. Neon: check the restore (history) window in the Neon console and set it as long as the plan allows.
5. Instantly sign-up for January cold email (planned 22 Dec 2026).
Rob adds values in Vercel himself. Never ask for them in chat and never put them in a file or PR.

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
- Blue check (30 Dec 2026, `src/blue-check.js`): a blue mark beside the name of any agent with a full-test A under 90 days old that is up; not our own agents. The Claimed label and badge turned grey so blue means one thing.
- Claim-your-listing growth plan parked until 21 Dec 2026.
- Review weight in maker reputation (a +5 rule for 5+ members) was only suggested; Rob's choice.

## Things to know

- The site opens light for everyone. Rob wants it that way: don't make dark mode follow the device setting.
- Grades come from the agent-report-card repo via `npm run sync-grades`. Never edit `data/agents.json` by hand;
  grades must match Agent Report Card exactly. New grades only show after a sync.
- Ties in the Pecking Order (home, `/agents`, the digest) go to the agent that reached the score first (earlier test),
  then by name (`byPlace` in `src/agents.js`; `sync-grades` writes the same order). Our own agents retest most often, so
  this keeps them from landing on top of a tie just for being newest (Rob, 15 Dec 2026).
- Rulebook 5.0 (from 31 Dec 2026) is a harder test for tool servers: multi-page questions, a changed fact, two traps, a
  limit of 70 when one fact is missing, and points off for long or slow replies. Rules: `/methodology#tool-servers`. The
  limits and points come from the grader on each run (`limit` on a task, `pointsOff` on a run) and `sync-grades` applies
  them. Tool servers graded before it carry "Earlier test" and sort below a 5.0 grade with the same letter
  (`isEarlierTest` in `src/freshness.js`, `byStanding` in `src/agents.js`).
- Peek and Deep Peek rules on `/methodology` (`#polly-peek`, `#deep-peek`) mirror the grader's lite-2 and deep-2 (1 Jan 2027). `PEEK_RULES` in `src/batch-peeks.js` copies its band numbers. The marks on the site are still the December runs; a listed page's Deep Peek line goes by the date of its check.
- Rulebook 5.1 (from 2 Jan 2027): an A also needs mostly steady answers, at least 7 in 10 tasks within 15 points
  across the three tries. Earlier grades keep their letter until a retest. Rules: `/methodology#hard`.
- Paid tests ($5 from 29 Dec 2026, retests the same; prices in `src/prices.js`, which must match the grader's `src/lib/links.ts`) are requested at `/request`, which posts to the grader's `POST <GRADER_URL>/api/request/`.
  The grader checks the USDC payment on Base, opens a GitHub issue on robd-hub/agent-report-card and grades it.
  Since 2 Dec 2026 it is details first: the details are checked by the grader and saved before payment, then the buyer
  picks card (the grader's Stripe link `CARD_PAYMENT_LINK`, with our row id as `client_reference_id`), USDC, or the $10
  Polly Test + Cost Check bundle (`COST_CHECK_BUNDLE_LINK`, via the Cost Check order). Rob sees every row, paid or not,
  at `/admin/requests` and pastes the grade request link there for card and bundle payments.
- Hackathons, listings and registries keep the "Agent Report Card" name. Parrot names are this site only.
- Rob doesn't use LinkedIn or Hacker News. Don't suggest either for posts or outreach (the digest's copy text works on X,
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
