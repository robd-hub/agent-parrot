// The Polly rulebook and the public record of rating actions.
// data/rulebook.json is copied from Agent Report Card (the grader) by `npm run sync-grades`: every change to how a grade
// is made, as a dated version. A grade is made under the version in force on its test date; grades from the grader's
// PR #103 on also carry the version they were stamped with. Display only: nothing here changes a grade.
import fs from 'node:fs';
import { ratingActions, outlook } from './rating-report.js';

const BOOK = JSON.parse(fs.readFileSync(new URL('../data/rulebook.json', import.meta.url), 'utf8'));

export const RULEBOOK = BOOK.versions;
export const CURRENT_RULEBOOK = RULEBOOK.at(-1);

// The version in force on a date (ISO timestamp or YYYY-MM-DD). Before the first version, the first.
export function rulebookFor(date) {
  const day = String(date ?? '').slice(0, 10);
  let found = RULEBOOK[0];
  for (const v of RULEBOOK) if (v.from <= day) found = v;
  return found;
}

// The anchor of a version on /rulebook: v3.1 -> #v3-1.
export const versionAnchor = (version) => `v${String(version).replace(/\./g, '-')}`;
export const versionLink = (version) => `/rulebook#${versionAnchor(version)}`;

// What each rating action means, in the words the log uses. "Under review" is not an event: it is the outlook today.
export const ACTION_KINDS = [
  { kind: 'first', label: 'First rated', means: 'The agent’s first Polly Test.' },
  { kind: 'upgraded', label: 'Upgraded', means: 'A retest gave a better letter than the test before.' },
  { kind: 'downgraded', label: 'Downgraded', means: 'A retest gave a worse letter than the test before.' },
  { kind: 'kept', label: 'Kept', means: 'A retest gave the same letter. The score may still have moved.' },
];
export const kindOf = (action) => (action.startsWith('First') ? 'first' : action.startsWith('Upgraded') ? 'upgraded' : action.startsWith('Downgraded') ? 'downgraded' : 'kept');

// Every rating action on every tested agent, newest first, with the rulebook version each test was made under.
export function allRatingActions(agents) {
  const rows = [];
  for (const a of agents) {
    const versions = Object.fromEntries((a.history ?? []).map((h) => [h.date, h.rulebook]));
    for (const act of ratingActions(a)) {
      rows.push({ ...act, kind: kindOf(act.action), agentId: a.id, agentName: a.name, ownAgent: Boolean(a.ownAgent),
        rulebook: versions[act.date] || rulebookFor(act.date).version });
    }
  }
  return rows.sort((x, y) => String(y.date).localeCompare(String(x.date)) || x.agentName.localeCompare(y.agentName));
}

// Agents whose outlook is Under review today, with the reason.
export function underReview(agents, now = Date.now()) {
  return agents.map((a) => ({ agent: a, outlook: outlook(a, now) })).filter((x) => x.outlook.word === 'Under review')
    .map(({ agent, outlook: o }) => ({ agentId: agent.id, agentName: agent.name, grade: agent.grade, gradedAt: agent.gradedAt, reason: o.why }))
    .sort((x, y) => x.agentName.localeCompare(y.agentName));
}
