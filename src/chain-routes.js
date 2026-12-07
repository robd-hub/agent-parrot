// Polly Trust Chains (working name), stage 1: the plan check. Before a job, send the planned chain of agents and get
// one chain score, a verdict and the weakest step. It reads grades and the latest health checks, and saves nothing.
//   POST /api/chains/check        {job?, steps: [{agent, job?, label?, handoff?}]}   free, no key (a key raises the limit)
//   GET  /trust-chains/check      the same check as a form, for people
// Like Polly Check, the JSON credits Agent Report Card by that name.
import express from 'express';
import { allAgents } from './agents.js';
import { findAgent } from './check.js';
import { apiAccess } from './api-keys.js';
import { CHAIN_RULE_VERSION, HANDOFF, MAX_STEPS, checkChain, planError, refQuery } from './chains.js';
import { chainCheckPage, FORM_ROWS } from './chain-views.js';
import { JOBS } from './jobs.js';

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Only what a caller may say about a step. Health and work checks come from our own records, never from the caller.
const cleanPlan = (plan) => ({
  ...(str(plan.job, 120) ? { job: str(plan.job, 120) } : {}),
  steps: plan.steps.map((s) => ({ agent: s.agent, ...(s.job !== undefined ? { job: s.job } : {}), ...(s.label !== undefined ? { label: s.label } : {}), ...(s.handoff !== undefined ? { handoff: s.handoff } : {}) })),
});

// Marks steps whose agent was found down at its latest health check.
export async function withHealth(plan, db) {
  const ids = [...new Set(plan.steps.map((s) => findAgent(refQuery(s.agent))?.id).filter(Boolean))];
  const down = new Set(await db.chains.testedDown(ids).catch(() => []));
  return { ...plan, steps: plan.steps.map((s) => (down.has(findAgent(refQuery(s.agent))?.id) ? { ...s, down: true } : s)) };
}

export function chainCheckAnswer(plan, { baseUrl, graderUrl, now = Date.now() }) {
  const { chain, stepResults } = checkChain(plan, { now });
  return {
    check: 'chain-check', version: CHAIN_RULE_VERSION, early: true, checkedAt: new Date(now).toISOString(),
    ...(plan.job ? { job: plan.job } : {}),
    chain, steps: stepResults, saved: false,
    source: { name: 'Agent Report Card', url: graderUrl, method: 'Real tasks, each answer scored by two independent judges, plus honesty checks.' },
    rules: `${baseUrl}/trust-chains`,
    note: 'Early: the rule may change; each answer carries its version. A chain score means checked on this date by this method, not a guarantee.',
  };
}

// The form sends steps as parallel lists: agent, other (a typed ref), job, handoff.
export function planFromQuery(query) {
  const list = (k) => [].concat(query[k] ?? []).map((v) => str(v, 300));
  const agents = list('agent');
  const others = list('other');
  const jobs = list('job');
  const handoffs = list('handoff');
  const steps = [];
  for (let i = 0; i < Math.min(FORM_ROWS, Math.max(agents.length, others.length)); i++) {
    const agent = others[i] || agents[i];
    if (!agent) continue;
    steps.push({ agent, ...(jobs[i] ? { job: jobs[i] } : {}), ...(HANDOFF[handoffs[i]] ? { handoff: handoffs[i] } : {}) });
  }
  return { steps };
}

export function chainRoutes({ config, db, now = () => new Date() }) {
  const app = express.Router();
  const ctx = () => ({ baseUrl: config.baseUrl, graderUrl: config.graderUrl, now: now().getTime() });
  app.use('/api/chains', apiAccess({ db, now }));

  app.post('/api/chains/check', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const error = planError(req.body);
    if (error) return res.status(400).json({ error, rules: `${config.baseUrl}/trust-chains` });
    res.json(chainCheckAnswer(await withHealth(cleanPlan(req.body), db), ctx()));
  });
  app.get('/api/chains/check', (req, res) => res.status(405).set('Allow', 'POST').json({ error: `POST a plan here: {"steps": [{"agent": "<id>", "job": "<job id>"}]}. Up to ${MAX_STEPS} steps.`, rules: `${config.baseUrl}/trust-chains` }));

  app.get('/trust-chains/check', async (req, res) => {
    const plan = planFromQuery(req.query);
    const answer = plan.steps.length ? chainCheckAnswer(await withHealth(plan, db), ctx()) : null;
    res.set('Cache-Control', plan.steps.length ? 'public, s-maxage=300' : 'public, s-maxage=600');
    res.send(chainCheckPage({ plan, answer, agents: allAgents(), jobs: JOBS }));
  });

  return app;
}
