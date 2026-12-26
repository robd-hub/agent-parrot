import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp } from '../src/directories.js';
import { hubs } from '../src/mcp-categories.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const CATS = JSON.parse(readFileSync(new URL('../data/mcp-categories.json', import.meta.url), 'utf8'));
// A Peeked Strong server that sits in a category hub, and another that stays listed.
const [GONE, { category }] = Object.entries(CATS.servers).find(([id, s]) => s.category === 'finance' && DATA.servers[id]);
const STAYS = Object.keys(DATA.servers).find((id) => id !== GONE);
const NOW = new Date(Date.parse(`${Object.values(DATA.servers).sort().at(-1)}T00:00:00Z`) + 864e5);
const path = (id) => `/listed/mcp/${id.split('/').map(encodeURIComponent).join('/')}`;

const entry = (name, status = 'active') => fromMcp({
  server: { name, title: `Title of ${name}`, description: 'Does things', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://x.example/mcp' }] },
  _meta: { 'io.modelcontextprotocol.registry/official': { status, isLatest: true, updatedAt: '2026-11-20T10:00:00Z' } },
});

async function start() {
  const db = await connect();
  await db.listed.save([entry(GONE), entry(STAYS)]);
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => NOW });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p) => fetch(base + p, { redirect: 'manual' });
  return { db, get, text: async (p) => (await get(p)).text(), json: async (p) => (await get(p)).json(), close: () => server.close() };
}

test('a listing taken out by the sync gets a "No longer listed" page, and its Peek mark ends everywhere', async () => {
  const s = await start();
  const badge = `/peeked-strong.svg?mcp=${encodeURIComponent(GONE)}`;
  try {
    const before = await s.json('/api/v2/peeks.json');
    assert.ok(before.servers.some((x) => x.mcp === GONE));
    assert.match(await s.text(badge), /Peeked Strong/);
    assert.ok((await s.text(`/mcp-servers/${category}`)).includes(path(GONE)));

    await s.db.watch.record([{ ref: `mcp:${GONE}`, source: 'mcp', source_id: GONE, name: 'Gone One', kind: 'down', note: 'Answered 410' }]);
    await s.db.listed.save([entry(GONE, 'deleted')]);

    const page = await s.get(path(GONE));
    assert.equal(page.status, 200);
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    const html = await page.text();
    assert.match(html, /<h1>No longer listed<\/h1>/);
    assert.ok(html.includes(`Title of ${GONE}`));
    assert.doesNotMatch(html, /Peeked Strong/);
    assert.equal((await s.get('/listed/mcp/com.example/never-was')).status, 404, 'an address that never existed stays a 404');

    const after = await s.json('/api/v2/peeks.json');
    assert.equal(after.count, before.count - 1);
    assert.ok(!after.servers.some((x) => x.mcp === GONE) && after.servers.some((x) => x.mcp === STAYS));
    const look = await s.json(`/api/v2/peeks/lookup?mcp=${encodeURIComponent(GONE)}`);
    assert.deepEqual([look.peeked, look.listed], [false, false]);
    assert.equal((await s.json(`/api/v2/grades/lookup?mcp=${encodeURIComponent(GONE)}`)).peek, undefined);

    const svg = await s.text(badge);
    assert.match(svg, /No longer listed/);
    assert.doesNotMatch(svg, /Peeked Strong/);
    assert.match(await s.text(`/peeked-strong.svg?mcp=${encodeURIComponent(STAYS)}`), /Peeked Strong/);
    assert.match(await s.text(`/peeked-strong-badge?mcp=${encodeURIComponent(GONE)}`), /has left the Official MCP Registry/);

    assert.ok(!(await s.text(`/mcp-servers/${category}`)).includes(path(GONE)));
    const shown = after.count.toLocaleString('en-US');
    assert.ok((await s.text('/')).includes(`${shown} Peeked Strong servers`), 'home shows the same count as the feed');

    const watch = await s.text('/watch');
    assert.match(watch, /Gone One[\s\S]*?No longer listed/);
    assert.doesNotMatch(watch, /Still down/);
    assert.equal((await s.json('/api/watch.json')).outages[0].noLongerListed, true);
  } finally { s.close(); }
});

test('a listing that comes back is an ordinary listing again', async () => {
  const s = await start();
  try {
    await s.db.listed.save([entry(GONE, 'deleted')]);
    await s.db.listed.save([entry(GONE)]);
    assert.doesNotMatch(await s.text(path(GONE)), /No longer listed/);
    assert.match(await s.text(`/peeked-strong.svg?mcp=${encodeURIComponent(GONE)}`), /Peeked Strong/);
  } finally { s.close(); }
});

test('Peeked servers removed before removals were remembered are noted, but never from a part-filled copy', async () => {
  const db = await connect();
  await db.listed.save([entry(STAYS)]);
  assert.equal(await db.listed.noteGone([GONE, STAYS]), 0, 'fewer listings than names: nothing is marked');
  await db.listed.save([entry('com.example/filler')]);
  assert.equal(await db.listed.noteGone([GONE, STAYS]), 1);
  assert.deepEqual([...await db.listed.goneMcp([GONE, STAYS])], [GONE]);
  assert.equal((await db.listed.gone('mcp', GONE)).removed_at, null);
  assert.equal(await db.listed.noteGone([GONE, STAYS]), 0, 'only once');
});

test('if the removed-listings read fails, every current mark stays', async () => {
  const s = await start();
  s.db.listed.goneMcp = async () => { throw new Error('asleep'); };
  try {
    assert.ok((await s.json('/api/v2/peeks.json')).count > 0);
  } finally { s.close(); }
  assert.ok(hubs(NOW).length > 0);
});
