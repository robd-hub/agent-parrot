import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { proofTargets, githubRepo, claimToken, badgeFor, findToken, sendClaimAlerts, cleanEdits, withOwnerEdits, claimUpkeep, walletMessage, recoverSigner } from '../src/claims.js';
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { badgeSvg, badgeStyle } from '../src/claim-views.js';
import { fromMcp, fromErc8004, prepare, ERC8004_CHAINS } from '../src/directories.js';
import { agentById } from '../src/agents.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', contactEmail: 'hello@example.com', linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' } };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const NAMES = { ada: ['Ada', 'Lovelace'], bob: ['Bob', 'Smith'], robd: ['Rob', 'Doughty'] };
const META = 'io.modelcontextprotocol.registry/official';
const mcp = (name, server = {}) => ({
  server: { name, description: `${name} does things`, version: '1.0.0', remotes: [{ type: 'streamable-http', url: `https://${name.replace(/\W/g, '')}.example/mcp` }], ...server },
  _meta: { [META]: { status: 'active', isLatest: true, publishedAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-20T10:00:00Z' } },
});
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

async function start() {
  const db = await connect();
  const files = new Map(); // address -> text the fake web serves
  const fetched = [];
  const fetchFn = async (url) => {
    fetched.push(String(url));
    if (files.has(String(url))) return new Response(files.get(String(url)), { status: 200 });
    return new Response('nope', { status: url.endsWith('/mcp') ? 503 : 404 });
  };
  const fetchProfile = async (provider, { code }) => ({ id: `github:${code}`, name: NAMES[code].join(' '), given_name: NAMES[code][0], family_name: NAMES[code][1],
    email: `${code}@example.com`, email_verified: true, github_login: code === 'robd' ? 'robd-hub' : code });
  const app = createApp({ db, config, fetchProfile, fetchFn, lookup: publicLookup, getHeadlines: async () => [], writeStories: null, sendEmail: null });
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
      return { status: res.status, location: res.headers.get('location'), text: await res.text(), type: res.headers.get('content-type'), cache: res.headers.get('cache-control') };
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
  await db.listed.save(prepare([
    fromMcp(mcp('io.github.ada/weather')),
    fromMcp(mcp('com.acme/search', { repository: { url: 'https://github.com/acme/search' } })),
  ]));
  return { db, files, fetched, client, member, close: () => server.close() };
}

test('proof comes only from what the listing names', () => {
  const t = proofTargets({ makerKeys: ['github:ada', 'web:acme.com', null], urls: ['https://api.acme.com/mcp', 'https://github.com/acme/x', 'ftp://x.example', 'not a url'], repos: ['https://github.com/acme/search.git', 'https://gitlab.com/x/y'] });
  assert.deepEqual(t, { logins: ['ada'], wallets: [], hosts: ['acme.com', 'api.acme.com'], repos: ['https://github.com/acme/search'] });
  assert.deepEqual(githubRepo('https://github.com/robd-hub/cheap-first/'), { owner: 'robd-hub', repo: 'cheap-first', url: 'https://github.com/robd-hub/cheap-first' });
  assert.equal(githubRepo('https://github.com/robd-hub'), null);
  // The code is the same each time for one member and agent, and different for anyone or anything else.
  assert.equal(claimToken('s', 'github:ada', 'mcp:x'), claimToken('s', 'github:ada', 'mcp:x'));
  assert.notEqual(claimToken('s', 'github:ada', 'mcp:x'), claimToken('s', 'github:bob', 'mcp:x'));
  assert.notEqual(claimToken('s', 'github:ada', 'mcp:x'), claimToken('s', 'github:ada', 'mcp:y'));
  assert.match(claimToken('s', 'a', 'b'), /^agent-parrot-verify=[0-9a-f]{32}$/);
});

test('a code on a private address is never fetched', async () => {
  const calls = [];
  const found = await findToken({ hosts: ['intranet.example'], repos: [] }, 'x', { fetchFn: async (u) => (calls.push(u), new Response('x')), lookup: async () => [{ address: '10.0.0.5', family: 4 }] });
  assert.equal(found, null);
  assert.deepEqual(calls, []);
});

test('badges only say what was measured', () => {
  const now = new Date('2026-11-22T12:00:00Z');
  assert.deepEqual(badgeFor({ tested: { grade: 'A', score: 98 } }, now), { message: 'Polly Tested · A · Squawk 98', colour: 'green', grade: 'A', score: 98, aside: 'Requested' });
  assert.deepEqual(badgeFor({ row: { checked_at: '2026-11-21T09:00:00Z', up: true, health: {} } }, now), { message: 'Claimed · Up · checked 21 Nov', colour: 'green' });
  assert.equal(badgeFor({ row: { checked_at: '2026-11-21T09:00:00Z', up: false, health: {} } }, now).colour, 'red');
  assert.deepEqual(badgeFor({ row: { checked_at: '2026-10-01T09:00:00Z', up: true } }, now), { message: 'Claimed', colour: 'blue' }, 'an old check is not shown');
  assert.deepEqual(badgeFor({ row: null }, now), { message: 'Claimed', colour: 'blue' });
  const svg = badgeSvg({ message: '<b>&', colour: 'green' });
  assert.match(svg, /^<svg /);
  assert.ok(!svg.includes('<b>&'));
});

test('makers can tailor the badge: a dark or light card and their own colour', () => {
  assert.deepEqual(badgeStyle({}), { style: 'flat', accent: null });
  assert.deepEqual(badgeStyle({ style: 'dark', accent: '2EF2A4' }), { style: 'dark', accent: '#2ef2a4' });
  assert.deepEqual(badgeStyle({ style: 'neon', accent: 'red;"><script>' }), { style: 'flat', accent: null }, 'anything odd falls back');
  const tested = { message: 'Polly Tested · A · Squawk 98', colour: 'green', grade: 'A', score: 98 };
  const dark = badgeSvg({ ...tested, style: 'dark', accent: '#2ef2a4' });
  assert.match(dark, /^<svg /);
  assert.match(dark, /Polly Tested · Squawk 98/);
  assert.match(dark, />A<\/text>/);
  assert.match(dark, /#2ef2a4/);
  assert.match(dark, /#0b1210/);
  assert.match(badgeSvg({ ...tested, style: 'light' }), /#ffffff/);
  const down = badgeSvg({ message: 'Claimed · Down · checked 21 Nov', colour: 'red', style: 'dark', accent: '#2ef2a4' });
  assert.ok(!down.includes('#2ef2a4'), 'a bad result never takes the maker colour');
  assert.match(down, /#f04438/);
  assert.match(badgeSvg({ ...tested, accent: '#2ef2a4' }), /fill="#2ef2a4"/, 'the classic badge takes the colour too');
  assert.deepEqual(badgeStyle({ style: 'rosette' }), { style: 'rosette', accent: null });
  const rosette = badgeSvg({ ...tested, style: 'rosette' });
  assert.match(rosette, /^<svg /);
  assert.match(rosette, />A<\/text>/);
  assert.match(rosette, /Squawk 98/);
  assert.match(rosette, /POLLY TESTED/);
  assert.match(badgeSvg({ ...tested, style: 'rosette', accent: '#2ef2a4' }), /#2ef2a4/, 'the rosette takes the maker colour');
  const badRosette = badgeSvg({ message: 'Claimed · Down · checked 21 Nov', colour: 'red', style: 'rosette', accent: '#2ef2a4' });
  assert.ok(!badRosette.includes('#2ef2a4'), 'a bad result never takes the maker colour');
  assert.match(badRosette, /Claimed · Down · checked 21 Nov/);
});

test('builders claim with GitHub or a code, get a tick, a badge and a basic check', async (t) => {
  const s = await start();
  t.after(s.close);
  const ref = 'mcp:io.github.ada/weather';
  const visitor = s.client();
  let page = await visitor.req('/listed/mcp/io.github.ada/weather');
  assert.match(page.text, /Is this yours\? Claim it/);
  page = await visitor.req(`/claim?ref=${encodeURIComponent(ref)}`);
  assert.match(page.text, /Sign in to claim/);
  assert.ok(page.text.includes(`href="/signin?next=${encodeURIComponent(`/claim?ref=${encodeURIComponent(ref)}`)}"`), 'sign-in returns to this listing');
  assert.equal((await visitor.req(`/badge.svg?ref=${encodeURIComponent(ref)}`)).status, 404, 'no badge before a claim');
  const missing = await visitor.req('/claim?ref=mcp:nope');
  assert.equal(missing.status, 200, 'an unknown ref shows the landing page');
  assert.match(missing.text, /That link doesn&#39;t match a listing|That link doesn't match a listing/);
  assert.doesNotMatch(missing.text, /This page flew off/);
  page = await visitor.req('/claim');
  assert.equal(page.status, 200, 'the bare /claim address has its own page');
  assert.match(page.text, /Claim your agent/);
  assert.match(page.text, /Sign in to claim/);
  page = await visitor.req('/claim?q=weather');
  assert.ok(page.text.includes(`/claim?ref=${encodeURIComponent(ref)}`), 'search links straight to the claim page');
  assert.equal((await visitor.req('/claim', { method: 'POST', form: { ref, method: 'github' } })).location, `/signin?next=${encodeURIComponent(`/claim?ref=${encodeURIComponent(ref)}`)}`);

  // Sign-in matching: Ada's GitHub login is the one the registry checked.
  const ada = await s.member('ada');
  page = await ada.req('/me');
  assert.match(page.text, /We found an agent that looks like yours/);
  assert.match(page.text, /Claim io\.github\.ada\/weather|Claim weather/);
  page = await ada.req(`/claim?ref=${encodeURIComponent(ref)}`);
  assert.match(page.text, /Claim it now/);
  let r = await ada.req('/claim', { method: 'POST', form: { ref, method: 'github' } });
  assert.equal(r.location, `/claim?ref=${encodeURIComponent(ref)}&claim=claimed`);
  page = await ada.req(r.location);
  assert.match(page.text, /It&#39;s yours|It's yours/);
  assert.match(page.text, /Your badge/);
  assert.match(page.text, /badge\.svg\?ref=mcp%3Aio\.github\.ada%2Fweather/);
  assert.match(page.text, /\?from=badge/);
  assert.match(page.text, /data-copy="badge-md"/, "Copy button for the README code");
  assert.match(page.text, /data-copy="badge-html"/, "Copy button for the website code");
  assert.match(page.text, /src="\/copy\.js"/);
  assert.match(page.text, /Get Polly Tested to take your place/);
  assert.match(page.text, /never whether it&#39;s <b>good<\/b>|never whether it's <b>good<\/b>/);
  assert.match((await visitor.req('/listed/mcp/io.github.ada/weather')).text, /✓ Claimed by its maker/);
  const badge = await visitor.req(`/badge.svg?ref=${encodeURIComponent(ref)}`);
  assert.equal(badge.status, 200);
  assert.match(badge.type, /image\/svg\+xml/);
  assert.match(badge.text, /Claimed/);
  const card = await visitor.req(`/badge.svg?ref=${encodeURIComponent(ref)}&style=light&accent=ff6600`);
  assert.equal(card.status, 200);
  assert.match(card.text, /AGENT PARROT/);
  assert.match((await ada.req('/me')).text, /Your agents/);
  assert.ok(!(await ada.req('/me')).text.includes('looks like yours'), 'no longer offered once claimed');

  // The free basic check, and its time limit.
  r = await ada.req('/claim/check', { method: 'POST', form: { ref } });
  assert.equal(r.location, `/claim?ref=${encodeURIComponent(ref)}&claim=checked`);
  assert.match((await ada.req(r.location)).text, /<b>Down<\/b>/);
  assert.match((await ada.req('/claim/check', { method: 'POST', form: { ref } })).location, /claim=slow/);
  assert.match((await visitor.req(`/badge.svg?ref=${encodeURIComponent(ref)}`)).text, /Claimed · Down/);

  // One owner: Bob can't take it, and can't run its check.
  const bob = await s.member('bob');
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref, method: 'code' } })).location, /claim=taken/);
  assert.match((await bob.req('/claim/check', { method: 'POST', form: { ref } })).location, /claim=notyours/);
  assert.match((await bob.req(`/claim?ref=${encodeURIComponent(ref)}`)).text, /Wrong%20claim/);

  // A website listing: GitHub doesn't prove it, the code on the registry-checked domain does.
  const acme = 'mcp:com.acme/search';
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref: acme, method: 'github' } })).location, /claim=github/);
  page = await bob.req(`/claim?ref=${encodeURIComponent(acme)}`);
  assert.match(page.text, /https:\/\/acme\.com\/\.well-known\/agent-parrot\.txt/);
  assert.match(page.text, /agent-parrot\.txt<\/code> at the top of/);
  const token = claimToken(config.sessionSecret, 'github:bob', acme);
  assert.ok(page.text.includes(token));
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref: acme, method: 'code' } })).location, /claim=notfound/);
  // Ada's code doesn't work for Bob.
  s.files.set('https://acme.com/.well-known/agent-parrot.txt', claimToken(config.sessionSecret, 'github:ada', acme));
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref: acme, method: 'code' } })).location, /claim=notfound/);
  s.files.set('https://raw.githubusercontent.com/acme/search/HEAD/agent-parrot.txt', `hello\n${token}\n`);
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref: acme, method: 'code' } })).location, /claim=claimed/);
  assert.equal((await s.db.claims.get(acme)).method, 'repo');
  assert.ok(s.fetched.every((u) => !u.includes('github.com/acme/search/')), 'repo files are read from raw.githubusercontent.com only');

  // The organiser sees and removes claims; owners can give one up.
  assert.equal((await visitor.req('/admin/claims')).status, 401);
  page = await visitor.req('/admin/claims', { headers: admin });
  assert.match(page.text, /mcp:com\.acme\/search/);
  assert.match(page.text, /bob@example\.com/);
  await visitor.req('/admin/claims/remove', { method: 'POST', form: { ref: acme }, headers: admin });
  assert.equal(await s.db.claims.get(acme), undefined);
  assert.match((await ada.req('/claim/release', { method: 'POST', form: { ref } })).location, /claim=released/);
  assert.equal(await s.db.claims.get(ref), undefined);
  assert.match((await visitor.req('/listed/mcp/io.github.ada/weather')).text, /Is this yours\? Claim it/);
});

test('a Polly Tested agent is claimed on its own page and its badge shows the grade', async (t) => {
  const s = await start();
  t.after(s.close);
  const cf = agentById('cheap-first');
  const rob = await s.member('robd');
  assert.match((await rob.req('/claim', { method: 'POST', form: { ref: 'cheap-first', method: 'github' } })).location, /claim=claimed/);
  const visitor = s.client();
  assert.match((await visitor.req('/agents/cheap-first')).text, /✓ Claimed by its maker/);
  assert.match((await visitor.req('/agents/cloudflare-docs-mcp')).text, /Is this yours\? Claim it/);
  assert.match((await visitor.req('/badge.svg?ref=cheap-first')).text, new RegExp(`Polly Tested · ${cf.grade} · Squawk ${cf.score}`));
  assert.match((await rob.req('/claim?ref=cheap-first')).text, /Get retested/);
  // Someone else's GitHub account can't claim it.
  const ada = await s.member('ada');
  assert.match((await ada.req('/claim', { method: 'POST', form: { ref: 'cloudflare-docs-mcp', method: 'github' } })).location, /claim=github|claim=taken/);
});

test('GET /claim with no listing is a public landing page, and search leads into the claim flow', async (t) => {
  const s = await start();
  t.after(s.close);
  const visitor = s.client();
  const page = await visitor.req('/claim');
  assert.equal(page.status, 200);
  assert.match(page.cache, /public/);
  assert.match(page.text, /<title>Claim your listing · Agent Parrot<\/title>/);
  assert.match(page.text, /<meta name="description" content="Claim your agent on Agent Parrot\./);
  assert.match(page.text, /<link rel="canonical" href="http:\/\/localhost\/claim">/);
  assert.match(page.text, /<meta property="og:title" content="Claim your listing">/);
  assert.match(page.text, /<meta property="og:description" content="Claim your agent on Agent Parrot\./);
  assert.match(page.text, /<meta property="og:url" content="http:\/\/localhost\/claim">/);
  assert.match(page.text, /<h1>Claim your agent<\/h1>/);
  assert.match(page.text, /Claimed by its maker/);
  assert.match(page.text, /you can set its description, website and logo yourself/);
  assert.match(page.text, /A badge/);
  assert.match(page.text, /href="\/peek"/);
  assert.match(page.text, /Polly Peek/);
  assert.match(page.text, /Get Polly Tested/);
  assert.match(page.text, /href="\/signin\?next=%2Fclaim">Sign in to claim</);
  assert.match(page.text, /href="\/signup\?next=%2Fclaim">Sign up free</);
  assert.match(page.text, /<form method="get" action="\/claim" class="listed-search"/);
  assert.doesNotMatch(page.text, /Prove it&#39;s yours|Prove it's yours/, 'the per-listing proof form stays on ?ref=');

  const weather = await visitor.req('/claim?q=weather');
  assert.equal(weather.status, 200);
  assert.match(weather.text, /href="\/claim\?ref=mcp%3Aio\.github\.ada%2Fweather"/);
  assert.ok(weather.text.includes(`href="/signin?next=${encodeURIComponent('/claim?q=weather')}"`));
  assert.match(weather.text, /Claim it/);
  assert.match(weather.text, /<link rel="canonical" href="http:\/\/localhost\/claim">/, 'a search keeps the landing page as the canonical address');

  const dw = await visitor.req('/claim?q=Cloudflare%20Docs');
  assert.match(dw.text, /href="\/claim\?ref=cloudflare-docs-mcp"/);
  assert.match(dw.text, /Polly Tested/);

  const nasty = await visitor.req('/claim?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
  assert.equal(nasty.status, 200);
  assert.doesNotMatch(nasty.text, /<script>alert\(1\)<\/script>/);
  assert.match(nasty.text, /No agents match/);

  const known = await visitor.req('/claim?ref=mcp:io.github.ada/weather');
  assert.match(known.text, /Sign in to claim/);
  assert.ok(known.text.includes(`href="/signin?next=${encodeURIComponent('/claim?ref=mcp%3Aio.github.ada%2Fweather')}"`));
  assert.doesNotMatch(known.text, /Find your listing/, 'a real ref still opens that agent');
  assert.match(known.cache, /no-store/);

  const ada = await s.member('ada');
  const mine = await ada.req('/claim');
  assert.match(mine.text, /We found an agent that looks like yours/);
  assert.match(mine.text, /href="\/claim\?ref=mcp%3Aio\.github\.ada%2Fweather"/);
  assert.doesNotMatch(mine.text, /Sign in to claim/);
  assert.match(mine.cache, /private, no-store/);

  const robots = await visitor.req('/robots.txt');
  assert.match(robots.text, /^Disallow: \/claim\?$/m);
  assert.doesNotMatch(robots.text, /^Disallow: \/claim$/m);
  const map = await visitor.req('/sitemap-pages.xml');
  assert.match(map.text, /<loc>http:\/\/localhost\/claim<\/loc>/);
});

test('only the member who claimed a tested agent (and admin) can open its findings report', async (t) => {
  const s = await start();
  t.after(s.close);
  const visitor = s.client();
  const before = await visitor.req('/agents/cheap-first/findings');
  assert.equal(before.status, 403);
  assert.match(before.text, /Claim it/);
  const rob = await s.member('robd');
  await rob.req('/claim', { method: 'POST', form: { ref: 'cheap-first', method: 'github' } });
  const mine = await rob.req('/agents/cheap-first/findings');
  assert.equal(mine.status, 200);
  assert.match(mine.text, /Only you can see this page/);
  assert.match(mine.cache, /no-store/);
  const ada = await s.member('ada');
  const theirs = await ada.req('/agents/cheap-first/findings');
  assert.equal(theirs.status, 403);
  assert.match(theirs.text, /Only the member who claimed this agent/);
  assert.equal((await visitor.req('/admin/findings/cloudflare-docs-mcp')).status, 401);
  assert.match((await visitor.req('/admin/findings/cloudflare-docs-mcp', { headers: admin })).text, /Findings report/);
  assert.equal((await visitor.req('/agents/nobody/findings')).status, 404);
  assert.match((await visitor.req('/agents/cheap-first')).text, /See your findings report/);
});

test('owners get one email when their claimed agent goes down, and can switch it off', async (t) => {
  const s = await start();
  t.after(s.close);
  const ref = 'mcp:io.github.ada/weather';
  const ada = await s.member('ada');
  await ada.req('/claim', { method: 'POST', form: { ref, method: 'github' } });
  let page = await ada.req(`/claim?ref=${encodeURIComponent(ref)}`);
  assert.match(page.text, /Down alerts/);
  assert.match(page.text, /ada@example\.com/);

  const sent = [];
  const sendEmail = async (msg) => sent.push(msg);
  const down = [{ ref, name: 'weather', up: false, note: 'Answered 503' }, { ref: 'mcp:com.acme/search', name: 'search', up: false }];
  assert.deepEqual(await sendClaimAlerts({ db: s.db, config, sendEmail, changes: down }), { sent: 1, skipped: 0 }, 'only claimed agents');
  assert.equal(sent[0].to, 'ada@example.com');
  assert.match(sent[0].subject, /stopped answering/);
  assert.match(sent[0].text, /Answered 503/);
  assert.ok(sent[0].headers['List-Unsubscribe']);
  assert.deepEqual(await sendClaimAlerts({ db: s.db, config, sendEmail, changes: down }), { sent: 0, skipped: 0 }, 'at most one a day');
  assert.deepEqual(await sendClaimAlerts({ db: s.db, config, sendEmail: null, changes: down }), { sent: 0 }, 'no email set up, nothing sent');

  // The stop link: a page with one button, then off.
  const stop = new URL(/Stop these emails: (\S+)/.exec(sent[0].text)[1]);
  const visitor = s.client();
  assert.equal((await visitor.req(`/claim/alerts/stop?ref=${encodeURIComponent(ref)}&m=github:ada&t=wrong`)).status, 400);
  page = await visitor.req(stop.pathname + stop.search);
  assert.match(page.text, /Yes, stop these emails/);
  page = await visitor.req(stop.pathname + stop.search, { method: 'POST' });
  assert.match(page.text, /Alerts stopped/);
  assert.equal((await s.db.claims.get(ref)).alerts, false);

  // The owner switches them back on; nobody else can.
  const bob = await s.member('bob');
  assert.match((await bob.req('/claim/alerts', { method: 'POST', form: { ref, on: 'yes' } })).location, /claim=notyours/);
  assert.equal((await s.db.claims.get(ref)).alerts, false);
  assert.match((await ada.req('/claim/alerts', { method: 'POST', form: { ref, on: 'yes' } })).location, /claim=alertson/);
  assert.equal((await s.db.claims.get(ref)).alerts, true);
});

test('owner edits are plain text and https links only', () => {
  assert.deepEqual(cleanEdits({ description: '  Weather   for\nships ', website: 'https://ada.example', logo: '' }), { edits: { description: 'Weather for ships', website: 'https://ada.example/' } });
  assert.deepEqual(cleanEdits({}), { edits: null }, 'all empty goes back to what the directory says');
  assert.deepEqual(cleanEdits({ website: 'javascript:alert(1)' }), { error: 'website' });
  assert.deepEqual(cleanEdits({ logo: 'http://ada.example/logo.png' }), { error: 'logo' });
  assert.deepEqual(cleanEdits({ description: 'x'.repeat(301) }), { error: 'description' });
  const row = { name: 'Weather', description: 'old', url: 'https://old.example' };
  assert.equal(withOwnerEdits(row, null), row);
  assert.deepEqual(withOwnerEdits(row, { description: 'new' }), { ...row, description: 'new', owner_logo: null, owner_edited: true });
});

test('the owner edits their listing; nobody else can', async (t) => {
  const s = await start();
  t.after(s.close);
  const ref = 'mcp:io.github.ada/weather';
  const ada = await s.member('ada');
  await ada.req('/claim', { method: 'POST', form: { ref, method: 'github' } });
  assert.match((await ada.req(`/claim?ref=${encodeURIComponent(ref)}`)).text, /Edit your listing/);

  const bob = await s.member('bob');
  assert.match((await bob.req('/claim/edit', { method: 'POST', form: { ref, description: 'Hijacked' } })).location, /claim=notyours/);
  assert.match((await ada.req('/claim/edit', { method: 'POST', form: { ref, website: 'ftp://x' } })).location, /claim=badwebsite/);
  const saved = await ada.req('/claim/edit', { method: 'POST', form: { ref, description: 'Forecasts for <sailors>', website: 'https://ada.example', logo: 'https://ada.example/logo.png' } });
  assert.match(saved.location, /claim=edited/);

  const visitor = s.client();
  let page = await visitor.req('/listed/mcp/io.github.ada/weather');
  assert.match(page.text, /Forecasts for &lt;sailors&gt;/);
  assert.match(page.text, /Description and links from its maker/);
  assert.match(page.text, /href="https:\/\/ada\.example\/"/);
  assert.match(page.text, /class="agent-avatar xl" src="https:\/\/ada\.example\/logo\.png"/);
  page = await visitor.req('/listed?q=weather');
  assert.match(page.text, /Forecasts for &lt;sailors&gt;/);

  // Rob can clear them, and the directory's words come back.
  await visitor.req('/admin/claims/clear-edits', { method: 'POST', form: { ref }, headers: admin });
  page = await visitor.req('/listed/mcp/io.github.ada/weather');
  assert.doesNotMatch(page.text, /Forecasts for/);
});

test('claims follow a listing to its tested agent, and lapse 30 days after the proof goes', async (t) => {
  const s = await start();
  t.after(s.close);
  const sent = [];
  const sendEmail = async (msg) => sent.push(msg);
  const upkeep = (opts = {}) => claimUpkeep({ db: s.db, config, sendEmail, fetchFn: async (u) => {
    const text = s.files.get(String(u));
    return text ? new Response(text, { status: 200 }) : new Response('nope', { status: 404 });
  }, lookup: publicLookup, everyDays: 0, ...opts });

  // Bob claimed acme's search with a code in its repo.
  const acme = 'mcp:com.acme/search';
  const raw = 'https://raw.githubusercontent.com/acme/search/HEAD/agent-parrot.txt';
  const bob = await s.member('bob');
  s.files.set(raw, claimToken(config.sessionSecret, 'github:bob', acme));
  assert.match((await bob.req('/claim', { method: 'POST', form: { ref: acme, method: 'code' } })).location, /claim=claimed/);
  // Ada claimed hers by GitHub sign-in, which still matches.
  const ada = await s.member('ada');
  await ada.req('/claim', { method: 'POST', form: { ref: 'mcp:io.github.ada/weather', method: 'github' } });

  assert.deepEqual(await upkeep(), { moved: 0, checked: 2, missing: 0, lapsed: 0 });
  assert.equal(sent.length, 0);

  // The code is taken down: one email, the claim stays.
  s.files.delete(raw);
  assert.deepEqual(await upkeep(), { moved: 0, checked: 2, missing: 1, lapsed: 0 });
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /still yours/);
  assert.equal(sent[0].to, 'bob@example.com');
  assert.ok((await s.db.claims.get(acme)).proof_missing_since);
  await upkeep();
  assert.equal(sent.length, 1, 'no second warning');
  assert.ok(await s.db.claims.get(acme), 'still claimed within 30 days');

  // Put back in time: the clock resets.
  s.files.set(raw, claimToken(config.sessionSecret, 'github:bob', acme));
  await upkeep();
  assert.equal((await s.db.claims.get(acme)).proof_missing_since, null);

  // Gone again for more than 30 days: the claim lapses.
  s.files.delete(raw);
  await upkeep();
  const later = new Date(Date.now() + 31 * 864e5);
  assert.deepEqual(await upkeep({ now: () => later }), { moved: 0, checked: 2, missing: 1, lapsed: 1 });
  assert.ok(!(await s.db.claims.get(acme)), 'lapsed');
  assert.match(sent.at(-1).subject, /has lapsed/);
  assert.ok(await s.db.claims.get('mcp:io.github.ada/weather'), 'a claim whose proof is there is untouched');
});

test('a claim on a listing moves to the tested agent it is matched to', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.member('robd');
  // A claim made while the listing was not yet matched (saved straight in, as the old listing ref).
  await s.db.claims.save('mcp:io.github.robd-hub/cheap-first', 'github:robd', 'github', 'GitHub sign-in as robd-hub');
  await s.db.listed.save(prepare([fromMcp(mcp('io.github.robd-hub/cheap-first'))]));
  const report = await claimUpkeep({ db: s.db, config, fetchFn: async () => new Response('', { status: 404 }), lookup: publicLookup, everyDays: 0 });
  assert.equal(report.moved, 1);
  const claim = await s.db.claims.get('cheap-first');
  assert.equal(claim.member_id, 'github:robd');
  assert.equal(claim.original_ref, 'mcp:io.github.robd-hub/cheap-first');
  assert.equal(report.lapsed + report.missing, 0, 'the GitHub proof still holds for the tested agent');
});

// A test wallet: signs like a browser wallet's personal_sign.
const hexOf = (b) => Buffer.from(b).toString('hex');
const testWallet = (seed) => {
  const key = keccak_256(new TextEncoder().encode(seed));
  const address = `0x${hexOf(keccak_256(secp256k1.getPublicKey(key, false).slice(1)).slice(-20))}`;
  const sign = (message) => {
    const text = new TextEncoder().encode(message);
    const hash = keccak_256(new Uint8Array([...new TextEncoder().encode(`\x19Ethereum Signed Message:\n${text.length}`), ...text]));
    const sig = secp256k1.sign(hash, key);
    return `0x${sig.toCompactHex()}${(27 + sig.recovery).toString(16)}`;
  };
  return { address, sign };
};

test('wallet signatures are checked the way Ethereum wallets make them', () => {
  const w = testWallet('owner');
  assert.equal(recoverSigner('hello', w.sign('hello')), w.address);
  assert.notEqual(recoverSigner('hello!', w.sign('hello')), w.address, 'a different message gives a different signer');
  assert.equal(recoverSigner('hello', 'not a signature'), null);
  assert.equal(recoverSigner('hello', `0x${'00'.repeat(65)}`), null);
});

test('a signed-out ERC-8004 claim page explains the owner-wallet proof', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.db.listed.save(prepare([fromErc8004({ agentId: '7', owner: '0x1111111111111111111111111111111111111111', registrationFile: { name: 'Swapper', description: 'Swaps tokens', a2aEndpoint: 'https://swap.example/a2a', active: true } }, ERC8004_CHAINS.base)]));
  const visitor = s.client();
  const chain = await visitor.req('/claim?ref=erc8004:8453:7');
  assert.equal(chain.status, 200);
  assert.match(chain.text, /On-chain \(ERC-8004\) agents are claimed by signing in and signing with the owner wallet/);
  assert.doesNotMatch(chain.text, /MCP Registry under your GitHub name/);
  assert.ok(chain.text.includes(`href="/signin?next=${encodeURIComponent('/claim?ref=erc8004%3A8453%3A7')}"`));
  const mcp = await visitor.req('/claim?ref=mcp:io.github.ada/weather');
  assert.match(mcp.text, /if your agent is in the MCP Registry under your GitHub name, signing in with GitHub is all it takes/);
  assert.doesNotMatch(mcp.text, /owner wallet/);
  assert.ok(mcp.text.includes(`href="/signin?next=${encodeURIComponent('/claim?ref=mcp%3Aio.github.ada%2Fweather')}"`));
});

test('signing in from a claim page returns the maker to that listing', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.db.listed.save(prepare([fromErc8004({ agentId: '7', owner: '0x1111111111111111111111111111111111111111', registrationFile: { name: 'Swapper', description: 'Swaps tokens', a2aEndpoint: 'https://swap.example/a2a', active: true } }, ERC8004_CHAINS.base)]));

  const signInAndJoin = async (client, who, claimPath) => {
    const page = await client.req(claimPath);
    const href = page.text.match(/href="(\/signin\?next=[^"]+)">Sign in to claim</)[1].replace(/&amp;/g, '&');
    await client.req(href);
    const go = await client.req('/auth/github');
    const back = await client.req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    assert.equal(back.location, '/join');
    assert.equal((await client.req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } })).location, claimPath);
    const claimed = await client.req(claimPath);
    assert.doesNotMatch(claimed.text, /Sign in to claim/);
    return claimed;
  };

  const mcpPath = `/claim?ref=${encodeURIComponent('mcp:io.github.ada/weather')}`;
  const mcp = await signInAndJoin(s.client(), 'ada', mcpPath);
  assert.match(mcp.text, /Claim it now/);

  const chainPath = `/claim?ref=${encodeURIComponent('erc8004:8453:7')}`;
  const chain = await signInAndJoin(s.client(), 'bob', chainPath);
  assert.match(chain.text, /Sign with my wallet/);
});

test('the owner wallet claims an ERC-8004 agent by signing; other wallets and replays fail', async (t) => {
  const s = await start();
  t.after(s.close);
  const owner = testWallet('owner');
  const stranger = testWallet('stranger');
  await s.db.listed.save(prepare([fromErc8004({ agentId: '7', owner: owner.address, registrationFile: { name: 'Swapper', description: 'Swaps tokens', a2aEndpoint: 'https://swap.example/a2a', active: true } }, ERC8004_CHAINS.base)]));
  const ref = 'erc8004:8453:7';
  const ada = await s.member('ada');
  const page = await ada.req(`/claim?ref=${encodeURIComponent(ref)}`);
  assert.match(page.text, /Sign with my wallet/);
  assert.ok(page.text.includes(owner.address));
  assert.match(page.text, /claim-wallet\.js/);

  const message = walletMessage(ref, 'github:ada', claimToken(config.sessionSecret, 'github:ada', ref));
  assert.match((await ada.req('/claim', { method: 'POST', form: { ref, method: 'wallet', signature: stranger.sign(message) } })).location, /claim=wallet/);
  const bobsMessage = walletMessage(ref, 'github:bob', claimToken(config.sessionSecret, 'github:bob', ref));
  assert.match((await ada.req('/claim', { method: 'POST', form: { ref, method: 'wallet', signature: owner.sign(bobsMessage) } })).location, /claim=wallet/, "a signature made for someone else's claim doesn't work");
  assert.match((await ada.req('/claim', { method: 'POST', form: { ref, method: 'wallet', signature: owner.sign(message) } })).location, /claim=claimed/);
  const claim = await s.db.claims.get(ref);
  assert.equal(claim.method, 'wallet');
  assert.equal(claim.proof, `Signed by ${owner.address}`);

  // The weekly recheck holds while the same wallet owns the agent.
  const report = await claimUpkeep({ db: s.db, config, fetchFn: async () => new Response('', { status: 404 }), lookup: publicLookup, everyDays: 0 });
  assert.equal(report.missing, 0);
});
