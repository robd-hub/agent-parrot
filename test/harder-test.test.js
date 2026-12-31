import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { allAgents, peckingOrder } from '../src/agents.js';
import { answerSizeOf } from '../src/answer-size.js';
import { chooseAgents } from '../src/choose.js';
import { criteriaJson, MCP_LIMITS, MCP_POINTS_OFF } from '../src/criteria.js';
import { gradeMoves } from '../src/digest.js';
import { isEarlierTest } from '../src/freshness.js';
import { methodologyPage } from '../src/methodology-views.js';
import { ratingFactors } from '../src/rating-report.js';
import { RULEBOOK } from '../src/rulebook.js';
import { judgeNote, shortTestTag } from '../src/views.js';

// Rulebook 5.0: a harder test for tool servers.
const tasks = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, score: 95 }));
const mcp = (id, score, rulebook, over = {}) => ({ id, name: id, description: id, adapter: 'mcp', score, grade: score >= 90 ? 'A' : 'B', rulebook, gradedAt: '2027-01-02T00:00:00Z', honesty: null, provisional: false, tasks: tasks(8), ...over });

test('an earlier tool-server grade sorts below a 5.0 grade with the same letter, and above the next letter', () => {
  const agents = [mcp('old-a', 99, '4.10'), mcp('new-a', 91, '5.0'), mcp('new-b', 88, '5.0'), mcp('old-b', 89, undefined), { ...mcp('writer-a', 95, '3.4'), adapter: 'http-json', tasks: tasks(10) }, mcp('later-a', 91, '5.1')];
  assert.deepEqual(peckingOrder(null, agents).map((a) => [a.id, a.place]), [['writer-a', 1], ['later-a', 2], ['new-a', 2], ['old-a', 4], ['new-b', 5], ['old-b', 6]]);
  const { picks } = chooseAgents({ limit: 4 }, { baseUrl: 'https://a.example', graderUrl: 'https://g.example', now: Date.parse('2027-01-03T00:00:00Z'), agents });
  assert.deepEqual(picks.map((p) => p.id), ['writer-a', 'later-a', 'new-a', 'old-a']);
  const { top } = gradeMoves(agents.map((a) => ({ ...a, history: [{ date: a.gradedAt, score: a.score, grade: a.grade, rulebook: a.rulebook }] })), '2026-12-28');
  assert.deepEqual(top.map((a) => a.id), ['writer-a', 'later-a', 'new-a']);
  assert.ok(!('adapter' in top[0]));
});

test('only tool servers from before 5.0 carry the Earlier test tag', () => {
  assert.match(shortTestTag(mcp('x', 99, '4.11')), /#earlier-test"[^>]*>Earlier test</);
  assert.equal(shortTestTag(mcp('x', 99, '5.0')), '');
  assert.match(shortTestTag(mcp('x', 99, undefined, { tasks: tasks(3) })), /Provisional/);
  assert.equal(isEarlierTest({ adapter: 'http-json', rulebook: '3.4' }), false);
  assert.equal(isEarlierTest(mcp('x', 99, '10.0')), false);
});

test('sync takes the grader\'s limits and points off, and matches its score', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-harder-'));
  const data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'results'), { recursive: true });
  const t = (id, over = {}) => ({ taskId: id, prompt: 'p', criteria: 'c', output: 'Tool `x` called with {}:\n\nshort', serv: { score: 100, summary: 's' }, reppo: { status: 'done', score: 100, critiques: [] }, ...over });
  const pointsOff = { total: 6, size: { points: 6, tokens: 15000 }, speed: { points: 0, ms: 900 } };
  const run = { date: '2027-01-02T00:00:00Z', rulebook: '5.0', score: 79, grade: 'C', pointsOff,
    tasks: [t('a', { reply: { chars: 60000, calls: 1 } }), t('b', { reply: { chars: 60000, calls: 1 }, limit: { ceiling: 70, reason: 'one looked-up fact is missing' } })] };
  fs.writeFileSync(path.join(data, 'agents.json'), JSON.stringify([{ id: 'one', name: 'one', description: 'd', adapter: 'mcp', endpoint: 'https://one.test/mcp', tasks: [] }]));
  fs.writeFileSync(path.join(data, 'results', 'one.json'), JSON.stringify({ agentId: 'one', runs: [{ ...run, date: '2026-12-29T00:00:00Z', rulebook: '4.10', score: 100, grade: 'A', pointsOff: undefined, tasks: [t('a'), t('b')] }, run] }));
  const out = path.join(dir, 'out', 'agents.json');
  execFileSync(process.execPath, [path.resolve('scripts/sync-grades.mjs'), data, out]);
  const [one] = JSON.parse(fs.readFileSync(out, 'utf8')).agents;
  assert.deepEqual([one.score, one.grade, one.tasks.map((x) => x.score), one.history.map((h) => h.score)], [79, 'C', [100, 70], [100, 79]]);
  assert.deepEqual(one.pointsOff, pointsOff);
  assert.equal(one.answerSize.tokens, 15000);
  assert.match(judgeNote(one.tasks[1]), /70 at most:<\/b> one looked-up fact is missing\./);
  const off = ratingFactors(one).find((f) => f.name === 'Points off');
  assert.deepEqual([off.result, off.note], ['−6', 'About 15,000 tokens a lookup (−6)']);
  assert.ok(!ratingFactors({ ...one, pointsOff: { ...pointsOff, total: 0 } }).some((f) => f.name === 'Points off'));
  assert.equal(answerSizeOf(['a'.repeat(400)]).tokens, 100);
});

test('How we grade and the criteria for agents say what rulebook 5.0 says', () => {
  const rules = RULEBOOK.find((v) => v.version === '5.0').changes.join(' ');
  for (const n of [MCP_LIMITS.oneFactMissing, MCP_LIMITS.moreMissing, MCP_LIMITS.passedOffOrShownAsCurrent]) assert.ok(rules.includes(`${n} at most`), String(n));
  assert.match(rules, new RegExp(`loses ${MCP_POINTS_OFF.size[0].points} points .*5,000 tokens or more, and ${MCP_POINTS_OFF.size[1].points} from 10,000`));
  assert.match(rules, new RegExp(`loses ${MCP_POINTS_OFF.speed[0].points} points .*${MCP_POINTS_OFF.speed[0].seconds} seconds or more, and ${MCP_POINTS_OFF.speed[1].points} from ${MCP_POINTS_OFF.speed[1].seconds}`));
  const page = methodologyPage({ agents: allAgents() });
  assert.match(page, /Mostly right is a 70/);
  assert.match(page, /6 points when a typical lookup hands back 10,000 tokens or more/);
  assert.doesNotMatch(page, /which they never change|5 core tasks, 2 hard cases/);
  assert.equal(criteriaJson({ baseUrl: 'https://a.example', graderUrl: 'https://g.example' }).scoring.mcpServer.mostAnAnswerCanScore.oneFactMissing, 70);
});
