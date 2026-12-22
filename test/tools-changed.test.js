import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { allAgents, agentById } from '../src/agents.js';
import { toolsChanged, toolsChangedCounts } from '../src/freshness.js';
import { feedAgent, feedAgentV2 } from '../src/feed.js';
import { pollyCheck } from '../src/check.js';
import { chooseAgents } from '../src/choose.js';
import { agentPage } from '../src/views.js';

const urls = { baseUrl: 'https://site.test', graderUrl: 'https://grader.test' };
const change = { since: '2026-12-24T01:40:00.000Z', added: 2, removed: 0, updated: 1 };
const base = allAgents().find((a) => a.adapter === 'mcp' && !a.provisional);

test('counts read in plain words', () => {
  assert.equal(toolsChangedCounts(change), '2 added and 1 updated');
  assert.equal(toolsChangedCounts({ added: 0, removed: 1, updated: 0 }), '1 removed');
  assert.equal(toolsChanged({}), null);
});

test('the agent page says it once, with the retest link, and only when the tools changed', () => {
  const html = agentPage({ agent: { ...base, toolsChanged: change }, place: 1, total: 8 });
  assert.equal(html.match(/Tools updated since this test/g).length, 1);
  assert.match(html, /2 added and 1 updated, first seen 24 Dec(ember)? 2026/);
  assert.ok(html.includes(`<a href="/request?ref=${base.id}">Get the new version graded for $2.50</a>`));
  assert.ok(!agentPage({ agent: { ...base, toolsChanged: undefined }, place: 1, total: 8 }).includes('Tools updated'));
});

test('grades API v2 carries it; v1 and the grade stay as they were', () => {
  const agent = { ...base, toolsChanged: change };
  assert.deepEqual(feedAgentV2(agent, urls).toolsChanged, change);
  assert.equal(feedAgentV2({ ...base, toolsChanged: undefined }, urls).toolsChanged, null);
  assert.deepEqual(feedAgent(agent, urls), feedAgent(base, urls));
  assert.equal(feedAgentV2(agent, urls).rating.label, feedAgentV2(base, urls).rating.label);
});

test('the hire check notes it without moving the verdict, and picks keep their order', () => {
  const agent = agentById(base.id);
  const had = agent.toolsChanged;
  delete agent.toolsChanged;
  try {
    const now = Date.parse(agent.gradedAt) + 86400000;
    const before = pollyCheck({ id: agent.id }, { ...urls, now });
    const ask = { minGrade: 'F', fullTest: '0', limit: 10 };
    const order = chooseAgents(ask, { ...urls, now }).picks.map((p) => p.id);
    assert.equal(before.toolsChanged, null);
    agent.toolsChanged = change;
    const after = pollyCheck({ id: agent.id }, { ...urls, now });
    assert.equal(after.verdict, before.verdict);
    assert.deepEqual(after.reasons, before.reasons);
    assert.deepEqual(after.toolsChanged, change);
    assert.ok(after.notes.some((n) => /tools were updated after this test \(2 added and 1 updated, first seen 2026-12-24\)/.test(n)));
    const picks = chooseAgents(ask, { ...urls, now }).picks;
    assert.deepEqual(picks.map((p) => p.id), order);
    assert.deepEqual(picks.find((p) => p.id === agent.id).toolsChanged, change);
  } finally {
    if (had) agent.toolsChanged = had; else delete agent.toolsChanged;
  }
});

test('sync copies a change only for the test on show', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-tools-'));
  const data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'results'), { recursive: true });
  const date = '2026-12-20T00:00:00.000Z';
  fs.writeFileSync(path.join(data, 'agents.json'), JSON.stringify(['one', 'two'].map((id) => ({ id, name: id, description: id, adapter: 'mcp', endpoint: `https://${id}.test/mcp`, tasks: [] }))));
  for (const id of ['one', 'two']) {
    fs.writeFileSync(path.join(data, 'results', `${id}.json`), JSON.stringify({ agentId: id, runs: [{ date, score: 90, grade: 'A', tasks: [{ taskId: 't', prompt: 'p', criteria: 'c', output: 'o', serv: { score: 90, summary: 's' }, reppo: { status: 'done', score: 90, critiques: [] } }] }] }));
  }
  fs.writeFileSync(path.join(data, 'tool-watch.json'), JSON.stringify({ one: { testedAt: date, changed: change }, two: { testedAt: '2026-11-01T00:00:00.000Z', changed: change } }));
  const out = path.join(dir, 'out', 'agents.json');
  execFileSync(process.execPath, [path.resolve('scripts/sync-grades.mjs'), data, out]);
  const { agents } = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(agents.find((a) => a.id === 'one').toolsChanged, change);
  assert.equal('toolsChanged' in agents.find((a) => a.id === 'two'), false);
});
