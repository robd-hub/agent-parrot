import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp, prepare } from '../src/directories.js';
import { cleanPeek, peekBotPage } from '../src/peek-notes.js';
import { HEALTH_USER_AGENT } from '../src/health.js';

const SECRET = 'a-long-test-secret-0123456789';
const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', contactEmail: 'hello@example.com',
  linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' }, peekBatchSecret: SECRET };
const META = 'io.modelcontextprotocol.registry/official';
const mcp = (name) => ({
  server: { name, description: `${name} does things`, version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://weather.example/mcp' }] },
  _meta: { [META]: { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
});

async function start(cfg = config) {
  const db = await connect();
  const fetchProfile = async (provider, { code }) => ({ id: `github:${code}`, name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace',
    email: `${code}@example.com`, email_verified: true, github_login: code });
  const app = createApp({ db, config: cfg, fetchProfile, fetchFn: async () => new Response('nope', { status: 404 }), lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    const jar = new Map();
    return async (path, { method = 'GET', form, json, headers = {} } = {}) => {
      const h = { ...headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) (h['content-type'] = 'application/x-www-form-urlencoded'), (body = new URLSearchParams(form).toString());
      if (json) (h['content-type'] = 'application/json'), (body = JSON.stringify(json));
      const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar.set(pair.slice(0, i), pair.slice(i + 1));
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    };
  };
  const member = async (who) => {
    const req = client();
    const go = await req('/auth/github');
    await req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    await req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } });
    return req;
  };
  await db.listed.save(prepare([fromMcp(mcp('io.github.ada/weather'))]));
  return { db, client, member, close: () => server.close() };
}

const peek = (over = {}) => ({
  name: 'io.github.ada/weather', endpoint: 'https://weather.example/mcp', band: 'mixed', average: 71.4, reason: '',
  checks: [{ id: 'reach', label: 'Connects', status: 'pass', detail: 'Answered in 300 ms.' }, { id: 'bad', label: 'Bad call', status: 'fail', detail: 'Crashed on an empty call.' }],
  tasks: [{ kind: 'core', label: 'Core job', score: 71, summary: 'Gave a forecast but no units.', ms: 900 }],
  findings: [{ from: 'Bad call', text: 'Return a clear error when a required field is missing.' }],
  ...over,
});

test('batch Peek notes need the secret and are cleaned', async (t) => {
  const s = await start();
  t.after(s.close);
  const req = s.client();
  const body = { date: '2026-12-12', peeks: [peek(), { name: 'not a registry name', band: 'strong' }, peek({ name: 'com.acme/x', band: 'nonsense' })] };
  assert.equal((await req('/api/peek-batch', { method: 'POST', json: body })).status, 401, 'no secret');
  assert.equal((await req('/api/peek-batch', { method: 'POST', json: body, headers: { authorization: 'Bearer wrong-secret-0123456789' } })).status, 401);
  const ok = await req('/api/peek-batch', { method: 'POST', json: body, headers: { authorization: `Bearer ${SECRET}` } });
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.text), { saved: 1, skipped: 2 });
  const row = await s.db.peekNotes.latest('io.github.ada/weather');
  assert.equal(row.band, 'mixed');
  assert.equal(row.average, 71);
  assert.equal(row.notes.tasks[0].score, undefined, 'the raw score is not kept');
  // A second batch the same day replaces that day's row.
  await req('/api/peek-batch', { method: 'POST', json: { date: '2026-12-12', peeks: [peek({ band: 'strong' })] }, headers: { authorization: `Bearer ${SECRET}` } });
  assert.equal(await s.db.peekNotes.count(), 1);
  assert.equal((await s.db.peekNotes.latest('io.github.ada/weather')).band, 'strong');
  assert.equal((await req('/api/peek-batch', { method: 'POST', json: { date: 'yesterday', peeks: [] }, headers: { authorization: `Bearer ${SECRET}` } })).status, 400);
});

test('batch Peek notes are off without the secret', async (t) => {
  const s = await start({ ...config, peekBatchSecret: undefined });
  t.after(s.close);
  const r = await s.client()('/api/peek-batch', { method: 'POST', json: { date: '2026-12-12', peeks: [peek()] }, headers: { authorization: `Bearer ${SECRET}` } });
  assert.equal(r.status, 503);
});

test('only the verified owner sees the notes, with the test offer', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.db.peekNotes.save([cleanPeek(peek(), '2026-12-12')]);
  const ref = 'mcp:io.github.ada/weather';
  const visitor = s.client();
  assert.doesNotMatch((await visitor(`/claim?ref=${encodeURIComponent(ref)}`)).text, /quick check of your server/);
  // The daily Peek's band and date are public on the listed page (Rob, 19 Dec 2026: name every band); the notes are not.
  const listed = (await visitor('/listed/mcp/io.github.ada/weather')).text;
  assert.match(listed, /tag-short">Mixed</, 'the band from the daily Peek shows');
  assert.match(listed, /Re-peek/);
  assert.doesNotMatch(listed, /empty call|Return a clear error/, 'the notes stay private');
  const ada = await s.member('ada');
  assert.doesNotMatch((await ada(`/claim?ref=${encodeURIComponent(ref)}`)).text, /quick check of your server/, 'not before the claim');
  const r = await ada('/claim', { method: 'POST', form: { ref, method: 'github' } });
  const page = await ada(r.location);
  assert.match(page.text, /Polly&#39;s quick check of your server|Polly's quick check of your server/);
  assert.match(page.text, /Mixed/);
  assert.match(page.text, /Return a clear error when a required field is missing/);
  assert.match(page.text, /These notes stay with you/);
  assert.match(page.text, /Get the Full Polly Test, \$5/);
  // Someone else signed in still sees nothing.
  const bob = await s.member('bob');
  assert.doesNotMatch((await bob(`/claim?ref=${encodeURIComponent(ref)}`)).text, /quick check of your server/);
});

test('the /peek-bot page explains both visitors and the opt-out', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.client()('/peek-bot');
  assert.equal(page.status, 200);
  assert.match(page.text, /AgentParrotPeek\/1\.0/);
  assert.match(page.text, /<code>AgentParrot<\/code> \(User-Agent <code>AgentParrot\/1\.0<\/code>\)/);
  assert.match(page.text, /href="https:\/\/runbynobody\.com\/mcp-clients"/);
  // What the health check sends says who we are and where to read about it.
  assert.match(HEALTH_USER_AGENT, /^AgentParrot\/1\.0 \(independent rating for AI agents; .*\+https:\/\/agentparrot\.app\/peek-bot\)$/);
  assert.match(page.text, /agent-parrot-peek/);
  assert.match(page.text, /Stop%20Polly%20Peeks/);
  // Like every page: a description, its own canonical address and share tags.
  assert.match(page.text, /<meta name="description" content="What the AgentParrot and AgentParrotPeek visitors/);
  assert.match(page.text, /<link rel="canonical" href="http:\/\/localhost\/peek-bot">/);
  assert.match(page.text, /<meta property="og:url" content="http:\/\/localhost\/peek-bot">/);
  assert.match(page.text, /<meta property="og:image" content="http:\/\/localhost\/[^"]+\.png/);
  assert.match(page.text, /<meta name="twitter:title" content="AgentParrot in your server logs">/);
  assert.match(page.text, /<meta name="twitter:description" content="What the AgentParrot and AgentParrotPeek visitors/);
  assert.match(peekBotPage({}), /Contact us/);
});
