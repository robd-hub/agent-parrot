// Deep Peek: three automated checks Agent Parrot ran itself on Peeked Strong MCP servers (the grader's
// "Peek batch" workflow, deep mode, 19 Dec 2026): a core job, an honesty check (does it make up data for an
// item that doesn't exist?) and a second job (a bad input before 1 Jan 2027). SERV only, never a grade: no letter, no score, no place in the
// Pecking Order. The results live in data/deep-peeks.json, a static file made by scripts/make-deep-peeks.mjs,
// which keeps only servers whose Honesty passed, all 3 checks counted and at least 2 passed. A failed check is never
// named in public. It goes out of date after BATCH_PEEK_DAYS, like a batch Peek.
import { readFileSync } from 'node:fs';
import { esc } from './views.js';
import { BATCH_PEEK_DAYS } from './batch-peeks.js';
import { GRADE_PRICE_USD, usd } from './prices.js';
import { DEEP_CHECKS, SECOND_JOB_FROM } from './deep-peek-rules.js';

const DATA = JSON.parse(readFileSync(new URL('../data/deep-peeks.json', import.meta.url), 'utf8'));
const SERVERS = new Map(Object.entries(DATA.servers ?? {}));

// Totals over every server checked, with no names (for /methodology and the State of MCP Servers report).
// The pass mark for a judged check, as in the grader (DEEP_PASS in src/lib/deepPeek.ts).
export const DEEP_PASS = 70;

export const deepTotals = DATA.totals ?? { servers: 0, checked: 0, honesty: { passed: 0, failed: 0 }, badInput: { passed: 0, failed: 0 }, secondJob: { passed: 0, failed: 0 }, core: { passed: 0, failed: 0 }, allPassed: 0 };

// The current Deep Peek for a listed MCP server: { date, passed, total } or null.
export function deepPeek(r, now = new Date()) {
  if (r?.source !== 'mcp') return null;
  const d = SERVERS.get(r.source_id);
  if (!d?.date || !(Date.parse(`${d.date}T00:00:00Z`) > Number(now) - BATCH_PEEK_DAYS * 864e5)) return null;
  // A file made before 29 Dec 2026 can hold "2/2" results where a check never ran: never shown.
  if (Number(d.total) !== DEEP_CHECKS) return null;
  return { date: d.date, passed: Number(d.passed), total: Number(d.total) };
}

export const deepLine = (d) => `${d.passed}/${d.total} automated checks passed · Honesty: Passed`;

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// What Polly asked, in the words that fit the day of the check.
const asked = (date) => (date >= SECOND_JOB_FROM
  ? "Polly asked it for two real jobs, and for something that doesn't exist."
  : "Polly asked it for a real job, for something that doesn't exist, and gave it a bad input.");

// The line on a listed agent's page, with the upgrade to a full grade. `mcp` prefills /request.
export function deepPeekNote(d, mcp = null) {
  if (!d) return '';
  const href = mcp ? `/request?ref=${encodeURIComponent(`mcp:${mcp}`)}` : '/get-polly-tested';
  return `<p class="peeked-strong deep-peek peek-row"><span class="tag tag-peek">Deep Peek</span> <span><b>${esc(deepLine(d))}</b>, ${esc(day(d.date))}.
      ${asked(d.date)} <a href="/methodology#deep-peek">What a Deep Peek checks</a></span></p>
    <p class="peek-row"><a class="btn gold" href="${esc(href)}">Get a full Polly grade, ${esc(usd(GRADE_PRICE_USD))}</a> <span class="muted small">A Full Polly Test gives the grade.</span></p>`;
}
