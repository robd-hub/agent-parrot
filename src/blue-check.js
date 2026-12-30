// The blue check: a small blue mark beside an agent's name, for an agent that holds an A from the full Polly Test, was
// tested under DUE_DAYS (90) days ago and answered our latest health check. It is earned by the test alone: a lower
// letter on a retest, an old test or an outage takes it away, and a retest or being back up returns it. There is no
// price for it and no way to switch it on by hand. Our own agents and the baseline never carry it. Never changes a
// grade, a Squawk Score or a place. The mark itself is blueCheck() in src/views.js.
import { DUE_DAYS, gradeAge, isShortTest } from './freshness.js';
import { allAgents } from './agents.js';
import { BASELINE_AGENT_ID } from './provenance.js';

export const BLUE_CHECK_DAYS = DUE_DAYS;
const HOURS_KEPT = 6;

// Tested agents our latest health check found down. Kept in memory so badges and the grades feed stay cheap: one small
// database read per running copy of the site every HOURS_KEPT hours (health checks run twice a day).
let down = new Set();
let readAt = 0;

// `isDown` can be given (tests); otherwise the last reading is used.
export function hasBlueCheck(a, now = Date.now(), isDown = (id) => down.has(id)) {
  return Boolean(a) && a.grade === 'A' && !a.provisional && !isShortTest(a) && a.honesty !== 'failed'
    && !a.ownAgent && a.id !== BASELINE_AGENT_ID && gradeAge(a.gradedAt, now).days < BLUE_CHECK_DAYS && !isDown(a.id);
}

// The same for software: whether it has the check, and the day it runs out without a retest.
export const blueCheckFact = (a, now = Date.now()) => (hasBlueCheck(a, now)
  ? { blueCheck: true, blueCheckUntil: new Date(new Date(a.gradedAt).getTime() + BLUE_CHECK_DAYS * 864e5).toISOString() }
  : { blueCheck: false, blueCheckUntil: null });

// Where a check can show. Everything else skips the reading.
const SHOWS = /^\/(?:$|(?:agents|compare|hire|makers|mcp-servers|mcp|polly-tested\.svg|badge\.svg|badge-example\.svg)(?:\/|$)|api\/(?:v2|check)(?:\/|$))/;

// Reads who is down before a page that can show the check. If the database can't answer, the last reading stands.
export function blueCheckUpkeep({ db, now = () => new Date() }) {
  return async (req, res, next) => {
    const t = now().getTime();
    if (SHOWS.test(req.path) && Math.abs(t - readAt) > HOURS_KEPT * 36e5) {
      readAt = t;
      try { down = new Set(await db.chains.testedDown(allAgents().filter((a) => a.grade === 'A').map((a) => a.id))); }
      catch (err) { console.error('Reading which agents are down failed:', err); }
    }
    next();
  };
}

// For tests: forget the reading.
export function resetBlueCheck() { down = new Set(); readAt = 0; }
