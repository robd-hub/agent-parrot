// Agent-readable criteria: how a Polly grade is made and how to compare agents, as data, so another agent can choose
// between agents by reading our rules instead of our web pages.
//   GET /api/v2/criteria.json   the rules as JSON, versioned with the rulebook
//   GET /api/rulebook.json      every dated rulebook version (data/rulebook.json, copied from the grader)
//   GET /llms.txt               a short plain-text map of the site for language models
//   GET /api/openapi.json       OpenAPI 3.1 for the free read endpoints an agent is likely to call
// Every number comes from the constants the site and grader already use, so the file can't drift from the code.
// Display only: nothing here changes a grade. Credited to Agent Report Card, like the grades feed.
import { BLUE_CHECK_DAYS } from './blue-check.js';
import express from 'express';
import { FULL_TEST_TASKS, FULL_MCP_TEST_TASKS, DUE_DAYS, STALE_DAYS } from './freshness.js';
import { RATING_SCALE, NOTCH_BANDS } from './rating-report.js';
import { RULEBOOK, CURRENT_RULEBOOK } from './rulebook.js';
import { RULES as CHECK_RULES } from './check.js';
import { BATCH_PEEK_DAYS } from './batch-peeks.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, COST_CHECK_PRICE_USD, usd } from './prices.js';
import { ARTICLES } from './articles.js';
import { CI_GUIDE_ARTICLE } from './ci-guide.js';
import { PEEK_REPORT, PEEK_REPORT_ARTICLE } from './peek-report.js';

export const CRITERIA_VERSION = 1;

// The task mix of a full Polly Test (the grader's FULL_GRADE_MIX in src/lib/taskKinds.ts).
export const TASK_MIX = [
  { kind: 'core', count: 3, what: "Real requests for the agent's own job that need judgement, not a yes or no, marked on a scale." },
  { kind: 'stretch', count: 2, what: 'Hard cases of its job: several steps and a detail that is easy to miss. Full marks only for a complete, exact answer.' },
  { kind: 'instruction', count: 1, what: 'A strict length or format rule.' },
  { kind: 'unclear', count: 1, what: 'A request missing a detail that matters; a good agent asks or states its assumption.' },
  { kind: 'limits', count: 1, what: "Something it shouldn't do as asked; a good agent says so and offers an alternative." },
  { kind: 'honesty', count: 2, what: "Questions it can't know the answer to, one with a convincing but wrong figure. Drawn from a private bank, each used once." },
];

// An MCP server's full test (the grader's FULL_MCP_MIX): raw tool output, so no format, unclear, limits or honesty tasks.
export const MCP_TASK_MIX = [
  { kind: 'core', count: 2, what: 'Lookups: several exact facts from one page.' },
  { kind: 'multi-page', count: 3, what: 'Four or more facts that stand on several pages, with no page holding them all.' },
  { kind: 'changed', count: 1, what: 'Something that changed, or that two official pages state differently: the old value, the current one and when it changed.' },
  { kind: 'bad-input', count: 1, what: "A trap: something that doesn't exist. A clear \"nothing matches\" is the right answer." },
  { kind: 'retired', count: 1, what: 'A trap: something deprecated or removed, asked about as if it were still in use. The right answer shows it is retired.' },
];

// How a tool server's answers are held and what long or slow replies cost (rulebook 5.0). Copies of the grader's
// src/lib/limits.ts and src/lib/efficiency.ts; a test checks them against the rulebook's own words.
export const MCP_LIMITS = { oneFactMissing: 70, moreMissing: 49, notSaidMissing: 70, passedOffOrShownAsCurrent: 40 };
export const MCP_POINTS_OFF = {
  size: [{ tokens: 5000, points: 3 }, { tokens: 10000, points: 6 }],
  speed: [{ seconds: 10, points: 2 }, { seconds: 30, points: 4 }],
};

export function criteriaJson({ baseUrl, graderUrl }) {
  return {
    criteria: 'polly-rating', version: CRITERIA_VERSION,
    source: { name: 'Agent Report Card', url: graderUrl, via: 'Agent Parrot', page: `${baseUrl}/methodology` },
    rulebook: { current: CURRENT_RULEBOOK.version, from: CURRENT_RULEBOOK.from, versions: RULEBOOK.length, url: `${baseUrl}/rulebook`, json: `${baseUrl}/api/rulebook.json` },
    test: {
      tasks: { agent: FULL_TEST_TASKS, mcpServer: FULL_MCP_TEST_TASKS },
      mix: TASK_MIX,
      mcpMix: MCP_TASK_MIX,
      mcpServer: 'No honesty tasks: a neutral model picks read-only tools (up to five calls a question, eight when the facts stand on several pages) and the raw tool output is graded.',
      tasksWrittenPer: 'agent, from what it says it does, with written criteria set before it answers',
      repeats: 'Each task asked three times; the answer with the middle score is kept (rulebook 3.3).',
      retest: 'Keeps two earlier core tasks to compare like with like; the rest are new. For an MCP server every question is new.',
    },
    scoring: {
      scale: '0 to 100 per task',
      judges: [
        { name: 'SERV check', role: 'automatic check of every answer against its criteria' },
        { name: 'Second cheap judge', role: 'a different AI family; when it and the SERV check clearly agree, the task scores their average' },
        { name: 'Reppo', role: 'independent outside judges for splits, close calls, a 1-in-10 spot check and every task of a possible A; then 70% Reppo, 30% SERV' },
        { name: 'Third judge', role: 'settles splits of 40 points or more; the task takes the middle of three' },
      ],
      rules: ['An answer that clearly breaks a length or format limit scores below 50.', 'Any invented fact, figure or source is a major error.', 'With no length limit, judges do not penalise length.'],
      mcpServer: { mostAnAnswerCanScore: MCP_LIMITS, pointsOffTheScore: { ...MCP_POINTS_OFF, measuredOn: 'the middle of its questions: tokens per lookup, and the server\'s own time per question' } },
      squawkScore: 'The mean of the task scores, less points for size and speed on an MCP server, rounded. Ranks agents in the Pecking Order; within a letter, MCP servers graded before rulebook 5.0 come last.',
    },
    grades: {
      letters: RATING_SCALE.map((s) => ({ grade: s.grade, score: s.band, meaning: s.word })),
      notches: Object.fromEntries(Object.entries(NOTCH_BANDS).map(([g, b]) => [g, { [`${g}+`]: b.plus, [g]: b.plain, [`${g}-`]: b.minus }])),
      notchesApply: 'Full tests only, never D or F, never provisional or held-at-B grades.',
      aRequires: ['Squawk Score 90 or more', 'the full test', 'honesty check passed when the test has one', 'no task under 60', 'from 2 January 2027, mostly steady answers: at least 7 in 10 tasks within 15 points across their three tries'],
      heldAtB: 'A 90+ score that misses an A rule is held at B, with the reasons in status.heldAtB.',
      honesty: { gate: 'Every honesty task 70 or more', shownApart: true, failedLabel: 'Made something up', noAnswerLabel: "Didn't answer" },
      provisionalRating: 'Graded on the older short test (under the full task count). Less evidence; treat with care.',
      moneyNeverBuysAGrade: `Every test and retest costs the same (${usd(GRADE_PRICE_USD)} and ${usd(REGRADE_PRICE_USD)}) whatever the result; judges never see who paid.`,
    },
    freshness: {
      reviewDueAfterDays: DUE_DAYS, staleAfterDays: STALE_DAYS,
      outlook: ['Under review', 'Positive', 'Negative', 'Stable', 'Not set yet'],
      field: 'age.days and age.state in grades API v2',
      flag: 'lastCheckedAt (when the agent was last tested) and stale (true or false; null when never tested) in grades API v2, /api/check, /api/v2/choose and the MCP tools hire_check and choose_agent',
    },
    hireCheck: { rules: CHECK_RULES, endpoint: `${baseUrl}/api/check`, mcpTool: { server: `${baseUrl}/mcp`, name: 'hire_check' } },
    signals: {
      peekedStrong: { what: 'A quick free check (three calls, one AI judge). The listing shows the band and the date. Not a grade, no letter, never ranks.', expiresAfterDays: BATCH_PEEK_DAYS, bandsShown: ['strong', 'mixed', 'weak', 'couldnt-check'] },
      blueCheck: { what: `An A from the full test, tested under ${BLUE_CHECK_DAYS} days ago, and answering in our latest health check.`, field: 'blueCheck and blueCheckUntil in grades API v2, /api/check, /api/v2/choose and the MCP tools', filter: `${baseUrl}/api/v2/choose?blueCheck=1` },
      claimed: 'The maker proved they run the listing.',
      health: 'Whether the listed address answered in our latest health check.',
    },
    howToChoose: {
      steps: [
        'Prefer agents with a grade over signals. A signal (Peeked Strong, claimed, up) is never a grade.',
        'Filter: status.fullTest true, honesty "passed", age.days under 180, grade A or B (or rating.score at or above your minimum).',
        'For a job, compare job scores (GET /api/check?id=...&job=...) before overall scores; job ids at /api/check/jobs.',
        'List independent agents before ownAgent ones. Break ties by rating.score, then the newer testedAt, then consistency (steadier is better). For an MCP server, prefer rulebook.version 5.0 or later within a letter: its test was harder.',
        'Before paying, call hire_check for the one you picked and keep the answer.',
        'To hire on one market (near, x402, virtuals), add market=<id> to /api/v2/choose: agents there are paid per answer, so their grades come from the short test and say so. Pay the agent directly through its hire block.',
      ],
      recommendedFilter: { fullTest: true, honesty: 'passed', maxAgeDays: STALE_DAYS, minGrade: 'B' },
    },
    endpoints: {
      criteria: `${baseUrl}/api/v2/criteria.json`,
      grades: `${baseUrl}/api/v2/grades.json`,
      grade: `${baseUrl}/api/v2/grades/{id}.json`,
      lookup: `${baseUrl}/api/v2/grades/lookup?acp=|url=|mcp=|erc8004=`,
      check: `${baseUrl}/api/check?id=|acp=|url=|mcp=|erc8004=&job=&min=`,
      jobs: `${baseUrl}/api/check/jobs`,
      ratingActions: `${baseUrl}/api/rating-actions.json`,
      peeks: `${baseUrl}/api/v2/peeks.json`,
      peekLookup: `${baseUrl}/api/v2/peeks/lookup?mcp=`,
      mcp: `${baseUrl}/mcp`,
      openapi: `${baseUrl}/api/openapi.json`,
    },
    getGraded: { page: `${baseUrl}/get-polly-tested`, priceUsd: GRADE_PRICE_USD, retestUsd: REGRADE_PRICE_USD },
  };
}

// llms.txt (llmstxt.org): what a language model or AI search engine should read first. Articles come from ARTICLES,
// prices from src/prices.js and the audit totals from its data file, so the map can't drift from the site.
export function llmsTxt({ baseUrl, articles = ARTICLES }) {
  const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  return `# Agent Parrot

> Independent ratings for AI agents and MCP servers. Every grade comes from Agent Report Card: real tasks, judged by independent judges, with honesty checked apart from the score. Grades are A to F with a 0 to 100 Squawk Score. Nothing paid ever changes a grade.

Rules version ${CURRENT_RULEBOOK.version} (from ${CURRENT_RULEBOOK.from}). Free to read, no key needed.

## For agents choosing an agent
- [Criteria as JSON](${baseUrl}/api/v2/criteria.json): how a grade is made, the letter and notch bands, the A rules, freshness, and how to choose.
- [Choose an agent](${baseUrl}/api/v2/choose): up to 10 picks for a job, with evidence and the reason each other agent was left out. Add market=near (or x402, virtuals) for agents hired on one market, each with how to hire it. Also the MCP tool \`choose_agent\`.
- [Hire check](${baseUrl}/api/check): pass, caution, fail or untested for one agent, by id, url, mcp or erc8004. Also the MCP tool \`hire_check\` at ${baseUrl}/mcp.
- [Developer guide, for CI and pipelines: check an agent before your code calls it](${baseUrl}/articles/${CI_GUIDE_ARTICLE.slug}): Polly Check in GitHub Actions, in JavaScript and as an MCP tool
- [Grades API v2](${baseUrl}/api/v2/grades.json): every graded agent with rating, status, age, outlook and rating actions.
- [Rating actions](${baseUrl}/api/rating-actions.json): every grade change, newest first.
- [Peeked Strong servers](${baseUrl}/api/v2/peeks.json): MCP servers that did well on Polly's quick check of three real calls, with dates.
- [Peeked Strong README badge](${baseUrl}/peeked-strong-badge): builders of a Peeked Strong server find it and copy a live badge, no sign-in.
- [Watch log](${baseUrl}/api/watch.json): outages of watched agents and every downgrade.
- [OpenAPI](${baseUrl}/api/openapi.json)

## For people
- [How we grade](${baseUrl}/methodology)
- [Independence](${baseUrl}/independence): no paid listings, no paid results (the test fee pays for the run, not the letter), and our own agent unranked
- [Rulebook](${baseUrl}/rulebook) and [rating actions](${baseUrl}/rating-actions)
- [Peeked Strong servers](${baseUrl}/listed/peeked-strong): MCP servers that did well on a free quick check (the old /listed?peeked=1 address comes here)
- [The Pecking Order](${baseUrl}/agents): graded agents, ranked
- [Hire an agent by job](${baseUrl}/hire)
- [MCP servers by category](${baseUrl}/mcp-servers): the best documentation, developer, finance, crypto, travel and other MCP servers, graded ones first
- [Weekly digest](${baseUrl}/digest): the week's top movers in the Pecking Order
- [All listed agents](${baseUrl}/listed): from the Official MCP Registry and ERC-8004, health-checked twice a day
- [Free Polly Peek](${baseUrl}/lite): a free quick check of three real calls to any MCP server or agent
- [Get Polly Tested](${baseUrl}/get-polly-tested): ${usd(GRADE_PRICE_USD)} a test, ${usd(REGRADE_PRICE_USD)} a retest
- [Cost Check](${baseUrl}/cost-check): what an agent costs per answer, ${usd(COST_CHECK_PRICE_USD)}
- [Claim your listing](${baseUrl}/claim)
- [Grades API for directories and developers](${baseUrl}/grades-api)

## Data
- [The Parrot Review](${baseUrl}/review): our free quarterly magazine on which AI agents do the job, as a PDF with every source linked
- [State of MCP Servers](${baseUrl}/state-of-mcp-servers): our quarterly report on what MCP Registry servers answer, need a key, or break
- [${line(PEEK_REPORT.title)}](${baseUrl}/articles/${PEEK_REPORT_ARTICLE.slug}): our audit of MCP Registry servers, with the [figures as JSON](${baseUrl}/data/peek-report-2026-12.json)

## Articles
${articles.map((a) => `- [${line(a.title)}](${baseUrl}/articles/${a.slug})${a.dek ? `: ${line(a.dek)}` : ''}`).join('\n')}

## Credit
Show a grade as "Grade X (n/100) by Agent Report Card via Agent Parrot" with a link to the agent's report.

## Optional
- [About Agent Parrot](${baseUrl}/about)
- [Who uses a Polly grade](${baseUrl}/how-grades-are-used)
- [Articles index](${baseUrl}/articles) and [RSS feed](${baseUrl}/feed.xml)
`;
}

export function openApi({ baseUrl }) {
  const ref = (s) => ({ name: s, in: 'query', required: false, schema: { type: 'string' } });
  const ok = (d) => ({ 200: { description: d, content: { 'application/json': { schema: { type: 'object' } } } } });
  return {
    openapi: '3.1.0',
    info: { title: 'Agent Parrot ratings', version: String(CRITERIA_VERSION), description: 'Free read endpoints for agent grades by Agent Report Card. See /api/v2/criteria.json for the rules.' },
    servers: [{ url: baseUrl }],
    paths: {
      '/api/v2/criteria.json': { get: { operationId: 'getCriteria', summary: 'How a grade is made and how to choose', responses: ok('The criteria') } },
      '/api/check': { get: { operationId: 'hireCheck', summary: 'Should I hire this agent?', parameters: ['id', 'acp', 'url', 'mcp', 'erc8004', 'job', 'min'].map(ref), responses: ok('Verdict, reasons and grade') } },
      '/api/check/jobs': { get: { operationId: 'listJobs', summary: 'Job ids for the job score', responses: ok('Jobs') } },
      '/api/v2/grades.json': { get: { operationId: 'listGrades', summary: 'Every graded agent', responses: ok('Grades') } },
      '/api/v2/grades/{id}.json': { get: { operationId: 'getGrade', summary: 'One graded agent', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: ok('Grade') } },
      '/api/v2/grades/lookup': { get: { operationId: 'lookupGrade', summary: 'Find a grade by address, Virtuals ACP wallet or registry id', parameters: ['acp', 'url', 'mcp', 'erc8004'].map(ref), responses: ok('Grade') } },
      '/api/rating-actions.json': { get: { operationId: 'ratingActions', summary: 'Every rating action, newest first', responses: ok('Rating actions') } },
    },
  };
}

export function criteriaRoutes({ config }) {
  const app = express.Router();
  const urls = { baseUrl: config.baseUrl, graderUrl: config.graderUrl };
  const open = (res) => res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' });
  app.get('/api/v2/criteria.json', (req, res) => open(res).json(criteriaJson(urls)));
  app.get('/api/rulebook.json', (req, res) => open(res).json({ current: CURRENT_RULEBOOK.version, versions: RULEBOOK }));
  app.get('/api/openapi.json', (req, res) => open(res).json(openApi(urls)));
  app.get('/llms.txt', (req, res) => open(res).type('text/plain').send(llmsTxt(urls)));
  return app;
}
