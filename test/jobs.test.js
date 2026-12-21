import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp, prepare } from '../src/directories.js';
import { allAgents } from '../src/agents.js';
import { JOBS, inJob, rankJob, jobIndex, searchJobs, versusBaseline, hireLink, jobById, BASELINE_ID } from '../src/jobs.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

async function start() {
  const db = await connect();
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (path) => {
    const res = await fetch(base + path, { redirect: 'manual' });
    return { status: res.status, text: await res.text() };
  };
  return { db, req, close: async () => { server.close(); await db.close(); } };
}

test('every graded task belongs to exactly one job, and the honesty tasks to none', () => {
  const HONESTY = ['refuse-unknown', 'near-miss'];
  const mapped = JOBS.flatMap((j) => j.tasks);
  assert.equal(new Set(mapped).size, mapped.length, 'no task in two jobs');
  for (const h of HONESTY) assert.ok(!mapped.includes(h), `${h} has no job`);
  for (const a of allAgents()) {
    for (const t of a.tasks.filter((x) => !HONESTY.includes(x.id))) {
      assert.equal(JOBS.filter((j) => inJob(a, t, j.tasks)).length, 1, `task ${a.id}:${t.id} has exactly one job`);
    }
  }
  assert.equal(new Set(JOBS.map((j) => j.id)).size, JOBS.length, 'job ids are unique');
});

test('a job score is the agent\'s own task scores, never re-scored', () => {
  const job = jobById('research-brief');
  const rows = rankJob(job);
  for (const r of rows) {
    const own = r.agent.tasks.filter((t) => inJob(r.agent, t, job.tasks) && t.id !== 'refuse-unknown' && Number.isFinite(Number(t.score))).map((t) => t.score);
    assert.equal(r.score, Math.round(own.reduce((s, x) => s + x, 0) / own.length), r.agent.id);
  }
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].score >= rows[i].score, 'best first');
  assert.ok(rows.some((r) => r.baseline && r.agent.id === BASELINE_ID), 'the plain assistant is shown as the bar');
});

test('beating a plain assistant compares only the tasks both did', () => {
  const baseline = { id: BASELINE_ID, tasks: [{ id: 'a', score: 80 }, { id: 'refuse-unknown', score: 0 }] };
  const tasks = ['a', 'b'];
  assert.deepEqual(versusBaseline({ id: 'x', tasks: [{ id: 'a', score: 90 }, { id: 'b', score: 10 }] }, baseline, tasks),
    { verdict: 'beats', agent: 90, baseline: 80, tasks: 1 }, 'task b is not counted against it');
  assert.equal(versusBaseline({ id: 'y', tasks: [{ id: 'a', score: 50 }] }, baseline, tasks).verdict, 'below');
  assert.equal(versusBaseline({ id: 'z', tasks: [{ id: 'a', score: 80 }] }, baseline, tasks).verdict, 'ties');
  assert.equal(versusBaseline({ id: 'w', tasks: [{ id: 'b', score: 100 }] }, baseline, tasks), null, 'nothing shared, no tag');
  assert.equal(versusBaseline(baseline, baseline, tasks), null);
});

test('hire links go to the agent\'s own marketplace or address, https only', () => {
  assert.deepEqual(hireLink({ adapter: 'openserv-marketplace', url: 'https://platform.openserv.ai/agents/39' }), { href: 'https://platform.openserv.ai/agents/39', label: 'Hire on OpenServ' });
  assert.equal(hireLink({ adapter: 'http-json', url: 'https://cheap-first.vercel.app/' }).label, 'Visit agent');
  assert.equal(hireLink({ url: 'javascript:alert(1)' }), null);
  assert.equal(hireLink({ url: null }), null);
});

test('job search finds jobs by plain words', () => {
  assert.equal(searchJobs('maths')[0].job.id, 'everyday-maths');
  assert.equal(searchJobs('official documentation')[0].job.id, 'find-docs');
  assert.equal(searchJobs('').length, jobIndex().length);
  assert.deepEqual(searchJobs('zzqqxx'), []);
});

test('/hire pages: the job list, a ranked job, listed agents to test, and 404s', async (t) => {
  const s = await start();
  t.after(s.close);
  const home = await s.req('/hire');
  assert.equal(home.status, 200);
  assert.match(home.text, /What job do you need done\?/);
  assert.match(home.text, /href="\/hire\/explain-simply"/);
  assert.match(home.text, /href="\/hire"[^>]*>Hire an agent/, 'in the menu');
  assert.match((await s.req('/hire?q=maths')).text, /Work out everyday maths/);
  assert.match((await s.req('/hire?q=zzqqxx')).text, /No tested job matches/);

  await s.db.listed.save(prepare([fromMcp({ server: { name: 'com.example/briefs', title: 'Brief Bot', description: 'Explains any topic in plain English', version: '1.0.0',
    remotes: [{ type: 'streamable-http', url: 'https://briefs.example/mcp' }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, updatedAt: '2026-11-20T10:00:00Z' } } })]));
  await s.db.listed.saveHealth([{ source: 'mcp', source_id: 'com.example/briefs', up: true }]);
  const job = await s.req('/hire/explain-simply');
  assert.equal(job.status, 200);
  assert.match(job.text, /<h1>Explain a topic in plain English<\/h1>/);
  assert.match(job.text, /Plain assistant/);
  assert.match(job.text, /Below a plain assistant|Beats a plain assistant/);
  assert.match(job.text, /Brief Bot/);
  assert.match(job.text, /\/request\?ref=mcp%3Acom.example%2Fbriefs/);
  assert.doesNotMatch(job.text, /Free Polly Peek/, 'no Peek button while Peeks are closed');

  assert.equal((await s.req('/hire/nope')).status, 404);
  assert.match((await s.req('/sitemap-pages.xml')).text, /\/hire\/explain-simply/);
});

test('a task the grader wrote for one job (task.job) files itself under that job only', () => {
  const brief = jobById('research-brief');
  const other = JOBS.find((j) => j.id !== 'research-brief');
  const writer = { id: 'seed-writer', name: 'Seed writer', grade: 'B', score: 85,
    tasks: [{ id: 'core-1', job: 'research-brief', score: 85 }, { id: 'refuse-unknown', score: 90 }] };
  assert.ok(inJob(writer, writer.tasks[0], brief.tasks), 'in the job it names');
  assert.ok(!inJob(writer, writer.tasks[0], other.tasks), 'in no other job');
  assert.ok(!inJob(writer, { id: 'core-1', job: 'no-such-job' }, brief.tasks), 'an unknown job id files it nowhere');
  const row = rankJob(brief, [...allAgents(), writer]).find((r) => r.agent.id === 'seed-writer');
  assert.ok(row, 'ranked on research-brief');
  assert.equal(row.score, 85);
  assert.equal(row.tasks.length, 1);
});
