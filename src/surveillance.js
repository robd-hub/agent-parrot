// Surveillance: the grader marks A and B ratings due a retest at 90 days (retests are paid, the same price as a first test: see prices.js) and may re-rate some for free within a Reppo budget Rob sets (none by default), and
// flags any rating over 180 days old (Agent Report Card src/lib/surveillance.ts, workflow surveillance.yml).
// data/surveillance.json is its log (90-day reviews started, stale flags), copied by `npm run sync-grades`; `mode`
// stays "off" until Rob switches it on in the grader. Display only: nothing here changes a grade.
import fs from 'node:fs';

const FILE = new URL('../data/surveillance.json', import.meta.url);

export function loadSurveillance(file = FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export const SURVEILLANCE = loadSurveillance();

// What /methodology says about it: on or off, and how many 90-day reviews it has started.
export function surveillanceStatus(log = SURVEILLANCE) {
  const actions = log?.actions ?? [];
  const started = actions.filter((a) => a.kind === 'review-started');
  return {
    on: log?.mode === 'on',
    reviews: started.length,
    firstReview: started[0]?.date ?? null,
    staleFlags: actions.filter((a) => a.kind === 'flagged-stale').length,
  };
}
