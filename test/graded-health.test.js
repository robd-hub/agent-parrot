// Every graded MCP server must show a Polly Security Check, whether or not a registry lists it (1 Jan 2027: 12 of 13 showed none).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { fromMcp, prepare } from '../src/directories.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
const servers = allAgents().filter((a) => a.adapter === 'mcp' && a.endpoint);
const own = JSON.parse(readFileSync(new URL('../data/listed-on.json', import.meta.url), 'utf8')).agents;
const idOf = (a) => own[a.id]?.ids?.find((i) => i.startsWith('mcp:'))?.slice(4);

test('after one health check every graded MCP server shows its Security Check', async (t) => {
  const visited = [];
  const fetchFn = async (url, init = {}) => {
    const m = JSON.parse(init.body ?? '{}');
    if (m.method === 'initialize') { visited.push(String(url)); return json({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'S' } } }); }
    if (m.method === 'tools/list') return json({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'search_docs', description: 'Searches the docs.' }] } });
    return json({});
  };
  const db = await connect();
  const entry = (name, url) => fromMcp({ server: { name, title: name, description: 'x', version: '1', remotes: [{ type: 'streamable-http', url }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } } });
  // Copied before the agents were graded: no links yet. And one link to an agent that is no longer shown.
  const listed = servers.filter(idOf);
  assert.ok(listed.length && listed.length < servers.length, 'both kinds are covered');
  await db.listed.save([...prepare(listed.map((a) => entry(idOf(a), a.endpoint))).map((r) => ({ ...r, tested_id: null })),
    { ...prepare([entry('com.old/server', 'https://old.example/mcp')])[0], tested_id: 'taken-down' }]);

  const app = createApp({ db, config, fetchFn, lookup });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((done) => server.once('listening', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => (await fetch(base + path, { headers: { cookie: 'ap_js=1' } })).text();

  const first = await (await fetch(`${base}/api/cron/health`)).json();
  assert.deepEqual(first.graded, { linked: listed.length + 1, checked: servers.length - listed.length });
  assert.equal(new Set(visited).size, servers.length + 1, 'each address once');
  for (const a of servers) {
    const page = await get(`/agents/${a.id}`);
    assert.match(page, /Polly Security Check: <strong class="sec-word sec-good">Clear/, a.id);
    assert.match(page, /Last health check/, a.id);
    // The badge comes only from a real entry, never typed by hand.
    assert.equal(/Also listed on[\s\S]{0,400}Official MCP Registry/.test(page), Boolean(idOf(a)), a.id);
  }
  const alone = servers.filter((a) => !idOf(a));
  assert.match(await get(`/compare?a=${alone[0].id}&b=${listed[0].id}`), /sec-word[\s\S]*sec-word/);
  assert.equal((await db.listed.get('mcp', 'com.old/server')).tested_id, null);
});
