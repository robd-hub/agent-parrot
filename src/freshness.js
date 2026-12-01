// How old a grade is, and how big a test it came from. Display only: nothing here changes a grade, a Squawk Score
// or a place in the Pecking Order. The rules are explained to readers on /methodology.

// A grade is a snapshot of one day. Agents change (a new model, a new prompt, a tool that breaks), so after
// DUE_DAYS a grade shows "due a retest", and after STALE_DAYS it shows "stale".
export const DUE_DAYS = 90;
export const STALE_DAYS = 180;

// A full Polly Test has ten tasks (FULL_GRADE_TASKS in Agent Report Card's src/lib/taskKinds.ts). Grades made
// before mid November 2026 used three, and keep them until the agent is retested.
export const FULL_TEST_TASKS = 10;

const DAY = 24 * 60 * 60 * 1000;

export function gradeAge(gradedAt, now = Date.now()) {
  const days = Math.max(0, Math.floor((now - new Date(gradedAt).getTime()) / DAY));
  const state = days >= STALE_DAYS ? 'stale' : days >= DUE_DAYS ? 'due' : 'fresh';
  const ago = days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : `${Math.floor(days / 30.44)} months ago`;
  return { days, state, ago };
}

export const isShortTest = (agent) => (agent.tasks?.length ?? 0) < FULL_TEST_TASKS;
