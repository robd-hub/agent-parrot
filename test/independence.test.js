import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { GRADE_PRICE_USD, usd } from '../src/prices.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {} };

test('independence page, origin labels on grades, and origin in the APIs', async (t) => {
  const db = await connect();
  const server = createApp({ db, config }).listen(0);
  t.after(() => { server.close(); return db.close(); });
  const base = `http://localhost:${server.address().port}`;
  const get = async (p) => { const r = await fetch(base + p); return { status: r.status, text: await r.text() }; };

  const page = await get('/independence');
  assert.equal(page.status, 200);
  assert.match(page.text, /No paid listings\. No paid results\./);
  assert.match(page.text, /Requested/);
  assert.match(page.text, /Unsolicited/);
  assert.ok(page.text.includes(usd(GRADE_PRICE_USD)));
  assert.match(page.text, /commits\/main\/data\/results/);
  assert.match(page.text, /We sell none today/);

  const home = await get('/');
  assert.match(home.text, /href="\/independence"/, 'footer links the page');
  assert.match((await get('/sitemap-pages.xml')).text, /\/independence</);

  const compass = await get('/agents/compass');
  assert.match(compass.text, /href="\/independence#origin"[^>]*>Requested<\/a> · 1 test/);
  const cf = await get('/agents/cheap-first');
  assert.match(cf.text, />Our own agent<\/a> · \d+ tests/);
  const svelte = await get('/agents/svelte-mcp');
  assert.match(svelte.text, />Unsolicited<\/a>/);
  assert.match(svelte.text, /No paid results\./);

  const v2 = JSON.parse((await get('/api/v2/grades/compass.json')).text);
  const agent = v2.agent ?? v2;
  assert.equal(agent.status.origin, 'requested');
  assert.equal(agent.status.tests, 1);
  assert.equal(agent.ratingActions[0].origin, 'requested');

  const acts = JSON.parse((await get('/api/rating-actions.json')).text);
  assert.ok(acts.actions.some((a) => a.agentId === 'svelte-mcp' && a.origin === 'unsolicited'));
});
