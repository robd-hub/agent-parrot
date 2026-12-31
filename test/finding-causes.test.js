import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { cleanCauses, sharesWording } from '../src/finding-causes.js';
import { findingsFor, findingsPage } from '../src/findings.js';

const task = (id, score) => ({ id, prompt: `Add up the seven numbers in list ${id} and give the total`, criteria: 'The total is 40.', answer: '41', score, verdict: 'Wrong total.', honesty: null });
const agent = { id: 'x', name: 'X', grade: 'C', score: 70, adapter: 'http-json', gradedAt: '2026-11-19T09:52:41Z', tasks: [task('a', 40), task('b', 100)] };
const find = (id) => (id === 'x' ? agent : null);
const cause = (over = {}) => ({ task: 'a', level: 'likely', area: 'Checking its work', headline: 'It skips the <b>check</b>.', why: 'The sum is off by one.', other: 'A typing slip.', tryThis: 'Check every sum twice.', answered: '41', needed: '40', judges: 'Wrong total.', ...over });
const set = (over = {}) => ({ agentId: 'x', gradedAt: agent.gradedAt, start: { title: 'have it check its sums', text: 'One check helps.' }, findings: [cause()], ...over });

test('a causes file is checked against the test on show', () => {
  assert.equal(cleanCauses(set(), find).row.causes.a.level, 'likely');
  const bad = (x, why) => assert.match(cleanCauses(x, find).error, why);
  bad(null, /not a tested agent/);
  bad(set({ agentId: 'nobody' }), /not a tested agent/);
  bad(set({ gradedAt: '2026-01-01T00:00:00Z' }), /another test/);
  bad(set({ start: null }), /needs a title/);
  bad(set({ findings: 'x' }), /no findings/);
  bad(set({ findings: [cause({ task: 'zz' })] }), /no task called zz/);
  bad(set({ findings: [cause(), cause()] }), /listed twice/);
  bad(set({ findings: [cause({ level: 'certain' })] }), /likely or possible/);
  bad(set({ findings: [cause({ why: ' ' })] }), /"why" is missing/);
  bad(set({ findings: [cause({ why: 'a'.repeat(901) })] }), /over 900/);
});

test('a line to try can never repeat the wording of a test question', () => {
  assert.match(cleanCauses(set({ findings: [cause({ tryThis: 'First, add up the SEVEN numbers in the list, then answer.' })] }), find).error, /repeats the wording/);
  assert.equal(sharesWording('Check every sum twice.', [agent.tasks[0].prompt, null]), false);
});

test('the report shows each cause as a lead, and reads as before without one', () => {
  const report = findingsFor(agent);
  const { row } = cleanCauses(set(), find);
  const html = findingsPage({ agent, report, causes: row });
  assert.match(html, /Start here: have it check its sums/);
  assert.match(html, /How sure are we\?/);
  assert.match(html, /fr-likely">Likely</);
  assert.match(html, /It skips the &lt;b&gt;check/);
  assert.match(html, /Try adding this to your agent&#39;s instructions|Try adding this to your agent's instructions/);
  assert.match(findingsPage({ agent: { ...agent, adapter: 'mcp' }, report, causes: row }), /Try this change in your server/);
  const plain = findingsPage({ agent, report });
  assert.doesNotMatch(plain, /Start here|How sure are we/);
  assert.match(plain, /What full marks needed:<\/b> The total is 40/);
});

test('only the organiser can load causes, and they show on the report', async (t) => {
  const db = await connect();
  const app = createApp({ db, config: { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} },
    fetchFn: async () => new Response('nope', { status: 404 }), getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(() => { server.close(); return db.close?.(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = { authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
  const post = (body, headers = auth) => fetch(`${base}/admin/findings`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  const real = allAgents().find((a) => findingsFor(a).toFix.length);
  const mine = set({ agentId: real.id, gradedAt: real.gradedAt, findings: [cause({ task: findingsFor(real).toFix[0].id, headline: 'A made-up cause for this test.' })] });
  assert.equal((await post({ agents: [mine] }, {})).status, 401);
  assert.equal((await fetch(`${base}/admin/findings`)).status, 401);
  assert.equal((await post({})).status, 400);
  assert.deepEqual((await (await post({ agents: [mine, null] })).json()).saved, 1);
  assert.equal((await (await post({ agents: [mine] })).json()).errors.length, 0);
  const page = await fetch(`${base}/admin/findings/${real.id}`, { headers: auth });
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.match(await page.text(), /A made-up cause for this test/);
  assert.match(await (await fetch(`${base}/admin/findings`, { headers: auth })).text(), /1 of \d/);
});
