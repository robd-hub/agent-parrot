# CLAUDE.md

Guidance for any AI coding agent working in this repo (Claude Code, Google Antigravity or another).
Read this file and `HANDOVER.md` before starting: this one is the rules, `HANDOVER.md` is where things stand.
`AGENTS.md` only points here, for tools that look for that name.

## What this is

**Agent Parrot** ("Every agent here has been Polly Tested.") is a community site for people who build and use
AI agents. Built from the Bullwhip codebase (robd-hub/supply-chain-talent), same stack and conventions.
Main domain: **agentparrot.app** (live with `BASE_URL` set since 30 Nov 2026). parrot.designimp.com
stays as a second address for now (GitHub sign-in only works on agentparrot.app). Every link the site makes (canonical, sitemap, robots, preview cards, badges,
sign-in callbacks) comes from `BASE_URL`, so never hardcode a domain. Don't buy domains; Rob does that himself.

## Who you're working with

Rob owns the project. He is not a developer: explain git and GitHub in plain words, build and show rather than
list options, and show screenshots or links. Never merge or publish without Rob's OK. Never ask Rob to paste a
secret into chat; env values never go in the repo, a PR or chat.

## Stack

Node 24, ES modules, Express 5, HTML from template strings in `src/*views.js`, no framework or build step.
Postgres via `pg` on Vercel (Neon), PGlite locally and in tests (`./.data/pg`). Vercel Cron (UTC) calls
`/api/cron/health` at 01:00 and 13:00, `/api/cron/directories` at 05:00 (then claim upkeep), `/api/cron/webhooks` at 05:30,
`/api/cron/hallucination` at 06:00, `/api/cron/digest` on Mondays at 07:00 and `/api/cron/payments` at a quarter past every hour. Claude API writes The Daily Hallucination (`src/hallucination.js`).

## Commands

```bash
npm install         # once
npm run dev         # http://localhost:3000, reloads on save, reads .env if present
npm test            # node --test, every file in test/ (284 tests, all passing; CI runs them on every PR)
npm run sync-grades # copy grades from ../agent-report-card/data into data/ (both repos side by side)
npm start           # what Vercel runs
```

- Copy `.env.example` to `.env` for local runs. Set `DEV_FAKE_LOGIN=1` to sign in without any keys.
- No database install needed locally: PGlite writes to `./.data/pg` (git-ignored). Tests use a fresh one.
- Missing keys switch features off quietly (sign-in buttons hide, the satire run stays idle), so the site runs with none.

## Deploying

- Vercel project `agent-parrot` on team designimp-projects (Pro plan), production branch `main`. Every merge to `main`
  deploys on its own to https://agentparrot.app (main) and https://parrot.designimp.com; every PR gets a preview link.
- https://agent-parrot.vercel.app is behind Vercel's login (team default), so only team members see it.
- Neon Postgres is connected through Vercel (`DATABASE_URL`). Env values are set in Vercel by Rob, never in files.
- Neon lives in Singapore (aws ap-southeast-1), so `vercel.json` runs the site's functions in `sin1` next to it. Each
  database round trip is then a couple of milliseconds instead of ~220 ms from Washington. Keep them together if either moves.
- Every response has a `Server-Timing` header (total, database and new-connection time; `src/timing.js`): check it in the
  browser's network panel when a page feels slow. The hosted database re-runs the table definitions in `src/db.js` only
  when they change (`schema_version` in settings), not on every cold start.
- Fonts are served from `public/fonts` (SIL Open Font License), not Google Fonts.
- Crons are in `vercel.json`. On Vercel they need `CRON_SECRET` (`src/cron-auth.js`): without it every `/api/cron/*` call
  is refused with 503, and a wrong or missing key gets 401. Locally and in tests they stay open unless a secret is given.
- GitHub Actions (`.github/workflows/test.yml`) runs `npm test` on every PR and every push to `main`.

## File map

| File | What's in it |
| --- | --- |
| `src/index.js` | Reads env vars into `config`, connects the database, exports the app |
| `src/routes.js` | All routes |
| `src/views.js` | Layout, nav, most pages. `BRAND`, `TAGLINE`, `SLOGAN`. `/about` explains how Agent Parrot (the front door), Agent Report Card (the grader) and Cheap First (our own agent) fit together |
| `gradeProof`, `SAMPLE_REPORT`, `testReassurance`, `badgeExample` in `src/views.js` | Shared selling lines for the Full Polly Test (Get Polly Tested, Peek result, `/request`, home): live A and honesty figures from the grade data, a real report card to look at, the before-you-pay promises, and an example of the badge (`/badge-example.svg?style=dark|light`, the real badge of `SAMPLE_BADGE_AGENT` in `src/claims.js`, no claim needed because it is labelled as an example). Keep every line true to the code |
| `src/admin-views.js` | Admin pages |
| `src/db.js` | Tables and every query |
| `src/agents.js` | Loads `data/agents.json`: directory, Pecking Order, stats. `CHEAP_FIRST_URL` and `OLD_LINKS` (older addresses still recognised) |
| `src/hallucination.js` | Daily satire and the "Polly Tested" fact box |
| `src/game.js` | Spot the Hallucination rounds |
| `src/articles.js` | Articles (hand-written HTML) |
| `src/methodology-views.js` | `/methodology`: how a Polly grade is made (task mix, judges, Squawk Score and letters, live grade spread, Peek vs Test vs Cost Check, money never buys a grade, retests and grade age, disputes). Every rule mirrors the grader's code; change it when the grader changes |
| `src/rulebook.js`, `src/rulebook-views.js`, `data/rulebook.json` | The Polly rulebook and the rating record. `data/rulebook.json` is copied from the grader by `npm run sync-grades` (dated versions of the grading rules; the grader stamps new runs with theirs, older runs go by date, `rulebookFor`). `/rulebook`: every version, the independence rules and appeals (keep both true to the code). `/rating-actions`: every rating action on every tested agent, newest first, with its rulebook version, filter `?kind=first|upgraded|downgraded|kept`, and grades under review now; free JSON at `/api/rating-actions.json` (crawlers allowed). Agent pages show each test's version in the rating history. Display only |
| `src/judge-check.js`, `data/judge-check.json` | The grader's quarterly judge check of the cheap judges (100 planted errors, 50 clean answers, SERV only), copied by `npm run sync-grades` from its `data/judge-check/latest.json`. `/methodology#judge-check` shows the caught, sent-up, missed and false-alarm counts, or the plan before the first full run; v2 of the grades API carries them too. Display only |
| `src/freshness.js` | Grade age (display only): "Due a retest" after `DUE_DAYS` (90), "Stale" after `STALE_DAYS` (180), and short-test (under 10 tasks, 8 for MCP) grades marked as provisional ratings (`isProvisionalRating`: a "Provisional" tag, a note on the agent page, `provisionalRating` and `fullTest` in the grades feed; not the same as `provisional`, which means judges still scoring). Never changes a grade or a ranking |
| `src/rating-report.js` | The tested agent page reads as a Polly Rating Report (`agentPage` in `src/views.js`, styles under `.rr-` in `public/style.css`): rating, notches (A+/A/A− from the Squawk Score, full tests only, never D/F, never short tests, provisional or held-at-B grades), outlook (Under review / Positive / Negative / Stable / Not set yet), rating actions, key factors, strengths and watch points. Display only, from the grade data; the rules are on `/methodology` (#report), keep both in step |
| `src/share-cards.js`, `assets/og-fonts/` | Share cards (the link preview picture, 1200 x 630): each tested agent gets its own (`/og/agents/<id>.png?v=`: grade, Squawk Score, test date, test size with the short-test label, honesty, own-agent disclosure) and each article too (`/og/articles/<slug>.png?v=`). SVG drawn here, turned into PNG by `@resvg/resvg-js` only when first asked for, kept in memory and at the CDN for a month; `?v=` changes with what the card shows, so a new grade gets a new address. No database reads, no cookies. Untested listed agents use the still `og/listed.png`, never a generated card. Fonts are static TTF copies of the site fonts (OFL); `metrics.json` holds their letter widths for line breaks. Bump `CARD_DESIGN` when the drawing changes |
| `src/squawk.js` | The Squawk weekly email |
| `src/oauth.js`, `src/linkedin.js` | Google, GitHub and LinkedIn sign-in |
| `src/session.js`, `src/email.js`, `src/news.js` | Cookies, email sending, RSS feeds |
| `src/directories.js` | Pulls agents in from the Official MCP Registry and ERC-8004 (daily cron `/api/cron/directories`), "Listed on" badges |
| `src/directory-routes.js`, `src/directory-views.js` | `/listed` (agents not Polly Tested yet), each listed agent's page `/listed/<source>/<id>`, maker pages `/makers/<kind>/<id>`, `/admin/directories` |
| `src/health.js` | Health checks: does each listed agent answer, how fast, what tools/skills it lists, and the x402 price an agent asks for (read, never paid). Public addresses only, no redirects |
| `src/activity.js` | Code activity from GitHub for listed agents with a public repo (last change, stars, open issues, archived), weekly per repo after each health run. Optional `GITHUB_TOKEN` raises the limit |
| `src/security.js` | Security flags: HTTPS, needs a key, takes payment, tool powers (money, messages, code, data changes) from MCP annotations or tool names |
| `src/makers.js` | Key details for tested agents (maker, links, dates, model, pricing) and the maker reputation score |
| `src/jobs.js`, `src/job-views.js`, `data/jobs.json` | Hire an agent by job: `/hire` (search plain jobs), `/hire/<job>` (tested agents ranked by their average score on that job's Polly Test tasks, a dashed SERV Baseline row as "a plain assistant", Beats/Below tags on the tasks both did, a Hire link out to OpenServ or the agent's own address, and live listed agents to Peek or test). `data/jobs.json` maps every task id to one job (a test fails if a graded task has none). No cut, nothing paid changes a place, never re-scores |
| `src/compare.js`, `src/compare-views.js` | `/compare?a=<ref>&b=<ref>`: two agents side by side. A ref is a tested id (`coder`) or a listed `source:id` (`mcp:com.acme/weather`, `erc8004:8453:7`) |
| `src/openness.js` | Licence (from the GitHub repo or a confirmed fact) and a short data-privacy note; "not known" otherwise |
| `src/reviews.js`, `src/review-views.js` | Member reviews and ratings: one per member per agent (tested id or listed `source:id`), rate limits, reports, `/admin/reviews`, a maker's reviews put together on their page. Kept apart from grades and the reputation score |
| `src/agent-reports.js`, `src/agent-report-views.js` | "Report this agent" (scam, broken, misleading, unsafe permissions, other): one open report per member per agent, 5 a day, `/admin/reports` to confirm or dismiss. Only confirmed reports show, as community flags in Security, on `/compare` and as a `/listed` card tag. Never hides an agent |
| `src/claims.js`, `src/claim-views.js` | Claim your listing: `/claim` (public landing page for makers, with search), `/claim?ref=<ref>` (prove ownership by GitHub sign-in, a code in a file, or for ERC-8004 a signature from the owner wallet, `public/claim-wallet.js`), the "Claimed by its maker" tick, the free basic check, the badge `/badge.svg?ref=<ref>`, `/admin/claims`, "your agent is down" emails to owners after each health run (switch at `/claim/alerts`, stop link `/claim/alerts/stop`), owner edits of a listed agent's description, website and logo (`/claim/edit`), and daily claim upkeep after the directory sync (claims move to a newly matched tested agent; proof rechecked weekly; a claim lapses 30 days after its proof goes). Never changes a grade |
| `src/digest.js`, `src/digest-views.js` | Weekly top-movers digest: `/digest`, `/digest/<monday>`, `/admin/digest` (text to copy and post by hand; never auto-posted), weekly cron |
| `src/test-requests.js`, `src/test-request-views.js`, `public/request.js` | Request a Polly Test here, details first: `/request` (prefilled with `?ref=<ref>` from agent, listing and claim pages; `?edit=<id>` changes an unpaid one) asks the grader to check the agent (`check: true`, nothing paid) and saves the row before payment (with an optional private email, never sent to the grader). `/request/<id>` is then the payment page: card (`/request/<id>/card`, the grader's Stripe link with `client_reference_id`), USDC on Base (wallet button or a pasted transaction, `POST /request/<id>/pay` sends the saved details to `POST <GRADER_URL>/api/request/`), or the $25 Polly Test + Cost Check bundle (on to `/cost-check/order?request=<id>`). Once sent it is the status page, read from the grade request's GitHub issue. `/admin/requests` lists every row (unpaid ones are leads) and links a card or bundle payment to its grade request |
| `src/checkout.js` | Automatic card checkout (on once `STRIPE_SECRET_KEY` is set): the site makes its own Stripe Checkout Session (price from the saved row, row id in `client_reference_id` and `metadata`, `metadata.source = agent-parrot`) for a Polly Test, a Cost Check or the $25 bundle. Paid (webhook `POST /api/stripe/webhook`, signed with `STRIPE_WEBHOOK_SECRET`, or the buyer back on `?paid=<checkout id>`, whichever first; marking paid only works once): a test goes to the grader with the checkout id and `PARROT_GRADER_SECRET` (grader PR #79), a Cost Check moves to "Paid, in the queue" (the pilot stays by hand), the buyer and Rob get emails. `/api/cron/payments` retries tests the grader couldn't take (12 tries). Refunds stay by hand in Stripe; `charge.refunded` marks the rows and emails Rob. Without the key the fixed Payment Links stay |
| `src/findings.js` | Full findings report for paid Polly Tests: `/agents/<id>/findings` (only the member who claimed the agent), `/admin/findings/<id>`. Every task that lost points, worst first, with what full marks needed, the judges' note, the answer and how much fixing it could add. Reads grade data only |
| `src/lite-checks.js`, `src/lite-check-views.js`, `public/lite.js` | Free Polly Peek (the grader calls it Lite Check): `/lite` form (`/peek` redirects there), `/lite/<id>` result (private to its member), `/admin/lite` (run one, spend, open to members, pause). The grader runs it at `POST <GRADER_URL>/api/lite/` with `LITE_SECRET`. Limits: one per agent per 30 days, 3 per member a month, 100 a day, `LITE_MONTHLY_USD` (default $15) a month. Results (`lite_checks`) never touch grades, rankings, the digest or reputation. Anyone can start one only while "Open to members" is ticked (on since 23 Nov 2026). Since 9 Dec 2026 a visitor can start one before signing in: the browser that started it follows it by the `ap_peek` cookie (hash stored as `guest_hash`), and the band and findings show there free with no sign-in (only that browser can open `/lite/<id>`; `noindex`, `private, no-store`). Signing in is optional: it moves the Peek to their account (shows on `/me`, can get the Peeked badge) and counts as one of their 3; if they already used 3 they still see it in that browser, it just isn't added. Visitors are limited to 3 a month per network address (`visitor_hash`, a keyed hash, never the address). A "Free Polly Peek" button sits next to Polly Test and Cost Check on listed agent pages with an https address, and on tested agent pages once a Peek would be allowed (graded 60+ days ago, not OpenServ); it hides while Peeks are closed or paused. A dark green "Free Polly Peek" banner (`peekBanner`) sits at the very top of the home page while Peeks are open. Right under the band the result page offers the Full Polly Test in gold (wording follows the band; none when it couldn't check; a Peek vs Full Polly Test table), and its link carries `peek=<id>` so `/request` fills the form from the member's own Peek. It ends with "What next?": Polly Test and Cost Check, both gold |
| `src/peek-badges.js`, `src/peek-badge-views.js` | Optional "Peeked by Polly" badge: after a Peek, the member who ran it (or only the verified owner once the agent is claimed) can switch on `/peeked.svg?id=<id>` (dark/light/flat, maker colour), a badge page `/peeked/<id>` and a "Peeked" line on the agent's page (`POST /lite/<id>/share`, show=1/0; owner's switches on the claim page). Says "Peeked" and the date only, never the band, a grade or a Squawk Score; out of date after 60 days. Never changes a grade or ranking |
| `src/batch-peeks.js`, `data/batch-peeks.json`, `scripts/make-batch-peeks.mjs` | Peeked Strong: Polly Peeks Agent Parrot ran itself in batches on MCP Registry servers (grader workflow "Peek batch"). The static file holds the Strong names and dates only (Mixed, Weak and couldn't-check are counted, never named or shown). A quiet "Peeked Strong" tag on `/listed` cards, a filter `/listed?peeked=1` (primary-key lookup), a line on the listed agent page, a home page line, and `/methodology#batch-peeks`. Always "a quick check, not a grade"; leaves after `BATCH_PEEK_DAYS` (60). Never touches grades or rankings. Remake the file with the script from the run's band lists |
| `src/cost-checks.js`, `src/cost-check-views.js`, `public/cost-check.js` | Cost Check ($19, or $25 with a Polly Test): `/cost-check` (what you get, sample report), `/cost-check/order` (questions file read in the browser and sent with the form, up to 100), `/cost-check/<id>` (private to whoever ordered: no sign-in needed since 9 Dec 2026; a visitor's order opens from the private link emailed to them, `?key=` = HMAC of the id with `SESSION_SECRET`, kept in a per-order `ap_cc_<id>` cookie; opening it signed in moves it to their account; limits 3 a day per member or per network address (keyed hash) and 30 visitor orders a day site-wide), `/admin/cost-checks` (download the questions, status, summary card). Paid through Stripe links `COST_CHECK_LINK` / `COST_CHECK_BUNDLE_LINK`; Rob runs the Cheap First pilot by hand (`docs/cost-check.md`). Questions are private and deleted 30 days after the order. The "Cost Checked" card shows on an agent page only with the builder's OK. Never changes a grade |
| `src/videos.js`, `data/videos.json`, `public/video/` | Site videos: which video goes on which page (home, `/about`, `/lite`, `/methodology`, `/cost-check`, articles) and `/videos`. A slot shows only once its `file` is set. Play on press only (`preload="none"`, poster, no autoplay). Make web copies with `scripts/prepare-video.sh`; how-to in `docs/videos.md` |
| `data/agent-facts.json` | Hand-kept facts the grade data lacks (maker, website, pricing). Only confirmed facts; leave blanks blank |
| `src/feed.js`, `src/grades-api-views.js` | Public grades feed: `/api/grades.json`, `/api/grades/<id>.json`, `/api/grades/lookup`. Version 2 (`feedAgentV2`, `/api/v2/grades.json`, `/api/v2/grades/<id>.json`, `/api/v2/grades/lookup`) adds `rating` (notch in ASCII, `badge` = plain letter), `status`, `rulebook`, `judges`, `consistency`, `age`, `reviewDue`, `outlook`, `ratingActions`, `proof`, and the judge check at the top; v1 keeps exactly its fields (a test checks the key list), and badges keep the plain letter. `/grades-api` is the "use our grades" page for directories and developers (copy-paste curl/JS/Python, fields, how to show and credit a grade, limits and errors, plans, history, webhook signature check, badge); `/feed` redirects there. Its examples are run by `test/feed.test.js`, so keep them working. Crawlers may read `/api/grades*` (`ALLOWED` in `src/crawlers.js`) because directory sync jobs often call themselves bots |
| `src/chains.js`, `src/chain-views.js`, `src/chain-routes.js`, `src/chain-receipts.js`, `src/chain-mcp.js`, `sdk/agentparrot-trust/` | Polly Trust Chains (working name, early): one score for a chain of agents. `chains.js` is the rule only (step = job or overall grade x age 1/0.95/0.85 x handoff 1/0.9, caps at 40 for "doesn't fit", failed honesty, down or a failed work check; chain = weakest step x 0.98^(steps-1); pass 70, caution 50). An untested step means no chain number ("not fully tested"); our own agents are "not judged" (partly checked). `/trust-chains` is the public draft spec; its numbers come from the constants. Plan check (stage 1): `POST /api/chains/check` (free, no key, any website, saves nothing; health from our latest checks, callers can't mark steps down or checked) and the GET form `/trust-chains/check` (linked from `/hire`, kept out of robots). Receipts (stage 2, `chain-receipts.js`, tables `chains` and `chain_steps`): `POST /api/chains` (free API key), `POST /api/chains/{id}/steps` (any key holding the id; fingerprints `sha256:<hex>` only, never content; grade snapshot per step), `POST /api/chains/{id}/close` (opener only), `GET /api/chains/{id}` (signed JSON, Ed25519 over sorted-key JSON; key at `/api/chains/key` from `CHAINS_SIGNING_KEY` or derived from `SESSION_SECRET`), page `/r/{id}` (noindex). Recording is OFF until the `chains_receipts_open` switch at `/admin/chains`. Limits 50 steps a chain, 100 chains a key a day. Stage 3: MCP tools `plan_chain` (no key), `open_chain`, `record_step`, `chain_receipt` at `POST /mcp` beside `hire_check` (`chain-mcp.js`, injected into `checkRoutes` as `mcpTools`; same code as the HTTP calls via `chainService`), and the zero-dependency JS client `sdk/agentparrot-trust/` (MIT, on npm as `agentparrot-trust` since 9 Dec 2026, 0.1.0. New versions: bump `version` in its package.json, then the Actions workflow `publish-sdk.yml` (run by hand) stages it with `NPM_TOKEN` and Rob approves it on npmjs.com with 2FA). Reads grades only, free. Design doc https://claude.ai/artifact/U9CEzLRoutXFTqEnVE8aGt |
| `src/check.js` | Polly Check, "should I hire this agent?" for agents that hire agents: `GET /api/check?id=|url=|mcp=|erc8004=` (optional `job`, `min`) answers pass, caution, fail or untested with reasons, grade age and the report card link; `/api/check/jobs`; the same check as a read-only MCP tool `hire_check` at `POST /mcp` (the one POST allowed from other websites); the `/check` page. Rules live in `RULES` and in `pollyCheck`. Reads grades only, free, same limits as the feed; the JSON keeps the Agent Report Card name and discloses our own agents |
| `src/validations.js` | On-chain grades through the ERC-8004 Validation Registry on Base (`0x8004Cc84…AB58`). An agent's owner must ask first (`validationRequest` naming our validator wallet); only then can we answer (`validationResponse`: score, report card link, hash of the evidence, tag `agent-report-card`). `/admin/validations` lists requests that name `VALIDATOR_ADDRESS` and what would be written (dry run). A grade is sent only by the organiser's button and only with `VALIDATOR_PRIVATE_KEY` set (a wallet used for this only); fee cap `VALIDATION_MAX_WEI`. Never answers for our own agents or provisional grades. Rows kept in `validations`. `/check` shows the how-to once the address is set. Uses `viem` for signing |
| `src/work-checks.js` | Work checks, the neutral-checker pilot: `/admin/work-checks` only (nothing public). The organiser enters a paid job both sides agreed to have checked; the grader's cheap judge pair judges it at `POST <GRADER_URL>/api/pair/` with `PAIR_SECRET` (off without it; the grader also needs `PAIR_ENABLED=1`). A clear result is the verdict; anything unclear waits for the full check, whose result is recorded by hand. `LIMITS`: jobs up to $25, 10 a day, $100 open at once, a 2-hour objection window, objections heard for 7 days and read by the organiser. Shows the month's overturn rate. Never judges our own agents or the grader (by id or web address). Rows in `work_checks`. Moves no money, contacts nobody, never reads or changes a grade |
| `src/work-check-api.js` | The paid work-check service on top of the pilot: `GET/POST /api/work-check`, `GET /api/work-check/:id`, `/work-check` (admin-only preview until open). Documentation answers only (`JOB_TYPES`). Free by default; with the `work_charge` setting on, checks the job, then asks for x402 payment (`WORK_CHECK_USD`), refuses a payment from the worker's own wallet, verifies and settles, then asks the judge pair; anything not final waits for the organiser's review (emailed to `CONTACT_EMAIL`). Final verdicts are signed EIP-712 typed data (`SIGNING_DOMAIN`, `SIGNING_TYPES`) with `WORK_CHECK_SIGNING_KEY`. `workRecordSection` shows settled counts on tested and listed agent pages when the `work_record_public` setting is on. Both settings start off |
| `src/api-keys.js`, `src/api-key-views.js` | Grades API plans: keys (`/api-keys`, hash stored only, shown once), Starter (free, 1,000 a day), Developer ($29) and Business ($99) with grade history `/api/grades/<id>/history.json` and daily grade webhooks (`/api/cron/webhooks`, 05:30 UTC, signed `X-Signature-256`), `/api/account`, pay-per-call history over x402 (`X402_PAY_TO`), `/admin/api` where Rob sets a key's plan after a Stripe payment. The keyless feed stays free. Never changes grades |
| `data/listed-on.json` | Hand-kept: where our own tested agents are registered, and entries never shown as untested |
| `scripts/sync-grades.mjs` | Copies grades from the Agent Report Card repo into `data/`, including every past run's score (`history`) for the grade history chart. Scores tasks exactly like the grader, including the middle-of-three rule when a third judge settled a split |
| `src/claim-views.js` + `public/badge.js` | Badge style picker (dark/light card, maker colour) on the claim page |
| `public/` | `style.css`, `parrot.svg` (Polly, the signature parrot: flat logo and favicon), `polly/` (3D Polly artwork beside page titles: peek, detective, phone, portrait), `og.png` (sharing image), `og/` (still share images for /game, /hire, /methodology, /squawk, /get-polly-tested, and, drawn by `scripts/make-og-images.mjs`, /agents, /listed and every listed agent page, /claim, /articles, /lite; `pageOgImage()` in views.js, bump `OG_PAGE_VERSION` when one changes), `game.js`, `request.js`, `lite.js`, `badge.js`, icons |

## Sibling repos

- `robd-hub/agent-report-card`: the grader (`GRADER_URL`, default https://grader.designimp.com). Source of every grade
  (`npm run sync-grades`), runs paid Polly Tests and Polly Peek (shares `LITE_SECRET`).
- `robd-hub/cheap-first`: Rob's own agent, https://cheap-first.vercel.app/.
- Both link back here through one `PARROT_URL` constant each.

## Conventions

- Plain Express handlers, template strings, SQL in `src/db.js`. No framework, ORM or build step without asking.
- Schema changes: `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` in `src/db.js`. Never drop data.
- Escape everything in HTML with `esc()`. Forms that change things are POSTs and same-origin checked.
- Add or update a test in `test/` for each change; keep `npm test` green.
- Grades shown must match Agent Report Card exactly; never edit `data/agents.json` by hand.
- Don't suggest LinkedIn for posts or outreach; Rob doesn't use it.
- Branches `claude/<something>` (or `antigravity/<something>` from Antigravity), a PR for every change,
  never push to `main` directly. Rob merges; never merge without his OK.
- Pull `main` before starting: Claude Code and Antigravity may both be working on the repo.
- Only match directory listings to tested agents by registry id or web address, never by name.

## Brand rules

- Name **Agent Parrot**, mascot **Polly**, slogan "Polly wants a grade". Green, yellow and red parrot colours.
- Hackathon entries, registries and listings keep the Agent Report Card name. The parrot names are this site only.
- Tone: friendly banter about agent life, work-safe. Satire never names real companies, products, models or people,
  and skips tragedies, crime and job losses. Facts about tested agents come only from the grade data.
