import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents, agentById } from '../src/agents.js';
import { offersBadge, gradeBadgeBlock } from '../src/grade-badges.js';

test('the badge code is offered on a settled A or B, never on our own agents or the baseline', () => {
  assert.ok(offersBadge(agentById('compass')));
  assert.ok(allAgents().filter((a) => ['D', 'F'].includes(a.grade)).every((a) => !offersBadge(a)));
  assert.equal(offersBadge(agentById('cheap-first')), false);
  assert.equal(offersBadge(agentById('serv-baseline')), false);
  assert.equal(offersBadge({ ...agentById('compass'), provisional: true }), false);
  assert.match(gradeBadgeBlock(agentById('compass')), /Claim COMPASS<\/a> too/);
  assert.doesNotMatch(gradeBadgeBlock(agentById('compass'), { claimed: true }), /too, for the maker/);
});

test('an agent page has the badge code, and the badge shows the real grade without a claim', async (t) => {
  const db = await connect();
  const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', linkedin: {}, google: {}, github: {} };
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(async () => { server.close(); await db.close(); });
  const get = (path, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
  const page = await (await get('/agents/compass')).text();
  assert.match(page, /href="#badge">Get the badge/);
  assert.match(page, /id="badge"/);
  assert.match(page, /polly-tested\.svg\?id=compass&amp;style=dark\)\]\([^)]*\/agents\/compass\?from=badge\)/, 'README code');
  assert.match(page, /&lt;a href=&quot;[^&]*\/agents\/compass\?from=badge&quot;&gt;&lt;img/, 'website code');
  assert.doesNotMatch(await (await get('/agents/blog-post-email-writer')).text(), /polly-tested\.svg/);

  const a = agentById('compass');
  for (const style of ['flat', 'dark', 'light', 'rosette']) {
    // A README image proxy that calls itself a bot still gets the picture.
    const res = await get(`/polly-tested.svg?id=compass&style=${style}`, { 'User-Agent': 'ImageProxyBot/1.0' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(res.headers.get('server-timing') ?? '', /^(?!.*queries)/, 'no database');
    assert.ok((await res.text()).includes(`Polly Tested · ${a.grade} · Squawk ${a.score}`));
  }
  assert.match(await (await get('/polly-tested.svg?id=nobody')).text(), /No Polly grade/);

  // A grade we took back: no badge, and old links lead to the public reason.
  assert.match(await (await get('/polly-tested.svg?id=oneshot')).text(), /No Polly grade/);
  const gone = await fetch(`http://127.0.0.1:${server.address().port}/agents/oneshot`, { redirect: 'manual' });
  assert.deepEqual([gone.status, gone.headers.get('location')], [302, '/rating-actions#not-published']);
  const why = await (await get('/rating-actions')).text();
  assert.match(why, /id="not-published"[\s\S]*never went back for the finished work/);
});
