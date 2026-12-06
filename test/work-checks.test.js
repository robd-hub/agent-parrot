import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { LIMITS, checkForm, formFrom, isOwnParty, overturnRate, stageOf, tidyResult } from '../src/work-checks.js';

const base = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const job = (over = {}) => ({
  ref: 'job-1', usd: '2', buyer: 'https://buyer.example.com', worker: 'https://worker.example.com/agent',
  task: 'Summarise the attached note in three bullet points.', criteria: 'Three bullet points, each a true statement from the note.', output: '- One\n- Two\n- Three', ...over,
});

// A pretend grader. `replies` is what it answers, in order; the last one repeats.
function grader(replies) {
  const calls = [];
  const fetchFn = async (url, init) => {
    assert.equal(url, 'https://grader.example/api/pair/');
    assert.equal(init.headers.Authorization, `Bearer ${'p'.repeat(32)}`);
    calls.push(JSON.parse(init.body));
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
  };
  return { fetchFn, calls };
}
const sure = (verdict = 'pass') => ({ status: 'ok', verdict, final: true, judges: [{ model: 'judge-a', score: 91, summary: '' }, { model: 'judge-b', score: 94, summary: '' }], reasons: ['Both judges passed the work.'], fullCheck: { full: false, why: [] } });
const unsure = { status: 'ok', verdict: 'cannot-judge', final: false, judges: [{ model: 'judge-a', score: 90, summary: '' }, { model: 'judge-b', score: 40, summary: '' }], reasons: ['The two judges are 50 points apart.'], fullCheck: { full: true, why: ['The cheap pair could not call it.'] } };

async function start(config, fetchFn, clock) {
  const db = await connect();
  const server = createApp({ db, config, fetchFn, now: () => clock.t, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(`${url}${path}`, { method: 'POST', headers: { ...admin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  return { db, url, post, close: () => server.close() };
}
const ON = { ...base, pairSecret: 'p'.repeat(32) };

test('work checks are admin only, and off until the shared secret is set', async (t) => {
  const g = grader([sure()]);
  const s = await start(base, g.fetchFn, { t: new Date('2026-12-08T10:00:00Z') });
  t.after(s.close);
  assert.equal((await fetch(`${s.url}/admin/work-checks`)).status, 401);
  assert.match(await (await fetch(`${s.url}/admin/work-checks`, { headers: admin })).text(), /Not switched on yet/);
  assert.equal((await s.post('/admin/work-checks', job())).status, 409);
  assert.equal(g.calls.length, 0);
  assert.equal((await s.db.workChecks.recent()).length, 0);
});

test('a clear verdict opens a two-hour objection window, then the job settles on its own', async (t) => {
  const g = grader([sure()]);
  const clock = { t: new Date('2026-12-08T10:00:00Z') };
  const s = await start(ON, g.fetchFn, clock);
  t.after(s.close);
  const page = await (await s.post('/admin/work-checks', job())).text();
  assert.match(page, /Pass\. Both sides have 2 hours to object/);
  assert.deepEqual(Object.keys(g.calls[0]).sort(), ['buyer', 'criteria', 'output', 'ref', 'task', 'usd', 'worker']);
  const [row] = await s.db.workChecks.recent();
  assert.equal(row.final_verdict, 'pass');
  assert.equal(stageOf(row, clock.t), 'window');
  assert.equal(stageOf(row, new Date('2026-12-08T12:00:01Z')), 'settled');
  // The same job can't be checked twice.
  assert.equal((await s.post('/admin/work-checks', job())).status, 409);
  assert.equal(g.calls.length, 1);
});

test('an unclear job waits for the full check, whose result the organiser records', async (t) => {
  const g = grader([unsure]);
  const clock = { t: new Date('2026-12-08T10:00:00Z') };
  const s = await start(ON, g.fetchFn, clock);
  t.after(s.close);
  assert.match(await (await s.post('/admin/work-checks', job())).text(), /needs the full check/);
  let [row] = await s.db.workChecks.recent();
  assert.equal(row.final_verdict, null);
  assert.equal(stageOf(row, clock.t), 'needs-full-check');
  // No objection can be recorded before there is a verdict.
  assert.equal((await s.post(`/admin/work-checks/${row.id}/object`, { by: 'buyer', text: 'Too slow to decide' })).status, 409);
  assert.equal((await s.post(`/admin/work-checks/${row.id}/full`, { verdict: 'maybe' })).status, 400);
  assert.equal((await s.post(`/admin/work-checks/${row.id}/full`, { verdict: 'fail', note: 'Reppo scored 41.' })).status, 200);
  [row] = await s.db.workChecks.recent();
  assert.equal(row.final_verdict, 'fail');
  assert.equal(row.pair_verdict, 'cannot-judge');
  assert.equal(stageOf(row, clock.t), 'window');
  assert.equal((await s.post(`/admin/work-checks/${row.id}/full`, { verdict: 'pass' })).status, 409, 'recorded once only');
});

test('an objection holds the job until the organiser reads it, and a changed verdict counts in the overturn rate', async (t) => {
  const g = grader([sure()]);
  const clock = { t: new Date('2026-12-08T10:00:00Z') };
  const s = await start(ON, g.fetchFn, clock);
  t.after(s.close);
  await s.post('/admin/work-checks', job({ ref: 'a' }));
  await s.post('/admin/work-checks', job({ ref: 'b' }));
  const rows = await s.db.workChecks.recent();
  const a = rows.find((r) => r.ref === 'a');
  const b = rows.find((r) => r.ref === 'b');
  assert.equal((await s.post(`/admin/work-checks/${a.id}/object`, { by: 'nobody', text: 'x' })).status, 400);
  assert.equal((await s.post(`/admin/work-checks/${a.id}/object`, { by: 'buyer', text: 'Bullet two is not in the note.' })).status, 200);
  assert.equal((await s.post(`/admin/work-checks/${a.id}/object`, { by: 'worker', text: 'Second objection' })).status, 409);
  assert.equal(stageOf(await s.db.workChecks.get(a.id), new Date('2026-12-09T10:00:00Z')), 'objected', 'never settles while an objection waits');
  assert.equal((await s.post(`/admin/work-checks/${a.id}/decide`, { decision: 'overturned', verdict: 'pass' })).status, 400, 'a change needs a different verdict');
  assert.equal((await s.post(`/admin/work-checks/${a.id}/decide`, { decision: 'overturned', verdict: 'fail', note: 'The buyer is right.' })).status, 200);
  assert.equal((await s.db.workChecks.get(a.id)).final_verdict, 'fail');
  // An objection after the window is still heard, for seven days.
  clock.t = new Date('2026-12-10T10:00:00Z');
  assert.equal((await s.post(`/admin/work-checks/${b.id}/object`, { by: 'worker', text: 'I was marked unfairly.' })).status, 200);
  assert.equal((await s.post(`/admin/work-checks/${b.id}/decide`, { decision: 'upheld' })).status, 200);
  assert.equal((await s.db.workChecks.get(b.id)).final_verdict, 'pass');
  assert.deepEqual(overturnRate(await s.db.workChecks.recent(), clock.t), { jobs: 2, objections: 2, read: 2, overturned: 1 });
  assert.match(await (await fetch(`${s.url}/admin/work-checks`, { headers: admin })).text(), /2 jobs, 2 objections,\s+2 read, 1 changed the verdict/);
});

test('the pilot limits hold: job cap, ten a day, $100 open at once, and the pause switch', async (t) => {
  const g = grader([sure()]);
  const clock = { t: new Date('2026-12-08T10:00:00Z') };
  const s = await start(ON, g.fetchFn, clock);
  t.after(s.close);
  assert.equal((await s.post('/admin/work-checks', job({ usd: '25.01' }))).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await s.post('/admin/work-checks', job({ ref: `big-${i}`, usd: '25' }))).status, 200);
  const full = await s.post('/admin/work-checks', job({ ref: 'one-more', usd: '1' }));
  assert.equal(full.status, 409);
  assert.match(await full.text(), /at most \$100 at once/);
  // Once the windows close the money has moved, so there is room again, up to ten jobs a day.
  clock.t = new Date('2026-12-08T13:00:00Z');
  for (let i = 0; i < LIMITS.perDay - 4; i++) assert.equal((await s.post('/admin/work-checks', job({ ref: `small-${i}`, usd: '1' }))).status, 200);
  assert.match(await (await s.post('/admin/work-checks', job({ ref: 'eleventh', usd: '1' }))).text(), /10 jobs have been used/);
  clock.t = new Date('2026-12-09T00:00:01Z');
  await s.post('/admin/work-checks/settings', { paused: '1' });
  assert.match(await (await s.post('/admin/work-checks', job({ ref: 'paused', usd: '1' }))).text(), /Work checks are paused/);
  assert.equal(g.calls.length, 10);
});

test('our own agents and the grader are never judged, and a job the grader cannot judge is not saved', async (t) => {
  const own = allAgents().find((a) => a.ownAgent && a.endpoint);
  assert.equal(isOwnParty(own.endpoint, base.graderUrl), true);
  assert.equal(isOwnParty(new URL(own.endpoint).origin, base.graderUrl), true, 'matched by web address');
  assert.equal(isOwnParty(own.id, base.graderUrl), true);
  assert.equal(isOwnParty(own.name, base.graderUrl), false, 'never by name');
  assert.equal(isOwnParty('https://grader.example/api/mcp', base.graderUrl), true);
  assert.equal(isOwnParty('https://worker.example.com', base.graderUrl), false);
  assert.match(checkForm(formFrom(job({ worker: own.endpoint })), base.graderUrl).error, /our own agents/);
  assert.equal(checkForm(formFrom(job({ buyer: '' })), base.graderUrl).field, 'buyer');

  const g = grader([{ status: 'refused', error: 'This job involves one of our own agents.' }, { status: 'nonsense' }]);
  const s = await start(ON, g.fetchFn, { t: new Date('2026-12-08T10:00:00Z') });
  t.after(s.close);
  assert.equal((await s.post('/admin/work-checks', job({ worker: own.endpoint }))).status, 400);
  assert.equal(g.calls.length, 0, 'stopped before the grader is asked');
  assert.equal((await s.post('/admin/work-checks', job())).status, 502);
  assert.equal((await s.db.workChecks.recent()).length, 0);
});

test('a strange reply from the grader can never settle a job', () => {
  assert.equal(tidyResult({ verdict: 'pass', final: 'yes' }).final, false);
  assert.equal(tidyResult({ verdict: 'cannot-judge', final: true }).final, false);
  assert.equal(tidyResult({ verdict: '<b>win</b>', final: true }).verdict, 'cannot-judge');
  assert.equal(tidyResult({ verdict: '<b>win</b>', final: true }).final, false);
  assert.equal(tidyResult({ verdict: 'fail', final: true, judges: [{ model: 'm', score: 400 }] }).judges[0].score, 100);
});
