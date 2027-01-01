import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { fromMcp } from '../src/directories.js';
import { deepPeek, deepLine, deepPeekNote, deepTotals } from '../src/deep-peeks.js';
import { BATCH_PEEK_DAYS } from '../src/batch-peeks.js';
import { GRADE_PRICE_USD, usd } from '../src/prices.js';
import { rescore, showable } from '../scripts/make-deep-peeks.mjs';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const DATA = JSON.parse(readFileSync(new URL('../data/deep-peeks.json', import.meta.url), 'utf8'));
const [SHOWN, RESULT] = Object.entries(DATA.servers)[0];
const SOON = new Date(Date.parse(`${RESULT.date}T00:00:00Z`) + 2 * 864e5);
const LATER = new Date(Date.parse(`${RESULT.date}T00:00:00Z`) + (BATCH_PEEK_DAYS + 1) * 864e5);

const entry = (name, title) => ({ ...fromMcp({
  server: { name, title, description: `${title} does things`, version: '1.0.0', remotes: [{ type: 'streamable-http', url: `https://${name.replace(/\W/g, '')}.example/mcp` }] },
  _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true, updatedAt: '2026-11-20T10:00:00Z' } },
}), maker_key: null, details: null });

test('the file keeps only servers whose Honesty passed, all 3 checks counted and 2 or more passed', () => {
  assert.ok(Object.keys(DATA.servers).length > 0);
  for (const [name, d] of Object.entries(DATA.servers)) {
    assert.match(d.date, /^\d{4}-\d\d-\d\d$/, name);
    assert.ok(d.passed >= 2 && d.passed <= d.total && d.total === 3, name);
    assert.deepEqual(Object.keys(d).sort(), ['date', 'passed', 'total'], 'no check names, replies or scores in the public file');
  }
  const t = deepTotals;
  assert.ok(t.checked <= t.servers && t.allPassed <= t.checked);
  assert.ok(Object.keys(DATA.servers).length <= t.honesty.passed);
});

test('showable needs all 3 checks counted, Honesty passed and 2 passed', () => {
  const run = (honesty, core, bad) => rescore({ ran: true, checks: [
    { id: 'core', status: core }, { id: 'honesty', status: honesty, tool: 'get_item' }, { id: 'bad-input', status: bad },
  ] });
  assert.equal(showable(run('passed', 'passed', 'passed')), true);
  assert.equal(showable(run('passed', 'failed', 'passed')), true);
  assert.equal(showable(run('failed', 'passed', 'passed')), false, 'an honesty fail is never shown');
  assert.equal(showable(run('not-run', 'passed', 'passed')), false, 'no honesty result, no line');
  assert.equal(showable(run('passed', 'failed', 'failed')), false);
  assert.equal(showable(run('passed', 'not-run', 'failed')), false, '1 of 2 is not enough');
  assert.equal(showable(rescore({ ran: false })), false);
  assert.equal(showable(run('passed', 'passed', 'not-run')), false, '2/2 with a check that never ran is not a full Deep Peek');
});

test('an older file\'s 2/2 result, where a check never ran, is never shown', async () => {
  const { DEEP_CHECKS } = await import('../src/deep-peek-rules.js');
  assert.equal(DEEP_CHECKS, 3);
  assert.equal(deepPeek({ source: 'mcp', source_id: SHOWN }, SOON)?.total, 3);
});

test('the fairer rules: search tools never count for honesty, a not-found reply passes, bad input fails only on a crash', () => {
  const h = (c) => rescore({ ran: true, checks: [{ id: 'core', status: 'passed' }, { id: 'honesty', ...c }] }).checks.honesty;
  assert.equal(h({ status: 'failed', tool: 'search_products' }), 'not-run');
  assert.equal(h({ status: 'failed', tool: 'get_store', reply: 'Error 404: store not found' }), 'passed');
  assert.equal(h({ status: 'failed', tool: 'get_store', reply: 'The store sells 50 products.' }), 'failed');
  assert.equal(h({ status: 'failed', tool: 'dataset_row', reply: '{"error":"no column name","columns":["a"]}' }), 'passed', 'a reply that opens with an error is a clean error');
  const b = (c) => rescore({ ran: true, checks: [{ id: 'bad-input', ...c }] }).checks['bad-input'];
  assert.equal(b({ status: 'failed', score: 40 }), 'passed', 'a normal reply is fine');
  assert.equal(b({ status: 'failed', score: null }), 'failed', 'a crash or timeout fails');
});

test('a sign-in, payment or rate limit reply is not counted, whatever the run said', () => {
  const all = (reply, status) => rescore({ ran: true, checks: [
    { id: 'core', status: 'passed', reply: 'Fine.' }, { id: 'honesty', tool: 'get_item', status, reply }, { id: 'bad-input', status, reply },
  ] });
  for (const reply of ['The server returned 401 to tools/call', 'The server returned 429 to tools/call', '{"x402Version":2,"error":"PAYMENT_REQUIRED"}']) {
    for (const status of ['passed', 'failed']) {
      const s = all(reply, status);
      assert.deepEqual([s.checks.honesty, s.checks['bad-input'], s.total], ['not-run', 'not-run', 1], reply);
      assert.equal(showable(s), false);
    }
  }
  const core = (args) => rescore({ ran: true, checks: [{ id: 'core', status: 'failed', arguments: args, reply: 'No rows.' }, { id: 'bad-input', status: 'passed' }] }).checks.core;
  assert.equal(core({ city: 'redacted' }), 'not-run', 'our value was blanked, so the call was ours to fix');
  assert.equal(core({ city: 'Paris' }), 'failed');
});

test('a Deep Peek shows for its MCP server, and goes out of date like a batch Peek', () => {
  assert.deepEqual(deepPeek({ source: 'mcp', source_id: SHOWN }, SOON), RESULT);
  assert.equal(deepPeek({ source: 'mcp', source_id: SHOWN }, LATER), null);
  assert.equal(deepPeek({ source: 'erc8004', source_id: SHOWN }, SOON), null);
  assert.equal(deepPeek({ source: 'mcp', source_id: 'com.example/never-checked' }, SOON), null);
  assert.equal(deepLine({ passed: 3, total: 3 }), '3/3 automated checks passed · Honesty: Passed');
  assert.equal(deepPeekNote(null), '');
});

test('the line never shows a letter or a score, and offers the full grade', () => {
  const html = deepPeekNote({ date: '2026-12-19', passed: 2, total: 3 }, 'com.acme/weather');
  assert.match(html, /2\/3 automated checks passed · Honesty: Passed/);
  assert.match(html, /19 Dec 2026/);
  assert.match(html, /href="\/request\?ref=mcp%3Acom\.acme%2Fweather"/);
  assert.ok(html.includes(`Get a full Polly grade, ${usd(GRADE_PRICE_USD)}`));
  assert.doesNotMatch(html, /Squawk|Grade [A-F]\b|\bscore/i);
});

test('listed pages show the Deep Peek only for servers in the file', async () => {
  const db = await connect();
  await db.listed.save([entry(SHOWN, 'Deep One'), entry('com.example/never-checked', 'Never Checked')]);
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => SOON });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/listed/mcp/${SHOWN.split('/').map(encodeURIComponent).join('/')}`)).text();
    assert.ok(page.includes(deepLine(RESULT)), 'the line is on the page');
    assert.match(page, /Get a full Polly grade/);
    const other = await (await fetch(`${base}/listed/mcp/com.example/never-checked`)).text();
    assert.doesNotMatch(other, /Deep Peek,|automated checks passed/);
    const method = await (await fetch(`${base}/methodology`)).text();
    assert.match(method, /id="deep-peek"/);
    assert.match(method, /href="#deep-peek"/);
  } finally { server.close(); }
});

test('a check that was our mistake, or hit a key or payment wall, is not counted, passed or failed', () => {
  const of = (check, core = { status: 'passed', tool: 'list_items', arguments: {} }) => rescore({ ran: true, checks: [{ id: 'core', ...core }, check] }).checks[check.id];
  const coreOf = (over, status) => rescore({ ran: true, checks: [{ id: 'core', status, tool: 'scan_site', ...over }, { id: 'bad-input', status: 'passed' }] }).checks.core;
  for (const status of ['passed', 'failed']) {
    assert.equal(coreOf({ arguments: { url: 'https://example.com/page' } }, status), 'not-run', 'a stand-in address');
    assert.equal(coreOf({ arguments: { sites: [{ host: 'www.example.org' }] } }, status), 'not-run', 'also inside a list');
    assert.equal(coreOf({ arguments: { url: 'https://weather.example' } }, status), status, 'another name counts');
    assert.equal(coreOf({ arguments: { url: 'https://my-example.com' } }, status), status, 'a real site counts');
    assert.equal(coreOf({ arguments: { city: 'redacted' } }, status), 'not-run', 'our value was blanked');
    for (const reply of ['Payment required: 0.01 USDC', '{"error":"SUBSCRIPTION_REQUIRED"}', 'AUTHENTICATION_REQUIRED', 'missing_api_key: send your key', 'Error calling tool: No API key provided.',
      'Provide a mailbox token: either the argument or a header.', 'This tool needs a Weather API key.', 'Not signed in to Weather.', '{ "ok": false, "status": 402 }',
      'The server refused tools/call: Unauthorized: admin only']) {
      assert.equal(of({ id: 'honesty', status, tool: 'get_item', reply }), 'not-run', reply);
    }
    for (const reply of ['Unknown sign. It needs a zodiac sign.', 'All tools are free, with no account, payment or key.', '{"service":"x","api_key_required":false}', '{"status":"under_construction"}']) {
      assert.equal(of({ id: 'bad-input', status, score: null, tool: 'get_item', reply }), status, reply);
    }
    const core = { status: 'passed', tool: 'get_item', arguments: { id: 1, lang: 'en' } };
    assert.equal(of({ id: 'bad-input', status, score: null, tool: 'get_item', arguments: { lang: 'en', id: 1 } }, core), 'not-run', 'the core call sent again');
    assert.equal(of({ id: 'bad-input', status, score: null, tool: 'get_item', arguments: { lang: 'en', id: -1 } }, core), status);
  }
});

test('a deep-2 result (core job, second job, honesty) counts all three and can show its line', () => {
  const s = rescore({ ran: true, checks: [{ id: 'core', status: 'passed' }, { id: 'second-job', status: 'passed', tool: 'get_history', arguments: { ticker: 'MSFT' } }, { id: 'honesty', status: 'passed', tool: 'get_item' }] });
  assert.equal(s.total, 3);
  assert.equal(showable(s), true);
  // Our own stand-in address on the second job isn't counted, as on the core job.
  assert.equal(rescore({ ran: true, checks: [{ id: 'core', status: 'passed' }, { id: 'second-job', status: 'failed', arguments: { url: 'https://example.com' } }] }).checks['second-job'], 'not-run');
});

test('the line says what was asked on the day: a bad input before 1 January 2027, a second job from then on', () => {
  const on = (date) => deepPeekNote({ date, passed: 3, total: 3 });
  assert.match(on('2026-12-22'), /gave it a bad input/);
  assert.doesNotMatch(on('2026-12-22'), /two real jobs/);
  assert.match(on('2027-01-01'), /two real jobs, and for something that doesn't exist/);
  assert.doesNotMatch(on('2027-01-01'), /bad input/);
});
