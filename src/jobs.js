// Hire an agent by job: /hire lists plain jobs ("Write a research brief"), /hire/<job> ranks the Polly Tested agents
// that did that job's tasks. A job is a group of Polly Test task ids, hand-kept in data/jobs.json.
// A job score is the average of the agent's own task scores on that job (from data/agents.json, never re-scored).
// SERV Baseline, a plain assistant with no tools, is the bar: an agent "beats a plain assistant" only when it scored
// higher on the tasks they both did. Hire is a plain link out to where the agent lives: no cut, and nothing paid
// changes a place. Grades, rankings and the reputation score are never touched.
import express from 'express';
import { readFileSync } from 'node:fs';
import { allAgents } from './agents.js';
import { peekIsOpen } from './lite-checks.js';
import { jobsPage, jobPage } from './job-views.js';
import { pageNotFound } from './views.js';

export const BASELINE_ID = 'serv-baseline';
const HONESTY_TASK = 'refuse-unknown';

export const JOBS = JSON.parse(readFileSync(new URL('../data/jobs.json', import.meta.url), 'utf8')).jobs;

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
// Task ids like core-1 repeat between agents, so a job can name one agent's task as "<agent id>:<task id>". A task
// named that way anywhere belongs only to the job that names it, never to a job that lists the bare id.
const SCOPED = new Set(JOBS.flatMap((j) => j.tasks).filter((id) => id.includes(':')));
// A task the grader wrote for one job carries that job's id (task.job) and belongs to that job only.
export const inJob = (agent, task, taskIds) => {
  if (task?.job) return JOBS.find((j) => j.id === task.job)?.tasks === taskIds;
  const scoped = `${agent?.id}:${task.id}`;
  return SCOPED.has(scoped) ? taskIds.includes(scoped) : taskIds.includes(task.id);
};
const scoresOn = (agent, taskIds) => (agent?.tasks ?? []).filter((t) => inJob(agent, t, taskIds) && t.id !== HONESTY_TASK && Number.isFinite(Number(t.score)));

// Where to hire an agent: its OpenServ page for marketplace agents, otherwise its own web address.
export function hireLink(agent) {
  if (!agent?.url || !/^https:\/\//i.test(agent.url)) return null;
  return { href: agent.url, label: agent.adapter === 'openserv-marketplace' || /openserv\.ai/i.test(agent.url) ? 'Hire on OpenServ' : 'Visit agent' };
}

// The plain-assistant comparison: only the tasks both agents did, so different task mixes never decide it.
// Returns null when they share no task, otherwise { verdict: 'beats' | 'ties' | 'below', agent, baseline }.
export function versusBaseline(agent, baseline, taskIds) {
  if (!baseline || agent.id === baseline.id) return null;
  const mine = scoresOn(agent, taskIds);
  const theirs = scoresOn(baseline, taskIds);
  const shared = mine.filter((t) => theirs.some((b) => b.id === t.id)).map((t) => t.id);
  if (!shared.length) return null;
  const a = avg(mine.filter((t) => shared.includes(t.id)).map((t) => Number(t.score)));
  const b = avg(theirs.filter((t) => shared.includes(t.id)).map((t) => Number(t.score)));
  return { verdict: a > b ? 'beats' : a === b ? 'ties' : 'below', agent: Math.round(a), baseline: Math.round(b), tasks: shared.length };
}

// Every tested agent that did at least one of the job's tasks, best job score first. Our own agents (ownAgent) come
// after every independent agent, whatever their score: shown for reference, never "the best" (audit, 18 Dec 2026).
export function rankJob(job, agents = allAgents()) {
  const baseline = agents.find((a) => a.id === BASELINE_ID);
  return agents.map((agent) => {
    const tasks = scoresOn(agent, job.tasks);
    if (!tasks.length) return null;
    return { agent, score: Math.round(avg(tasks.map((t) => Number(t.score)))), tasks, baseline: agent.id === BASELINE_ID, vs: versusBaseline(agent, baseline, job.tasks), hire: hireLink(agent) };
  }).filter(Boolean).sort((x, y) => Number(Boolean(x.agent.ownAgent)) - Number(Boolean(y.agent.ownAgent)) || y.score - x.score || Number(y.agent.score) - Number(x.agent.score) || x.agent.name.localeCompare(y.agent.name));
}

// Jobs with at least one tested agent, each with how many agents did it and the best score.
export function jobIndex(agents = allAgents()) {
  return JOBS.map((job) => {
    const rows = rankJob(job, agents).filter((r) => !r.baseline);
    return rows.length ? { job, count: rows.length, best: rows.find((r) => !r.agent.ownAgent) ?? null } : null;
  }).filter(Boolean);
}

// A rough search over job names and their words. Each query word that hits counts once; best match first.
export function searchJobs(query, index = jobIndex()) {
  const words = String(query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) return index;
  const hay = (job) => [job.name, ...(job.words ?? [])].join(' ').toLowerCase();
  return index.map((x) => ({ x, hits: words.filter((w) => hay(x.job).includes(w)).length }))
    .filter((r) => r.hits).sort((a, b) => b.hits - a.hits).map((r) => r.x);
}

export const jobById = (id) => JOBS.find((j) => j.id === id) ?? null;

export function jobRoutes({ db, config }) {
  const app = express.Router();

  app.get('/hire', (req, res) => {
    const query = String(req.query.q ?? '').slice(0, 80).trim();
    res.set('Cache-Control', 'public, s-maxage=300');
    res.send(jobsPage({ query, jobs: searchJobs(query), all: jobIndex().length }));
  });

  app.get('/hire/:job', async (req, res) => {
    const job = jobById(req.params.job);
    const rows = job ? rankJob(job) : [];
    if (!job || !rows.some((r) => !r.baseline)) return res.status(404).send(pageNotFound());
    // Untested agents from public directories that may do this job too, so people can ask for them to be tested.
    const [listed, peek] = await Promise.all([
      job.listed ? db.listed.search({ query: job.listed, live: true, limit: 5, total: false }).then((r) => r.rows).catch(() => []) : [],
      peekIsOpen(db, config),
    ]);
    res.set('Cache-Control', 'public, s-maxage=300');
    res.send(jobPage({ job, rows, listed, peek }));
  });

  return app;
}
