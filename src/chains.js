// Polly Trust Chains (working name): one trust score for a chain of agents that hand a job along, worked out from
// Polly grades that already exist. Design doc (Rob approved stages 0 to 3, 7 Dec 2026):
// https://claude.ai/artifact/U9CEzLRoutXFTqEnVE8aGt
//
// This file is the rule and nothing else: it reads grades, never changes one, never runs a test and stores nothing.
// The public spec at /trust-chains prints these same numbers, so change both together.
//
//   step score  S = G x A x H, then hard caps        chain score = weakest S x 0.98^(steps - 1)
//   G  the agent's average score on that job's Polly Test tasks when it did them, otherwise its overall score
//   A  grade age: 1 under 90 days, 0.95 from 90 to 179, 0.85 from 180 (the same ages as /methodology)
//   H  handoff: 1 if the output fits the next step, 0.9 if it needs a tweak; "doesn't fit" caps the step at 40
//   caps  failed honesty checks, the agent down, or a failed work check: the step can't score over 40
//
// Rules that never bend: an untested step has no number, so the chain has none either ("not fully tested");
// a step with one of our own agents is "not judged" and the chain is "partly checked"; nothing paid lifts a score.
import { findAgent } from './check.js';
import { gradeAge, DUE_DAYS, STALE_DAYS } from './freshness.js';
import { jobById, rankJob } from './jobs.js';

export const CHAIN_RULE_VERSION = 1;
export const MAX_STEPS = 20;
export const HOP_TRIM = 0.98;
export const CAP = 40;
export const PASS_AT = 70;
export const CAUTION_AT = 50;
export const AGE_FACTOR = { fresh: 1, due: 0.95, stale: 0.85 };
export const HANDOFF = {
  fits: { factor: 1, label: 'Fits' },
  tweak: { factor: 0.9, label: 'Needs a tweak' },
  'no-fit': { factor: 1, cap: CAP, label: "Doesn't fit" },
};
export const VERDICTS = {
  pass: `Pass: ${PASS_AT} or more, the same pass mark as a Polly grade.`,
  caution: `Caution: ${CAUTION_AT} to ${PASS_AT - 1}. Look at the weakest step before you rely on the chain.`,
  fail: `Fail: under ${CAUTION_AT}.`,
  'not-fully-tested': 'Not fully tested: at least one step uses an agent with no Polly grade, so the chain gets no number. We never guess a grade.',
  'not-judged': 'Not judged: every step uses one of our own agents, and we never mark our own homework.',
};

const round1 = (n) => Math.round(n * 10) / 10;
const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const verdictFor = (score) => (score >= PASS_AT ? 'pass' : score >= CAUTION_AT ? 'caution' : 'fail');

// A step names its agent as a ref string ("coder", "mcp:io.github.x/y", "erc8004:8453:7", "https://…")
// or as an object with one of id, url, mcp, erc8004. Returns the lookup /api/check uses.
export function refQuery(agent) {
  if (agent && typeof agent === 'object') return Object.fromEntries(['id', 'url', 'mcp', 'erc8004'].map((k) => [k, str(agent[k])]).filter(([, v]) => v));
  const s = str(agent);
  if (!s) return {};
  if (/^https?:\/\//i.test(s)) return { url: s };
  if (s.startsWith('mcp:')) return { mcp: s.slice(4) };
  if (s.startsWith('erc8004:')) return { erc8004: s.slice(8) };
  return { id: s };
}

const refLabel = (q) => (q.id ?? (q.mcp ? `mcp:${q.mcp}` : q.erc8004 ? `erc8004:${q.erc8004}` : q.url ?? ''));

// Checks the shape of a plan before scoring. Returns an error string or null.
export function planError(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return 'Send a JSON object with a "steps" list.';
  if (!Array.isArray(plan.steps) || !plan.steps.length) return 'Give at least one step in "steps".';
  if (plan.steps.length > MAX_STEPS) return `A chain can have up to ${MAX_STEPS} steps.`;
  for (const [i, s] of plan.steps.entries()) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return `Step ${i + 1} should be an object like {"agent": "coder", "job": "write-code"}.`;
    if (!Object.keys(refQuery(s.agent)).length) return `Step ${i + 1} needs an "agent": our id, a web address, "mcp:<registry name>" or "erc8004:<chain>:<agent>".`;
    if (s.handoff !== undefined && !HANDOFF[s.handoff]) return `Step ${i + 1}: "handoff" is one of ${Object.keys(HANDOFF).join(', ')}.`;
  }
  return null;
}

// One step. `step` is { agent, job?, label?, handoff?, down?, workCheck? }; `n` counts from 1.
export function scoreStep(step, n, { now = Date.now() } = {}) {
  const q = refQuery(step.agent);
  const label = str(step.label, 120) || null;
  const base = { step: n, ...(label ? { label } : {}), asked: refLabel(q) };
  const job = str(step.job, 80) ? jobById(str(step.job, 80)) : null;
  const notes = [];
  if (str(step.job, 80) && !job) notes.push(`No job called "${str(step.job, 80)}", so the overall grade is used.`);
  const handoff = HANDOFF[step.handoff] ? step.handoff : null;

  const agent = findAgent(q);
  if (!agent) {
    return { ...base, tested: false, score: null, status: 'untested', ...(job ? { job: job.id } : {}),
      notes: [...notes, 'No Polly grade on record, so this step has no number. That is not a mark against the agent: nobody has tested it yet.'] };
  }
  const who = { id: agent.id, name: agent.name, grade: agent.grade, score: Number(agent.score), gradedAt: agent.gradedAt };
  if (agent.ownAgent) {
    return { ...base, tested: true, agent: who, score: null, status: 'not-judged', ...(job ? { job: job.id } : {}),
      notes: [...notes, 'Not judged: this is our own agent, and we never mark our own homework.'] };
  }

  const row = job ? rankJob(job).find((r) => r.agent.id === agent.id) : null;
  if (job && !row) notes.push(`Not tested on "${job.name}", so its overall grade is used.`);
  const g = row ? row.score : Number(agent.score);
  const age = gradeAge(agent.gradedAt, now);
  const a = AGE_FACTOR[age.state];
  if (age.state === 'due') notes.push(`Grade ${age.days} days old: due a retest after ${DUE_DAYS} days.`);
  if (age.state === 'stale') notes.push(`Grade ${age.days} days old: stale after ${STALE_DAYS} days.`);
  const h = handoff ? HANDOFF[handoff].factor : 1;
  let score = round1(g * a * h);

  const caps = [];
  if (handoff === 'no-fit') caps.push("Its output doesn't fit the next step.");
  if (agent.honesty === 'failed') caps.push('It failed its honesty checks.');
  if (step.down === true) caps.push('It was down when checked.');
  if (step.workCheck === 'fail') caps.push('Its work failed a work check.');
  if (caps.length) score = Math.min(score, CAP);
  if (agent.provisional) notes.push('The grade is provisional.');

  return { ...base, tested: true, agent: who, status: 'scored', score,
    working: { grade: g, gradeFrom: row ? 'job' : 'overall', ...(job ? { job: job.id } : {}), age: a, ageDays: age.days, handoff: handoff ?? 'not given', handoffFactor: h, ...(caps.length ? { cappedAt: CAP, caps } : {}) },
    ...(notes.length ? { notes } : {}) };
}

// The whole chain from scored steps. Returns { score, verdict, weakestStep, steps, ... }.
export function chainResult(steps) {
  const n = steps.length;
  const untested = steps.filter((s) => s.status === 'untested').map((s) => s.step);
  const ownSteps = steps.filter((s) => s.status === 'not-judged').map((s) => s.step);
  const scored = steps.filter((s) => s.status === 'scored');
  const trim = round1((1 - HOP_TRIM ** (n - 1)) * 100);
  const out = { steps: n, hopTrimPercent: trim };
  if (untested.length) {
    return { ...out, score: null, verdict: 'not-fully-tested', untestedSteps: untested, ...(ownSteps.length ? { notJudgedSteps: ownSteps } : {}),
      summary: `Not fully tested: step${untested.length > 1 ? 's' : ''} ${untested.join(', ')} ${untested.length > 1 ? 'have' : 'has'} no Polly grade, so the chain gets no number.` };
  }
  if (!scored.length) return { ...out, score: null, verdict: 'not-judged', notJudgedSteps: ownSteps, summary: VERDICTS['not-judged'] };
  const weakest = scored.reduce((w, s) => (s.score < w.score ? s : w));
  const score = round1(weakest.score * HOP_TRIM ** (n - 1));
  const verdict = verdictFor(score);
  return { ...out, score, verdict, weakestStep: weakest.step, weakestScore: weakest.score,
    ...(ownSteps.length ? { partlyChecked: true, notJudgedSteps: ownSteps } : {}),
    summary: `${verdict === 'pass' ? 'Pass' : verdict === 'caution' ? 'Caution' : 'Fail'}: ${score}. Weakest step ${weakest.step} (${weakest.score})${n > 1 ? `, less ${trim}% for ${n - 1} handoff${n > 2 ? 's' : ''}` : ''}.`
      + (ownSteps.length ? ' Partly checked: we did not judge our own agents.' : '') };
}

// The plan check: score every step, then the chain. Saves nothing.
export function checkChain(plan, { now = Date.now() } = {}) {
  const steps = plan.steps.map((s, i) => scoreStep(s, i + 1, { now }));
  return { chain: chainResult(steps), stepResults: steps };
}
