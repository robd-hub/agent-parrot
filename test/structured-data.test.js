import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp } from '../src/directories.js';
import { allAgents } from '../src/agents.js';
import { ARTICLES } from '../src/articles.js';

// Structured data (schema.org JSON-LD) on the pages search engines should understand (SEO plan, 18 Dec 2026).
const config = { baseUrl: 'https://agentparrot.app', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const [STRONG, DATE] = Object.entries(DATA.servers)[0];
const SOON = new Date(Date.parse(`${DATE}T00:00:00Z`) + 4 * 864e5);

const entry = (name, title) => ({ ...fromMcp({
  server: { name, title, description: `${title} does things`, version: '1.0.0', remotes: [{ type: 'streamable-http', url: `https://${name.replace(/\W/g, '')}.example/mcp` }] },
  _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, updatedAt: '2026-11-20T10:00:00Z' } },
}), maker_key: null, details: null });

// Every JSON-LD block on a page, flattened to one list of objects.
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [].concat(JSON.parse(m[1])));
const ofType = (html, type) => ld(html).filter((x) => x['@type'] === type);

test('pages carry breadcrumbs, lists and agent markup that parse and point at real addresses', async (t) => {
  const db = await connect();
  await db.listed.save([entry(STRONG, 'Strong One'), entry('com.example/plain', 'Plain One')]);
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => SOON });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (p) => (await fetch(base + p, { redirect: 'manual' })).text();

  for (const html of await Promise.all(['/', '/agents', '/articles', '/digest', '/listed', '/listed/peeked-strong'].map(get))) {
    for (const x of ld(html)) assert.equal(x['@context'], 'https://schema.org');
  }

  // The Pecking Order: every tested agent, in order, as a list.
  const agents = await get('/agents');
  const [list] = ofType(agents, 'ItemList');
  assert.equal(list.numberOfItems, allAgents().length);
  assert.deepEqual(list.itemListElement.map((x) => x.position), list.itemListElement.map((_, i) => i + 1));
  assert.ok(list.itemListElement.every((x) => x.url.startsWith('https://agentparrot.app/agents/')));
  const [crumbs] = ofType(agents, 'BreadcrumbList');
  assert.deepEqual(crumbs.itemListElement.map((x) => x.item), ['https://agentparrot.app/', 'https://agentparrot.app/agents']);

  // A tested agent: our rating as a review by Agent Parrot, never on our own agent.
  const other = allAgents().find((a) => !a.ownAgent);
  const page = await get(`/agents/${other.id}`);
  const [app1] = ofType(page, 'SoftwareApplication');
  assert.equal(app1.review.reviewRating.ratingValue, Number(other.score));
  assert.equal(app1.review.reviewRating.bestRating, 100);
  assert.equal(app1.review.author.name, 'Agent Parrot');
  assert.equal(ofType(page, 'BreadcrumbList')[0].itemListElement.length, 3);
  const own = allAgents().find((a) => a.ownAgent);
  if (own) assert.equal(ofType(await get(`/agents/${own.id}`), 'SoftwareApplication')[0].review, undefined, 'no review of our own agent');

  // Articles: a list on the index, a breadcrumb beside each Article.
  assert.equal(ofType(await get('/articles'), 'ItemList')[0].numberOfItems, ARTICLES.length);
  const article = await get(`/articles/${ARTICLES[0].slug}`);
  assert.equal(ofType(article, 'Article').length, 1);
  assert.equal(ofType(article, 'BreadcrumbList')[0].itemListElement[1].name, 'Articles');

  // Peeked Strong: its own list and trail; a listed MCP server is a SoftwareApplication.
  const peeked = await get('/listed/peeked-strong');
  assert.equal(ofType(peeked, 'ItemList')[0].name, 'Peeked Strong MCP servers');
  assert.match(ofType(peeked, 'ItemList')[0].itemListElement[0].url, new RegExp(`/listed/mcp/${STRONG.split('/')[0].replace(/\./g, '\\.')}`));
  assert.equal(ofType(peeked, 'BreadcrumbList')[0].itemListElement.at(-1).item, 'https://agentparrot.app/listed/peeked-strong');
  const listed = await get('/listed/mcp/com.example/plain');
  const [sw] = ofType(listed, 'SoftwareApplication');
  assert.equal(sw.applicationCategory, 'MCP server');
  assert.equal(sw.url, 'https://agentparrot.app/listed/mcp/com.example/plain');
  assert.equal(sw.review, undefined, 'an untested listing has no rating');

  // A search is kept out of search engines, so it gets no list markup.
  assert.equal(ofType(await get('/listed?q=plain'), 'ItemList').length, 0);
  assert.equal(ofType(await get('/digest'), 'BreadcrumbList').length, 1);
});
