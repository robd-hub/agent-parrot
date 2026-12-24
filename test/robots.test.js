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

test('only search engines, AI search, link previews and assistants read the pages; every other bot gets just the agent addresses', async (t) => {
  const db = await connect();
  const server = createApp({ db, config: { baseUrl: 'https://agentparrot.app', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} } }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (path, ua, opts = {}) => fetch(`${base}${path}`, { ...opts, headers: { 'user-agent': ua, ...opts.headers } });
  const get = (path, name) => ask(path, `Mozilla/5.0 (compatible; ${name}/1.1; +https://example.com/about)`);
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  const pages = ['/', '/agents', '/agents/cheap-first', '/listed', '/mcp-servers', '/request'];
  const forAgents = ['/robots.txt', '/sitemap.xml', '/sitemap-pages.xml', '/llms.txt', '/feed.xml', '/api/check?id=cheap-first', '/api/v2/grades.json', '/api/grades/cheap-first.json'];
  const check = async (name, paths, open) => {
    for (const p of paths) {
      assert.equal(allowed(robots, p, name), open, `robots.txt: ${name} ${p}`);
      const r = await get(p, name);
      assert.equal(r.status, open ? 200 : 403, `${name} ${p}`);
      if (!open) assert.equal(r.headers.get('cache-control'), 'private, no-store', 'a 403 for one bot must not be saved for others');
    }
  };
  for (const ua of ['Googlebot', 'bingbot', 'DuckDuckBot', 'Applebot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot',
    'Perplexity-User', 'ExaSearchBot', 'ShapBot', 'MistralAI-User', 'facebookexternalhit', 'Twitterbot', 'redditbot']) await check(ua, [...pages, ...forAgents], true);
  for (const ua of ['MJ12bot', 'SemrushBot', 'AhrefsBot', 'YandexBot', 'Baiduspider', 'Amazonbot', 'BOTERNITYBot', 'SomeTool']) {
    await check(ua, pages, false);
    await check(ua, forAgents, true);
  }
  for (const ua of ['GPTBot', 'ClaudeBot', 'CCBot', 'Bytespider', 'MistralAI-Training', 'Reflectionbot', 'ElevenlabsCrawler',
    'meta-externalagent', 'meta-webindexer', 'meta-externalads', 'meta-externalfetcher']) {
    await check(ua, [...pages, ...forAgents.slice(1)], false);
    assert.equal((await get('/robots.txt', ua)).status, 200, `${ua} can read why`);
  }

  // MCP directories and uptime checks still reach the MCP server; the site's own cron and uptime watch aren't bots here.
  const ping = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) };
  assert.equal((await ask('/mcp', 'Glama/1.0 (+https://glama.ai/bot)', ping)).status, 200);
  assert.notEqual((await ask('/api/cron/briefs', 'vercel-cron/1.0')).headers.get('cache-control'), 'public, s-maxage=86400');
  assert.equal((await ask('/', 'AgentParrotUptime/1.0')).status, 200);
  // People, including those on a Cubot phone, are never taken for a bot.
  for (const ua of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 13; CUBOT X70) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36'])
    for (const p of pages) assert.equal((await ask(p, ua)).status, 200, `${ua} ${p}`);
});
