import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp } from '../src/directories.js';
import { batchPeek, batchChecked, strongIds, batchTotals, BATCH_PEEK_DAYS } from '../src/batch-peeks.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const [STRONG, DATE] = Object.entries(DATA.servers)[0];
const SOON = new Date(Date.parse(`${DATE}T00:00:00Z`) + 4 * 864e5);
const LATER = new Date(Date.parse(`${DATE}T00:00:00Z`) + (BATCH_PEEK_DAYS + 1) * 864e5);
// A server Polly Peeked as Weak in the first batch (the file keeps its date only, never its band).
const WEAK = 'com.aave/mcp';

const entry = (name, title) => ({ ...fromMcp({
  server: { name, title, description: `${title} does things`, version: '1.0.0', remotes: [{ type: 'streamable-http', url: `https://${name.replace(/\W/g, '')}.example/mcp` }] },
  _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, updatedAt: '2026-11-20T10:00:00Z' } },
}), maker_key: null, details: null });

async function start(now) {
  const db = await connect();
  await db.listed.save([entry(STRONG, 'Strong One'), entry(WEAK, 'Data Api'), entry('com.example/never-peeked', 'Never Peeked')]);
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => now });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (path) => (await fetch(base + path, { redirect: 'manual' })).text();
  return { req, close: () => server.close() };
}

test('the batch Peek file names Strong only; every other server Peeked has its date only', () => {
  assert.ok(batchTotals.peeked >= batchTotals.strong && batchTotals.strong > 0);
  assert.equal(Object.keys(DATA.servers).length, DATA.strong);
  assert.equal(DATA.servers[WEAK], undefined, 'a Weak result is never written out as Strong');
  assert.equal(Object.keys(DATA.checked).length + DATA.strong, DATA.peeked);
  assert.ok(Object.values(DATA.checked).every((d) => /^\d{4}-\d\d-\d\d$/.test(d)), 'dates only, no bands');
  assert.ok(!/Weak|Mixed|couldn/i.test(JSON.stringify(DATA.checked)));
  assert.equal(batchChecked({ source: 'mcp', source_id: WEAK }, SOON), DATA.checked[WEAK]);
  assert.equal(batchChecked({ source: 'mcp', source_id: STRONG }, SOON), null, 'Strong has its own line');
  assert.equal(batchChecked({ source: 'mcp', source_id: WEAK }, LATER), null);
  assert.equal(batchPeek({ source: 'mcp', source_id: STRONG }, SOON), DATE);
  assert.equal(batchPeek({ source: 'erc8004', source_id: STRONG }, SOON), null, 'MCP Registry names only');
  assert.equal(batchPeek({ source: 'mcp', source_id: STRONG }, LATER), null, 'the mark goes out of date');
  assert.equal(strongIds(LATER).length, 0);
});

test('/listed marks Peeked Strong agents, filters to them, and says nothing about the rest', async () => {
  const s = await start(SOON);
  try {
    const all = await s.req('/listed');
    assert.match(all, /Strong One[\s\S]*?Peeked Strong/);
    assert.equal((all.match(/class="tag tag-peek"/g) ?? []).length, 1, 'one mark, on the Strong one only');
    assert.match(all, /isn't a grade, and no mark means nothing/);
    assert.ok(!/Weak|Mixed/.test(all), 'other bands are never shown');

    const only = await s.req('/listed?peeked=1');
    assert.match(only, /Strong One/);
    assert.ok(!only.includes('Data Api') && !only.includes('Never Peeked'));
    assert.match(only, /1 agent Peeked Strong/);
    assert.match(only, /name="peeked" value="1"/, 'a search keeps the filter');

    const page = await s.req(`/listed/mcp/${STRONG}`);
    assert.match(page, /class="peeked-strong peek-row"[\s\S]*?isn't a grade/);
    const weak = await s.req(`/listed/mcp/${WEAK}`);
    assert.ok(!weak.includes('peeked-strong'));
    assert.match(weak, /peeked-note[\s\S]*?quick check of three calls on[\s\S]*?isn't a grade[\s\S]*?kept for its maker/);
    assert.ok(!/Weak|Mixed/.test(weak), 'the band is never named');
    assert.ok(!(await s.req('/listed/mcp/com.example/never-peeked')).includes('peeked-note'));
    assert.ok(!page.includes('peeked-note'), 'Strong gets the Strong line only');

    const home = await s.req('/');
    assert.match(home, new RegExp(`Peeked <strong>${batchTotals.peeked.toLocaleString('en-US')}</strong> MCP servers`));
    assert.match(home, /href="\/listed\?peeked=1"/);
    assert.match(await s.req('/methodology'), /id="batch-peeks"[\s\S]*?never shown/);
  } finally { s.close(); }
});

test('Peeked Strong marks leave once they are out of date', async () => {
  const s = await start(LATER);
  try {
    assert.ok(!(await s.req('/listed')).includes('tag-peek'));
    assert.ok(!(await s.req('/')).includes('peek-line'));
  } finally { s.close(); }
});
