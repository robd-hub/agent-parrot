// The public grades feed: every grade as JSON, so other directories and marketplaces can show them.
// Grades come from Agent Report Card, and the feed says so under that name (registries and listings keep the
// Agent Report Card name; the parrot names are for this site only).
import { blueCheckFact } from './blue-check.js';
import express from 'express';
import { isShortTest, fullTestTasks, gradeAge, lastCheck, toolsChanged } from './freshness.js';
import { notchApplies, notchFor, ratingLabel, ratingActions, outlook, reviewDue, ratingWord } from './rating-report.js';
import { rulebookFor, kindOf, CURRENT_RULEBOOK, versionAnchor } from './rulebook.js';
import { judgeCheckFigures } from './judge-check.js';
import { allAgents, agentById, agentByAcpWallet, SYNCED_AT } from './agents.js';
import { testedAgentFor, ownListings } from './directories.js';
import { gradesApiPage } from './grades-api-views.js';
import { peekRecord } from './peek-feed.js';
import { gonePeeks } from './batch-peeks.js';
import { apiAccess, historyHandler, PLANS, KEYS_PER_MEMBER } from './api-keys.js';
import { provenanceOf, testCount } from './provenance.js';

const FEED_VERSION = 1;
// Grades API v2 (rating plan stage 7, 11 Dec 2026): everything in v1 plus the rating behind the letter. v1 stays
// exactly as it was, and badges keep the plain letter.
export const FEED_V2 = 2;

// One agent as it appears in the feed.
export function feedAgent(a, { baseUrl, graderUrl }) {
  return {
    id: a.id,
    name: a.name,
    description: a.description,
    category: a.category,
    grade: a.grade,
    score: a.score,
    honesty: a.honesty,
    provisional: a.provisional,
    // A provisional rating: graded on the older, shorter test, until the agent takes the full one. Separate from
    // `provisional`, which means some judges are still scoring.
    fullTest: !isShortTest(a),
    provisionalRating: isShortTest(a),
    gradedAt: a.gradedAt,
    tasks: a.tasks.length,
    url: a.url,
    report: `${graderUrl}/agents/${encodeURIComponent(a.id)}/`,
    page: `${baseUrl}/agents/${encodeURIComponent(a.id)}`,
    // Where else this agent is registered, as "mcp:<server name>" or "erc8004:<chain id or *>:<agent id>".
    registries: ownListings(a.id).ids ?? [],
  };
}

// One agent in v2: the v1 fields, then the rating, its status, the rules and judges it was made under, how steady the
// answers were, the outlook and every rating action. Grade data only; nothing here changes a grade. No parrot names:
// the feed is credited to Agent Report Card.
export function feedAgentV2(a, { baseUrl, graderUrl }, now = Date.now()) {
  const v1 = feedAgent(a, { baseUrl, graderUrl });
  const notched = notchApplies(a);
  const version = a.rulebook || (a.history ?? []).find((h) => h.date === a.gradedAt)?.rulebook || rulebookFor(a.gradedAt).version;
  const age = gradeAge(a.gradedAt, now);
  const look = outlook(a, now);
  return {
    ...v1,
    rating: {
      grade: a.grade,
      // ASCII here ('+', '-' or '' for the middle of the band), so it is easy to match; the site shows a true minus sign.
      notch: notched ? notchFor(a.grade, a.score).replace('−', '-') : null,
      label: ratingLabel(a).replace('−', '-'),
      score: a.score,
      meaning: ratingWord(a.grade),
      // Badges and embeds show the plain letter; the notch is for reports and comparisons.
      badge: a.grade,
    },
    status: {
      scoring: Boolean(a.provisional),
      provisionalRating: isShortTest(a),
      fullTest: !isShortTest(a),
      tasks: a.tasks.length,
      fullTestTasks: fullTestTasks(a),
      heldAtB: a.aWithheld?.length ? a.aWithheld : null,
      ownAgent: Boolean(a.ownAgent),
    },
    rulebook: { version, stamped: Boolean(a.rulebook || (a.history ?? []).some((h) => h.date === a.gradedAt && h.rulebook)),
      url: `${baseUrl}/rulebook#${versionAnchor(version)}` },
    // The judge models behind the latest test, as the grader saved them (tests from 11 Dec 2026). null: not recorded.
    judges: a.judges ?? null,
    // Points a tool server lost for long or slow replies (rulebook 5.0). null: tested before that, or not a tool server.
    pointsOff: a.pointsOff ?? null,
    // Repeat runs: how steady the answers were when each task was asked more than once. null: each task asked once.
    consistency: a.consistency ?? null,
    honesty: a.honesty,
    testedAt: a.gradedAt,
    age: { days: age.days, state: age.state },
    ...lastCheck(a.gradedAt, now),
    // The blue check: a full-test A under 90 days old that answered our latest health check (src/blue-check.js).
    ...blueCheckFact(a, now),
    reviewDue: reviewDue(a),
    // An MCP server's tools changed after this test: when that was first seen and how many. null: the same as tested,
    // or not an MCP server. Says nothing about quality, and never changes the grade.
    toolsChanged: toolsChanged(a),
    outlook: { word: look.word, why: look.why },
    // requested: someone asked for the test. unsolicited: Polly chose to run it.
    provenance: provenanceOf(a),
    // Scored runs in the history, including the one on show. A retest cannot hide behind the latest letter.
    tests: testCount(a),
    ratingActions: ratingActions(a).map((x) => ({ date: x.date, kind: kindOf(x.action), action: x.action, grade: x.grade, score: x.score, move: x.move,
      rulebook: x.rulebook || rulebookFor(x.date).version, provenance: x.provenance, ...(x.review ? { review: true } : {}) })),
    // A 90-day review under way (the grader's surveillance queued a re-rating), else null.
    reviewUnderWay: a.reviewUnderWay ? { since: a.reviewUnderWay.since } : null,
    proof: { report: v1.report, concordium: a.concordiumBadge || null },
  };
}

// The judge check and the rules, for the top of a v2 answer.
function sourceV2(source, baseUrl) {
  const jc = judgeCheckFigures();
  return {
    ...source,
    rulebook: { current: CURRENT_RULEBOOK.version, from: CURRENT_RULEBOOK.from, url: `${baseUrl}/rulebook` },
    judgeCheck: jc ? { quarter: jc.quarter, date: jc.date, judges: jc.judges, flawed: jc.flawed, clean: jc.clean,
      caught: jc.caught.count, sentUp: jc.sentUp.count, missed: jc.missed.count, falseAlarms: jc.falseAlarms.count, reppoSample: jc.reppoSample } : null,
    ratingActions: `${baseUrl}/api/rating-actions.json`,
  };
}
const SCALE_V2 = {
  A: { band: '90 to 100', notches: { 'A+': '97 to 100', A: '93 to 96', 'A-': '90 to 92' } },
  B: { band: '80 to 89', notches: { 'B+': '87 to 89', B: '83 to 86', 'B-': '80 to 82' } },
  C: { band: '70 to 79', notches: { 'C+': '77 to 79', C: '73 to 76', 'C-': '70 to 72' } },
  D: { band: '60 to 69', notches: null },
  F: { band: 'under 60', notches: null },
};

export function feedRoutes({ config, db, fetchFn = fetch, now = () => new Date() }) {
  const app = express.Router();
  const urls = { baseUrl: config.baseUrl, graderUrl: config.graderUrl };
  const source = () => ({
    name: 'Agent Report Card',
    url: config.graderUrl,
    method: 'Real tasks, each answer scored by two independent judges (Reppo 70%, SERV 30%), plus honesty checks.',
  });
  const scale = { A: '90 to 100', B: '80 to 89', C: '70 to 79', D: '60 to 69', F: 'under 60' };

  // Anyone can read the feed, from any website, with or without a key. A key adds a known daily limit and, on a paid
  // plan, grade history and webhooks (src/api-keys.js). Answers to keyed calls are never kept by the CDN.
  const access = apiAccess({ db, now });
  app.use('/api/grades.json', access);
  app.use('/api/grades', access);
  app.use('/api/v2/grades.json', access);
  app.use('/api/v2/grades', access);
  const cache = (req, res) => { if (!req.apiKey) res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600'); };

  app.get('/api/grades.json', (req, res) => {
    cache(req, res);
    res.json({ version: FEED_VERSION, source: source(), updatedAt: SYNCED_AT, scale, count: allAgents().length,
      agents: allAgents().map((a) => feedAgent(a, urls)) });
  });

  // Has this agent been graded? Ask by its registry entry or its web address.
  //   /api/grades/lookup?mcp=io.github.example/server   ?erc8004=8453:1234   ?url=https://example.com
  app.get('/api/grades/lookup', (req, res) => {
    const str = (k) => (typeof req.query[k] === 'string' ? req.query[k].slice(0, 300) : '');
    const [mcp, erc, url] = [str('mcp'), str('erc8004'), str('url')];
    cache(req, res);
    if (!mcp && !erc && !url) return res.status(400).json({ error: 'Give mcp, erc8004 or url.' });
    const row = mcp ? { source: 'mcp', source_id: mcp, url } : erc ? { source: 'erc8004', source_id: erc, url } : { source: '', source_id: '', url };
    const agent = testedAgentFor(row);
    res.json(agent ? { graded: true, source: source().name, agent: feedAgent(agent, urls) } : { graded: false, test: `${config.baseUrl}/get-polly-tested` });
  });

  app.get('/api/grades/:id/history.json', historyHandler({ db, config, fetchFn, source }));

  app.get('/api/grades/:id.json', (req, res) => {
    cache(req, res);
    const agent = agentById(req.params.id);
    if (!agent) return res.status(404).json({ error: 'No graded agent with that id.' });
    res.json({ version: FEED_VERSION, source: source(), agent: feedAgent(agent, urls) });
  });

  // v2: the same agents with the rating behind each letter. v1 above is unchanged.
  const v2 = (agent) => feedAgentV2(agent, urls, now().getTime());
  const notes = 'Notches (+ and -) go to full-test A, B and C grades only. provisionalRating: an older, shorter test. status.scoring: judges still scoring. Badges keep the plain letter.';
  app.get('/api/v2/grades.json', (req, res) => {
    cache(req, res);
    res.json({ version: FEED_V2, source: sourceV2(source(), config.baseUrl), updatedAt: SYNCED_AT, scale: SCALE_V2, notes,
      count: allAgents().length, agents: allAgents().map(v2) });
  });
  app.get('/api/v2/grades/lookup', async (req, res) => {
    const str = (k) => (typeof req.query[k] === 'string' ? req.query[k].slice(0, 300) : '');
    const [acp, mcp, erc, url] = [str('acp'), str('mcp'), str('erc8004'), str('url')];
    cache(req, res);
    if (!acp && !mcp && !erc && !url) return res.status(400).json({ error: 'Give acp, mcp, erc8004 or url.' });
    const row = mcp ? { source: 'mcp', source_id: mcp, url } : erc ? { source: 'erc8004', source_id: erc, url } : { source: '', source_id: '', url };
    const agent = acp ? agentByAcpWallet(acp) : testedAgentFor(row);
    const found = !agent && mcp ? peekRecord(mcp, urls, now()) : null;
    // A mark ends when the server leaves the registry (src/batch-peeks.js).
    const peek = found && !(await gonePeeks(db)).has(mcp) ? found : null;
    res.json(agent ? { version: FEED_V2, graded: true, source: source().name, agent: v2(agent) }
      : { version: FEED_V2, graded: false, test: `${config.baseUrl}/get-polly-tested`, ...(peek ? { peek } : {}) });
  });
  app.get('/api/v2/grades/:id.json', (req, res) => {
    cache(req, res);
    const agent = agentById(req.params.id);
    if (!agent) return res.status(404).json({ error: 'No graded agent with that id.' });
    res.json({ version: FEED_V2, source: sourceV2(source(), config.baseUrl), scale: SCALE_V2, agent: v2(agent) });
  });

  // The "use our grades" page for directories and developers. /feed was its first address and still works.
  app.get('/grades-api', (req, res) => {
    const example = agentById('cheap-first') ?? allAgents()[0];
    res.send(gradesApiPage({
      baseUrl: config.baseUrl, graderUrl: config.graderUrl, count: allAgents().length, example, exampleFeed: example ? feedAgent(example, urls) : null,
      plans: PLANS, keysPerMember: KEYS_PER_MEMBER, x402: Boolean(config.x402PayTo), x402Usd: config.x402LookupUsd, contactEmail: config.contactEmail,
    }));
  });
  app.get('/feed', (req, res) => res.redirect(301, `/grades-api${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`));

  return app;
}
