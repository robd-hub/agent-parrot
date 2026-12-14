import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { PEEK_REPORT as R, brokenTotal } from '../src/peek-report.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

test('the Peek report figures add up and name no server', () => {
  const f = R.firstContact;
  assert.equal(f.openWithoutKey + f.needsKeyOrSignIn + brokenTotal + f.asksPaymentToConnect + f.onlyToolsThatChangeThings, R.sample.tried);
  assert.equal(R.sample.knownMakers + R.sample.randomOwnDomain, R.sample.tried);
  const p = R.peeks;
  assert.equal(p.strong + p.mixed + p.weak + p.couldntCheck, p.total);
  assert.equal(p.total, f.openWithoutKey);
  assert.equal(Object.values(R.byToolCount).reduce((a, b) => a + b.servers, 0), p.total);
  assert.ok(!/[a-z0-9-]+\.[a-z0-9-]+\/[a-z0-9._-]+/i.test(JSON.stringify({ ...R, strongList: '' })), 'no registry names in the file');
});

test('the Peek report article and its data file are served', async () => {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => new Date('2026-12-15T00:00:00Z') });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/articles/what-we-found-peeking-2500-mcp-servers`)).text();
    assert.match(page, /What we found Peeking 2,500 MCP servers/);
    assert.match(page, new RegExp(`${R.peeks.strong.toLocaleString('en-GB')}`));
    assert.match(page, /never a grade/);
    assert.match(page, /href="\/data\/peek-report-2026-12\.json"/);
    const data = await (await fetch(`${base}/data/peek-report-2026-12.json`)).json();
    assert.equal(data.peeks.strong, R.peeks.strong);
    assert.match(await (await fetch(`${base}/articles`)).text(), /what-we-found-peeking-2500-mcp-servers/);
  } finally { server.close(); }
});
