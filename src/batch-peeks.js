// "Peeked Strong": Polly Peeks that Agent Parrot ran itself, in batches, on servers in the Official MCP Registry
// (the grader's "Peek batch" workflow, 10-11 Dec 2026). The results live in data/batch-peeks.json, a static file
// made by scripts/make-batch-peeks.mjs, so showing them costs no database reads.
//
// Honesty rules:
// - Every result is public since 19 Dec 2026 (Rob approved naming all bands: a source of truth can't only show good
//   news, and makers can't hide). Strong servers are in `servers`; every other server Peeked is in `checked` with
//   its date and in `bands` with Mixed, Weak or Couldn't check. Its listed page names the band in neutral words and
//   says what a three-call check can miss (peekedNote). Only Strong gets a card tag, a filter and a badge.
// - Peeks from the grader's daily run of new registry servers (peek-daily.yml) arrive in peek_notes, not this file;
//   the listed page shows the newest one when this file has none (peekNoteLine).
// - It is labelled as a quick check, never a grade: no letter, no Squawk Score, no place in the Pecking Order, and
//   it links to /methodology#batch-peeks. It never touches grades, rankings, the digest or reputation.
// - It goes out of date like a shared Peek badge: after BATCH_PEEK_DAYS the mark leaves the listing.
// The member-run Peek stays private as before (src/lite-checks.js); its opt-in badge is src/peek-badges.js.
import { readFileSync } from 'node:fs';
import { esc } from './views.js';
import { PEEK_BADGE_DAYS } from './peek-badge-views.js';
import { tailorBlock } from './claim-views.js';
import { siteUrl } from './views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd } from './prices.js';

export const BATCH_PEEK_DAYS = PEEK_BADGE_DAYS;
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const SERVERS = new Map(Object.entries(DATA.servers ?? {}));
const CHECKED = new Map(Object.entries(DATA.checked ?? {}));
const BANDS = new Map(Object.entries(DATA.bands ?? {}));

// How many servers Polly has Peeked in batches, and how many came back Strong (all time, for the home page).
export const batchTotals = { peeked: Number(DATA.peeked) || 0, strong: Number(DATA.strong) || 0 };

const current = (date, now) => Boolean(date) && Date.parse(`${date}T00:00:00Z`) > Number(now) - BATCH_PEEK_DAYS * 864e5;

// The date a listed agent was Peeked Strong in a batch, while that is still current; otherwise null.
export function batchPeek(r, now = new Date()) {
  if (r?.source !== 'mcp') return null;
  const date = SERVERS.get(r.source_id);
  return current(date, now) ? date : null;
}

// The date a listed agent was Peeked in a batch without coming back Strong, while current; otherwise null.
// Its band is batchBand(r).
export function batchChecked(r, now = new Date()) {
  if (r?.source !== 'mcp' || SERVERS.has(r.source_id)) return null;
  const date = CHECKED.get(r.source_id);
  return current(date, now) ? date : null;
}

// The band of a server Peeked without coming back Strong ("Mixed", "Weak" or "Couldn't check"), or null.
export const batchBand = (r) => (r?.source === 'mcp' ? BANDS.get(r.source_id) ?? null : null);

// Band names as the grader sends them in peek notes (src/peek-notes.js), as shown.
export const BAND_LABELS = { strong: 'Strong', mixed: 'Mixed', weak: 'Weak', 'couldnt-check': "Couldn't check" };

// Registry names with a current Peeked Strong mark (for the /listed filter).
export const strongIds = (now = new Date()) => [...SERVERS].filter(([, d]) => current(d, now)).map(([id]) => id);

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// The small card tag on /listed.
export const peekedStrongTag = (date) => (date
  ? `<a class="tag tag-peek" href="/methodology#batch-peeks" title="Did well on Polly's quick check of three real calls on ${esc(day(date))}. A quick check, not a full grade.">Peeked Strong</a>`
  : '');

// The line on a listed agent's own page. With the registry name, it also offers the badge for a README or website
// (src/peek-feed.js): anyone may show it, because the mark is already public here.
export const peekedStrongNote = (date, mcp = null) => (date
  ? `<p class="peeked-strong peek-row"><span class="tag tag-peek">Peeked Strong</span> <span>Polly ran a quick check on ${esc(day(date))} and it did well.
      That was three calls, not a full test, so it isn't a grade. <a href="/methodology#batch-peeks">What a Peek checks</a></span></p>
    ${mcp ? `<details class="peeked-strong-badge"><summary>Built this? Show it on your README</summary>
      ${tailorBlock({ path: '/peeked-strong.svg', key: 'mcp', value: mcp, link: siteUrl(`/listed/mcp/${String(mcp).split('/').map(encodeURIComponent).join('/')}?from=badge`),
        alt: 'Peeked Strong by Polly, Agent Parrot', idp: 'peeked-strong-badge', title: 'Peeked Strong badge',
        intro: `Free, no sign-in needed. It shows the Peek date and turns grey after ${BATCH_PEEK_DAYS} days. It is a quick check, not a grade, so it never shows a letter or a score.`,
        note: '<a href="/claim">Claim the listing</a> to see what Polly called and what came back, or get a full grade with a <a href="/get-polly-tested">Polly Test</a> (${usd(GRADE_PRICE_USD)}).' })}
    </details>` : ''}`
  : '');

// The line on the page of a server Polly Peeked that didn't come back Strong: the date and the band, in neutral words.
const BAND_WHY = {
  Mixed: 'Some of its answers held up and some fell short.',
  Weak: 'The call Polly tried did not give a useful answer. Servers that need real inputs, such as data APIs, can show little in three calls.',
  "Couldn't check": 'Polly could not get a real answer to judge, for example because a tool needed a key or timed out.',
};
export const peekedNote = (date, band = null) => (date
  ? `<p class="peeked-note peek-row"><span class="tag tag-short">${band ? `Peeked: ${esc(band)}` : 'Peeked'}</span> <span>Polly ran a quick check of three calls on ${esc(day(date))}.
      ${band && BAND_WHY[band] ? esc(BAND_WHY[band]) : ''}
      Built it? <a href="/claim">Claim it</a> to see what Polly called, run a <a href="/lite">free Polly Peek</a> again, or get a <a href="/get-polly-tested">Polly Test</a>. <a href="/methodology#batch-peeks">What a Peek checks</a></span></p>`
  : '');

// The newest daily Peek from peek_notes (grader peek-daily.yml), for a server the batch file doesn't hold. Current only.
export function peekNoteLine(note, sourceId, now = new Date()) {
  if (!note?.band || !BAND_LABELS[note.band]) return '';
  const date = typeof note.peeked_on === 'string' ? note.peeked_on.slice(0, 10) : new Date(note.peeked_on).toISOString().slice(0, 10);
  if (!current(date, now)) return '';
  return note.band === 'strong' ? peekedStrongNote(date, sourceId) : peekedNote(date, BAND_LABELS[note.band]);
}
