import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp, prepare } from '../src/directories.js';
import { peekBadgeSvg, PEEK_BADGE_DAYS } from '../src/peek-badge-views.js';

const SECRET = 'x'.repeat(32);
const baseConfig = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', liteSecret: SECRET, linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' } };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const NAMES = { ada: ['Ada', 'Lovelace'], bob: ['Bob', 'Smith'] };
const GOOD = { agent: 'https://my-agent.example/api', whatItDoes: 'Answers questions about invoices.', name: 'Invoice Bot' };

const REPLY = {
  status: 'ok', band: 'mixed', bandLabel: 'Mixed', kind: 'agent', average: 71,
  checks: [{ id: 'reach', label: 'Answers', status: 'pass', detail: 'Answered 3 of 3 tasks.' }, { id: 'shape', label: 'Answer shape', status: 'warn', detail: 'The answer wasn\'t first on 2 of 3. <b>x</b>' }],
  tasks: [{ kind: 'core', label: 'Core job', score: 60, summary: 'Missed the VAT line.' }],
  findings: [{ from: 'Core job', text: 'Missed the VAT line.' }, { from: 'Answer shape', text: 'Put the answer first.' }],
  cost: { servCalls: 4, inputTokens: 4000, outputTokens: 300, estimatedUsd: 0.0044 }, note: 'A Polly Peek uses 3 tasks.', checkedAt: '2026-11-22T12:00:00Z',
};

async function start(configExtra = {}) {
  const db = await connect();
  const sent = [];
  let clock = new Date('2026-11-22T12:00:00Z').getTime();
  let reply = REPLY;
  const fetchFn = async (url, init = {}) => {
    if (String(url) === 'https://grader.example/api/lite/') {
      sent.push({ body: JSON.parse(init.body), auth: init.headers.Authorization });
      return Response.json(reply, { status: reply.status === 'ok' ? 200 : 503 });
    }
    return new Response('nope', { status: 404 });
  };
  const fetchProfile = async (provider, { code }) => ({ id: `github:${code}`, name: NAMES[code].join(' '), given_name: NAMES[code][0], family_name: NAMES[code][1], email: `${code}@example.com`, email_verified: true, github_login: code });
  const app = createApp({ db, config: { ...baseConfig, ...configExtra }, fetchFn, fetchProfile, now: () => new Date(clock), getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    const jar = new Map();
    const req = async (path, { method = 'GET', form, headers = {} } = {}) => {
      const h = { ...headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) (h['content-type'] = 'application/x-www-form-urlencoded'), (body = new URLSearchParams(form).toString());
      const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar.set(pair.slice(0, i), pair.slice(i + 1));
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    };
    return { req };
  };
  const member = async (who) => {
    const c = client();
    const go = await c.req('/auth/github');
    await c.req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    await c.req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } });
    return c;
  };
  return { db, sent, client, member, setReply: (r) => (reply = r), tick: (ms) => (clock += ms), close: () => server.close() };
}


const member = (app, who) => app.member(who);
const LISTED = '/listed/mcp/io.github.ada/weather';
const REF = 'mcp:io.github.ada/weather';
const WEATHER = { agent: 'https://weather.example/mcp', whatItDoes: 'Tells you the weather for a city.', name: 'Weather', agentRef: REF };
const json = { Accept: 'application/json' };

async function setUp() {
  const app = await start();
  await app.db.listed.save(prepare([fromMcp({
    server: { name: 'io.github.ada/weather', description: 'Weather does things', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://weather.example/mcp' }] },
    _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
  })]));
  await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
  return app;
}
const peek = async (who, form = WEATHER) => {
  const r = await who.req('/lite', { method: 'POST', form });
  assert.equal(r.status, 303);
  await who.req(`${r.location}/run`, { method: 'POST', headers: json });
  return r.location.split('/').pop();
};
const share = (who, id, show, extra = {}) => who.req(`/lite/${id}/share`, { method: 'POST', form: { show: show ? '1' : '0', ...extra } });

test('a Peek badge stays off until the member who ran it switches it on, and never shows the band', async () => {
  const app = await setUp();
  try {
    const ada = await member(app, 'ada');
    const bob = await member(app, 'bob');
    const visitor = app.client();
    const id = await peek(ada);

    // Off by default: nothing public anywhere.
    let page = (await ada.req(`/lite/${id}`)).text;
    assert.match(page, /Show you've been Peeked \(optional\)/);
    assert.match(page, /never your band, a grade or a Squawk Score/);
    let svg = await visitor.req(`/peeked.svg?id=${id}`);
    assert.equal(svg.status, 404);
    assert.match(svg.text, /Peek not shared/);
    assert.equal((await visitor.req(`/peeked/${id}`)).status, 404);
    assert.doesNotMatch((await visitor.req(LISTED)).text, /Peeked by Polly/);

    // Nobody else can switch it on, or off.
    assert.equal((await share(bob, id, true)).status, 403);
    assert.equal((await share(visitor, id, true)).location, '/signin');

    // Ada shows it.
    const r = await share(ada, id, true);
    assert.equal(r.location, `/lite/${id}#peek-share`);
    page = (await ada.req(`/lite/${id}`)).text;
    assert.match(page, /Your Peeked badge/);
    assert.match(page, /\/peeked\.svg\?id=/);
    assert.match(page, /Stop showing it/);

    svg = await visitor.req(`/peeked.svg?id=${id}&style=dark&accent=ff00aa`);
    assert.equal(svg.status, 200);
    assert.match(svg.text, /Peeked by Polly · 22 Nov 2026/);
    assert.match(svg.text, /not a grade or a Polly Test/);
    assert.match(svg.text, /#ff00aa/, "the maker's colour works on the Peeked badge");
    assert.match((await visitor.req(`/peeked.svg?id=${id}`)).text, /Peeked · 22 Nov 2026/);
    for (const style of ['', '&style=dark', '&style=light']) {
      const text = (await visitor.req(`/peeked.svg?id=${id}${style}`)).text;
      assert.doesNotMatch(text, /Mixed|Strong|Weak|Squawk|Polly Tested|grade [A-F]\b/);
    }

    // The agent's page gets a small line, and the badge's page explains a Peek. Neither shows the band.
    const listed = (await visitor.req(LISTED)).text;
    assert.match(listed, /<b>Peeked by Polly<\/b> on 22 November 2026, shared by the member who ran it/);
    assert.match(listed, /not a grade/);
    const about = await visitor.req(`/peeked/${id}`);
    assert.equal(about.status, 200);
    assert.match(about.text, /weather was Peeked by Polly/i);
    assert.match(about.text, /not a grade or a Polly Test/);
    assert.doesNotMatch(about.text, /Mixed|Squawk Score \d/);

    // And off again.
    await share(ada, id, false);
    assert.equal((await visitor.req(`/peeked.svg?id=${id}`)).status, 404);
    assert.doesNotMatch((await visitor.req(LISTED)).text, /Peeked by Polly/);
  } finally {
    app.close();
  }
});

test(`a Peek badge goes out of date after ${PEEK_BADGE_DAYS} days`, async () => {
  const app = await setUp();
  try {
    const ada = await member(app, 'ada');
    const id = await peek(ada);
    await share(ada, id, true);
    app.tick((PEEK_BADGE_DAYS - 1) * 864e5);
    assert.match((await app.client().req(LISTED)).text, /Peeked by Polly/);
    app.tick(2 * 864e5);
    const svg = (await app.client().req(`/peeked.svg?id=${id}&style=light`)).text;
    assert.match(svg, /Peeked 22 Nov 2026 · out of date/);
    assert.doesNotMatch(svg, /Peeked by Polly ·/);
    assert.doesNotMatch((await app.client().req(LISTED)).text, /Peeked by Polly/);
    assert.match((await app.client().req(`/peeked/${id}`)).text, /out of date/);
    assert.match((await ada.req(`/lite/${id}`)).text, /now says "out of date"/);
  } finally {
    app.close();
  }
});

test("once an agent is claimed, only its owner decides, and they see no one else's band", async () => {
  const app = await setUp();
  try {
    const ada = await member(app, 'ada');
    const bob = await member(app, 'bob');
    // Bob peeks Ada's unclaimed agent and shows it.
    const id = await peek(bob);
    await share(bob, id, true);
    assert.match((await app.client().req(LISTED)).text, /shared by the member who ran it/);

    // Ada claims it (her GitHub login is the one the registry checked).
    assert.match((await ada.req('/claim', { method: 'POST', form: { ref: REF, method: 'github' } })).location, /claim=claimed/);
    const claimPage = (await ada.req(`/claim?ref=${encodeURIComponent(REF)}`)).text;
    assert.match(claimPage, /Polly Peeks of your agent/);
    assert.match(claimPage, /Another member ran it · Shown/);
    assert.doesNotMatch(claimPage, /Mixed|Two things to fix/);
    // Ada can't open Bob's result.
    assert.equal((await ada.req(`/lite/${id}`)).status, 404);

    // Ada switches it off; Bob can't switch it back on now the agent is claimed.
    assert.equal((await share(ada, id, false, { from: 'claim' })).location, `/claim?ref=${encodeURIComponent(REF)}#owner-peeks`);
    assert.doesNotMatch((await app.client().req(LISTED)).text, /Peeked by Polly/);
    assert.equal((await share(bob, id, true)).status, 403);
    assert.match((await bob.req(`/lite/${id}`)).text, /only they can show a Peeked badge/);

    // Ada switches it on as the maker.
    await share(ada, id, true, { from: 'claim' });
    assert.match((await app.client().req(LISTED)).text, /shared by its maker/);
    assert.match((await ada.req(`/claim?ref=${encodeURIComponent(REF)}`)).text, /Another member ran it · Shown/);
  } finally {
    app.close();
  }
});

test("a Peek that couldn't check can't be shown, and the badge never claims a grade", async () => {
  const app = await setUp();
  try {
    const ada = await member(app, 'ada');
    app.setReply({ ...REPLY, band: 'couldnt-check' });
    const id = await peek(ada);
    assert.doesNotMatch((await ada.req(`/lite/${id}`)).text, /Show you've been Peeked/);
    assert.equal((await share(ada, id, true)).status, 403);
  } finally {
    app.close();
  }
  const row = { id: 'x', finished_at: '2026-11-22T12:00:00Z', shared_at: '2026-11-22T12:00:00Z' };
  const now = new Date('2026-11-23T00:00:00Z');
  for (const style of ['flat', 'dark', 'light']) {
    const svg = peekBadgeSvg(row, { style, accent: null }, now);
    assert.match(svg, /Peeked/);
    assert.doesNotMatch(svg, /Polly Tested|Squawk/);
  }
});
