import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { RULES } from '../src/check.js';
import { PLANS } from '../src/api-keys.js';
import { CI_GUIDE_ARTICLE } from '../src/ci-guide.js';
import { ARTICLES } from '../src/articles.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

async function start() {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  return { get: (path) => fetch(base + path), close: () => server.close() };
}

test('the CI guide states every Polly Check rule word for word, and the real limits', () => {
  const body = CI_GUIDE_ARTICLE.body;
  for (const r of RULES) assert.ok(body.includes(`<td><b>${r.verdict}</b></td><td>${r.when}</td>`), r.verdict);
  assert.ok(body.includes(`${PLANS.free.perHour} calls an hour`));
  assert.ok(body.includes(`${PLANS.starter.perDay.toLocaleString('en-GB')} calls a day`));
  assert.ok(ARTICLES.includes(CI_GUIDE_ARTICLE));
});

test('the CI guide page uses the site address in its examples and links the Glama listing', async () => {
  const s = await start();
  try {
    const page = await (await s.get(`/articles/${CI_GUIDE_ARTICLE.slug}`)).text();
    assert.match(page, /Check an agent before your code calls it/);
    assert.match(page, /curl -s &quot;http:\/\/localhost\/api\/check\?id=|curl -s "http:\/\/localhost\/api\/check\?id=/);
    assert.match(page, /claude mcp add --transport http agent-parrot http:\/\/localhost\/mcp/);
    assert.match(page, /https:\/\/glama\.ai\/mcp\/connectors\/io\.github\.robd-hub\/agent-trust-chains/);
    assert.doesNotMatch(page, /agentparrot\.app/, 'no hardcoded domain');
    for (const path of ['/grades-api', '/check', '/llms.txt']) {
      const body = await (await s.get(path)).text();
      assert.match(body, new RegExp(`/articles/${CI_GUIDE_ARTICLE.slug}`), path);
    }
  } finally { s.close(); }
});

test('the examples the guide shows really answer', async () => {
  const s = await start();
  try {
    const check = await (await s.get('/api/check?id=microsoft-learn-mcp&job=find-docs')).json();
    assert.ok(['pass', 'caution', 'fail'].includes(check.verdict));
    assert.equal(check.job?.id, 'find-docs');
    const untested = await (await s.get('/api/check?mcp=io.github.example/docs-server')).json();
    assert.equal(untested.verdict, 'untested');
    const peek = await (await s.get('/api/v2/peeks/lookup?mcp=io.github.example/docs-server')).json();
    assert.equal(peek.peeked, false);
  } finally { s.close(); }
});
