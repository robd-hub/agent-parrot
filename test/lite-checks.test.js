import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { agentKey, checkForm, formFrom, tidyResult, LIMITS, peekFitsTested } from '../src/lite-checks.js';
import { fromMcp, prepare } from '../src/directories.js';
import { nextSteps, fullTestOffer } from '../src/lite-check-views.js';
import { allAgents } from '../src/agents.js';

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
      return { status: res.status, location: res.headers.get('location'), headers: res.headers, text: await res.text() };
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

test('addresses are cleaned up so one agent is one agent, and the form is checked', () => {
  assert.equal(agentKey('mcp: https://Weather.Example/MCP/?x=1#y'), 'weather.example/mcp');
  assert.equal(agentKey('https://weather.example/mcp'), 'weather.example/mcp');
  assert.equal(checkForm(formFrom(GOOD)), null);
  assert.equal(checkForm(formFrom({ ...GOOD, agent: 'mcp: https://x.example/rpc' })), null);
  assert.equal(checkForm(formFrom({ ...GOOD, agent: 'http://x.example' })).field, 'agent');
  assert.match(checkForm(formFrom({ ...GOOD, agent: 'https://platform.openserv.ai/agents/3' })).error, /OpenServ/);
  assert.equal(checkForm(formFrom({ ...GOOD, agent: 'https://x.example/v1/chat/completions' })).field, 'model');
  assert.equal(checkForm(formFrom({ ...GOOD, whatItDoes: 'short' })).field, 'whatItDoes');
  // Odd replies are trimmed to what the page shows.
  const t = tidyResult({ band: 'great', checks: [{ status: 'boom', label: 'x' }], cost: { estimatedUsd: 99 } });
  assert.equal(t.band, 'couldnt-check');
  assert.equal(t.checks[0].status, 'skip');
  assert.equal(t.estUsd, 1);
});

test('Polly Peeks stay closed to members until Rob opens them, and admin runs work first', async () => {
  const app = await start();
  try {
    const ada = await member(app, 'ada');
    let r = await ada.req('/lite');
    assert.match(r.text, /aren't open yet/);
    r = await ada.req('/lite', { method: 'POST', form: GOOD });
    assert.equal(r.status, 403);
    assert.equal(app.sent.length, 0);

    // Rob runs one from the admin page.
    r = await app.client().req('/admin/lite', { method: 'POST', form: GOOD, headers: admin });
    assert.equal(r.status, 303);
    const page = r.location;
    assert.match(page, /^\/admin\/lite\/[\w-]+$/);
    assert.match((await app.client().req(page, { headers: admin })).text, /Checking Invoice Bot/);
    r = await app.client().req(`${page}/run`, { method: 'POST', headers: { ...admin, Accept: 'application/json' } });
    assert.equal(JSON.parse(r.text).status, 'done');
    assert.equal(app.sent.length, 1);
    assert.equal(app.sent[0].auth, `Bearer ${SECRET}`);
    assert.deepEqual(app.sent[0].body, { agent: GOOD.agent, model: '', whatItDoes: GOOD.whatItDoes, name: 'Invoice Bot', task: '' });
    // Running it again doesn't call the grader twice.
    await app.client().req(`${page}/run`, { method: 'POST', headers: { ...admin, Accept: 'application/json' } });
    assert.equal(app.sent.length, 1);
    const result = (await app.client().req(page, { headers: admin })).text;
    assert.match(result, /Mixed/);
    assert.match(result, /Missed the VAT line/);
    assert.match(result, /What next\?/);
    assert.match(result, /quick look that only you can see\..*Full Polly Test gives a public grade/s);
    assert.match(result, /href="\/request\?agent=[^"]+">Get a Full Polly Test \(\$2\.50\)</);
    assert.match(result, /href="\/cost-check">Cost Check \(\$5\)</);
    assert.ok(!result.includes('<b>x</b>'), 'grader text is escaped');
    assert.ok(!/\b71\b/.test(result), 'the average behind the band is never shown');
    assert.match((await app.client().req('/admin/lite', { headers: admin })).text, /\$0\.00[0-9]? of \$15/);
    assert.equal((await app.client().req('/admin/lite')).status, 401);
  } finally {
    app.close();
  }
});

async function member(app, who) {
  return app.member(who);
}

test('members get one check per agent a month, three a month each, and private results', async () => {
  const app = await start();
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const ada = await member(app, 'ada');
    const bob = await member(app, 'bob');
    let r = await ada.req('/lite', { method: 'POST', form: GOOD });
    assert.equal(r.status, 303);
    const page = r.location;
    await ada.req(`${page}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    const shown = (await ada.req(page)).text;
    assert.match(shown, /only you can see this/);
    assert.match(shown, /Two things to fix/);
    // Nobody else can see Ada's result, or run it.
    assert.equal((await bob.req(page)).status, 404);
    assert.equal((await app.client().req(page)).status, 404);
    assert.equal((await bob.req(`${page}/run`, { method: 'POST' })).status, 404);

    // Once the results are in, the Full Polly Test is offered right under the band, before the findings.
    assert.match(shown, /id="peek-full-test"/);
    assert.match(shown, /Fix what Polly found, then get a real grade/);
    assert.ok(shown.indexOf('peek-full-test') < shown.indexOf('Two things to fix'), 'the offer comes before the findings');
    const peekId = page.split('/').pop();
    const offer = shown.match(/href="([^"]+)">Get a Full Polly Test \(\$2\.50\)</)[1].replaceAll('&amp;', '&');
    assert.match(offer, new RegExp(`&peek=${peekId}$`));
    // The link fills the request form from Ada's Peek, but only for Ada: a Peek is private.
    assert.match((await ada.req(offer)).text, /Answers questions about invoices\./);
    assert.ok(!(await bob.req(offer)).text.includes('Answers questions about invoices.'));
    assert.match((await ada.req('/me')).text, /Your Polly Peeks/);

    // The same agent, written differently, can't be checked again this month, by anyone.
    r = await bob.req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://MY-AGENT.example/api/' } });
    assert.equal(r.status, 409);
    assert.match(r.text, /one a month/);
    r = await ada.req('/lite', { method: 'POST', form: GOOD });
    assert.match(r.text, /See your last one/);

    // Three a month per member.
    for (const n of [2, 3]) assert.equal((await ada.req('/lite', { method: 'POST', form: { ...GOOD, agent: `https://agent${n}.example/api` } })).status, 303);
    r = await ada.req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://agent4.example/api' } });
    assert.equal(r.status, 409);
    assert.match(r.text, new RegExp(`your ${LIMITS.perMemberMonth} free Polly Peeks`));

    // After 30 days the agent can be checked again.
    app.tick(31 * 864e5);
    assert.equal((await bob.req('/lite', { method: 'POST', form: GOOD })).status, 303);
  } finally {
    app.close();
  }
});

// Signs in an existing browser (keeping its cookies), the way a visitor does from the "sign in to see it" link.
async function signInHere(c, who, next) {
  await c.req(`/signin?next=${encodeURIComponent(next)}`);
  const go = await c.req('/auth/github');
  const back = await c.req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
  return back.location === '/join' ? c.req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } }) : back;
}

test('a visitor can run a Polly Peek without signing in and sees the result free, in their browser only', async () => {
  const app = await start();
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const guest = app.client();
    let r = await guest.req('/lite');
    assert.match(r.text, /No account needed: your result shows right here/);
    assert.doesNotMatch(r.text, /<button type="submit" disabled/);
    r = await guest.req('/lite', { method: 'POST', form: GOOD });
    assert.equal(r.status, 303);
    const page = r.location;
    assert.match(page, /^\/lite\/[\w-]+$/);
    assert.match((await guest.req(page)).text, /Checking Invoice Bot[\s\S]*only this browser can see it/);
    r = await guest.req(`${page}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    assert.equal(JSON.parse(r.text).status, 'done');
    assert.equal(app.sent.length, 1);

    // Finished: the band and findings show free, with no sign-in, and the page isn't for search engines.
    const done = await guest.req(page);
    let shown = done.text;
    assert.equal(done.status, 200);
    assert.match(done.headers.get('x-robots-tag'), /noindex/);
    assert.match(done.headers.get('cache-control'), /private, no-store/);
    assert.match(shown, /only this browser can see this/);
    assert.match(shown, /Mixed/);
    assert.match(shown, /Two things to fix/);
    assert.match(shown, /Keep this result/);
    assert.ok(shown.includes(`href="/signin?next=${encodeURIComponent(page)}"`));
    assert.equal((await app.db.liteChecks.get(page.split('/').pop())).member_id, null);
    // Another browser can't follow it or run it.
    assert.equal((await app.client().req(page)).status, 404);
    assert.equal((await app.client().req(`${page}/run`, { method: 'POST' })).status, 404);

    // Signing in (optional; new member goes through the join question) comes back to the Peek, which is now theirs.
    r = await signInHere(guest, 'ada', page);
    assert.equal(r.location, page);
    shown = (await guest.req(page)).text;
    assert.match(shown, /only you can see this/);
    assert.match(shown, /Mixed/);
    assert.match(shown, /Two things to fix/);
    assert.match((await guest.req('/me')).text, /Your Polly Peeks[\s\S]*Invoice Bot/);
    const row = await app.db.liteChecks.get(page.split('/').pop());
    assert.equal(row.guest_hash, null);
    assert.ok(row.member_id);
    // Bob can't see it.
    const bob = await member(app, 'bob');
    assert.equal((await bob.req(page)).status, 404);

    // The per-agent rule holds for visitors too.
    r = await app.client().req('/lite', { method: 'POST', form: GOOD });
    assert.equal(r.status, 409);
    assert.match(r.text, /one a month/);

    // Three a month from one network address before signing in (signing in doesn't reset it).
    for (const n of [2, 3]) assert.equal((await app.client().req('/lite', { method: 'POST', form: { ...GOOD, agent: `https://agent${n}.example/api` } })).status, 303);
    r = await app.client().req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://agent4.example/api' } });
    assert.equal(r.status, 409);
    assert.match(r.text, /already been started from here this month/);
    // Members aren't held by the visitor limit, only their own three.
    assert.equal((await bob.req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://agent4.example/api' } })).status, 303);
  } finally {
    app.close();
  }
});

test("a visitor's Peek can't become a member's fourth free Peek that month, but they still see it", async () => {
  const app = await start();
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const ada = await member(app, 'ada');
    for (const n of [1, 2, 3]) assert.equal((await ada.req('/lite', { method: 'POST', form: { ...GOOD, agent: `https://agent${n}.example/api` } })).status, 303);
    const guest = app.client();
    const page = (await guest.req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://agent9.example/api' } })).location;
    await guest.req(`${page}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    await signInHere(guest, 'ada', page);
    const r = await guest.req(page);
    assert.equal(r.status, 200);
    assert.match(r.text, /isn't added to your account/);
    assert.match(r.text, /Mixed/);
    assert.equal((await app.db.liteChecks.get(page.split('/').pop())).member_id, null);
  } finally {
    app.close();
  }
});

test('a recently Polly Tested agent is pointed to a retest, and a failed run costs nothing', async () => {
  const app = await start();
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const ada = await member(app, 'ada');
    const tested = allAgents().find((a) => a.url && !a.marketplaceId && /^https:/.test(a.url) && a.gradedAt);
    if (tested) {
      const fresh = await start();
      fresh.tick(new Date(tested.gradedAt).getTime() + 864e5 - new Date('2026-11-22T12:00:00Z').getTime());
      try {
        await fresh.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
        const c = await member(fresh, 'ada');
        const r = await c.req('/lite', { method: 'POST', form: { ...GOOD, agent: tested.url } });
        assert.equal(r.status, 409);
        assert.match(r.text, /Request a retest/);
      } finally {
        fresh.close();
      }
    }

    app.setReply({ status: 'unavailable', error: 'The Polly Peek isn\'t switched on here.' });
    const r = await ada.req('/lite', { method: 'POST', form: GOOD });
    await ada.req(`${r.location}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    assert.match((await ada.req(r.location)).text, /didn't finish/);
    // A failed check doesn't use up the agent's monthly check.
    app.setReply({ ...REPLY, band: 'couldnt-check', average: null, reason: "The agent didn't answer any of the tasks." });
    const again = await ada.req('/lite', { method: 'POST', form: GOOD });
    assert.equal(again.status, 303);
    await ada.req(`${again.location}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    assert.match((await ada.req(again.location)).text, /doesn't count against your free checks/);
    // Nor does one that came back "couldn't check".
    app.setReply(REPLY);
    assert.equal((await ada.req('/lite', { method: 'POST', form: GOOD })).status, 303);
  } finally {
    app.close();
  }
});

test('the monthly budget and the pause switch stop new checks', async () => {
  const app = await start({ liteMonthlyUsd: '0.004' });
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const ada = await member(app, 'ada');
    const r = await ada.req('/lite', { method: 'POST', form: GOOD });
    await ada.req(`${r.location}/run`, { method: 'POST', headers: { Accept: 'application/json' } });
    // $0.0044 spent of a $0.004 budget.
    const full = await ada.req('/lite', { method: 'POST', form: { ...GOOD, agent: 'https://other.example/api' } });
    assert.equal(full.status, 409);
    assert.match(full.text, /all been used/);

    const app2 = await start();
    try {
      await app2.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1', paused: '1' }, headers: admin });
      const bob = await member(app2, 'bob');
      const p = await bob.req('/lite', { method: 'POST', form: GOOD });
      assert.equal(p.status, 409);
      assert.match(p.text, /paused/);
    } finally {
      app2.close();
    }
  } finally {
    app.close();
  }
});

test('the site-wide daily cap is 100 Polly Peeks', () => {
  assert.equal(LIMITS.perDay, 100);
});

test('/peek goes to the Polly Peek page', async () => {
  const app = await start();
  try {
    const r = await app.client().req('/peek?ref=coder');
    assert.equal(r.status, 301);
    assert.equal(r.location, '/lite?ref=coder');
    assert.match((await app.client().req('/lite')).text, /Free Polly Peek/);
  } finally {
    app.close();
  }
});

test('the home page offers builders a free Polly Peek only while Peeks are open', async () => {
  // The home page leads with choosing an agent (Rob, 15 Dec 2026), so the Peek offer sits in the builder band.
  const app = await start();
  try {
    const peekBtn = /class="builder-band"[\s\S]*?<a class="btn gold" href="\/lite">Free Polly Peek<\/a>/;
    assert.doesNotMatch((await app.client().req('/')).text, peekBtn);
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const home = (await app.client().req('/')).text;
    assert.match(home, peekBtn);
    assert.ok(home.indexOf('class="builder-band"') > home.indexOf('class="market-head"'), 'builders come after the chooser headline');
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1', paused: '1' }, headers: admin });
    assert.doesNotMatch((await app.client().req('/')).text, peekBtn, 'hidden while paused');
  } finally {
    app.close();
  }
});

test('Get Polly Tested shows a free Polly Peek card only while Peeks are open', async () => {
  const app = await start();
  try {
    assert.doesNotMatch((await app.client().req('/get-polly-tested')).text, /<h2>Polly Peek<\/h2>/);
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const page = (await app.client().req('/get-polly-tested')).text;
    assert.match(page, /class="price-grid four"[\s\S]*class="card price"><h2>Polly Peek<\/h2><p class="amount">Free<\/p>[\s\S]*href="\/peek"/);
    assert.match(page, /Full Polly Test <span class="tag tag-gold">Launch price<\/span><\/h2><p class="amount">\$2\.50/);
  } finally {
    app.close();
  }
});

test('without LITE_SECRET, Polly Peeks are off everywhere', async () => {
  const app = await start({ liteSecret: undefined });
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    assert.match((await app.client().req('/lite')).text, /aren't open yet/);
    const r = await app.client().req('/admin/lite', { method: 'POST', form: GOOD, headers: admin });
    assert.equal(r.location, '/admin/lite?error=off');
    assert.match((await app.client().req(r.location, { headers: admin })).text, /LITE_SECRET/);
    assert.equal(app.sent.length, 0);
  } finally {
    app.close();
  }
});

test('agent pages offer a Free Polly Peek only while Peeks are open and could run', async () => {
  const app = await start();
  try {
    await app.db.listed.save(prepare([fromMcp({
      server: { name: 'io.github.ada/weather', description: 'Weather does things', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://weather.example/mcp' }] },
      _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
    })]));
    const listed = '/listed/mcp/io.github.ada/weather';
    const button = /href="\/lite\?ref=mcp%3Aio\.github\.ada%2Fweather">Free Polly Peek</;
    // Closed to members: no button.
    let page = (await app.client().req(listed)).text;
    assert.match(page, /Cost Check \(\$5\)/);
    assert.doesNotMatch(page, /Free Polly Peek/);
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    page = (await app.client().req(listed)).text;
    assert.match(page, button);
    // The button sits with the Full Polly Test and Cost Check.
    assert.ok(page.indexOf('Request a Full Polly Test') < page.search(button) && page.search(button) < page.indexOf('Cost Check ($5)'));
    // The Peek form arrives filled in from the listing.
    const form = (await app.client().req('/lite?ref=mcp%3Aio.github.ada%2Fweather')).text;
    assert.match(form, /name="agent"[^>]*value="https:\/\/weather\.example\/mcp"/);
    assert.match(form, /name="agentRef" value="mcp:io\.github\.ada\/weather"/);
    // Paused: no button.
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1', paused: '1' }, headers: admin });
    assert.doesNotMatch((await app.client().req(listed)).text, /Free Polly Peek/);
  } finally {
    app.close();
  }
});

test('a tested agent gets the Peek button only once a Peek would be allowed', async () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const own = { id: 'x', endpoint: 'https://x.example/api', gradedAt: '2026-11-20T00:00:00Z' };
  assert.equal(peekFitsTested(own, now), false, 'graded 11 days ago: a retest, not a Peek');
  assert.equal(peekFitsTested({ ...own, gradedAt: '2026-09-01T00:00:00Z' }, now), true);
  assert.equal(peekFitsTested({ ...own, gradedAt: '2026-09-01T00:00:00Z', marketplaceId: 4963 }, now), false, 'OpenServ agents cannot be peeked');
  assert.equal(peekFitsTested({ id: 'y', gradedAt: '2026-09-01T00:00:00Z' }, now), false, 'no address to try');
  const app = await start();
  try {
    await app.client().req('/admin/lite/settings', { method: 'POST', form: { open: '1' }, headers: admin });
    const agent = allAgents()[0];
    const page = (await app.client().req(`/agents/${agent.id}`)).text;
    assert.equal(page.includes('Free Polly Peek'), peekFitsTested(agent, new Date('2026-11-22T12:00:00Z')));
    assert.match(page, /Cost Check \(\$5\)/);
  } finally {
    app.close();
  }
});

test('after a Peek, the next steps are a Polly Test and a Cost Check for that agent', () => {
  const listed = nextSteps({ agent_ref: 'mcp:com.acme/search', agent: 'mcp:https://a.example/mcp' });
  assert.match(listed, /href="\/request\?ref=mcp%3Acom\.acme%2Fsearch">Get a Full Polly Test \(\$2\.50\)/);
  assert.match(listed, /href="\/cost-check\?ref=mcp%3Acom\.acme%2Fsearch">Cost Check/);
  assert.match(listed, /Full Polly Test gives a public grade, a Squawk Score/);
  assert.match(nextSteps({ agent_ref: 'cheap-first', agent: 'https://cheap-first.vercel.app/api/ask' }), /Request a retest \(\$2\.50\)/);
  // The offer under the band follows the band, and isn't shown when the Peek couldn't check.
  const offerFor = (band, ref = 'mcp:com.acme/search') => fullTestOffer({ id: 'abc123', agent_ref: ref, agent: 'x', result: { band } });
  assert.match(offerFor('strong'), /Now make it official/);
  assert.match(offerFor('weak'), /Fix it first/);
  assert.match(offerFor('strong', 'cheap-first'), /Request a retest \(\$2\.50\)/);
  assert.match(offerFor('strong'), /href="\/request\?ref=mcp%3Acom\.acme%2Fsearch&amp;peek=abc123"/);
  assert.equal(offerFor('couldnt-check'), '');
});
