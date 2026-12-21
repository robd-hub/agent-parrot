import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { PEEK_REPORT as R, brokenTotal } from '../src/peek-report.js';
import { KEY_POST, SAFETY_POST, STATE_EDITIONS } from '../src/mcp-data-posts.js';

const config = { baseUrl: 'https://agentparrot.app', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

test('the data posts use the report figures and name no server', () => {
  const keyPct = Math.round((100 * R.firstContact.needsKeyOrSignIn) / R.sample.tried);
  assert.equal(keyPct, 40, 'the slug says 40 percent');
  assert.ok(KEY_POST.title.includes(`${keyPct}%`));
  assert.ok(KEY_POST.body.includes(R.firstContact.needsKeyOrSignIn.toLocaleString('en-GB')));
  assert.ok(KEY_POST.body.includes(brokenTotal.toLocaleString('en-GB')));
  assert.ok(SAFETY_POST.title.includes(R.tools.listed.toLocaleString('en-GB')));
  assert.ok(SAFETY_POST.body.includes(R.tools.lookReadOnly.toLocaleString('en-GB')));
  for (const p of [KEY_POST, SAFETY_POST]) {
    assert.ok(!/\b[a-z0-9-]+\.[a-z]{2,}\/[a-z0-9._-]+/i.test(p.body.replace(/href="[^"]*"/g, '')), `${p.slug} names no server`);
    assert.match(p.body, /href="\/articles\/what-we-found-calling-4638-mcp-servers"/, 'links the full report');
  }
  assert.equal(STATE_EDITIONS[0].data, R);
});

test('posts, the State of MCP Servers page and their links are served and in the sitemap', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => new Date('2026-12-19T00:00:00Z') });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const p of [KEY_POST, SAFETY_POST]) {
    const html = await (await fetch(`${base}/articles/${p.slug}`)).text();
    assert.match(html, /"@type":"Article"/);
    for (const [, href] of html.matchAll(/<article[\s\S]*?<\/article>/g).next().value[0].matchAll(/href="(\/[^"#]*)/g)) {
      assert.equal((await fetch(base + href, { redirect: 'manual' })).status, 200, `${p.slug} -> ${href}`);
    }
  }
  const res = await fetch(`${base}/state-of-mcp-servers`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /s-maxage=86400/);
  const html = await res.text();
  assert.match(html, /State of MCP Servers, December 2026/);
  assert.match(html, new RegExp(R.sample.tried.toLocaleString('en-GB')));
  const note = html.match(/<section class="card prose polly-note">([\s\S]*?)<\/section>/)[1];
  assert.match(note, /A note from Polly/);
  assert.ok(note.includes(R.peeks.strong.toLocaleString('en-GB')), 'the note uses the report figures');
  const words = note.replace(/<h2>.*?<\/h2>/, '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length;
  assert.ok(words >= 80 && words <= 120, `the note is short (${words} words)`);
  const best = Object.entries(R.byToolCount).sort((a, b) => b[1].strongPct - a[1].strongPct).slice(0, 2).map(([k]) => k).sort();
  assert.deepEqual(best, ['3-5', '6-10'], 'servers with 3 to 10 tools did best');
  assert.match(html, /"@type":"Dataset"/);
  assert.match(html, /"contentUrl":"https:\/\/agentparrot\.app\/data\/peek-report-2026-12\.json"/);
  const map = await (await fetch(`${base}/sitemap-pages.xml`)).text();
  assert.match(map, /<loc>https:\/\/agentparrot\.app\/state-of-mcp-servers<\/loc><lastmod>2026-12-14<\/lastmod>/);
  for (const p of [KEY_POST, SAFETY_POST]) assert.ok(map.includes(`/articles/${p.slug}<`), p.slug);
  assert.match(await (await fetch(`${base}/llms.txt`)).text(), /\/state-of-mcp-servers\)/);
});
