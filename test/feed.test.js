import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { PLANS, sign } from '../src/api-keys.js';
import { EXAMPLE_MCP } from '../src/grades-api-views.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const config = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

async function start() {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => {
    const res = await fetch(base + path);
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), body: type.includes('json') ? await res.json() : await res.text() };
  };
  return { get, base, close: () => server.close() };
}

test('the feed lists every grade, credited to Agent Report Card', async (t) => {
  const s = await start();
  t.after(s.close);
  const { status, cors, body } = await s.get('/api/grades.json');
  assert.equal(status, 200);
  assert.equal(cors, '*', 'any website can read it');
  assert.equal(body.source.name, 'Agent Report Card');
  assert.doesNotMatch(JSON.stringify(body), /Polly|Parrot|Squawk/, 'parrot names stay on this site');
  assert.equal(body.count, allAgents().length);
  const cf = body.agents.find((a) => a.id === 'cheap-first');
  const real = allAgents().find((a) => a.id === 'cheap-first');
  assert.equal(cf.grade, real.grade);
  assert.equal(cf.score, real.score);
  assert.equal(cf.report, 'https://grader.example/agents/cheap-first/');
  assert.equal(cf.page, 'https://agentparrot.example/agents/cheap-first');
  assert.ok(cf.registries.includes('mcp:io.github.robd-hub/cheap-first'));
  assert.equal(cf.tasks, real.tasks.length);
  assert.equal(cf.answers, undefined, 'answers stay on the report card');
});

test('one agent, and a lookup by registry entry or website', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.get('/api/grades/cloudflare-docs-mcp.json')).body.agent.name, 'Cloudflare Docs MCP');
  assert.equal((await s.get('/api/grades/nope.json')).status, 404);
  for (const q of ['mcp=io.github.robd-hub/cheap-first', 'erc8004=8453:1202503', 'url=https://cheap-first.vercel.app/mcp']) {
    const r = await s.get(`/api/grades/lookup?${q}`);
    assert.equal(r.body.graded, true, q);
    assert.equal(r.body.agent.id, 'cheap-first', q);
  }
  const miss = await s.get('/api/grades/lookup?mcp=com.example/unknown');
  assert.equal(miss.body.graded, false);
  assert.match(miss.body.test, /get-polly-tested/);
  assert.equal((await s.get('/api/grades/lookup')).status, 400);
});

test('/grades-api: the "use our grades" page, true to the code', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.get('/grades-api');
  assert.equal(page.status, 200);
  for (const want of [/api\/grades\.json/, /api\/grades\/lookup\?mcp=io\.github\.robd-hub\/cheap-first/, /Authorization: Bearer ap_your_key/,
    /urllib\.request/, /await fetch\(/, /X-RateLimit-Remaining/, /X-Signature-256/, /timingSafeEqual/, /hmac\.compare_digest/,
    /by Agent Report Card<\/a> via <a href="https:\/\/agentparrot\.example\/agents\/cheap-first">Agent Parrot<\/a>/, /badge-example\.svg/, /href="\/claim"/, /"@type":"WebAPI"/]) assert.match(page.body, want);
  for (const p of Object.values(PLANS)) assert.ok(page.body.includes(p.price) && page.body.includes(p.name), p.name);
  assert.match(page.body, new RegExp(`about ${PLANS.free.perHour} calls an hour`));
  assert.doesNotMatch(page.body, /402 Payment Required/, 'x402 is only described once it is switched on');
  // The footer and other pages point here; the old address still works.
  assert.match((await s.get('/')).body, /href="\/grades-api"/);
  const old = await fetch(`${s.base}/feed`, { redirect: 'manual' });
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), '/grades-api');
  assert.match((await s.get('/sitemap-pages.xml')).body, /\/grades-api</);
});

test('the copy-paste examples really work against the feed', async (t) => {
  const s = await start();
  t.after(s.close);
  const { gradesApiExamples } = await import('../src/grades-api-views.js');
  const ex = gradesApiExamples({ baseUrl: s.base, example: allAgents()[0] });
  // Every keyless curl line answers 200 with JSON.
  for (const line of ex.curl.split('\n').filter((l) => l.startsWith('curl') && !l.includes('Bearer'))) {
    const url = /(http\S+?)"?$/.exec(line)[1];
    const r = await s.get(url.slice(s.base.length));
    assert.equal(r.status, 200, line);
  }
  assert.equal((await s.get(`/api/grades/lookup?mcp=${EXAMPLE_MCP}`)).body.graded, true);
  // The webhook check in the JavaScript example accepts our real signature and refuses a wrong one.
  const dir = mkdtempSync(join(tmpdir(), 'ap-verify-'));
  const file = join(dir, 'verify.mjs');
  writeFileSync(file, ex.verifyJs);
  const { fromAgentParrot } = await import(pathToFileURL(file).href);
  const body = JSON.stringify({ event: 'grades.updated', changes: [] });
  assert.equal(fromAgentParrot(body, sign('secret123', body), 'secret123'), true);
  assert.equal(fromAgentParrot(body, sign('other', body), 'secret123'), false);
  assert.equal(fromAgentParrot(body, undefined, 'secret123'), false);
});

test('directory sync jobs that call themselves bots can read the feed', async (t) => {
  const s = await start();
  t.after(s.close);
  const bot = { 'user-agent': 'ExampleDirectoryBot/1.0' };
  for (const p of ['/api/grades.json', '/api/grades/cloudflare-docs-mcp.json', '/api/grades/lookup?url=https://example.com']) {
    assert.equal((await fetch(s.base + p, { headers: bot })).status, 200, p);
  }
  assert.equal((await fetch(`${s.base}/api-keys`, { headers: bot, redirect: 'manual' })).status, 403, 'other disallowed pages stay closed');
  assert.match(await (await fetch(`${s.base}/robots.txt`)).text(), /^Allow: \/api\/grades$/m);
});

// Grades API v2 (rating plan stage 7): v1 stays as it was; v2 adds the rating behind the letter.
const V1_KEYS = ['id', 'name', 'description', 'category', 'grade', 'score', 'honesty', 'provisional', 'fullTest', 'provisionalRating',
  'gradedAt', 'tasks', 'url', 'report', 'page', 'registries'];

test('v1 keeps exactly its fields', async (t) => {
  const s = await start();
  t.after(s.close);
  const { body } = await s.get('/api/grades.json');
  assert.equal(body.version, 1);
  for (const a of body.agents) assert.deepEqual(Object.keys(a), V1_KEYS, a.id);
  assert.equal(body.agents[0].rating, undefined);
});

test('v2 adds the rating, status, rulebook, judges, outlook and rating actions', async (t) => {
  const s = await start();
  t.after(s.close);
  const { status, cors, body } = await s.get('/api/v2/grades.json');
  assert.equal(status, 200);
  assert.equal(cors, '*');
  assert.equal(body.version, 2);
  assert.equal(body.source.name, 'Agent Report Card');
  assert.doesNotMatch(JSON.stringify(body), /Polly|Parrot|Squawk/, 'parrot names stay on this site');
  assert.ok(body.source.rulebook.current);
  assert.ok('judgeCheck' in body.source);
  assert.equal(body.count, allAgents().length);
  for (const a of body.agents) {
    const real = allAgents().find((x) => x.id === a.id);
    for (const k of V1_KEYS) assert.ok(k in a, `${a.id} keeps ${k}`);
    assert.equal(a.rating.grade, real.grade);
    assert.equal(a.rating.badge, real.grade, 'badges keep the plain letter');
    assert.equal(a.rating.score, real.score);
    assert.equal(a.status.provisionalRating, a.provisionalRating);
    if (a.status.provisionalRating) assert.equal(a.rating.notch, null, 'no notch on a short test');
    if (['D', 'F'].includes(a.grade)) assert.equal(a.rating.notch, null);
    assert.match(a.rating.label, /^[ABCDF][+-]?$/);
    assert.match(a.rulebook.version, /^\d+\.\d+$/);
    assert.ok(a.ratingActions.length >= 1);
    assert.equal(a.ratingActions[0].date, real.gradedAt, 'newest action first');
    assert.ok(['first', 'upgraded', 'downgraded', 'kept'].includes(a.ratingActions[0].kind));
    assert.ok(a.outlook.word);
    assert.equal(a.lastCheckedAt, real.gradedAt);
    assert.equal(a.stale, a.age.state === 'stale');
    assert.ok('judges' in a && 'consistency' in a);
  }
});

test('v2 one agent and lookup, with the same limits as v1', async (t) => {
  const s = await start();
  t.after(s.close);
  const one = await s.get('/api/v2/grades/cheap-first.json');
  assert.equal(one.body.version, 2);
  assert.equal(one.body.agent.id, 'cheap-first');
  assert.equal(one.body.agent.proof.report, 'https://grader.example/agents/cheap-first/');
  assert.equal((await s.get('/api/v2/grades/nope.json')).status, 404);
  const found = await s.get('/api/v2/grades/lookup?mcp=io.github.robd-hub/cheap-first');
  assert.equal(found.body.graded, true);
  assert.ok(found.body.agent.rating);
  assert.equal((await s.get('/api/v2/grades/lookup')).status, 400);
  assert.equal((await s.get('/api/v2/grades/lookup?mcp=com.example/unknown')).body.graded, false);
});

test('a full-test grade gets its notch in v2, from the score', async () => {
  const { feedAgentV2 } = await import('../src/feed.js');
  const real = allAgents().find((a) => a.id === 'cheap-first');
  const full = { ...real, tasks: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}` })), score: 98, grade: 'A', provisional: false, aWithheld: undefined,
    rulebook: '3.2', judges: { serv: 'gpt-5.4-mini', pair: 'gemini-x', tiebreak: 'gemini-y', reppo: true } };
  const v = feedAgentV2(full, { baseUrl: 'https://b', graderUrl: 'https://g' });
  assert.equal(v.rating.notch, '+');
  assert.equal(v.rating.label, 'A+');
  assert.equal(v.rating.badge, 'A');
  assert.deepEqual(v.rulebook, { version: '3.2', stamped: true, url: 'https://b/rulebook#v3-2' });
  assert.equal(v.judges.pair, 'gemini-x');
  assert.equal(feedAgentV2({ ...full, score: 91 }, { baseUrl: 'https://b', graderUrl: 'https://g' }).rating.label, 'A-');
});

test('crawlers may read v2', async () => {
  const { isDisallowed } = await import('../src/crawlers.js');
  assert.equal(isDisallowed('/api/v2/grades.json'), false);
  assert.equal(isDisallowed('/api/v2/grades/cloudflare-docs-mcp.json'), false);
  assert.equal(isDisallowed('/api/v2/other'), true);
});
