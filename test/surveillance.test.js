import test from 'node:test';
import assert from 'node:assert/strict';
import { outlook, ratingActions, reviewOutcome } from '../src/rating-report.js';
import { surveillanceStatus, loadSurveillance } from '../src/surveillance.js';
import { methodologyPage } from '../src/methodology-views.js';
import { ratingActionsJson } from '../src/rulebook-views.js';
import { allAgents } from '../src/agents.js';

const day = (n) => new Date(Date.UTC(2026, 11, 1) + n * 86400000).toISOString();
const NOW = Date.UTC(2026, 11, 11);
const tasks = (n, score = 95) => Array(n).fill(0).map(() => ({ score, honesty: null }));

test('the surveillance log shipped with the site says it is off', () => {
  const log = loadSurveillance();
  assert.equal(log.mode, 'off');
  assert.deepEqual(surveillanceStatus(log), { on: false, reviews: 0, firstReview: null, staleFlags: 0 });
  assert.equal(surveillanceStatus(null).on, false);
});

test('a 90-day review under way puts the outlook Under review', () => {
  const agent = { grade: 'A', score: 97, gradedAt: day(0), tasks: tasks(10), history: [{ date: day(-90), score: 96, grade: 'A' }, { date: day(0), score: 97, grade: 'A' }], reviewUnderWay: { since: day(9), issue: 140 } };
  const o = outlook(agent, NOW);
  assert.equal(o.word, 'Under review');
  assert.equal(o.note, '90-day review under way');
  assert.match(o.why, /10 Dec 2026/);
  assert.equal(outlook({ ...agent, reviewUnderWay: null }, NOW).word, 'Stable');
});

test('a 90-day review is marked in the rating actions and shows how the outlook moved', () => {
  // Rated A on the short test (outlook Under review), then kept at A on the full test by a 90-day review.
  const agent = { grade: 'A', score: 96, gradedAt: day(5), tasks: tasks(10),
    history: [{ date: day(-90), score: 95, grade: 'A', taskCount: 3 }, { date: day(5), score: 96, grade: 'A', taskCount: 10, trigger: 'surveillance' }] };
  const acts = ratingActions(agent);
  assert.equal(acts[0].review, true);
  assert.equal(acts[1].review, undefined);
  const r = reviewOutcome(agent, NOW);
  assert.equal(r.action, 'Kept at A');
  assert.equal(r.move, 1);
  assert.equal(r.before.word, 'Under review');
  assert.equal(r.after.word, 'Stable');
  assert.equal(r.changed, true);
  // A test anyone asked for is not a review.
  assert.equal(reviewOutcome({ ...agent, history: agent.history.map(({ trigger, ...h }) => h) }, NOW), null);
});

test('/methodology explains 90-day reviews and whether they are on', () => {
  const off = methodologyPage({ agents: allAgents(), contactEmail: '', surveillance: { on: false, reviews: 0 } });
  assert.match(off, /id="surveillance"/);
  assert.match(off, /a \$2\.50 retest brings it up to date/);
  assert.doesNotMatch(off, /at our cost/);
  const on = methodologyPage({ agents: allAgents(), contactEmail: '', surveillance: { on: true, reviews: 2 } });
  assert.match(on, /started 2 of these reviews itself/);
});

test('the rating actions JSON marks 90-day reviews only', () => {
  const agents = [{ id: 'x', name: 'X', grade: 'A', score: 96, gradedAt: day(5), tasks: tasks(10),
    history: [{ date: day(-90), score: 95, grade: 'A' }, { date: day(5), score: 96, grade: 'A', trigger: 'surveillance' }] }];
  const json = ratingActionsJson({ agents });
  assert.equal(json.actions[0].review, true);
  assert.equal('review' in json.actions[1], false);
});
