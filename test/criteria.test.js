import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARTICLES } from '../src/articles.js';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { criteriaJson, MCP_TASK_MIX, TASK_MIX } from '../src/criteria.js';
import { FULL_MCP_TEST_TASKS, FULL_TEST_TASKS, STALE_DAYS } from '../src/freshness.js';
import { CURRENT_RULEBOOK } from '../src/rulebook.js';
import { GRADE_PRICE_USD } from '../src/test-requests.js';

const config = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

test('the criteria file comes from the code constants', () => {
  const c = criteriaJson(config);
  assert.equal(TASK_MIX.reduce((n, k) => n + k.count, 0), FULL_TEST_TASKS, 'the mix adds up to a full test');
  assert.equal(MCP_TASK_MIX.reduce((n, k) => n + k.count, 0), FULL_MCP_TEST_TASKS, 'the MCP mix adds up to an MCP full test');
  assert.ok(TASK_MIX.some((k) => k.kind === 'stretch'), 'full tests carry hard cases');
  assert.equal(c.rulebook.current, CURRENT_RULEBOOK.version);
  assert.equal(c.freshness.staleAfterDays, STALE_DAYS);
  assert.equal(c.getGraded.priceUsd, GRADE_PRICE_USD);
  assert.equal(GRADE_PRICE_USD, 2.5);
  assert.deepEqual(c.grades.letters.map((l) => l.grade), ['A', 'B', 'C', 'D', 'F']);
  assert.deepEqual(c.grades.notches.A['A+'], [97, 100]);
  assert.equal(c.source.name, 'Agent Report Card');
  assert.ok(c.hireCheck.rules.some((r) => r.verdict === 'untested'));
  assert.ok(c.endpoints.criteria.startsWith(config.baseUrl));
});

test('criteria, rulebook, OpenAPI and llms.txt are served free to anyone, crawlers too', async (t) => {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const bot = { 'user-agent': 'OAI-SearchBot/1.0' };
  const c = await fetch(`${base}/api/v2/criteria.json`, { headers: bot });
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('access-control-allow-origin'), '*');
  assert.match(c.headers.get('cache-control'), /s-maxage/);
  assert.equal((await c.json()).criteria, 'polly-rating');
  const rb = await (await fetch(`${base}/api/rulebook.json`, { headers: bot })).json();
  assert.equal(rb.current, CURRENT_RULEBOOK.version);
  const oa = await (await fetch(`${base}/api/openapi.json`, { headers: bot })).json();
  assert.equal(oa.openapi, '3.1.0');
  assert.ok(oa.paths['/api/check']);
  const llms = await fetch(`${base}/llms.txt`, { headers: bot });
  assert.match(llms.headers.get('content-type'), /text\/plain/);
  const text = await llms.text();
  assert.match(text, /^# Agent Parrot/);
  assert.match(text, /api\/v2\/criteria\.json/);
  assert.match(text, /\$2\.50 a test/);
  // Articles, the MCP server audit, the digest and the free Peek, so AI search can find them (SEO audit, 18 Dec 2026).
  for (const a of ARTICLES) assert.ok(text.includes(`/articles/${a.slug})`), a.slug);
  assert.match(text, /\[What we found calling 4,638 MCP servers\]\(https:\/\/agentparrot\.example\/articles\/what-we-found-calling-4638-mcp-servers\)/);
  assert.match(text, /\/data\/peek-report-2026-12\.json/);
  for (const p of ['/digest)', '/lite)', '/cost-check)', '/independence)', '/listed/peeked-strong)', '/api/v2/peeks.json)']) assert.ok(text.includes(p), p);
  // Every page or file it points to on this site answers.
  // Every page or file it points to answers a crawler (nothing listed is one robots.txt turns away).
  for (const [, path] of text.matchAll(/\]\(https:\/\/agentparrot\.example([^)]*)\)/g)) {
    const r = await fetch(base + path, { headers: bot, redirect: 'manual' });
    // An API that needs a question (/api/check?id=) answers 400 to a bare call; it is still there and allowed.
    assert.equal(r.status, path.startsWith('/api/') && r.status === 400 ? 400 : 200, path);
  }
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.match(robots, /^Allow: \/api\/v2\/criteria\.json$/m);
  assert.match((await (await fetch(`${base}/methodology`)).text()), /\/api\/v2\/criteria\.json/);
});
