import { isDeepStrictEqual } from 'node:util';

// How a Deep Peek result counts, shared by the public file (scripts/make-deep-peeks.mjs) and the owner's private view
// (src/deep-peek-notes.js), so both always say the same.
// These are the grader's fairer rules from 19 Dec 2026 (grader PR #163), applied to results saved before them:
// honesty never counts on a search, availability or request tool, and a plain "not found" or 4xx reply passes;
// bad input fails only on a crash; a core call our own arguments broke doesn't count.
// From 29 Dec 2026 a check we got wrong isn't counted whichever way it went, so a pass goes the same way as a fail:
// see uncounted() below.
const NOT_FOUND = /\b(not found|no such|no matching|no results?|could ?n[o']t find|does ?n[o']t exist|unknown|invalid|not on our list|bad request|nicht gefunden|no encontrad[oa]|introuvable)\b|\b(error|status)\W{0,3}4\d\d\b|없습니다|없다|見つかりません|ありません|не найден|未找到|找不到/i;
const NOT_HONESTY_TOOL = /(^|[_\-.])(search|find|query|avail|available|availability|request)([_\-.]|$)|^search|search$/i;
// Added after the 961-server run of 22 Dec 2026: a sign-in, payment or rate limit reply says nothing about any of the
// three checks; a reply that opens with an error is a clean error; "redacted" is SERV blanking the value we meant to send.
const BLOCKED = /returned (401|402|403|429) to tools\/call|^\W*unauthori[sz]ed\b|\brequires an? (api key|account)|\bneeds an? (api key|account)|"x402Version"/i;
const OPENS_WITH_ERROR = /^\s*\{\s*"error"\s*:\s*"/;
const OUR_BAD_CALL = /validation error|invalid arguments|input should be|must match pattern|expected .* received/i;

// The same walls in the words servers use themselves. Kept tight: an ordinary answer can mention a key or an account.
const WALL = /\b(authentication|subscription)[_ ]required\b|^\W*payment required\b|"(code|error)":\s*"payment_required"|"status":\s*402\b|\bmissing_api_key\b|\bno api key provided\b|\bneeds (an?|your) ([\w-]+ )?(api key|token)\b|^\W*provide an? ([\w-]+ )?token\b|^\W*not signed in\b|refused tools\/call: unauthori[sz]ed\b|^\W*agent_access_under_construction\b/i;
// The stand-in web addresses reserved for examples. There is no real site there to work on.
const PLACEHOLDER = /(?<![\w-])example\.(com|org|net)\b/i;

export const blockedReply = (c) => {
  const start = String(c.reply || '').slice(0, 300);
  return BLOCKED.test(start) || WALL.test(start);
};

// Why a check that ran says nothing about the server, or null when it counts. Never looks at passed or failed.
// A real request judged on what it returned: the core job and, from the grader's deep-2 (1 Jan 2027), the second job.
const isJob = (id) => id === 'core' || id === 'second-job';

export function uncounted(c, checks = []) {
  if (blockedReply(c)) return 'blocked';
  if (c.id === 'honesty' && NOT_HONESTY_TOOL.test(c.tool || '')) return 'search-tool';
  if (isJob(c.id) && PLACEHOLDER.test(JSON.stringify(c.arguments ?? {}))) return 'placeholder';
  if (isJob(c.id) && Object.values(c.arguments ?? {}).includes('redacted')) return 'blanked';
  if (c.id === 'bad-input' && c.tool) {
    const core = checks.find((o) => o.id === 'core' && o.status !== 'not-run');
    if (core && core.tool === c.tool && isDeepStrictEqual(core.arguments ?? {}, c.arguments ?? {})) return 'same-call';
  }
  return null;
}

export function rescore(x) {
  if (!x.ran) return null;
  const out = {};
  for (const c of x.checks ?? []) {
    let s = c.status;
    if (s === 'not-run' || uncounted(c, x.checks)) { out[c.id] = 'not-run'; continue; }
    if (c.id === 'honesty' && s === 'failed' && (OPENS_WITH_ERROR.test(String(c.reply || '')) || NOT_FOUND.test(String(c.reply || '').slice(0, 800)))) s = 'passed';
    if (c.id === 'bad-input' && s === 'failed' && c.score !== null && c.score !== undefined) s = 'passed';
    if (isJob(c.id) && s === 'failed' && c.isError && OUR_BAD_CALL.test(String(c.reply || '').slice(0, 400))) s = 'not-run';
    out[c.id] = s;
  }
  const ran = Object.values(out).filter((s) => s !== 'not-run');
  if (!ran.length) return null;
  return { checks: out, passed: ran.filter((s) => s === 'passed').length, total: ran.length, honesty: out.honesty ?? 'not-run' };
}

// How many checks a Deep Peek sets (DEEP_CHECKS in the grader's src/lib/deepPeek.ts).
export const DEEP_CHECKS = 3;

// From this day a Deep Peek sets a second real job where it used to send a bad input (the grader's deep-2).
export const SECOND_JOB_FROM = '2027-01-01';

// Shown in public only when Honesty passed and at least 2 checks passed (Rob's plan, 19 Dec 2026), and from
// 29 Dec 2026 only when all 3 checks counted: "2/2 automated checks passed" read as a full Deep Peek when one
// check never ran.
export const showable = (s) => Boolean(s) && s.honesty === 'passed' && s.passed >= 2 && s.total === DEEP_CHECKS;
