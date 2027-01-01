import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { gradeAge, isShortTest, fullTestTasks, DUE_DAYS, STALE_DAYS } from '../src/freshness.js';
import { gradeSpread } from '../src/methodology-views.js';
import { ageTag, shortTestTag } from '../src/views.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {}, contactEmail: 'polly@example.com' };

async function start(t) {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], sendEmail: async () => {} }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path) => { const res = await fetch(base + path); return { status: res.status, text: await res.text() }; };
}

const DAY = 864e5;
const now = Date.parse('2026-12-01T12:00:00Z');

test('a grade is fresh, then due a retest, then stale', () => {
  assert.deepEqual(gradeAge(new Date(now).toISOString(), now), { days: 0, state: 'fresh', ago: 'today' });
  assert.equal(gradeAge(new Date(now - 12 * DAY).toISOString(), now).ago, '12 days ago');
  assert.equal(gradeAge(new Date(now - (DUE_DAYS - 1) * DAY).toISOString(), now).state, 'fresh');
  assert.equal(gradeAge(new Date(now - DUE_DAYS * DAY).toISOString(), now).state, 'due');
  assert.equal(gradeAge(new Date(now - STALE_DAYS * DAY).toISOString(), now).state, 'stale');
  assert.equal(gradeAge(new Date(now - STALE_DAYS * DAY).toISOString(), now).ago, '5 months ago');
});

test('the age tag only shows once a grade is due or stale', () => {
  assert.equal(ageTag(new Date().toISOString()), '');
  assert.match(ageTag(new Date(Date.now() - DUE_DAYS * DAY).toISOString()), /Due a retest/);
  assert.match(ageTag(new Date(Date.now() - STALE_DAYS * DAY).toISOString()), /Stale/);
});

test('a three-task grade is a short test; ten tasks is the full one', () => {
  assert.equal(isShortTest({ tasks: [1, 2, 3] }), true);
  assert.equal(isShortTest({ tasks: Array(10).fill(0) }), false);
});

test('an MCP server with 8 tasks has the full test (it gets no honesty tasks)', () => {
  assert.equal(fullTestTasks({ adapter: 'mcp' }), 8);
  assert.equal(isShortTest({ adapter: 'mcp', tasks: Array(8).fill(0) }), false);
  assert.equal(isShortTest({ adapter: 'mcp', tasks: [1, 2, 3] }), true);
  assert.equal(isShortTest({ adapter: 'http-json', tasks: Array(8).fill(0) }), true);
});

test('the grade spread counts every tested agent once', () => {
  const s = gradeSpread(allAgents());
  assert.equal(Object.values(s.count).reduce((a, b) => a + b, 0), allAgents().length);
  assert.equal(s.aShort + s.aFull, s.count.A);
});

test('/methodology explains the grade, links up and is in the sitemap', async (t) => {
  const req = await start(t);
  const page = await req('/methodology');
  assert.equal(page.status, 200);
  for (const words of ['How a Polly grade is made', 'Squawk Score', 'Money never buys a grade', 'Due a retest', 'Stale', 'middle of the three',
    'polly@example.com', '"@type":"Article"']) assert.ok(page.text.includes(words), words);
  assert.match((await req('/sitemap-pages.xml')).text, /<loc>http:\/\/localhost\/methodology<\/loc>/);
  assert.match((await req('/')).text, /href="\/methodology"/);
  const agent = await req('/agents/serv-baseline');
  assert.match(agent.text, /<div class="rr-k">Tested<\/div><div class="rr-v">4 November 2026<\/div>/);
  assert.match(agent.text, /older, shorter Polly Test \(3 tasks\)/);
  assert.match(agent.text, /href="\/methodology"/);
  assert.match((await req('/articles/why-trust-a-polly-grade')).text, /href="\/methodology"/);
});

test('a grade the grader held at B says why on the agent page', async (t) => {
  const { agentById } = await import('../src/agents.js');
  const agent = agentById('cheap-first');
  const saved = { grade: agent.grade, aWithheld: agent.aWithheld };
  Object.assign(agent, { grade: 'B', aWithheld: ['it took the short test (3 tasks); an A needs the full 10'] });
  t.after(() => Object.assign(agent, saved));
  const req = await start(t);
  const page = await req('/agents/cheap-first');
  assert.match(page.text, new RegExp(`<b>Held at B\\.</b> Its Squawk Score of ${agent.score} is high enough for an A, but it took the short test \\(3 tasks\\); an A needs the full 10\\.`));
  assert.match((await req('/methodology')).text, /held at B/);
});

test('/work-checks publishes the neutral-checker pilot rules from the same limits the pilot uses', async (t) => {
  const { LIMITS } = await import('../src/work-checks.js');
  const req = await start(t);
  const page = await req('/work-checks');
  assert.equal(page.status, 200);
  for (const words of ['Polly as a neutral checker', 'The pilot is not open yet', `no job over $${LIMITS.maxUsd}`, `${LIMITS.windowHours} hours to object`,
    `within ${LIMITS.appealDays} days`, 'Cannot judge', 'A check is evidence, not a guarantee', 'Polly does not repay', 'overturn rate',
    'Cheap First', 'polly@example.com', '"@type":"Article"']) assert.ok(page.text.includes(words), words);
  assert.match((await req('/sitemap-pages.xml')).text, /<loc>http:\/\/localhost\/work-checks<\/loc>/);
  assert.match((await req('/methodology')).text, /href="\/work-checks"/);
  assert.match((await req('/check')).text, /href="\/work-checks"/);
});

test('the ranked table tags grades from the older short test, and only those', async (t) => {
  assert.match(shortTestTag({ tasks: [1, 2, 3] }), />Provisional</);
  assert.match(shortTestTag({ tasks: [1, 2, 3] }), /older 3-task Polly Test/);
  assert.equal(shortTestTag({ tasks: Array(10).fill(0) }), '');
  assert.equal(shortTestTag({ adapter: 'mcp', rulebook: '5.0', tasks: Array(8).fill(0) }), '');
  const req = await start(t);
  const shortCount = allAgents().filter(isShortTest).length;
  for (const path of ['/', '/agents']) {
    const page = await req(path);
    assert.equal(page.status, 200);
    const tags = page.text.match(/class="tag tag-short"/g) || [];
    if (shortCount) assert.ok(tags.length > 0, `${path} shows the short-test tag`);
  }
});

test('nicknames show beside the rating on agent pages and the Pecking Order, never in the grades API', async (t) => {
  const { nickname } = await import('../src/rating-report.js');
  const { agentById } = await import('../src/agents.js');
  const req = await start(t);
  const nick = nickname(agentById('cloudflare-docs-mcp'));
  assert.ok((await req('/agents/cloudflare-docs-mcp')).text.includes(`“${nick}”`));
  assert.ok((await req('/agents')).text.includes(`<span class="nick hide-sm">${nick}</span>`));
  assert.match((await req('/methodology')).text, /Prime Nut/);
  assert.ok(!(await req('/api/grades.json')).text.includes(nick));
});

test('the Pecking Order shows each agent\'s outlook, task scores and test date', async (t) => {
  const req = await start(t);
  const page = (await req('/agents')).text;
  for (const th of ['Rating', 'Outlook', 'Tasks', 'Honesty', 'Tested']) assert.ok(page.includes(`<th class="hide-sm">${th}</th>`) || page.includes(`<th>${th}</th>`), th);
  assert.match(page, /class="pill pill-\w+ pill-sm"/);
  assert.match(page, /class="task-bars"/);
});

test('methodology says retests write fresh tasks and honesty questions are unseen (rulebook 3.2)', async (t) => {
  const get = await start(t);
  const { status, text } = await get('/methodology');
  assert.equal(status, 200);
  assert.match(text, /private bank of unseen questions/);
  assert.match(text, /writes the rest fresh/);
  assert.doesNotMatch(text, /runs the same tasks again/);
});

test('short-test grades are marked as provisional ratings on the agent page, in the feed and on /methodology', async (t) => {
  const get = await start(t);
  const short = allAgents().find((a) => isShortTest(a));
  const full = allAgents().find((a) => !isShortTest(a));
  const page = await get(`/agents/${short.id}`);
  assert.match(page.text, /Provisional rating\./);
  const method = await get('/methodology');
  assert.match(method.text, /id="provisional"/);
  assert.match(method.text, new RegExp(`Right now ${allAgents().filter(isShortTest).length} of ${allAgents().length} tested agents`));
  const feed = JSON.parse((await get(`/api/grades/${short.id}.json`)).text);
  const one = feed.agent ?? feed;
  assert.equal(one.provisionalRating, true);
  assert.equal(one.fullTest, false);
  const feedFull = JSON.parse((await get(`/api/grades/${full.id}.json`)).text);
  assert.equal((feedFull.agent ?? feedFull).provisionalRating, false);
});

test('methodology and rulebook say who pays for a retest', async (t) => {
  const get = await start(t);
  assert.match((await get('/methodology')).text, /Every retest is paid/);
  assert.doesNotMatch((await get('/methodology')).text, /Agent Parrot pays to re-rate/);
  assert.match((await get('/rulebook')).text, /Every retest is paid/);
});

test('the judge check line: a plan before the first run, the figures after', async () => {
  const { judgeCheckLine } = await import('../src/methodology-views.js');
  const { judgeCheckFigures } = await import('../src/judge-check.js');
  assert.match(judgeCheckLine(null), /100 with one error planted/);
  assert.equal(judgeCheckFigures({ complete: false, summary: {} }), null, 'a trial run is never shown');
  const r = (hits, total) => ({ hits, total, rate: Math.round((hits / total) * 100) });
  const run = { complete: true, date: '2027-01-02T03:00:00Z', quarter: '2027-Q1', setVersion: '2026-12', judges: { a: 'gpt-5.4-mini', b: 'gemini-x' }, reppoSample: null,
    summary: { flawed: 100, clean: 50, pair: { caught: r(88, 100), sentUp: r(10, 100), missed: r(2, 100), falseAlarms: r(1, 50) } } };
  const line = judgeCheckLine(judgeCheckFigures(run));
  assert.match(line, /Judge check, 2027 Q1/);
  assert.match(line, /caught 88 \(88%\)/);
  assert.match(line, /missed 2 \(2%\)/);
  assert.match(line, /wrongly failed 1 of 50 clean answers/);
});

test('methodology says each task is asked three times, and an A from 2 January 2027 needs steady answers', async (t) => {
  const get = await start(t);
  const { status, text } = await get('/methodology');
  assert.equal(status, 200);
  assert.match(text, /Each task is asked three times/);
  assert.match(text, /rulebook 5\.1/);
  assert.match(text, /at least 7 in 10 tasks within 15 points/);
  assert.match(text, /honesty check, when the test has one/);
  assert.match(text, /All of them earned it on the full test/);
  assert.doesNotMatch(text, /earned it on the full 10-task test/);
});

test('methodology explains couldn\'t check and the review of low grades on account-based agents (rulebook 3.5)', async (t) => {
  const get = await start(t);
  const { status, text } = await get('/methodology');
  assert.equal(status, 200);
  assert.match(text, /id="couldnt-check"/);
  assert.match(text, /<b>couldn't check<\/b>: no grade is given/);
  assert.match(text, /scores under 65, its failing answers are pre-read and then checked by a person/);
  assert.match(text, /href="\/rulebook#v3-5"/);
});

test('methodology gives the Peek band rules, what a tool server needs for Strong, and when honesty is asked', async (t) => {
  const get = await start(t);
  const { text } = await get('/methodology');
  assert.match(text, /id="polly-peek"/);
  assert.match(text, /href="#polly-peek"/);
  assert.match(text, /<b>Strong<\/b> from 80, <b>Mixed<\/b> from 60/);
  assert.match(text, /from 1 January 2027\.<\/b> When the first request scores 80 or more, Polly asks a second, different one/);
  assert.match(text, /at least 70 on each, and no crash on the bad call/);
  assert.match(text, /a server with only search tools gets no honesty check/);
  for (const path of ['/methodology', '/listed/peeked-strong', '/mcp-servers', '/peeked-strong-badge', '/grades-api', '/llms.txt']) {
    assert.doesNotMatch((await get(path)).text, /three real calls/, path);
  }
});
