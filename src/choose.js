// Choose an agent: "who is best for this job?" as one call, for agents that hire agents.
//   GET /api/v2/choose?job=<job id>&minGrade=B&maxAgeDays=180&fullTest=1&min=<score>&limit=3
//   MCP tool choose_agent at POST /mcp (src/check.js), same answer.
// It applies the "how to choose" rules in /api/v2/criteria.json to the graded agents: filter, then rank by job score
// (or Squawk Score), then independent agents before our own on a tie, then the newer test, then steadier answers. Every agent left out says why, so a builder can see
// what would bring their agent back in (a full test, a retest). Reads grades only; never changes a grade or a ranking.
import { allAgents } from './agents.js';
import { gradeAge, isShortTest, STALE_DAYS } from './freshness.js';
import { jobById, rankJob, BASELINE_ID } from './jobs.js';
import { ratingLabel } from './rating-report.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd } from './prices.js';

export const CHOOSE_VERSION = 1;
const ORDER = ['A', 'B', 'C', 'D', 'F'];
export const CHOOSE_DEFAULTS = { minGrade: 'B', maxAgeDays: STALE_DAYS, fullTest: true, limit: 3 };
const MAX_LIMIT = 10;

const str = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bool = (v, d) => (v === undefined || v === null || v === '' ? d : !['0', 'false', 'no'].includes(String(v).toLowerCase()));
const num = (v, d, lo, hi) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? d : Math.min(hi, Math.max(lo, Number(v))));

// Reads the question, with the recommended defaults where nothing is given.
export function chooseQuery(q = {}) {
  const grade = str(q.minGrade, 1).toUpperCase();
  return {
    job: str(q.job, 60) || null,
    minGrade: ORDER.includes(grade) ? grade : CHOOSE_DEFAULTS.minGrade,
    maxAgeDays: Math.round(num(q.maxAgeDays, CHOOSE_DEFAULTS.maxAgeDays, 1, 3650)),
    fullTest: bool(q.fullTest, CHOOSE_DEFAULTS.fullTest),
    min: q.min === undefined || q.min === '' ? null : num(q.min, null, 0, 100),
    limit: Math.round(num(q.limit, CHOOSE_DEFAULTS.limit, 1, MAX_LIMIT)),
  };
}

// Why an agent doesn't meet the question, in plain words. Empty when it does.
function whyNot(agent, have, q, age) {
  const why = [];
  if (ORDER.indexOf(agent.grade) > ORDER.indexOf(q.minGrade)) why.push(`Grade ${agent.grade} is below ${q.minGrade}.`);
  if (agent.honesty === 'failed') why.push('Failed the honesty check.');
  if (q.fullTest && isShortTest(agent)) why.push('Graded on the older short test, not the full test.');
  if (age.days > q.maxAgeDays) why.push(`Grade is ${age.days} days old (limit ${q.maxAgeDays}).`);
  if (agent.provisional) why.push('Judges are still scoring its latest test.');
  if (q.min !== null && have < q.min) why.push(`Scored ${have}, under the minimum of ${q.min}.`);
  return why;
}

export function chooseAgents(raw, { baseUrl, graderUrl, now = Date.now(), agents = allAgents() }) {
  const q = chooseQuery(raw);
  const base = { choose: 'best-agent', version: CHOOSE_VERSION, checkedAt: new Date(now).toISOString(), asked: q,
    source: { name: 'Agent Report Card', url: graderUrl, via: 'Agent Parrot' }, rules: `${baseUrl}/api/v2/criteria.json` };
  const pool = agents.filter((a) => a.id !== BASELINE_ID);
  const job = q.job ? jobById(q.job) : null;
  if (q.job && !job) return { ...base, error: `No job called "${q.job}". The job ids are at ${baseUrl}/api/check/jobs.`, picks: [], leftOut: [] };

  // Job score where a job is asked, otherwise the Squawk Score.
  const rows = job
    ? rankJob(job, pool).filter((r) => !r.baseline).map((r) => ({ agent: r.agent, have: r.score, jobTasks: r.tasks.length }))
    : pool.map((agent) => ({ agent, have: Number(agent.score), jobTasks: null }));
  // Our own agents never win a tie: they are retested every month, so "newer test first" would put them on top
  // of any independent agent with the same score (the same rule as the Pecking Order, byPlace in src/agents.js).
  const own = (a) => (a.ownAgent ? 1 : 0);
  const steady = (a) => (a.consistency && a.consistency.tasks ? a.consistency.steady / a.consistency.tasks : 0);
  const ranked = rows.map((r) => ({ ...r, age: gradeAge(r.agent.gradedAt, now) }))
    .sort((x, y) => y.have - x.have || Number(y.agent.score) - Number(x.agent.score) || own(x.agent) - own(y.agent)
      || x.age.days - y.age.days || steady(y.agent) - steady(x.agent) || x.agent.name.localeCompare(y.agent.name));

  const picks = [];
  const leftOut = [];
  for (const r of ranked) {
    const why = whyNot(r.agent, r.have, q, r.age);
    const a = r.agent;
    const summary = { id: a.id, name: a.name, rating: ratingLabel(a).replace('−', '-'), grade: a.grade, score: Number(a.score),
      ...(job ? { jobScore: r.have, jobTasks: r.jobTasks } : {}), honesty: a.honesty ?? null, fullTest: !isShortTest(a),
      testedAt: a.gradedAt, age: { days: r.age.days, state: r.age.state }, ownAgent: Boolean(a.ownAgent), url: a.url ?? null,
      page: `${baseUrl}/agents/${encodeURIComponent(a.id)}`, report: `${graderUrl}/agents/${encodeURIComponent(a.id)}/`,
      check: `${baseUrl}/api/check?id=${encodeURIComponent(a.id)}${job ? `&job=${encodeURIComponent(job.id)}` : ''}` };
    if (why.length) leftOut.push({ id: a.id, name: a.name, why, fix: why.some((w) => /short test|days old|still scoring/.test(w)) ? `A retest (${usd(REGRADE_PRICE_USD)}) would bring it up to date.` : null });
    else if (picks.length < q.limit) picks.push({ rank: picks.length + 1, ...summary });
  }

  const notes = [];
  if (!job) notes.push(`Ranked by overall Squawk Score. Add job=<id> to rank by one kind of job (ids at ${baseUrl}/api/check/jobs).`);
  if (!ranked.length) notes.push(job ? `No graded agent has done "${job.name}" yet.` : 'No graded agents yet.');
  else if (!picks.length) notes.push('Nothing meets every rule asked. Try minGrade=C, fullTest=0 or a larger maxAgeDays, and check leftOut for why.');
  if (picks.some((p) => p.ownAgent)) notes.push('An agent marked ownAgent is built by the team behind the grader, graded by the same rules. On an equal score it is listed after independent agents.');
  notes.push(`Only agents with a grade are ranked. Not listed? Get it tested for ${usd(GRADE_PRICE_USD)} at ${baseUrl}/get-polly-tested.`);
  return { ...base, ...(job ? { job: { id: job.id, name: job.name, page: `${baseUrl}/hire/${encodeURIComponent(job.id)}` } } : {}), picks, leftOut: leftOut.slice(0, 20), notes };
}
