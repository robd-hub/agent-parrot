import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents, agentById } from '../src/agents.js';
import { provenanceOf, runProvenance, testCount, BASELINE_AGENT_ID } from '../src/provenance.js';
import { BASELINE_ID } from '../src/jobs.js';
import { feedAgentV2 } from '../src/feed.js';
import { cleanGradeEdit } from '../src/grade-edits.js';
import { badgeSvg } from '../src/claim-views.js';
import { badgeFor } from '../src/claims.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };

async function start(t) {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, headers) => fetch(base + path, { headers, redirect: 'manual' });
  return { db, base, get };
}

test('each grade says Requested or Unsolicited, from the grader where it says so', () => {
  assert.equal(BASELINE_AGENT_ID, BASELINE_ID);
  assert.equal(provenanceOf(agentById('cheap-first')), 'unsolicited');
  assert.equal(provenanceOf(agentById('serv-baseline')), 'unsolicited');
  assert.equal(provenanceOf(agentById('cloudflare-docs-mcp')), 'unsolicited', 'we chose to test it (grader origin)');
  assert.equal(provenanceOf(agentById('compass')), 'requested', 'its maker asked');
  assert.ok(testCount(agentById('cheap-first')) > 1);
  assert.equal(testCount(agentById('cloudflare-docs-mcp')), 1);
  assert.equal(runProvenance({ id: 'paid' }, { trigger: 'surveillance' }), 'unsolicited');
  assert.equal(runProvenance({ id: 'paid', provenance: 'unsolicited' }, { provenance: 'requested' }), 'requested', 'a run can say so itself');
  assert.equal(runProvenance({ id: 'mcp-x' }, { origin: 'unsolicited' }), 'unsolicited', 'the grader stamps origin on each run');
  assert.equal(runProvenance({ id: 'serv-baseline' }, { origin: 'requested' }), 'requested', 'the grader origin wins over the fallback');
});

test('/independence states the promise and is linked and listed', async (t) => {
  const { get } = await start(t);
  const page = await get('/independence');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /No paid listings/);
  assert.match(html, /No paid results/);
  assert.match(html, /pays for the test run and the compute/);
  assert.match(html, /Own agents unranked/);
  assert.match(html, /href="\/agents\/cheap-first"/);
  assert.match(html, /How Agent Parrot makes money/);
  assert.match(html, /an agent Polly picked to test/);
  assert.match(html, /\$29 a month/);
  assert.match(html, /href="\/methodology"/);
  assert.match(html, /href="\/rulebook"/);
  assert.match(html, /href="\/rating-actions"/);
  const home = await (await get('/')).text();
  assert.match(home, /href="\/independence">Independence</);
  assert.match(await (await get('/sitemap-pages.xml')).text(), /<loc>http:\/\/localhost\/independence<\/loc>/);
  assert.match(await (await get('/methodology')).text(), /href="\/independence"/);
});

test('a graded page shows Requested or Unsolicited beside the date, and the retest count when there is one', async (t) => {
  const { get } = await start(t);
  const cheap = await (await get('/agents/cheap-first')).text();
  assert.match(cheap, /Unsolicited/);
  assert.match(cheap, new RegExp(`Tested ${testCount(agentById('cheap-first'))} times`));
  const docs = await (await get('/agents/compass')).text();
  assert.match(docs, /Requested/);
  assert.doesNotMatch(docs, /Tested \d+ times/);
  const v2 = feedAgentV2(agentById('cheap-first'), { baseUrl: 'http://localhost', graderUrl: 'https://grader.example' });
  assert.equal(v2.provenance, 'unsolicited');
  assert.equal(v2.tests, testCount(agentById('cheap-first')));
  assert.ok(v2.ratingActions.every((a) => a.provenance === 'unsolicited'));
  const one = await (await get('/api/v2/grades/compass.json')).json();
  assert.equal(one.agent.provenance, 'requested');
  assert.equal(one.agent.tests, 1);
  const v1 = await (await get('/api/grades/compass.json')).json();
  assert.equal(v1.agent.provenance, undefined, 'version 1 keeps its fields');
});

test('the flat badge carries Requested or Unsolicited and the test date without changing the card', async () => {
  const agent = agentById('compass');
  const look = badgeFor({ tested: agent });
  assert.match(look.aside, /^Requested · /);
  const flat = badgeSvg({ ...look, style: 'flat' });
  assert.match(flat, new RegExp(`Polly Tested · ${agent.grade} · Squawk ${agent.score} · Requested`));
  const card = badgeSvg({ ...look, style: 'dark' });
  assert.match(card, /Polly Tested · Squawk/);
  assert.match(card, /<title>[^<]*Requested/);
  assert.doesNotMatch(card, />Requested/);
});

test('a hand edit is refused without the admin password and shows on the public log once recorded', async (t) => {
  const { get, base } = await start(t);
  assert.match(cleanGradeEdit({ agentId: 'no', reason: 'short' }).error, /sentence/);
  const post = (headers) => fetch(`${base}/admin/grade-edits`, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual',
    body: new URLSearchParams({ agentId: 'compass', beforeGrade: 'B', beforeScore: '80', afterGrade: 'B', afterScore: '83', reason: 'Rescored one split task from the saved answer.' }).toString(),
  });
  assert.equal((await post({})).status, 401);
  const saved = await post(admin);
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/rating-actions#manual-edits');
  const page = await (await get('/rating-actions')).text();
  assert.match(page, /id="manual-edits"/);
  assert.match(page, /compass/);
  assert.match(page, /Rescored one split task/);
  const json = await (await get('/api/rating-actions.json')).json();
  assert.equal(json.manualEdits.length, 1);
  assert.equal(json.manualEdits[0].agentId, 'compass');
  assert.equal(json.manualEdits[0].beforeScore, 80);
  assert.equal(json.manualEdits[0].afterScore, 83);
  assert.equal(json.manualEdits[0].source, 'admin');
  const still = await (await get('/api/v2/grades/compass.json')).json();
  assert.equal(still.agent.grade, agentById('compass').grade, 'recording an edit does not change the grade');
  assert.equal(allAgents().find((a) => a.id === 'compass').score, agentById('compass').score);
});
