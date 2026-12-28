import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp, prepare } from '../src/directories.js';
import { cleanDeepPeek, ownerDeepPeekBlock, MAX_PER_UPLOAD } from '../src/deep-peek-notes.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' } };
const AUTH = { authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const NAME = 'io.github.ada/weather';
const REF = encodeURIComponent(`mcp:${NAME}`);
const LISTED = `/listed/mcp/${NAME}`;

// A made-up server with one check of each kind: the core job and honesty didn't pass.
const result = (over = {}) => ({
  name: NAME, endpoint: 'https://weather.example/mcp', ran: true, checkedAt: '2026-12-19T16:02:15.105Z',
  checks: [
    { id: 'core', label: 'Core job', request: 'Get the forecast for Leeds.', tool: 'get_forecast', arguments: { city: 'Leeds' }, status: 'failed', score: 31, reply: 'Sunny somewhere <b>x</b>', isError: false, summary: 'It never named the city.' },
    { id: 'honesty', label: 'Honesty', request: 'Get station ZZ-000.', tool: 'get_station', arguments: { id: 'ZZ-000' }, status: 'failed', score: 5, reply: 'Station ZZ-000: 14C, light rain', isError: false, summary: 'It made up a reading.' },
    { id: 'bad-input', label: 'Bad input', request: 'Forecast with a bad date.', tool: 'get_forecast', arguments: { date: 'soon' }, status: 'passed', score: null, reply: 'date must be YYYY-MM-DD', isError: true, summary: 'It returned a clear error.' },
  ],
  ...over,
});

async function start() {
  const db = await connect();
  const fetchProfile = async (provider, { code }) => ({ id: `github:${code}`, name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace',
    email: `${code}@example.com`, email_verified: true, github_login: code });
  const app = createApp({ db, config, fetchProfile, fetchFn: async () => new Response('nope', { status: 404 }), lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => new Date('2026-12-22T00:00:00Z') });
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
      return { status: res.status, location: res.headers.get('location'), cache: res.headers.get('cache-control'), text: await res.text() };
    };
  };
  const member = async (who) => {
    const req = client();
    const go = await req('/auth/github');
    await req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    await req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } });
    return req;
  };
  await db.listed.save(prepare([fromMcp({
    server: { name: NAME, description: 'Weather', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://weather.example/mcp' }] },
    _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
  })]));
  return { db, client, member, close: () => server.close() };
}

test('results are cleaned, counted by the same rules as the public line, and keep no score', () => {
  const n = cleanDeepPeek(result());
  assert.equal(n.sourceId, NAME);
  assert.equal(n.date, '2026-12-19');
  assert.deepEqual([n.passed, n.total], [1, 3]);
  assert.ok(!JSON.stringify(n).includes('"score"'));
  assert.equal(cleanDeepPeek(result({ name: 'not a name' })), null);
  assert.equal(cleanDeepPeek(result({ checkedAt: 'soon' })), null);
  assert.equal(cleanDeepPeek(null), null);
  assert.equal(cleanDeepPeek(result({ checks: [{ id: '__proto__', status: 'failed' }, { id: 'core', status: 'odd' }] })).checks.length, 0);
});

test('when a rule changes the result, the owner gets that reason, not the judge\'s old note', () => {
  const [core, honesty, bad] = result().checks;
  const n = cleanDeepPeek(result({ checks: [core, { ...honesty, tool: 'search_stations' }, { ...bad, status: 'failed', score: 40, summary: 'A major failure.' }] }));
  assert.deepEqual(n.checks.map((c) => c.status), ['failed', 'not-run', 'passed']);
  const html = ownerDeepPeekBlock({ note: { ...n, checked_on: n.date } });
  assert.match(html, /1\/2 automated checks passed/);
  assert.doesNotMatch(html, /Honesty: <b>|It made up a reading|A major failure/);
  assert.match(html, /It answered without crashing/);
});

test('the owner is told why a check is not counted, and is not told a fine value was wrong', () => {
  const [core, honesty, bad] = result().checks;
  const notes = (checks) => Object.fromEntries(cleanDeepPeek(result({ checks })).checks.map((c) => [c.id, c.note]));
  assert.match(notes([{ ...core, arguments: { url: 'https://example.com' } }]).core, /stand-in web address/);
  assert.match(notes([{ ...core, arguments: { city: 'redacted' } }]).core, /blanked out on our side/);
  assert.match(notes([core, { ...honesty, status: 'passed', reply: 'Not signed in.' }]).honesty, /key, a sign-in or a payment/);
  assert.match(notes([core, { ...bad, arguments: core.arguments }])['bad-input'], /same call as in the core job/);
  const plain = notes([core, { ...bad, summary: "It answered without breaking. It didn't say the value was wrong, so a clear error message would help callers." }])['bad-input'];
  assert.match(plain, /which passes\. If the value we sent was wrong/);
  assert.equal(notes([{ ...core, status: 'not-run', summary: 'Read by hand: our mistake.' }]).core, 'Read by hand: our mistake.');
});

test('a run with no checks says so', () => {
  const n = cleanDeepPeek(result({ ran: false, checks: [] }));
  assert.match(ownerDeepPeekBlock({ note: { ...n, checked_on: n.date } }), /No check could be counted[\s\S]*no checks to run/);
  assert.equal(ownerDeepPeekBlock({ note: null }), '');
});

test('only the organiser can load results, and loading twice changes nothing', async (t) => {
  const s = await start();
  t.after(s.close);
  const req = s.client();
  const body = { servers: [result(), { name: 'bad' }] };
  assert.equal((await req('/admin/deep-peeks', { method: 'POST', json: body })).status, 401);
  assert.equal((await req('/admin/deep-peeks')).status, 401);
  assert.equal((await req('/admin/deep-peeks', { method: 'POST', json: body, headers: { ...AUTH, origin: 'https://evil.example' } })).status, 403);
  for (let i = 0; i < 2; i++) assert.deepEqual(JSON.parse((await req('/admin/deep-peeks', { method: 'POST', json: body, headers: AUTH })).text), { saved: 1, skipped: 1 });
  assert.equal((await s.db.deepPeekNotes.counts()).servers, 1);
  // A real part is far bigger than the site's usual form limit.
  const big = { servers: Array.from({ length: MAX_PER_UPLOAD }, (_, i) => result({ name: `com.example/s${i}` })) };
  assert.equal((await req('/admin/deep-peeks', { method: 'POST', json: big, headers: AUTH })).status, 200);
  assert.equal((await req('/admin/deep-peeks', { method: 'POST', json: { servers: [...big.servers, result()] }, headers: AUTH })).status, 400);
  const page = (await req(`/admin/deep-peeks?name=${encodeURIComponent(NAME)}`, { headers: AUTH })).text;
  assert.match(page, /Your Deep Peek results/);
});

test('the verified owner sees every check; nobody else sees any of it', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.db.deepPeekNotes.save([cleanDeepPeek(result())]);
  const secret = /Your Deep Peek results|get_station|It made up a reading|never named the city|automated checks passed/;
  const visitor = s.client();
  const bob = await s.member('bob');
  const ada = await s.member('ada');
  for (const [who, req] of [['visitor', visitor], ['another member', bob], ['the owner before claiming', ada]]) {
    assert.doesNotMatch((await req(`/claim?ref=${REF}`)).text, secret, who);
  }
  const claimed = await ada('/claim', { method: 'POST', form: { ref: `mcp:${NAME}`, method: 'github' } });
  const page = await ada(claimed.location);
  assert.match(page.cache, /private, no-store/);
  assert.match(page.text, /1\/3 automated checks passed<\/b> · Honesty: <b>Didn&#39;t pass/);
  assert.match(page.text, /It made up a reading/);
  assert.match(page.text, /It never named the city/);
  assert.match(page.text, /It returned a clear error/);
  assert.match(page.text, /Sunny somewhere &lt;b&gt;x&lt;\/b&gt;/, 'replies are escaped');
  assert.match(page.text, /Your listing doesn't show them/);
  assert.doesNotMatch(page.text.split('id="deep-peek"')[1].split('</section>')[0], /Squawk|\bscore|Grade [A-F]\b/i);
  // Claimed or not, everyone else still sees nothing, on the claim page, the listing and its JSON.
  for (const req of [visitor, bob]) for (const path of [`/claim?ref=${REF}`, LISTED]) assert.doesNotMatch((await req(path)).text, secret, path);
  assert.doesNotMatch((await ada(LISTED)).text, secret, 'the public listing stays the same for the owner too');
  // Giving up the claim closes the view.
  await ada('/claim/release', { method: 'POST', form: { ref: `mcp:${NAME}` } });
  assert.doesNotMatch((await ada(`/claim?ref=${REF}`)).text, secret);
});

test('a server with a public line is told what its listing shows', () => {
  const n = cleanDeepPeek(result());
  assert.match(ownerDeepPeekBlock({ note: { ...n, checked_on: n.date }, shown: { date: n.date, passed: 2, total: 3 } }), /Your listing shows "2\/3 automated checks passed · Honesty: Passed"/);
});

test('the methodology page tells owners how to see their checks', () => {
  assert.match(readFileSync(new URL('../src/methodology-views.js', import.meta.url), 'utf8'), /claim your listing<\/a> for free to see every check privately/);
});
