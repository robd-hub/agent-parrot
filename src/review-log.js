// The grader's review log (Agent Report Card src/lib/reviewLog.ts), copied to data/review-log.json by
// `npm run sync-grades`: every run that was not published as graded (held for review, released, dropped,
// couldn't check) and every grade taken back after it went live, with a one-line reason. Shown on
// /rating-actions#not-published and in /api/rating-actions.json. Display only: it never changes a grade.
import fs from 'node:fs';

const FILE = new URL('../data/review-log.json', import.meta.url);

export function loadReviewLog(file = FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export const REVIEW_LOG = loadReviewLog();

export const REVIEW_ACTIONS = {
  held: 'Held for review',
  released: 'Released after review',
  dropped: 'Dropped after review',
  'couldnt-check': "Couldn't check",
  withdrawn: 'Withdrawn',
};

// Newest first, with the agent's name where we list it, else its id (an agent can be removed later).
export function reviewEntries(agents = [], log) {
  if (log === undefined) log = REVIEW_LOG;
  const names = new Map(agents.map((a) => [a.id, a.name]));
  return (log?.entries ?? [])
    .filter((e) => e && REVIEW_ACTIONS[e.action] && !Number.isNaN(Date.parse(e.at)))
    .map((e) => ({ ...e, agentName: names.get(e.agentId) ?? e.agentId, listed: names.has(e.agentId), label: REVIEW_ACTIONS[e.action] }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
