// Requested or Unsolicited: whether someone asked for this test, or Polly chose to run it.
// Display only. A future grade can say so itself (provenance: "requested" | "unsolicited", or requested: true/false
// on the run). Until then the published grades are read as follows, checked against data/agents.json on 18 Dec 2026:
// - Cheap First (ownAgent / selfGraded) is retested by us on a schedule: Unsolicited.
// - SERV Baseline (id serv-baseline, the plain-assistant yardstick in src/jobs.js) is a test we chose: Unsolicited.
// - A run whose trigger is "surveillance" is a 90-day review Polly started: Unsolicited.
// - Every other published grade was a test someone asked for: Requested.
// The plain-assistant yardstick (BASELINE_ID in src/jobs.js). Kept as a string here so this file
// does not import jobs.js, which imports the page layout.
export const BASELINE_AGENT_ID = 'serv-baseline';

export const PROVENANCE_LABEL = { requested: 'Requested', unsolicited: 'Unsolicited' };

// One run. An explicit field on the run wins, then a 90-day review, then an explicit field on the agent,
// then our own agent and the baseline, then Requested.
export function runProvenance(agent, run = null) {
  const r = run ?? {};
  if (r.provenance === 'requested' || r.provenance === 'unsolicited') return r.provenance;
  // The grader stamps each run with `origin` (agent-report-card src/lib/origin.ts, from 19 Dec 2026).
  if (r.origin === 'requested' || r.origin === 'unsolicited') return r.origin;
  if (r.requested === true) return 'requested';
  if (r.requested === false) return 'unsolicited';
  if (r.trigger === 'surveillance') return 'unsolicited';
  if (agent?.provenance === 'requested' || agent?.provenance === 'unsolicited') return agent.provenance;
  if (agent?.requested === true) return 'requested';
  if (agent?.requested === false) return 'unsolicited';
  if (agent?.ownAgent || agent?.selfGraded || agent?.id === BASELINE_AGENT_ID) return 'unsolicited';
  return 'requested';
}

// The provenance of the grade on show: the latest run.
export function provenanceOf(agent) {
  const h = agent?.history ?? [];
  const latest = [...h].reverse().find((x) => x.date === agent.gradedAt) ?? h.at(-1) ?? null;
  return runProvenance(agent, latest);
}

// How many scored runs are in the history. One when a grade has no history rows yet.
export function testCount(agent) {
  const n = (agent?.history ?? []).filter((x) => Number.isFinite(x.score)).length;
  return n > 0 ? n : 1;
}
