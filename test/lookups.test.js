import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { callerOf, mcpKind, lookupLine, SHOW_FROM, weeklyLookups } from '../src/lookups.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const NOW = new Date('2026-12-15T10:00:00Z');

test('callers are sorted into agents, people in a browser, and crawlers', () => {
  assert.equal(callerOf({ headers: { 'user-agent': 'node' } }), 'agent');
  assert.equal(callerOf({ headers: {} }), 'agent');
  assert.equal(callerOf({ headers: { 'user-agent': 'Mozilla/5.0', 'sec-fetch-mode': 'navigate', accept: 'text/html,*/*' } }), 'browser');
  assert.equal(callerOf({ headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.0)' } }), 'bot');
});

test('only MCP tool calls count, by tool name', () => {
  assert.equal(mcpKind({ method: 'tools/call', params: { name: 'choose_agent' } }), 'mcp:choose_agent');
  assert.equal(mcpKind({ method: 'tools/call', params: { name: 'hire_check' } }), 'mcp:hire_check');
  assert.equal(mcpKind({ method: 'tools/call', params: { name: 'made-up' } }), 'mcp:other');
  assert.equal(mcpKind({ method: 'tools/list' }), null);
  assert.equal(mcpKind({ method: 'initialize' }), null);
  assert.equal(mcpKind([]), null);
});

test('the home line stays hidden until the weekly number is real', () => {
  assert.equal(lookupLine({ n: SHOW_FROM - 1, show: false }), '');
  assert.match(lookupLine({ n: 1240, show: true }), /Polly answered <strong>1,240<\/strong> agent lookups this week/);
});

test('check, choose and MCP tool calls are counted; the admin page and home page use the counts', async () => {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => NOW });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const check = await fetch(`${base}/api/check?id=cheap-first`);
    assert.equal(check.status, 200);
    assert.doesNotMatch(check.headers.get('cache-control') ?? '', /s-maxage/, 'not cached at the CDN, so every call is counted');
    await fetch(`${base}/api/v2/choose`);
    await fetch(`${base}/api/v2/choose`, { headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate' } });
    await fetch(`${base}/api/check?id=cheap-first`, { headers: { 'user-agent': 'OAI-SearchBot/1.0' } });
    const mcp = (body) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) });
    await mcp({ method: 'tools/list' });
    await mcp({ method: 'tools/call', params: { name: 'choose_agent', arguments: {} } });
    await fetch(`${base}/api/check`); // a bad question is not a lookup

    const rows = await db.lookups.since('2026-12-01');
    const n = (kind, caller) => rows.filter((r) => r.kind === kind && r.caller === caller).reduce((a, r) => a + r.calls, 0);
    assert.equal(n('check', 'agent'), 1);
    assert.equal(n('check', 'bot'), 1);
    assert.equal(n('choose', 'agent'), 1);
    assert.equal(n('choose', 'browser'), 1);
    assert.equal(n('mcp:choose_agent', 'agent'), 1);
    assert.equal(rows.length, 5, 'tools/list and the bad question are not counted');
    assert.deepEqual(await weeklyLookups(db, NOW), { n: 3, show: false });

    const auth = { authorization: `Basic ${Buffer.from('x:pw').toString('base64')}` };
    assert.equal((await fetch(`${base}/admin/lookups`)).status, 401);
    const admin = await (await fetch(`${base}/admin/lookups`, { headers: auth })).text();
    assert.match(admin, /Agent lookups/);
    assert.match(admin, /MCP choose_agent/);
    assert.doesNotMatch(await (await fetch(`${base}/`)).text(), /agent lookups this week/);

    for (let i = 0; i < SHOW_FROM; i++) await db.lookups.add('2026-12-14', 'check', 'agent');
    assert.match(await (await fetch(`${base}/`)).text(), /Polly answered <strong>103<\/strong> agent lookups this week/);
    await db.lookups.add('2026-12-01', 'check', 'agent'); // older than 7 days
    assert.equal((await weeklyLookups(db, NOW)).n, 103);
  } finally {
    server.close();
  }
});

test('the registry entry points at our MCP server and names choose_agent', () => {
  const s = JSON.parse(readFileSync(new URL('../registry/server.json', import.meta.url), 'utf8'));
  assert.equal(s.remotes[0].url, 'https://agentparrot.app/mcp');
  assert.ok(s.description.length <= 100, 'the registry caps descriptions at 100 characters');
  assert.match(s.headers ?? s.remotes[0].headers[0].description, /choose_agent/);
});
