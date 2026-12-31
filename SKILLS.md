# SKILLS.md

What we have learned to do well, as short how-tos. Pick the job, follow the steps.
`AGENTS.md` is the one-minute start, `CLAUDE.md` the full rules and file map, `HANDOVER.md` what is live and open.
"Grader" means the `robd-hub/agent-report-card` repo; paths marked (grader) are there.

## 1. Ship a change

1. Say in a line or two what will change and how it serves the goal: the independent rating for AI agents.
2. For a plan or an idea, report first. Build when Rob says "build".
3. Pull `main`, branch as `claude/<something>`, and check the open PRs: several threads work on this repo.
4. Add or update a test with the change. Run its file while you work (`node --test test/jobs.test.js`), then `npm test`.
5. When a rule, price or schedule changes, search the whole repo for the old wording. Prices come from `src/prices.js`.
6. Open one PR. Other branches don't build on Vercel, so show Rob a local run or a screenshot.
7. Merge when Rob says "merge". Every merge to `main` goes live.
8. Open the changed page on https://agentparrot.app. It is live when it returns 200 and shows the change.
9. Update `HANDOVER.md` when something in it has changed.

When the grader changes a rule or a price, merge the grader's PR first, then the site's, and keep `/methodology` in step.

## 2. Add a page, header, cron or robots rule

1. Decide who may crawl it: `src/crawlers.js`, and robots.txt says the same.
2. Keep signed-out pages cacheable. One `Vary: Cookie` header stopped every page being cached (#29).
3. Count its database reads. Neon sleeps after 5 minutes without a query, and hourly crons share minute 15.
4. Test robots rules against real paths. `Disallow: /me` also blocked `/methodology` (#159).
5. Check a slow page with its `Server-Timing` header.

## 3. Handle text from other people's servers

1. Shorten it with `clip` and store it with `safeJson`, both in `src/clip.js`. Escape it in HTML with `esc()`.
2. Test the empty input and the broken input. Half an emoji stopped the health check (#232).
3. Match a listing to a tested agent by registry id or web address, never by name.
4. Before a new check names someone's server, read its findings on live servers and put each false alarm in the tests (#257).

## 4. Write for Rob

1. State facts, each one checked. Take figures from the data files.
2. Rob decides caveats. Leave them out of the work and list any you would suggest in your report, with the place and the wording.
3. Lead with what the reader can do. Say each accuracy rule once, in its one home (`CLAUDE.md`, "Page wording: say it once").
4. Hide empty fields, or turn the gap into one invitation: "Is this yours? Claim it".
5. Explain git and GitHub in plain words, and show a link or a screenshot.
6. Post on X, Reddit or the site itself. Rob doesn't use LinkedIn or Hacker News.
7. Hackathons, registries and listings use the Agent Report Card name. Parrot names are for this site.

## 5. Write to a builder

1. Look the server up first. Open with one specific thing it does, then the result.
2. Call it "a free audit". Then explain: "We call it a Polly Peek: we connect to it, call its tools and check the answers."
3. Send the findings to the maker privately. Results that name a failed check never go in a repo, a test or a PR.
4. Say that nobody can pay for a better grade, and link https://agentparrot.app/methodology.
5. Take prices from `src/prices.js` on the day.
6. Rob sends. Prepare drafts for him.

**Links in Gmail.** The Gmail connector turns every link into a `google.com/url` redirect, bare domains included.

- Use `htmlBody`. The visible text then stays clean, and the redirect sits behind the link.
- Plain `body` shows the long redirect address to the reader.
- Read the draft back before handing it over.
- For clean link targets, write the email in Gmail's own window.

## 6. Run Polly Peeks in a batch

1. Probe first. It is free: `npm run peek-batch -- probe --file <list>` (grader) connects to each server and lists its tools.
2. Tell Rob the most it can cost and wait for his OK.
3. Start the "Peek batch" workflow (grader) by hand, with a `max` and a `budget`.
4. It ends Accepted, Blocked or Exhausted. Carry on a stopped batch with `--resume`, which checks only the servers left.
5. Remake the site's files here: `node scripts/make-batch-peeks.mjs <date>=<band list> ...` with every wave,
   then `node scripts/make-mcp-categories.mjs`.
6. Peeked Strong marks expire after 60 days. A Peek gives a band; the Full Polly Test gives the grade.

## 7. Run a Full Polly Test (grader)

1. Read the newest entries in `docs/faults.md` (grader).
2. Run the free practice test: `npx tsx --test tests/practice.test.ts`.
3. Work out the most the run can cost (`npm run costs` shows real past costs), tell Rob, and wait for his yes.
4. Check each question. Its right answer comes from the original source, and it suits what the agent does.
   Unasked questions stay in the private task bank.
5. Start it and let it finish. 12 to 25 minutes is normal.
6. The run stops when the answers are in. Read them all: `npx tsx scripts/answers.ts read <id>`.
7. Fair: with Rob's OK, run the `finish-grades.yml` workflow with the id in `approve`. That is when Reppo is paid.
8. Our fault: write the fault up, then ask only those questions again with `answers.ts again <id> <question>`
   and the `redo.yml` workflow set to `resume`.
9. Approved, then found unfair: `answers.ts hold <id>` straight away.
10. Read every score before calling the grade done, not only the letter.
11. Write the likely cause of each task under 90 from its saved answer, as a causes file in the project files
    (`findings/`), and Rob loads it at `/admin/findings` here. "Likely" only when the answer itself shows it.

## 8. Judge a surprising score (grader)

1. A low score on a good server is our fault until checked.
2. Look at what the judges were shown. A cut once hid two facts, and a complete answer got 45.
3. Look for each fact in the answer itself. Judges can credit a fact they read in the marking.
4. For a held grade, decide "setup problem" or "real result", with task ids as evidence (`docs/held-review.md`).
5. Publish as scored, or drop with a public reason. Never rescore by hand.

## 9. Put grades on the site

1. "Sync grades from the grader" runs twice a day and opens one PR from `bot/sync-grades`. By hand: `npm run sync-grades`,
   with both repos side by side.
2. Never edit `data/agents.json` by hand. Grades match Agent Report Card exactly.
3. Give every new task id a job in `data/jobs.json`. A test fails without it.
4. Show Rob the grades before he merges, then check the agent's page live.

## 10. Learn from a fault

Stop, and answer these to Rob and in the PR with the fix, before other work goes on:

1. **What were the faults?** What broke, and how we know it was us.
2. **What do we learn from this?** Why we didn't see it sooner.
3. **How do we prevent it?** Name the check, say if it is built, then build it.

Then:

- Add one line to `AGENTS.md` in the same PR. For the grader, also add an entry to `docs/faults.md`.
- Fix the kind of fault, not the one case. A range check fixed for one AWS question left other facts checked just as loosely.
- The same fault twice means the prevention failed. Fix the prevention too.
- After a change to the test driver, run `npm run tester-replay` (grader). It is free and uses live servers.
- Let errors show. A hidden failure cost money and published unfinished grades.
- After 2 failed retries, stop and tell Rob why.

## 11. Spend and secrets

1. Free check first, then the price, then Rob's OK, then the paid run.
2. Resume a stopped run. Saved answers are never paid for twice.
3. A new price also changes where the card button goes. A fixed Stripe link keeps charging the old amount.
4. Rob adds secret values in Vercel himself. Never ask for one in chat or put one in a file or PR.

## Add a skill

When a job has worked twice, or a fault has taught us a better way, add it here in the same PR: a few steps, with the
command or file to use. Update the old entry when there is one. Keep this file under 150 lines.
