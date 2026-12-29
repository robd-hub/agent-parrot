// SEO housekeeping (15 Dec 2026): one address per page, noindex on search results and 404s, RSS feed, IndexNow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/routes.js';
import { connect } from '../src/db.js';
import { changedUrls, indexNowKey, indexNowOn, submitIndexNow, feedItems } from '../src/seo.js';
import { allAgents } from '../src/agents.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

async function start(t) {
  const db = await connect();
  const server = createApp({ db, config }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, get: (path) => fetch(base + path, { redirect: 'manual' }) };
}

test('trailing slashes and a capitalised first path part redirect to the one clean address', async (t) => {
  const { get } = await start(t);
  for (const [from, to] of [['/agents/', '/agents'], ['/AGENTS', '/agents'], ['/Agents/', '/agents'], ['/listed/?q=api', '/listed?q=api'],
    ['/LISTED/mcp/io.github.SomeOne/server', '/listed/mcp/io.github.SomeOne/server']]) {
    const res = await get(from);
    assert.equal(res.status, 308, from);
    assert.equal(res.headers.get('location'), to, from);
  }
  // Ids after the first part keep their case, and clean addresses are served as they are.
  assert.notEqual((await get('/listed/mcp/io.github.SomeOne/server')).status, 308);
  assert.equal((await get('/agents')).status, 200);
  assert.equal((await get('/')).status, 200);
});

test('listed search results are noindex but plain /listed is indexable', async (t) => {
  const { get } = await start(t);
  assert.equal((await get('/listed?q=weather')).headers.get('x-robots-tag'), 'noindex, follow');
  assert.equal((await get('/listed')).headers.get('x-robots-tag'), null);
});

test('a 404 page has no canonical address and asks not to be indexed', async (t) => {
  const { get } = await start(t);
  const res = await get('/agents/no-such-agent');
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.doesNotMatch(html, /rel="canonical"/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  const ok = await (await get('/agents')).text();
  assert.match(ok, /<link rel="canonical" href="http:\/\/localhost\/agents">/);
  assert.match(ok, /<link rel="alternate" type="application\/rss\+xml"[^>]*href="http:\/\/localhost\/feed.xml">/);
});

test('/feed.xml is RSS with articles and grades, newest first', async (t) => {
  const { get } = await start(t);
  const res = await get('/feed.xml');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/rss\+xml/);
  const xml = await res.text();
  assert.match(xml, /^<\?xml version="1.0"/);
  assert.match(xml, /<rss version="2.0"/);
  assert.match(xml, /<link>http:\/\/localhost\/articles\//);
  const items = feedItems();
  assert.ok(items.some((i) => i.category === 'Grade') && items.some((i) => i.category === 'Article'));
  for (let i = 1; i < items.length; i++) assert.ok(items[i - 1].date >= items[i].date);
});

test('IndexNow: key file served, off locally, sends changed pages on the live site', async (t) => {
  const { db, get } = await start(t);
  const key = indexNowKey(config);
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(await (await get(`/${key}.txt`)).text(), key);
  assert.equal(indexNowOn(config), false);
  assert.deepEqual(await submitIndexNow({ config, urls: ['http://localhost/'], fetchFn: () => assert.fail('must not send') }), { sent: 0 });

  const live = { ...config, baseUrl: 'https://agentparrot.app', indexNowKey: 'abc123' };
  assert.equal(indexNowOn(live), true);
  const graded = allAgents()[0];
  const urls = await changedUrls({ db, baseUrl: live.baseUrl, since: new Date(new Date(graded.gradedAt).getTime() - 1000) });
  assert.ok(urls.includes(`https://agentparrot.app/agents/${graded.id}`));
  let sent;
  const out = await submitIndexNow({ config: live, urls, fetchFn: async (url, init) => ((sent = { url, body: JSON.parse(init.body) }), { status: 200 }) });
  assert.equal(out.status, 200);
  assert.equal(sent.url, 'https://api.indexnow.org/indexnow');
  assert.equal(sent.body.host, 'agentparrot.app');
  assert.equal(sent.body.key, 'abc123');
  assert.equal(sent.body.keyLocation, 'https://agentparrot.app/abc123.txt');
});

test('order and prefilled request forms are kept out of search engines; the plain pages are not', async (t) => {
  const { get } = await start(t);
  assert.equal((await get('/cost-check/order?ref=mcp:io.github.someone/x&bundle=1')).headers.get('x-robots-tag'), 'noindex, follow');
  assert.equal((await get('/cost-check/order')).headers.get('x-robots-tag'), 'noindex, follow');
  assert.equal((await get('/request?ref=cloudflare-docs-mcp')).headers.get('x-robots-tag'), 'noindex, follow');
  assert.equal((await get('/request')).headers.get('x-robots-tag'), null);
  assert.equal((await get('/cost-check')).headers.get('x-robots-tag'), null);
});

test('the email sign-in and Cost Check order pages have their own descriptions', async (t) => {
  const db = await connect();
  const server = createApp({ db, config, sendEmail: async () => {} }).listen(0);
  t.after(() => server.close());
  const description = async (path) => (await (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).text()).match(/<meta name="description" content="([^"]*)"/)[1];
  assert.match(await description('/auth/email'), /^Get a one-time link by email/);
  assert.match(await description('/cost-check/order'), /^Order a Cost Check for \$/);
});
