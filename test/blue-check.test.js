import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasBlueCheck, blueCheckFact, blueCheckUpkeep, resetBlueCheck, BLUE_CHECK_DAYS } from '../src/blue-check.js';
import { allAgents } from '../src/agents.js';
import { chooseAgents } from '../src/choose.js';
import { feedAgentV2 } from '../src/feed.js';
import { badgeFor } from '../src/claims.js';
import { badgeSvg } from '../src/claim-views.js';
import { agentTable, agentCard, blueCheck, directoryPage } from '../src/views.js';

const urls = { baseUrl: 'https://x.test', graderUrl: 'https://g.test' };
const NOW = Date.parse('2026-12-30T00:00:00Z');
const good = { id: 'acme', name: 'Acme <b>', description: 'd', category: 'research', grade: 'A', score: 95, adapter: 'mcp', honesty: null, provisional: false,
  gradedAt: new Date(NOW - 5 * 864e5).toISOString(), tasks: Array.from({ length: 8 }, () => ({ score: 95 })) };
const up = () => false;

test('the check needs a full-test A, under 90 days old, on an agent that is up', () => {
  assert.equal(hasBlueCheck(good, NOW, up), true);
  assert.equal(hasBlueCheck({ ...good, grade: 'B' }, NOW, up), false);
  assert.equal(hasBlueCheck({ ...good, tasks: good.tasks.slice(0, 3) }, NOW, up), false, 'short test');
  assert.equal(hasBlueCheck({ ...good, provisional: true }, NOW, up), false, 'judges still scoring');
  assert.equal(hasBlueCheck({ ...good, honesty: 'failed' }, NOW, up), false);
  assert.equal(hasBlueCheck({ ...good, ownAgent: true }, NOW, up), false, 'never our own');
  assert.equal(hasBlueCheck(good, NOW, (id) => id === 'acme'), false, 'down');
  const at = (days) => hasBlueCheck({ ...good, gradedAt: new Date(NOW - days * 864e5).toISOString() }, NOW, up);
  assert.equal(at(BLUE_CHECK_DAYS - 1), true);
  assert.equal(at(BLUE_CHECK_DAYS), false);
  assert.equal(hasBlueCheck(null), false);
});

test('an outage takes the check away; a database error keeps the last reading', async () => {
  resetBlueCheck();
  const a = allAgents().find((x) => hasBlueCheck(x, Date.parse(x.gradedAt)));
  let t = new Date(a.gradedAt);
  let reads = 0;
  const run = (path, testedDown) => new Promise((done) => blueCheckUpkeep({ now: () => t, db: { chains: { testedDown } } })({ path }, {}, done));
  await run('/style.css', async () => { reads++; return []; });
  assert.equal(reads, 0, 'no read for a page without the check');
  await run('/agents', async () => { reads++; return [a.id]; });
  assert.equal(blueCheckFact(a, t.getTime()).blueCheck, false);
  t = new Date(t.getTime() + 36e5);
  await run('/agents', async () => { reads++; return []; });
  assert.equal(reads, 1, 'kept for a few hours');
  t = new Date(t.getTime() + 7 * 36e5);
  await run('/agents', async () => { throw new Error('asleep'); });
  assert.equal(blueCheckFact(a, t.getTime()).blueCheck, false);
  t = new Date(t.getTime() + 7 * 36e5);
  await run('/agents', async () => []);
  assert.equal(blueCheckFact(a, t.getTime()).blueCheck, true);
  resetBlueCheck();
});

test('agents can read it and filter by it', () => {
  const a = { ...allAgents().find((x) => x.grade === 'A' && !x.ownAgent), score: 95, gradedAt: good.gradedAt };
  const b = { ...a, id: 'other', score: 99, gradedAt: new Date(NOW - 100 * 864e5).toISOString() };
  const v2 = feedAgentV2(a, urls, NOW);
  assert.equal(v2.blueCheck, true);
  assert.equal(v2.blueCheckUntil, new Date(NOW + 85 * 864e5).toISOString());
  const all = chooseAgents({}, { ...urls, now: NOW, agents: [a, b] });
  assert.deepEqual(all.picks.map((p) => p.blueCheck), [false, true]);
  const only = chooseAgents({ blueCheck: '1' }, { ...urls, now: NOW, agents: [a, b] });
  assert.deepEqual(only.picks.map((p) => p.id), [a.id]);
  assert.match(only.leftOut[0].why.join(' '), /No blue check/);
});

test('it shows beside the name and on every badge look, and the Claimed badge is not blue', () => {
  const now = { ...good, gradedAt: new Date().toISOString() };
  const old = { ...now, gradedAt: '2026-01-01T00:00:00Z' };
  assert.match(agentTable([{ ...now, place: 1 }]), /Acme &lt;b&gt; <span class="blue-check"/);
  assert.match(agentCard(now), /class="blue-check"/);
  assert.match(blueCheck(now, { tap: true }), /<details class="blue-check[^>]*>.*Polly A, tested .*methodology#blue-check/s);
  assert.equal(blueCheck(old), '');
  for (const style of ['flat', 'dark', 'light', 'rosette']) {
    assert.match(badgeSvg({ ...badgeFor({ tested: now }), style }), /Blue check/, style);
    assert.doesNotMatch(badgeSvg({ ...badgeFor({ tested: old }), style }), /Blue check|#1d7ff0/, style);
  }
  assert.equal(badgeFor({ row: null }).colour, 'grey');
});

test('the key on the Pecking Order explains each mark, and names bars only where they show', () => {
  const key = (view) => directoryPage({ agents: [good], rows: [good], view, listings: [] }).match(/<p class="pk-key"[\s\S]*?<\/p>/)[0];
  assert.match(key('table'), /holds an A from a full test in the last 90 days[\s\S]*Prime Nut[\s\S]*Squawk Score, 0 to 100[\s\S]*a bar per task, height = score: green 80\+, amber 50\+, red under 50[\s\S]*href="\/methodology#grade">How to read this/);
  assert.match(key('cards'), /holds an A from a full test in the last 90 days[\s\S]*Prime Nut[\s\S]*Squawk Score, 0 to 100/);
  assert.doesNotMatch(key('cards'), /bar/);
});
