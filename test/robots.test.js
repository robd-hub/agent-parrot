// robots.txt must not block public pages by prefix (15 Dec 2026: "Disallow: /me" blocked /methodology in Search Console).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/routes.js';
import { connect } from '../src/db.js';

// Google's rules: the longest matching rule wins, Allow wins a tie; * is any run of characters, $ ends the URL.
function allowed(robots, url) {
  const rules = robots.split('\n').map((l) => l.match(/^(Allow|Disallow):\s*(\S*)/i)).filter(Boolean)
    .map(([, kind, pat]) => ({ allow: kind.toLowerCase() === 'allow', pat }))
    .filter((r) => r.pat);
  const matches = (pat) => new RegExp(`^${pat.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$|\$$/, '$')}`).test(url);
  let best = null;
  for (const r of rules) {
    if (!matches(r.pat)) continue;
    if (!best || r.pat.length > best.pat.length || (r.pat.length === best.pat.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

test('robots.txt allows every page in the sitemap, and still blocks the private ones', async (t) => {
  const db = await connect();
  const server = createApp({ db, config: { baseUrl: 'https://agentparrot.app', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} } }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  const pages = [...(await (await fetch(`${base}/sitemap-pages.xml`)).text()).matchAll(/<loc>https:\/\/agentparrot\.app([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.ok(pages.includes('/methodology'));
  for (const p of pages) assert.ok(allowed(robots, p), `${p} is blocked by robots.txt`);
  for (const p of ['/methodology', '/media-kit', '/members']) assert.ok(allowed(robots, p), p);
  for (const p of ['/me', '/me?tab=peeks', '/me/settings', '/admin', '/api/cron/health', '/api-keys', '/compare', '/compare?a=x&b=y', '/signin', '/claim?ref=mcp:x', '/r/abc'])
    assert.ok(!allowed(robots, p), `${p} should be blocked`);
  for (const p of ['/api/check', '/api/v2/grades.json']) assert.ok(allowed(robots, p), p);
});
