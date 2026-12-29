import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp, fromErc8004, prepare, ERC8004_CHAINS } from '../src/directories.js';
import { clip, safeJson } from '../src/clip.js';
import { checkAgent, checkHealth, isPrivateAddress, publicUrl, rpcResult } from '../src/health.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const META = 'io.modelcontextprotocol.registry/official';
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
const json = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...init.headers }, ...init });
const sse = (body, headers = {}) => new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream', ...headers } });

// A pretend world of agents, keyed by host.
function fakeAgents(calls = []) {
  return async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push(`${init.method ?? 'GET'} ${u.host}${u.pathname} ${body?.method ?? ''}`.trim());
    if (u.host === 'good.example') {
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      if (body?.method === 'initialize') return json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'Good <Server>', version: '2.1' }, capabilities: { tools: {} } } }, { headers: { 'mcp-session-id': 'abc' } });
      if (body?.method === 'tools/list') {
        assert.equal(init.headers['mcp-session-id'], 'abc', 'the session is carried on');
        return sse({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'get_weather', description: 'Weather for a city' }, { name: 'forecast' }] } });
      }
      return new Response(null, { status: 202 });
    }
    if (u.host === 'locked.example') return new Response('{"error":"unauthorised"}', { status: 401 });
    if (u.host === 'busy.example') return new Response('slow down', { status: 429 });
    if (u.host === 'gone.example') return new Response('not found', { status: 404 });
    if (u.host === 'slow.example') throw new DOMException('timed out', 'TimeoutError');
    if (u.host === 'a2a.example' && u.pathname === '/.well-known/agent-card.json') return json({ name: 'Swapper', version: '1.0', skills: [{ id: 'swap', name: 'Swap tokens' }] });
    return new Response('nope', { status: 500 });
  };
}

test('private and local addresses are never visited', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.20.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1', '0.0.0.0']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['93.184.216.34', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
  assert.match((await publicUrl('http://localhost:3000/mcp')).error, /private/);
  assert.match((await publicUrl('https://sneaky.example/mcp', async () => [{ address: '10.0.0.8' }])).error, /private/);
  assert.match((await publicUrl('ftp://x.example')).error, /web address/);
  const calls = [];
  const r = await checkAgent({ source: 'mcp', endpoint: 'http://169.254.169.254/latest' }, { fetchFn: fakeAgents(calls) });
  assert.equal(r.up, false);
  assert.equal(calls.length, 0);
});

test('an MCP agent is greeted, its tools are read and the session is closed', async () => {
  const calls = [];
  const r = await checkAgent({ source: 'mcp', endpoint: 'https://good.example/mcp' }, { fetchFn: fakeAgents(calls), lookup: publicLookup });
  assert.equal(r.up, true);
  assert.equal(r.server.name, 'Good <Server>');
  assert.deepEqual(r.tools.map((t) => t.name), ['get_weather', 'forecast']);
  await new Promise((done) => setTimeout(done, 10));
  assert.ok(calls.includes('DELETE good.example/mcp'));
  assert.equal(rpcResult('data: {"jsonrpc":"2.0","id":7,"result":{}}\n\n', 7).id, 7);
});

test('locked, missing, slow and A2A agents each get the right verdict', async () => {
  const opts = { fetchFn: fakeAgents(), lookup: publicLookup };
  const locked = await checkAgent({ source: 'mcp', endpoint: 'https://locked.example/mcp' }, opts);
  assert.deepEqual([locked.up, locked.note], [true, 'Answered, but needs a key']);
  const busy = await checkAgent({ source: 'mcp', endpoint: 'https://busy.example/mcp' }, opts);
  assert.deepEqual([busy.up, busy.note], [true, 'Answered, but busy (asked us to slow down)'], 'a 429 is an answer, not an outage');
  const gone = await checkAgent({ source: 'mcp', endpoint: 'https://gone.example/mcp' }, opts);
  assert.equal(gone.up, false);
  assert.match(gone.note, /404/);
  const slow = await checkAgent({ source: 'mcp', endpoint: 'https://slow.example/mcp' }, opts);
  assert.deepEqual([slow.up, slow.note], [false, 'No answer within 10 seconds']);
  const a2a = await checkAgent({ source: 'erc8004', endpoint: 'https://a2a.example/a2a', details: { a2a: { endpoint: 'https://a2a.example/a2a' } } }, opts);
  assert.equal(a2a.up, true);
  assert.equal(a2a.tools[0].name, 'Swap tokens');
});

test('health runs save results, show on the pages, and each agent is checked once a day at most', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, fetchFn: fakeAgents(), lookup: publicLookup, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, init) => (await fetch(base + path, init)).text();
  const entry = (name, url) => ({ server: { name, title: name.split('/')[1], description: 'x', version: '1', remotes: [{ type: 'streamable-http', url }] }, _meta: { [META]: { status: 'active', isLatest: true } } });
  await db.listed.save(prepare([
    fromMcp(entry('com.good/weather', 'https://good.example/mcp')),
    fromMcp(entry('com.gone/thing', 'https://gone.example/mcp')),
    fromErc8004({ agentId: '5', owner: '0x1111111111111111111111111111111111111111', registrationFile: { name: 'Swapper', description: 'Swaps', a2aEndpoint: 'https://a2a.example/a2a', active: true } }, ERC8004_CHAINS.base),
  ]));

  assert.deepEqual(await checkHealth({ db, fetchFn: fakeAgents(), lookup: publicLookup }), { checked: 3, up: 2, changes: [] }, 'a first check is not a change');
  assert.deepEqual(await checkHealth({ db, fetchFn: fakeAgents(), lookup: publicLookup }), { checked: 0, up: 0, changes: [] }, 'not again the same day');
  // A sync keeps the health results.
  await db.listed.save(prepare([fromMcp(entry('com.good/weather', 'https://good.example/mcp'))]));
  const good = await db.listed.get('mcp', 'com.good/weather');
  assert.deepEqual([good.up, good.checks, good.up_checks], [true, 1, 1]);

  const page = await get('/listed/mcp/com.good/weather');
  assert.match(page, /Answered/);
  assert.match(page, /100%/);
  assert.match(page, /What it can do: 2 tools/);
  assert.match(page, /get_weather/);
  assert.match(page, /Good &lt;Server&gt; 2\.1/);
  assert.match(await get('/listed/mcp/com.gone/thing'), /No answer.*404/s);
  assert.match(await get('/listed/erc8004/8453:5'), /1 skills|Swap tokens/);

  const list = await get('/listed');
  assert.match(list, /class="agent-facts">Up ·/);
  assert.match(list, /class="agent-facts">Down ·/);
  assert.match(list, /2 tools/);
  const live = await get('/listed?live=1');
  assert.match(live, /weather/);
  assert.doesNotMatch(live, /thing<\/a>/);

  assert.match(await get('/makers/web/good.com'), /1 of 1 agent answered/);
  assert.match(await get('/admin/directories', { headers: admin }), /3<\/b> of 3 checked/);
  assert.equal((await fetch(`${base}/api/cron/health`)).status, 200);
});

test('claimed agents are checked before the tens of thousands of others', async () => {
  const db = await connect();
  const entry = (name, url) => ({ server: { name, title: name.split('/')[1], description: 'x', version: '1', remotes: [{ type: 'streamable-http', url }] }, _meta: { [META]: { status: 'active', isLatest: true } } });
  await db.listed.save(prepare(['a', 'b', 'c'].map((n) => fromMcp(entry(`com.${n}/agent`, `https://${n}.example/mcp`)))));
  const uid = await db.recordLogin({ id: 'github:7', name: 'Maker', email: 'maker@example.com', email_verified: true, github_login: 'maker' });
  await db.claims.save('mcp:com.c/agent', uid, 'github', 'GitHub sign-in as maker');
  const [first] = await db.listed.dueForCheck(1);
  assert.equal(first.source_id, 'com.c/agent');
});

test('Peeked Strong servers are checked first too, for the watch log', async () => {
  const db = await connect();
  const entry = (name, url) => ({ server: { name, title: name.split('/')[1], description: 'x', version: '1', remotes: [{ type: 'streamable-http', url }] }, _meta: { [META]: { status: 'active', isLatest: true } } });
  await db.listed.save(prepare(['a', 'b', 'c'].map((n) => fromMcp(entry(`com.${n}/agent`, `https://${n}.example/mcp`)))));
  const [first] = await db.listed.dueForCheck(1, ['com.b/agent']);
  assert.equal(first.source_id, 'com.b/agent');
});

test('a health run reports agents that went down or came back, for the owners\' emails', async () => {
  // A stand-in database: three agents whose last result was up, down and never checked.
  const due = [
    { source: 'mcp', source_id: 'com.good/weather', name: 'Weather', endpoint: 'https://gone.example/mcp', was_up: true },
    { source: 'mcp', source_id: 'com.back/thing', name: 'Thing', tested_id: 'thing', endpoint: 'https://good.example/mcp', was_up: false },
    { source: 'mcp', source_id: 'com.new/one', name: 'New', endpoint: 'https://gone.example/mcp', was_up: null },
  ];
  let calls = 0;
  const recorded = [];
  const db = { listed: { dueForCheck: async () => (calls++ ? [] : due), saveHealth: async () => {} }, watch: { record: async (e) => recorded.push(...e) } };
  const { changes } = await checkHealth({ db, fetchFn: fakeAgents(), lookup: publicLookup });
  assert.deepEqual(changes.map((c) => [c.ref, c.up]), [['mcp:com.good/weather', false], ['thing', true]], 'a tested agent is known by its own id');
  assert.equal(changes[0].name, 'Weather');
  // The public watch log keeps only watched agents (here the tested one); an unclaimed, unpeeked listing is left out.
  assert.deepEqual(recorded.map((e) => [e.ref, e.kind]), [['thing', 'back']]);
});

test('a tool description cut in the middle of an emoji, or one sent broken, does not stop the health run', async (t) => {
  const db = await connect();
  t.after(() => db.close());
  const tools = [
    { name: 'cut', description: `${'a'.repeat(138)}🦜 and more words after the parrot` }, // the 140 limit falls inside the emoji
    { name: 'broken', description: 'half \ud83d here, zero \u0000 there' },
    { name: 'whole', description: 'Parrots 🦜 welcome' },
  ];
  const fetchFn = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (body?.method === 'initialize') return json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'Emoji', version: '1' }, capabilities: {} } });
    if (body?.method === 'tools/list') return json({ jsonrpc: '2.0', id: 2, result: { tools } });
    return new Response(null, { status: 202 });
  };
  const row = (id) => ({ source: 'mcp', source_id: id, name: id, endpoint: `https://${id.replace('/', '.')}/mcp`, keep: true });
  await db.listed.save([row('emoji.example/one'), row('emoji.example/two')]);
  const r = await checkHealth({ db, fetchFn, lookup: publicLookup });
  assert.equal(r.checked, 2);
  assert.equal(r.up, 2, 'every agent in the batch is saved');
  const kept = (await db.listed.get('mcp', 'emoji.example/one')).health.tools.map((x) => x.description);
  assert.deepEqual(kept, [`${'a'.repeat(138)}…`, 'half \ufffd here, zero there', 'Parrots 🦜 welcome']);
});

test('text kept from other servers is always whole', () => {
  assert.equal(clip('ab🦜cd', 4), 'ab…');
  assert.equal(clip('ab🦜cd', 5), 'ab🦜…');
  assert.equal(clip('  short\n text ', 40), 'short text');
  assert.equal(safeJson({ a: ['\ud83d', 'x\u0000y', 1, null] }), '{"a":["\ufffd","xy",1,null]}');
});

const rpcOk = (body) => json({ jsonrpc: '2.0', id: body?.id, result: body?.method === 'tools/list' ? { tools: [{ name: 'x' }] } : { protocolVersion: '2025-06-18', serverInfo: { name: 'S' } } });

test('one blip is tried again before an agent is marked Down, and a 429 never is', async () => {
  const mcp = { source: 'mcp', endpoint: 'https://blip.example/mcp' };
  const failing = (fail, times) => {
    let n = 0;
    const fn = async (url, init) => (n++ < times ? fail() : rpcOk(JSON.parse(init.body ?? '{}')));
    return { fn, count: () => n };
  };
  const timeout = () => { throw new DOMException('timed out', 'TimeoutError'); };
  const lost = () => { throw new TypeError('fetch failed'); };
  for (const fail of [timeout, lost, () => new Response('x', { status: 503 })]) {
    const once = failing(fail, 1);
    assert.equal((await checkAgent(mcp, { fetchFn: once.fn, lookup: publicLookup, retryMs: 1 })).up, true);
    const always = failing(fail, 99);
    const r = await checkAgent(mcp, { fetchFn: always.fn, lookup: publicLookup, retryMs: 1 });
    assert.equal(r.up, false);
    assert.equal('again' in r, false);
    assert.equal(always.count(), 2, 'twice, not more');
    const known = failing(fail, 99);
    await checkAgent({ ...mcp, was_up: false }, { fetchFn: known.fn, lookup: publicLookup, retryMs: 1 });
    assert.equal(known.count(), 1, 'an agent already Down is asked once');
  }
  for (const status of [429, 404]) {
    let n = 0;
    await checkAgent(mcp, { fetchFn: async (u, init) => { if (init.method === 'POST') n++; return new Response('x', { status }); }, lookup: publicLookup, retryMs: 1 });
    assert.equal(n, 1, String(status));
  }
});

test('a run with no time left for the second try saves nothing for that agent', async () => {
  const r = await checkAgent({ source: 'mcp', endpoint: 'https://slow.example/mcp' }, { fetchFn: fakeAgents(), lookup: publicLookup, mayRetry: () => false });
  assert.equal(r.unsure, true);
  const saved = [];
  let asked = false;
  const db = { listed: { dueForCheck: async () => (asked ? [] : ((asked = true), [{ source: 'mcp', source_id: 'a', endpoint: 'https://slow.example/mcp', was_up: true }])), saveHealth: async (x) => saved.push(...x) } };
  const slow = async () => { await new Promise((d) => setTimeout(d, 40)); throw new DOMException('timed out', 'TimeoutError'); };
  assert.deepEqual(await checkHealth({ db, fetchFn: slow, lookup: publicLookup, budgetMs: 20 }), { checked: 0, up: 0, changes: [] });
  assert.deepEqual(saved, []);
});

test('one redirect is followed, on the same host and to a public address only', async () => {
  const visit = async (endpoint, routes, lookup = publicLookup) => {
    const seen = [];
    const fetchFn = async (url, init = {}) => {
      seen.push(`${init.method ?? 'GET'} ${url}`);
      const to = routes[url];
      return to ? new Response(null, { status: 307, headers: { location: to } }) : init.body ? rpcOk(JSON.parse(init.body)) : new Response('', { status: 200 });
    };
    return { r: await checkAgent({ source: 'mcp', endpoint }, { fetchFn, lookup, retryMs: 1 }), seen };
  };
  const slash = await visit('https://a.example/mcp', { 'https://a.example/mcp': '/mcp/' });
  assert.equal(slash.r.up, true);
  assert.equal(slash.seen[1], 'POST https://a.example/mcp/', 'the hello is sent again, not turned into a page view');
  assert.equal((await visit('http://a.example/mcp', { 'http://a.example/mcp': 'https://a.example/mcp' })).r.up, true);
  for (const to of ['https://other.example/mcp', 'http://169.254.169.254/latest', 'https://a.example:8443/mcp', 'http://a.example/mcp']) {
    const x = await visit('https://a.example/mcp', { 'https://a.example/mcp': to });
    assert.equal(x.r.up, false, to);
    assert.ok(x.seen.every((s) => s.endsWith('https://a.example/mcp')), `${to} is never visited`);
  }
  const twice = await visit('https://a.example/mcp', { 'https://a.example/mcp': '/b', 'https://a.example/b': '/c' });
  assert.equal(twice.r.up, false);
  assert.ok(!twice.seen.some((s) => s.endsWith('/c')), 'only one redirect');
  // The name can point somewhere else by the time we follow it, so it is looked up again.
  let n = 0;
  const rebind = async () => [{ address: n++ ? '10.0.0.8' : '93.184.216.34' }];
  const x = await visit('https://a.example/mcp', { 'https://a.example/mcp': '/mcp/' }, rebind);
  assert.equal(x.r.up, false);
  assert.ok(!x.seen.some((s) => s.endsWith('/mcp/')));
});

test('an A2A address that is not found and has no agent card is Down', async () => {
  const row = (endpoint) => ({ source: 'erc8004', endpoint, details: { a2a: { endpoint } } });
  const check = (endpoint, answer) => checkAgent(row(endpoint), { fetchFn: async (u) => answer(new URL(u).pathname), lookup: publicLookup, retryMs: 1 });
  const gone = await check('https://x.example/a2a', () => new Response('', { status: 404 }));
  assert.deepEqual([gone.up, gone.note], [false, 'Answered 404: no agent at this address']);
  const own = await check('https://x.example/agents/7/', (p) => (p === '/agents/7/.well-known/agent-card.json' ? json({ name: 'Seven' }) : new Response('', { status: 404 })));
  assert.deepEqual([own.up, own.server.name], [true, 'Seven'], 'its card may sit under its own path');
  assert.equal((await check('https://x.example/a2a', (p) => new Response('', { status: p === '/a2a' ? 405 : 404 }))).up, true, 'a 405 is an agent that only takes POST');
  let n = 0;
  const flaky = await check('https://x.example/a2a', (p) => (p.includes('agent-card') && ++n > 2 ? json({ name: 'Back' }) : new Response('', { status: p.includes('agent-card') ? 503 : 404 })));
  assert.equal(flaky.up, true, 'a card that failed to load is tried again');
});
