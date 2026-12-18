import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { BATCH_PEEK_DAYS } from '../src/batch-peeks.js';
import { isDisallowed } from '../src/crawlers.js';
import { noticeText } from '../src/notices.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const [STRONG, DATE] = Object.entries(DATA.servers)[0];
const SOON = new Date(Date.parse(`${DATE}T00:00:00Z`) + 4 * 864e5);
const LATER = new Date(Date.parse(`${DATE}T00:00:00Z`) + (BATCH_PEEK_DAYS + 1) * 864e5);
const WEAK = 'com.aave/mcp'; // Peeked, not Strong: never named

async function start(now) {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => now });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  return { get: (path) => fetch(base + path), close: () => server.close() };
}

test('the Peeks feed lists current Strong servers only, with badge, listing and credit', async () => {
  const s = await start(SOON);
  try {
    const res = await s.get('/api/v2/peeks.json');
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const body = await res.json();
    assert.equal(body.count, body.servers.length);
    assert.ok(body.count > 0 && body.count <= DATA.strong);
    const one = body.servers.find((x) => x.mcp === STRONG);
    assert.equal(one.result, 'strong');
    assert.equal(one.grade, null, 'a Peek is never a grade');
    assert.equal(one.peekedOn, DATE);
    assert.match(one.badge, /\/peeked-strong\.svg\?mcp=/);
    assert.match(one.readme, /^\[!\[Peeked Strong by Polly, Agent Parrot\]\(/);
    assert.match(body.about.what, /not a grade/);
    assert.ok(!body.servers.some((x) => x.mcp === WEAK));

    const yes = await (await s.get(`/api/v2/peeks/lookup?mcp=${encodeURIComponent(STRONG)}`)).json();
    assert.equal(yes.peeked, true);
    const no = await (await s.get(`/api/v2/peeks/lookup?mcp=${encodeURIComponent(WEAK)}`)).json();
    assert.equal(no.peeked, false);
    assert.match(no.note, /says nothing either way/);
    assert.equal((await s.get('/api/v2/peeks/lookup')).status, 400);

    const v2 = await (await s.get(`/api/v2/grades/lookup?mcp=${encodeURIComponent(STRONG)}`)).json();
    assert.equal(v2.graded, false);
    assert.equal(v2.peek.result, 'strong', 'the grades lookup carries the Peek mark for ungraded servers');
    const v2weak = await (await s.get(`/api/v2/grades/lookup?mcp=${encodeURIComponent(WEAK)}`)).json();
    assert.equal(v2weak.peek, undefined);
  } finally { s.close(); }
});

test('the Peeked Strong badge shows the date, then goes grey; other servers get a neutral badge', async () => {
  const s = await start(SOON);
  try {
    const svg = await (await s.get(`/peeked-strong.svg?mcp=${encodeURIComponent(STRONG)}&style=flat`)).text();
    assert.match(svg, /Peeked Strong · /);
    assert.ok(!/grade [A-F]|Squawk/i.test(svg));
    const bandOf = (band) => Object.entries(DATA.bands).find(([, b]) => b === band)[0];
    const weak = await (await s.get(`/peeked-strong.svg?mcp=${encodeURIComponent(WEAK)}`)).text();
    assert.match(weak, /Peeked · Weak/);
    assert.doesNotMatch(weak, /Not Peeked yet/);
    assert.doesNotMatch(weak, /grade [A-F]|Squawk/i);
    const mixed = await (await s.get(`/peeked-strong.svg?mcp=${encodeURIComponent(bandOf('mixed'))}`)).text();
    assert.match(mixed, /Peeked · Mixed/);
    const missed = await (await s.get(`/peeked-strong.svg?mcp=${encodeURIComponent(bandOf('couldnt-check'))}`)).text();
    assert.match(missed, /Peeked · Couldn&#39;t check/);
    const none = await (await s.get('/peeked-strong.svg?mcp=com.example/never-peeked')).text();
    assert.match(none, /Not Peeked yet/);
    assert.doesNotMatch(none, /Peeked ·/);
  } finally { s.close(); }
  const late = await start(LATER);
  try {
    assert.match(await (await late.get(`/peeked-strong.svg?mcp=${encodeURIComponent(STRONG)}`)).text(), /Peek out of date/);
    const oldWeak = await (await late.get(`/peeked-strong.svg?mcp=${encodeURIComponent(WEAK)}`)).text();
    assert.match(oldWeak, /Peek out of date/);
    assert.doesNotMatch(oldWeak, /Not Peeked yet/);
    assert.equal((await (await late.get('/api/v2/peeks.json')).json()).servers.some((x) => x.mcp === STRONG), false);
  } finally { late.close(); }
});

test('directory bots may read the Peeks feed, and the owner notice carries the README badge', () => {
  assert.equal(isDisallowed('/api/v2/peeks.json'), false);
  assert.equal(isDisallowed('/api/v2/peeks/lookup'), false);
  const n = noticeText({ name: 'Strong One', sourceId: 'com.example/strong', peekedOn: '11 Dec 2026', baseUrl: 'https://agentparrot.app', stop: 'https://x/stop', postal: 'PO Box 1' });
  assert.match(n.body, /\[!\[Peeked Strong by Polly, Agent Parrot\]\(https:\/\/agentparrot\.app\/peeked-strong\.svg\?mcp=com\.example%2Fstrong\)\]\(https:\/\/agentparrot\.app\/listed\/mcp\/com\.example\/strong\?from=badge\)/);
  assert.match(n.body, /PO Box 1$/);
});
