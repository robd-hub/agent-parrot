import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { GRADE_PRICE_USD, COST_CHECK_PRICE_USD, usd } from '../src/prices.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {}, contactEmail: 'hello@example.com', noticePostalAddress: '1 Test Street, Testville' };

test('terms, refunds and privacy pages are linked, priced from the code and name who helps run the site', async (t) => {
  const db = await connect();
  const server = createApp({ db, config }).listen(0);
  t.after(() => { server.close(); return db.close(); });
  const base = `http://localhost:${server.address().port}`;
  const get = async (p) => { const r = await fetch(base + p); return { status: r.status, text: await r.text() }; };

  const terms = await get('/terms');
  assert.equal(terms.status, 200);
  assert.match(terms.text, /Grades are opinions/);
  assert.match(terms.text, /No warranty/);
  assert.match(terms.text, /US\$50/);
  assert.match(terms.text, /Don't copy the full set of grades or Peeks/);
  assert.ok(terms.text.includes(usd(GRADE_PRICE_USD)) && terms.text.includes(usd(COST_CHECK_PRICE_USD)));
  assert.match(terms.text, /href="\/rulebook#appeals"/);
  assert.match(terms.text, /1 Test Street, Testville/);

  const refunds = await get('/refunds');
  assert.equal(refunds.status, 200);
  assert.match(refunds.text, /couldn&#39;t test your agent|couldn't test your agent/);
  assert.match(refunds.text, /mailto:hello@example\.com/);

  const privacy = await get('/privacy');
  for (const name of ['Vercel', 'Neon', 'Resend', 'Stripe', 'Rob Doughty']) assert.match(privacy.text, new RegExp(name));
  assert.match(privacy.text, /never the address itself/);

  const home = await get('/');
  assert.match(home.text, /href="\/terms">Terms</);
  assert.match(home.text, /href="\/refunds">Refunds</);
  const map = await get('/sitemap-pages.xml');
  assert.match(map.text, /\/terms</);
  assert.match(map.text, /\/refunds</);
});
