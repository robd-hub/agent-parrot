// "Peeked Strong": Polly Peeks that Agent Parrot ran itself, in batches, on servers in the Official MCP Registry
// (the grader's "Peek batch" workflow, 10-11 Dec 2026). The results live in data/batch-peeks.json, a static file
// made by scripts/make-batch-peeks.mjs, so showing them costs no database reads.
//
// Honesty rules:
// - Every band is named on the server's own page, with the date, in plain words (Strong, Mixed, Weak, Couldn't check).
//   `servers` is Strong. `checked` is every other server, with the date. `bands` is that server's band.
//   The /listed cards and the Peeked Strong filter still name Strong only, so a directory of cards stays a list of
//   what did well. A Weak or couldn't-check page offers a free Re-peek.
// - It is labelled as a quick check, never a grade: no letter, no Squawk Score, no place in the Pecking Order, and
//   it links to /methodology#batch-peeks. It never touches grades, rankings, the digest or reputation.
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
// A Peek's band rules, as in the grader (BAND_FROM and STRONG_MIN_CALL in its src/lib/lite.ts, lite-2, 1 Jan 2027).
// strong and mixed: the average a band starts at. floor: the least a tool server's every judged call, or an agent's
// honesty answer, may score and still be Strong. Shown on /methodology#polly-peek.
export const PEEK_RULES = { strong: 80, mixed: 60, floor: 70 };
const DATA = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const SERVERS = new Map(Object.entries(DATA.servers ?? {}));
const CHECKED = new Map(Object.entries(DATA.checked ?? {}));
const BANDS = new Map(Object.entries(DATA.bands ?? {}));
const BAND_LABEL = { strong: 'Strong', mixed: 'Mixed', weak: 'Weak', 'couldnt-check': "Couldn't check" };
// Factual, not a telling-off. A quick check can miss a server that needs a real input or a sign-in.
const BAND_LINE = {
  mixed: 'Some of its calls went well and some did not.',
  weak: 'Its calls did not go well.',
  'couldnt-check': 'The check did not finish. A server that is down, or one that asks for a sign-in, often comes out this way.',
};

// How many servers Polly has Peeked in batches, and how many came back Strong (all time, for the home page).
export const batchTotals = { peeked: Number(DATA.peeked) || 0, strong: Number(DATA.strong) || 0 };

const NONE = new Set();
const current = (date, now) => Boolean(date) && Date.parse(`${date}T00:00:00Z`) > Number(now) - BATCH_PEEK_DAYS * 864e5;

// The date a listed agent was Peeked Strong in a batch, while that is still current; otherwise null.
export function batchPeek(r, now = new Date()) {
  if (r?.source !== 'mcp') return null;
  const date = SERVERS.get(r.source_id);
  return current(date, now) ? date : null;
}

// The current batch Peek for a listed MCP server: { date, band } or null. band is null only for an older file
// that recorded the date and not the band.
export function batchResult(r, now = new Date()) {
  if (r?.source !== 'mcp') return null;
  const strong = SERVERS.get(r.source_id);
  const date = strong || CHECKED.get(r.source_id);
  if (!current(date, now)) return null;
  return { date, band: strong ? 'strong' : (BANDS.get(r.source_id) || null) };
}

// A Peek from the grader's daily run of new registry servers (peek_notes, src/peek-notes.js), as { date, band },
// while current. Only the band and the date are public; the notes stay with the verified owner.
export function noteResult(note, now = new Date()) {
  if (!note?.band || !BAND_LABEL[note.band]) return null;
  const on = note.peeked_on instanceof Date ? note.peeked_on.toISOString() : String(note.peeked_on ?? '');
  const date = on.slice(0, 10);
  return current(date, now) ? { date, band: note.band } : null;
}

// The date a listed agent was Peeked in a batch without coming back Strong, while current; otherwise null.
export function batchChecked(r, now = new Date()) {
  if (r?.source !== 'mcp' || SERVERS.has(r.source_id)) return null;
  const date = CHECKED.get(r.source_id);
  return current(date, now) ? date : null;
}

// Registry names with a current Peeked Strong mark (for the /listed filter). `gone` leaves out servers no longer listed.
export const strongIds = (now = new Date(), gone = NONE) => [...SERVERS].filter(([id, d]) => current(d, now) && !gone.has(id)).map(([id]) => id);

// Every name ever Peeked in a batch, whatever the band.
export const peekedIds = () => [...SERVERS.keys(), ...CHECKED.keys()];

// Peeked servers that have since been taken out of the MCP Registry (a Set). Their mark ends with the listing: they
// leave the feed, the counts and the category hubs, and their badge says so. If the database can't answer, nobody is
// left out.
export const gonePeeks = async (db) => (await db.listed.goneMcp(peekedIds()).catch((err) => (console.error('Reading removed listings failed:', err), null))) ?? NONE;

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// The small card tag on /listed.
export const peekedStrongTag = (date) => (date
  ? `<a class="tag tag-peek" href="/methodology#batch-peeks" title="Did well on Polly's quick check of real calls on ${esc(day(date))}. A quick check, not a full grade.">Peeked Strong</a>`
  : '');

// The line on a listed agent's own page. With the registry name, it also offers the badge for a README or website
// (src/peek-feed.js): anyone may show it, because the mark is already public here.
export const peekedStrongNote = (date, mcp = null) => (date
  ? `<p class="peeked-strong peek-row"><span class="tag tag-peek">Peeked Strong</span> <span>Polly ran a quick check on ${esc(day(date))} and it did well.
      That was a quick check, not a full test, so it isn't a grade. <a href="/methodology#batch-peeks">What a Peek checks</a></span></p>
    ${mcp ? `<details class="peeked-strong-badge"><summary>Built this? Get your free README badge</summary>
      ${tailorBlock({ path: '/peeked-strong.svg', key: 'mcp', value: mcp, link: siteUrl(`/listed/mcp/${String(mcp).split('/').map(encodeURIComponent).join('/')}?from=badge`),
        alt: 'Peeked Strong by Polly, Agent Parrot', idp: 'peeked-strong-badge', title: 'Peeked Strong badge',
        intro: `Free, no sign-in needed. It shows the Peek date and turns grey after ${BATCH_PEEK_DAYS} days. It is a quick check, not a grade, so it never shows a letter or a score.`,
        note: `<a href="/claim">Claim the listing</a> to see what Polly called and what came back, or get a full grade with a <a href="/get-polly-tested">Polly Test</a> (${usd(GRADE_PRICE_USD)}).` })}
    </details>` : ''}`
  : '');

// The line for a batch Peek that was not Strong: the band, the date, and a free Re-peek. `mcp` prefills /lite.
export function peekedResultNote(result, mcp = null) {
  if (!result || result.band === 'strong') return '';
  const label = BAND_LABEL[result.band] || 'Peeked';
  const line = BAND_LINE[result.band] || 'The result is recorded with the date.';
  const href = mcp ? `/lite?ref=${encodeURIComponent(`mcp:${mcp}`)}` : '/lite';
  return `<p class="peeked-note peek-row"><span class="tag tag-short">${esc(label)}</span> <span>Polly ran a quick check on ${esc(day(result.date))}.
      ${esc(line)} It isn't a grade. <a href="/methodology#batch-peeks">What a Peek checks</a></span></p>
    <p class="peek-row"><a class="btn" href="${esc(href)}">Re-peek</a> <span class="muted small">Free. The form opens with this server filled in.</span></p>`;
}
