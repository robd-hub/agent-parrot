# AGENTS.md

Agent Parrot (https://agentparrot.app): the independent rating site for AI agents. For every coding agent in this repo.
This is the one-minute version. The full rules and file map are in `CLAUDE.md`; what is live and what is open is in `HANDOVER.md`.
How we do each job, step by step (ship, write, Peek, grade, handle a fault), is in [`SKILLS.md`](SKILLS.md).

## Stack

Node 24, ES modules, Express 5, HTML from template strings in `src/*views.js`. No framework, no build step.
Postgres on Neon when live, PGlite locally and in tests. Hosted on Vercel: every merge to `main` goes live.

## Run it

```bash
npm ci
npm run dev                          # http://localhost:3000, works with no keys
npm test                             # everything, about 5 minutes; CI runs the same on every PR
node --test test/jobs.test.js        # one file, while you fix something
```

## Top 3 mistakes agents make here

1. **Trusting text from outside.** Half an emoji in a tool description stopped the health check (#232), an empty form
   crashed four forms (#198) and one bad cookie broke every page for that visitor (#237). Use `clip` and `safeJson` from `src/clip.js`
   for other servers' text, `esc()` in HTML, and test the empty and the broken input.
2. **Writing facts into page text by hand.** Pages printed `${usd(...)}` instead of a price (#198), and kept saying things
   that weren't true or had stopped being true (#178, #236). Take prices from `src/prices.js` and figures from the data
   files. When a rule, price or schedule changes, search the whole repo for the old wording.
3. **Forgetting crawlers, the CDN and the database bill.** One `Vary: Cookie` header stopped every page being cached (#29),
   crawlers on `/compare` ran up the database traffic (#44, #97), and `Disallow: /me` also blocked `/methodology` (#159).
   Before adding a page, header, cron or robots rule, check what it does to `src/crawlers.js`, caching and Neon's sleep.

## Done means

- `npm test` passes and the change is in a PR. Rob merges; never merge or push to `main` yourself.
- After a merge, open the changed page on https://agentparrot.app and see a 200 with the change on it before you say it is live.
- If something still fails after 2 retries, stop and tell Rob why.

## Always

- No secrets in the repo, a PR or chat. No paid runs without Rob's OK.
- Never edit `data/agents.json` by hand: grades come from `npm run sync-grades`.
- Branches: `claude/<something>`, `antigravity/<something>`.

## When an agent breaks something

Stop and answer these three to Rob, and in the pull request with the fix, before the work goes on:

1. **What were the faults?**
2. **What do we learn from this?**
3. **How do we prevent it?** Name the check, and say if it is built.

Then add one line here, in the same PR as the fix: what broke, the PR number, what to do instead.

- A new check that names someone's server stays off the site until its findings on live servers have been read: the first
  round of the Security Check called a scanner of leaked keys "Risky" for naming `.env` (#257). Put each false alarm in the tests.
- Security Check results went public while 12 of our 13 graded servers showed none (#270): they were never linked to their
  listing, or have none. When something should show on every graded agent, test it over all of `allAgents()`, and open real
  graded pages after the merge. Registry ids in `data/listed-on.json` are copied from the registry, never guessed.
