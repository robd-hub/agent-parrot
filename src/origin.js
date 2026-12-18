// Why a grade was made (Rob, 19 Dec 2026, independence plan): someone asked for it, or Polly chose to test it.
// The grader stamps each run (its src/lib/origin.ts); `npm run sync-grades` copies it as `origin` on the agent and on
// each history point. Our own agents are always "own", whatever the run says. Display only, never a score or a place.
export const ORIGINS = {
  requested: { label: 'Requested', note: 'Someone paid for this test, or its maker asked for it' },
  unsolicited: { label: 'Unsolicited', note: 'Polly chose to test it; nobody asked or paid' },
  own: { label: 'Our own agent', note: 'Built by us, graded by the same rules, never ranked' },
};

// 'requested' | 'unsolicited' | 'own' | null (null: tested before origins were recorded and not checked).
export function originOf(agent, point = null) {
  if (agent?.ownAgent) return 'own';
  const o = point ? point.origin : agent?.origin;
  return ORIGINS[o] ? o : null;
}

export const originLabel = (o) => ORIGINS[o]?.label ?? null;

// How many times the agent has been tested (first test plus retests), from the grade history.
export const testCount = (agent) => Math.max(1, (agent?.history ?? []).length);

// Every change to grade data, in public: the grader's git history of its results folder.
export const GRADE_DATA_HISTORY = 'https://github.com/robd-hub/agent-report-card/commits/main/data/results';
