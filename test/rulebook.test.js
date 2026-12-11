import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { RULEBOOK, CURRENT_RULEBOOK, rulebookFor, versionLink, allRatingActions, underReview, kindOf } from '../src/rulebook.js';
import { ratingActionsJson } from '../src/rulebook-views.js';
import { isDisallowed } from '../src/crawlers.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {}, contactEmail: 'polly@example.com' };

async function start(t) {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], sendEmail: async () => {} }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path) => { const res = await fetch(base + path); return { status: res.status, text: await res.text(), type: res.headers.get('content-type') }; };
}

test('the rulebook is in date order and picks the version in force on a date', () => {
  const dates = RULEBOOK.map((v) => v.from);
  assert.deepEqual([...dates].sort(), dates);
  assert.equal(rulebookFor('2026-11-04T12:00:00Z').version, '1.0');
  assert.equal(rulebookFor('2026-12-01T23:00:00Z').version, '2.1');
  assert.equal(rulebookFor('2026-12-02').version, '3.0');
  // 3.2 and 3.3 both start on 11 Dec 2026; runs that day carry their own stamp, so the date alone gives the later one.
  assert.equal(rulebookFor('2026-12-11').version, '3.3');
  assert.equal(rulebookFor('2026-12-12').version, '3.4');
  assert.equal(rulebookFor('2031-01-01').version, CURRENT_RULEBOOK.version);
  assert.equal(versionLink('3.1'), '/rulebook#v3-1');
});

test('every test of every agent is one rating action, newest first, with a rulebook version', () => {
  const agents = allAgents();
  const acts = allRatingActions(agents);
  const tests = agents.reduce((n, a) => n + (a.history ?? []).filter((h) => Number.isFinite(h.score) && h.grade).length, 0);
  assert.equal(acts.length, tests);
  for (let i = 1; i < acts.length; i++) assert.ok(acts[i - 1].date >= acts[i].date);
  const versions = new Set(RULEBOOK.map((v) => v.version));
  for (const a of acts) assert.ok(versions.has(a.rulebook), `${a.agentId} ${a.date} has a known version`);
  assert.equal(acts.filter((a) => a.kind === 'first').length, agents.filter((a) => a.history?.length).length);
});

test('a stamped run keeps its own rulebook version; others go by date', () => {
  const agent = { id: 'x', name: 'X', history: [
    { date: '2026-11-10T00:00:00Z', score: 70, grade: 'C' },
    { date: '2026-12-12T00:00:00Z', score: 91, grade: 'A', rulebook: '9.9' }] };
  const [newest, oldest] = allRatingActions([agent]);
  assert.equal(newest.rulebook, '9.9');
  assert.equal(newest.kind, 'upgraded');
  assert.equal(oldest.rulebook, '1.0');
  assert.equal(oldest.kind, 'first');
  assert.equal(kindOf('Downgraded to C'), 'downgraded');
  assert.equal(kindOf('Kept at B'), 'kept');
});

test('an A from the short test is under review, with the reason', () => {
  const now = Date.parse('2026-12-11T00:00:00Z');
  const a = { id: 'a', name: 'Short A', grade: 'A', gradedAt: '2026-12-01T00:00:00Z', tasks: [{}, {}, {}], history: [{ date: '2026-12-01T00:00:00Z', score: 95, grade: 'A' }] };
  const r = underReview([a], now);
  assert.equal(r.length, 1);
  assert.match(r[0].reason, /full/);
});

test('/rulebook lists every version, the independence rules and appeals', async (t) => {
  const get = await start(t);
  const { status, text } = await get('/rulebook');
  assert.equal(status, 200);
  for (const v of RULEBOOK) assert.match(text, new RegExp(`id="v${v.version.replace('.', '-')}"`));
  assert.match(text, /Independence rules/);
  assert.match(text, /Paying buys a test, never a result/);
  assert.match(text, /Appeals and corrections/);
  assert.match(text, /polly@example\.com/);
});

test('/rating-actions shows the log, filters by kind, and the JSON matches', async (t) => {
  const get = await start(t);
  const all = await get('/rating-actions');
  assert.equal(all.status, 200);
  assert.match(all.text, /Rating actions/);
  assert.match(all.text, /href="\/rulebook#v\d+-\d+"/);
  const first = await get('/rating-actions?kind=first');
  assert.equal(first.status, 200);
  assert.doesNotMatch(first.text.split('id="log"')[1], /Downgraded to/);
  const json = await get('/api/rating-actions.json');
  assert.equal(json.status, 200);
  const body = JSON.parse(json.text);
  assert.deepEqual(body, JSON.parse(JSON.stringify(ratingActionsJson({ agents: allAgents() }))));
  assert.equal(body.rulebook.current, CURRENT_RULEBOOK.version);
  assert.ok(body.actions.some((a) => a.ownAgent), 'our own agent is disclosed');
});

test('agent pages name the rulebook version of each test, and crawlers may read the JSON', async (t) => {
  const get = await start(t);
  const { text } = await get('/agents/cheap-first');
  assert.match(text, /<th>Rules<\/th>/);
  assert.match(text, /href="\/rulebook#v\d+-\d+"/);
  assert.equal(isDisallowed('/api/rating-actions.json'), false);
});
