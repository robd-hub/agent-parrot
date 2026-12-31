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

// The same answer for software that calls us: when we last tested the agent, and whether that is too long ago to lean
// on. Used by the grades API v2, hire_check and choose_agent. `lastCheckedAt` is not `checkedAt`, which those answers
// already use for the moment they were made. Nothing on record gives null for both: never tested is not the same as fresh.
export function lastCheck(gradedAt, now = Date.now()) {
  if (!gradedAt || Number.isNaN(new Date(gradedAt).getTime())) return { lastCheckedAt: null, stale: null };
  return { lastCheckedAt: gradedAt, stale: gradeAge(gradedAt, now).state === 'stale' };
}

// An MCP server's full test is 8 tasks: it gets no honesty tasks, since it answers with raw tool output
// (FULL_GRADE_TASKS and the A rules in Agent Report Card's src/lib/grade.ts).
export const FULL_MCP_TEST_TASKS = 8;
export const fullTestTasks = (agent) => (agent?.adapter === 'mcp' ? FULL_MCP_TEST_TASKS : FULL_TEST_TASKS);
export const isShortTest = (agent) => (agent.tasks?.length ?? 0) < fullTestTasks(agent);

// A grade from the older, shorter test is a provisional rating (rulebook plan, decision 2, 11 Dec 2026): it stays
// on show, with its letter and place, but is marked Provisional until the agent takes the full test. Not the same
// as `provisional` in the grade data, which means some judges are still scoring.
export const isProvisionalRating = isShortTest;
export const provisionalWhy = (agent) => `Graded on the older ${Number(agent.tasks?.length ?? 0)}-task Polly Test. It becomes a full rating once the agent takes the full ${fullTestTasks(agent)}-task test.`;

// Tool servers graded before the harder test (rulebook 5.0, 31 Dec 2026) keep their letter until a retest. They carry an
// "Earlier test" tag, and sort below a 5.0 grade with the same letter (byStanding in src/agents.js).
export const HARDER_RULEBOOK = 5;
export const isEarlierTest = (a) => a?.adapter === 'mcp' && !(Number.parseInt(a.rulebook, 10) >= HARDER_RULEBOOK);

// An MCP server's tools can change after its test. The grader lists them again every day (its src/lib/toolWatch.ts) and
// sync puts the result on the agent: since (first seen), and how many tools were added, removed or updated. Null when
// they are the same as at the test. Display only, like the age: a retest is what updates the grade.
export function toolsChanged(agent) {
  const c = agent?.toolsChanged;
  return c?.since ? { since: c.since, added: Number(c.added) || 0, removed: Number(c.removed) || 0, updated: Number(c.updated) || 0 } : null;
}
export function toolsChangedCounts(c) {
  const parts = [[c.added, 'added'], [c.updated, 'updated'], [c.removed, 'removed']].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join('');
}
