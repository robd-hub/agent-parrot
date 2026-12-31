import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { ISSUES, LATEST_ISSUE, inPrint } from '../src/magazine.js';
import { PEEK_REPORT } from '../src/peek-report.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const file = (p) => new URL(`../public${p}`, import.meta.url);

test('every issue has its PDF, cover and page pictures', () => {
  for (const i of ISSUES) {
    assert.equal(readFileSync(file(i.pdf)).subarray(0, 5).toString(), '%PDF-');
    assert.ok(existsSync(file(i.cover)));
    for (const l of i.looks) {
      assert.ok(l.page <= i.pages);
      assert.ok(existsSync(file(`/magazine/issue-${i.no}-p${l.page}.jpg`)), `page ${l.page}`);
    }
  }
});

test('Issue 1 server figures match the December report', () => {
  const n = ISSUES.find((i) => i.no === 1).figures.map((f) => f.n);
  assert.equal(n[0], PEEK_REPORT.sample.tried.toLocaleString('en-GB'));
  assert.equal(n[1], PEEK_REPORT.peeks.strong.toLocaleString('en-GB'));
});

test('/review shows the issue, is in the sitemap, and graded agents link to it', async (t) => {
  const db = await connect();
  const start = (sendEmail) => createApp({ db, config, fetchFn: fetch, getHeadlines: async () => [], writeStories: null, sendEmail }).listen(0);
  const on = start(async () => {}), off = start(null);
  t.after(async () => { on.close(); off.close(); await db.close(); });
  const get = async (server, path) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`); return { r, text: await r.text() }; };
  const { r, text } = await get(on, '/review');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /s-maxage/);
  assert.ok(text.includes(LATEST_ISSUE.pdf) && text.includes(LATEST_ISSUE.month) && text.includes('action="/squawk/subscribe"'));
  assert.match(text, /og:image" content="[^"]*\/og\/review\.png/);
  assert.ok(!(await get(off, '/review')).text.includes('/squawk/subscribe'), 'no form when email is off');
  assert.match((await get(on, '/sitemap-pages.xml')).text, /\/review</);
  assert.ok((await get(on, '/agents')).text.includes('href="/review"'));
  assert.ok((await get(on, '/agents/exa-mcp')).text.includes(`${LATEST_ISSUE.pdf}#page=8`));
  assert.equal(inPrint('cheap-first'), '');
});
