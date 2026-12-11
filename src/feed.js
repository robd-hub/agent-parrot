// The public grades feed: every grade as JSON, so other directories and marketplaces can show them.
// Grades come from Agent Report Card, and the feed says so under that name (registries and listings keep the
// Agent Report Card name; the parrot names are for this site only).
import express from 'express';
import { isShortTest } from './freshness.js';
import { allAgents, agentById, SYNCED_AT } from './agents.js';
import { testedAgentFor, ownListings } from './directories.js';
import { gradesApiPage } from './grades-api-views.js';
import { apiAccess, historyHandler, PLANS, KEYS_PER_MEMBER } from './api-keys.js';

const FEED_VERSION = 1;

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
