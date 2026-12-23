// robots.txt must not block public pages by prefix (15 Dec 2026: "Disallow: /me" blocked /methodology in Search Console).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/routes.js';
import { connect } from '../src/db.js';

// Google's rules: the longest matching rule wins, Allow wins a tie; * is any run of characters, $ ends the URL.
// A crawler reads only the group that names it, or the "*" group when none does.
function groupFor(robots, ua) {
  const groups = robots.split(/\n\s*\n/);
  const names = (g) => [...g.matchAll(/^User-agent:\s*(\S+)/gim)].map((m) => m[1].toLowerCase());
  return groups.find((g) => names(g).includes(ua.toLowerCase())) ?? groups.find((g) => names(g).includes('*'));
}
function allowed(robots, url, ua = 'Googlebot') {
  const rules = groupFor(robots, ua).split('\n').map((l) => l.match(/^(Allow|Disallow):\s*(\S*)/i)).filter(Boolean)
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

test('training crawlers are kept off ERC-8004 listings and wallet pages; search engines and assistants are not', async (t) => {
  const db = await connect();
  const server = createApp({ db, config: { baseUrl: 'https://agentparrot.app', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} } }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  const status = async (path, ua) => (await fetch(`${base}${path}`, { headers: { 'user-agent': ua } })).status;
  const kept = ['/listed/erc8004/8453:1', '/makers/wallet/0xabc'];
  for (const ua of ['GPTBot', 'ClaudeBot', 'meta-externalagent']) {
    for (const p of kept) {
      assert.ok(!allowed(robots, p, ua), `${ua} ${p}`);
      assert.equal(await status(p, `Mozilla/5.0 (compatible; ${ua}/1.1)`), 403, `${ua} ${p}`);
    }
    for (const p of ['/', '/agents', '/listed', '/listed/mcp/io.github.x/y', '/makers/github/x', '/api/check']) assert.ok(allowed(robots, p, ua), `${ua} ${p}`);
    for (const p of ['/admin', '/compare?a=x&b=y', '/claim?ref=mcp:x']) assert.ok(!allowed(robots, p, ua), `${ua} ${p}`);
    const blocked = await fetch(`${base}${kept[0]}`, { headers: { 'user-agent': ua } });
    assert.equal(blocked.headers.get('cache-control'), 'private, no-store', 'a 403 for one crawler must not be saved for others');
    assert.equal(await status('/listed', `Mozilla/5.0 (compatible; ${ua}/1.1)`), 200);
  }
  // Nobody has these pages in an empty database, so a visitor who is let through gets a 404, not a 403.
  for (const ua of ['Googlebot', 'bingbot', 'OAI-SearchBot', 'Claude-SearchBot', 'ChatGPT-User', 'Claude-User']) {
    for (const p of kept) {
      assert.ok(allowed(robots, p, ua), `${ua} ${p}`);
      assert.equal(await status(p, `Mozilla/5.0 (compatible; ${ua}/1.0)`), 404, `${ua} ${p}`);
    }
  }
});
