// "Peeked Strong": Polly Peeks that Agent Parrot ran itself, in batches, on servers in the Official MCP Registry
// (the grader's "Peek batch" workflow, 10-11 Dec 2026). The results live in data/batch-peeks.json, a static file
// made by scripts/make-batch-peeks.mjs, so showing them costs no database reads.
//
// Honesty rules (Rob, 11 Dec 2026):
// - Only Strong is shown. A Peek is one quick check of three calls, and servers that need real inputs (data APIs,
//   for example) can come out Mixed or Weak without anything being wrong, so those bands are never published:
//   the file doesn't even hold their names. No mark means nothing, good or bad.
// - It is labelled as a quick check, never a grade: no letter, no Squawk Score, no place in the Pecking Order, and
//   it links to /methodology#batch-peeks. It never touches grades, rankings, the digest or reputation.
// - It goes out of date like a shared Peek badge: after BATCH_PEEK_DAYS the mark leaves the listing.
// The member-run Peek stays private as before (src/lite-checks.js); its opt-in badge is src/peek-badges.js.
import { readFileSync } from 'node:fs';
import { esc } from './views.js';
import { PEEK_BADGE_DAYS } from './peek-badge-views.js';

export const BATCH_PEEK_DAYS = PEEK_BADGE_DAYS;
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const SERVERS = new Map(Object.entries(DATA.servers ?? {}));

// How many servers Polly has Peeked in batches, and how many came back Strong (all time, for the home page).
export const batchTotals = { peeked: Number(DATA.peeked) || 0, strong: Number(DATA.strong) || 0 };

const current = (date, now) => Boolean(date) && Date.parse(`${date}T00:00:00Z`) > Number(now) - BATCH_PEEK_DAYS * 864e5;

// The date a listed agent was Peeked Strong in a batch, while that is still current; otherwise null.
export function batchPeek(r, now = new Date()) {
  if (r?.source !== 'mcp') return null;
  const date = SERVERS.get(r.source_id);
  return current(date, now) ? date : null;
}

// Registry names with a current Peeked Strong mark (for the /listed filter).
export const strongIds = (now = new Date()) => [...SERVERS].filter(([, d]) => current(d, now)).map(([id]) => id);

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// The small card tag on /listed.
export const peekedStrongTag = (date) => (date
  ? `<a class="tag tag-peek" href="/methodology#batch-peeks" title="Answered Polly's quick check well on ${esc(day(date))}. A quick check of three calls, not a grade.">Peeked Strong</a>`
  : '');

// The line on a listed agent's own page.
export const peekedStrongNote = (date) => (date
  ? `<p class="peeked-strong"><span class="tag tag-peek">Peeked Strong</span> Polly ran a quick check on ${esc(day(date))} and it did well.
      That was three calls, not a full test, so it isn't a grade. <a href="/methodology#batch-peeks">What a Peek checks</a></p>`
  : '');
