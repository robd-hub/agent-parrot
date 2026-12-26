import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { categorise, hub, hubs, CATEGORIES, TESTED, MIN_HUB } from '../src/mcp-categories.js';
import { agentById } from '../src/agents.js';

const config = { baseUrl: 'https://agentparrot.app', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const PEEKS = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const CATS = JSON.parse(readFileSync(new URL('../data/mcp-categories.json', import.meta.url), 'utf8'));
const NEWEST = Object.values(PEEKS.servers).sort().at(-1);
const SOON = new Date(Date.parse(`${NEWEST}T00:00:00Z`) + 864e5);

test('the rules sort clear cases and leave unclear ones out', () => {
  assert.equal(categorise({ description: 'Search the Ankra documentation: clusters, stacks and the CLI.' }), 'docs');
  assert.equal(categorise({ description: 'Look up public CVEs and security advisories by package.' }), 'security');
  assert.equal(categorise({ description: 'Real-time crypto market data' }), 'crypto');
  assert.equal(categorise({ description: 'US car loan math: monthly payment and amortization.' }), 'finance');
  assert.equal(categorise({ description: 'Tools for Americans abroad: FBAR, passports, Social Security.' }) === 'security', false, 'Social Security is not security');
  assert.equal(categorise({ description: "Today's Bible verse in the KJV." }), null);
});

test('the data file only holds Peeked Strong servers with a known category', () => {
  const slugs = new Set(CATEGORIES.map((c) => c.slug));
  for (const [id, s] of Object.entries(CATS.servers)) {
    assert.ok(PEEKS.servers[id], `${id} is Peeked Strong`);
    assert.ok(slugs.has(s.category), id);
    assert.ok(s.description.length <= 200 && s.title.length <= 80, id);
  }
  for (const [id, list] of Object.entries(TESTED)) {
    assert.ok(agentById(id), id);
    for (const c of list) assert.ok(slugs.has(c), c);
  }
});

test('hubs put graded servers first, need enough servers, and go when the Peeks go out of date', () => {
  const docs = hub('docs', SOON);
  assert.ok(docs.graded.length >= 1);
  assert.ok(docs.graded.every((a, i, l) => i === 0 || l[i - 1].score >= a.score));
  assert.ok(hubs(SOON).every((h) => h.total >= MIN_HUB));
  const later = new Date(Date.parse(`${NEWEST}T00:00:00Z`) + 400 * 864e5);
  assert.ok(hubs(later).every((h) => h.strong.length === 0), 'no out-of-date Peeks');
  assert.equal(hub('nope', SOON), null);
});

test('/mcp-servers pages read only the removed-listings list, are cached, in the sitemap, and marked up', async (t) => {
  const db = await connect();
  let reads = 0;
  // Which Peeked servers have left the registry is the one read a hub may make.
  const listed = new Proxy(db.listed, { get: (target, key) => (key === 'goneMcp' ? target[key] : (reads++, target[key])) });
  const counted = new Proxy(db, { get: (target, key) => (key === 'listed' ? listed : target[key]) });
  const app = createApp({ db: counted, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => SOON });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const before = reads;
  const index = await fetch(`${base}/mcp-servers`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('cache-control'), /s-maxage=86400/);
  const indexHtml = await index.text();
  for (const h of hubs(SOON)) assert.ok(indexHtml.includes(`href="/mcp-servers/${h.slug}"`), h.slug);

  const res = await fetch(`${base}/mcp-servers/docs`);
  const html = await res.text();
  assert.equal(reads, before, 'no other directory reads for the hubs');
  assert.match(html, /<title>Best documentation MCP servers, tested · Agent Parrot<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/agentparrot\.app\/mcp-servers\/docs">/);
  assert.ok(html.indexOf('Polly graded') < html.indexOf('Peeked Strong</h2>'), 'graded first');
  assert.match(html, /href="\/agents\/microsoft-learn-mcp"/);
  assert.match(html, /href="\/methodology#batch-peeks"/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [].concat(JSON.parse(m[1])));
  assert.ok(ld.some((x) => x['@type'] === 'ItemList' && x.itemListElement[0].url === 'https://agentparrot.app/agents/microsoft-learn-mcp'));
  assert.ok(ld.some((x) => x['@type'] === 'BreadcrumbList'));

  assert.equal((await fetch(`${base}/mcp-servers/nope`)).status, 404);
  const map = await (await fetch(`${base}/sitemap-pages.xml`)).text();
  assert.match(map, /<loc>https:\/\/agentparrot\.app\/mcp-servers<\/loc>/);
  assert.match(map, /<loc>https:\/\/agentparrot\.app\/mcp-servers\/docs<\/loc>/);
  assert.match(await (await fetch(`${base}/llms.txt`)).text(), /\/mcp-servers\)/);
});
