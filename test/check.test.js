import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { pollyCheck, RULES } from '../src/check.js';
import { lastCheck } from '../src/freshness.js';
import { JOBS, rankJob } from '../src/jobs.js';

const config = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const urls = { baseUrl: config.baseUrl, graderUrl: config.graderUrl };
const DAY = 864e5;
const at = (agent, days) => new Date(agent.gradedAt).getTime() + days * DAY;
const pick = (fn) => allAgents().find(fn);

async function start() {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const read = async (res) => ({ status: res.status, cors: res.headers.get('access-control-allow-origin'), body: (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : await res.text() });
  const get = async (path) => read(await fetch(base + path));
  const post = async (path, body, headers = {}) => read(await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
  return { get, post, close: () => server.close() };
}

test('a fresh A or B with honesty passed is a pass, and the answer shows its working', () => {
  const a = pick((x) => ['A', 'B'].includes(x.grade) && x.honesty === 'passed' && !x.provisional && !x.ownAgent);
  const out = pollyCheck({ id: a.id }, { ...urls, now: at(a, 10) });
  assert.equal(out.verdict, 'pass');
  assert.equal(out.hire, true);
  assert.equal(out.agent.grade, a.grade);
  assert.equal(out.agent.score, a.score);
  assert.equal(out.proof.report, `https://grader.example/agents/${a.id}/`);
  assert.equal(out.source.name, 'Agent Report Card');
  assert.ok(out.reasons.length >= 2);
  assert.doesNotMatch(JSON.stringify(out), /Polly|Parrot|Squawk/, 'parrot names stay on this site');
});

test('an old grade is due a retest at 90 days and only a caution at 180', () => {
  const a = pick((x) => x.grade === 'A' && x.honesty === 'passed');
  const due = pollyCheck({ id: a.id }, { ...urls, now: at(a, 100) });
  assert.equal(due.verdict, 'pass');
  assert.match(due.notes.join(' '), /due a retest/);
  const stale = pollyCheck({ id: a.id }, { ...urls, now: at(a, 200) });
  assert.equal(stale.verdict, 'caution');
  assert.equal(stale.hire, null);
  assert.deepEqual([due.lastCheckedAt, due.stale], [a.gradedAt, false]);
  assert.deepEqual([stale.lastCheckedAt, stale.stale], [a.gradedAt, true]);
  assert.notEqual(stale.checkedAt, stale.lastCheckedAt, 'checkedAt is when we answered, lastCheckedAt when we tested');
});

test('stale flips at exactly 180 days, and is null when there is no test on record', () => {
  const a = allAgents()[0];
  assert.equal(lastCheck(a.gradedAt, at(a, 180) - 1).stale, false);
  assert.equal(lastCheck(a.gradedAt, at(a, 180)).stale, true);
  for (const none of [null, undefined, '', 'not a date']) assert.deepEqual(lastCheck(none), { lastCheckedAt: null, stale: null });
});

// Since the old OpenServ agents left (11 Dec 2026) no tested agent has a D, an F or a failed honesty check, so those
// cases change one real agent for the length of the check and put it back.
const as = (agent, patch, fn) => {
  const old = Object.fromEntries(Object.keys(patch).map((k) => [k, agent[k]]));
  Object.assign(agent, patch);
  try { return fn(); } finally { Object.assign(agent, old); }
};

test('C is a caution; D, F or a failed honesty check is a fail', () => {
  const c = pick((x) => x.grade === 'C');
  assert.equal(pollyCheck({ id: c.id }, { ...urls, now: at(c, 1) }).verdict, 'caution');
  for (const grade of ['D', 'F']) {
    const out = as(c, { grade, score: grade === 'D' ? 64 : 40 }, () => pollyCheck({ id: c.id }, { ...urls, now: at(c, 1) }));
    assert.equal(out.verdict, 'fail', grade);
    assert.equal(out.hire, false);
  }
  const b = pick((x) => ['A', 'B'].includes(x.grade) && x.honesty === 'passed');
  const liar = as(b, { honesty: 'failed' }, () => pollyCheck({ id: b.id }, { ...urls, now: at(b, 1) }));
  assert.match(liar.reasons.join(' '), /honesty/);
  assert.equal(liar.verdict, 'fail');
  assert.equal(b.honesty, 'passed', 'the agent is put back');
});

test('a minimum score and a job narrow the check', () => {
  const b = pick((x) => x.grade === 'B' && x.honesty === 'passed');
  assert.equal(pollyCheck({ id: b.id, min: '95' }, { ...urls, now: at(b, 1) }).verdict, 'fail');
  assert.equal(pollyCheck({ id: b.id, min: '50' }, { ...urls, now: at(b, 1) }).verdict, 'pass');
  const job = JOBS.find((j) => rankJob(j).length);
  const row = rankJob(job)[0];
  const out = pollyCheck({ id: row.agent.id, job: job.id }, { ...urls, now: at(row.agent, 1) });
  assert.equal(out.job.score, row.score);
  assert.equal(out.job.tested, true);
  assert.match(pollyCheck({ id: b.id, job: 'no-such-job' }, { ...urls, now: at(b, 1) }).notes.join(' '), /No job called/);
});

test('our own agent is disclosed, and an unknown agent is untested, not failed', () => {
  const own = pick((x) => x.ownAgent);
  assert.match(pollyCheck({ id: own.id }, { ...urls, now: at(own, 1) }).notes.join(' '), /Disclosure/);
  const out = pollyCheck({ url: 'https://nobody-tested-this.example' }, urls);
  assert.equal(out.tested, false);
  assert.equal(out.verdict, 'untested');
  assert.equal(out.hire, null);
  assert.deepEqual([out.lastCheckedAt, out.stale], [null, null], 'never tested is not the same as fresh');
  assert.equal(out.test, 'https://agentparrot.example/get-polly-tested');
});

test('the check answers over the web, by id and by registry entry', async (t) => {
  const s = await start();
  t.after(s.close);
  const byId = await s.get('/api/check?id=cheap-first');
  assert.equal(byId.status, 200);
  assert.equal(byId.cors, '*');
  assert.equal(byId.body.agent.id, 'cheap-first');
  assert.equal((await s.get('/api/check?mcp=io.github.robd-hub/cheap-first')).body.agent.id, 'cheap-first');
  assert.equal((await s.get('/api/check')).status, 400);
  assert.equal((await s.get('/api/check?id=nope')).body.verdict, 'untested');
  assert.ok((await s.get('/api/check/jobs')).body.jobs.length > 0);
});

test('the same check works as an MCP tool, from any website', async (t) => {
  const s = await start();
  t.after(s.close);
  const init = await s.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { origin: 'https://some-other-site.example' });
  assert.equal(init.status, 200);
  assert.ok(init.body.result.capabilities.tools);
  // One name: the server says the same name and title as its Official MCP Registry entry.
  const entry = JSON.parse(readFileSync(new URL('../registry/server.json', import.meta.url), 'utf8'));
  assert.equal(init.body.result.serverInfo.name, entry.name);
  assert.equal(init.body.result.serverInfo.title, entry.title);
  assert.equal((await s.post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const list = await s.post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.body.result.tools.map((x) => x.name), ['hire_check', 'choose_agent', 'plan_chain', 'open_chain', 'record_step', 'chain_receipt']);
  const call = await s.post('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'hire_check', arguments: { id: 'cheap-first' } } });
  assert.equal(call.body.result.structuredContent.agent.id, 'cheap-first');
  assert.equal(call.body.result.structuredContent.lastCheckedAt, pick((x) => x.id === 'cheap-first').gradedAt);
  assert.equal(typeof call.body.result.structuredContent.stale, 'boolean');
  assert.equal(JSON.parse(call.body.result.content[0].text).verdict, call.body.result.structuredContent.verdict);
  const empty = await s.post('/mcp', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'hire_check', arguments: {} } });
  assert.equal(empty.body.result.isError, true);
  assert.equal((await s.post('/mcp', { jsonrpc: '2.0', id: 5, method: 'nope' })).body.error.code, -32601);
  assert.equal((await s.get('/mcp')).status, 405);
  // Other forms still refuse posts from other websites.
  assert.equal((await s.post('/join', {}, { origin: 'https://some-other-site.example' })).status, 403);
});

test('the page explains every answer and is in the sitemap and footer', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.get('/check');
  assert.equal(page.status, 200);
  assert.match(page.body, /Polly Check/);
  for (const r of RULES) assert.ok(page.body.includes(r.when.replace(/"/g, '&quot;')) || page.body.includes(r.when), r.verdict);
  assert.match((await s.get('/sitemap-pages.xml')).body, /\/check</);
  assert.match((await s.get('/')).body, /href="\/check"/);
});
