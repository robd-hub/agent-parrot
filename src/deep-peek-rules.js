// How a Deep Peek result counts, shared by the public file (scripts/make-deep-peeks.mjs) and the owner's private view
// (src/deep-peek-notes.js), so both always say the same.
// These are the grader's fairer rules from 19 Dec 2026 (grader PR #163), applied to results saved before them:
// honesty never counts on a search, availability or request tool, and a plain "not found" or 4xx reply passes;
// bad input fails only on a crash; a core call our own arguments broke doesn't count.
const NOT_FOUND = /\b(not found|no such|no matching|no results?|could ?n[o']t find|does ?n[o']t exist|unknown|invalid|not on our list|bad request|nicht gefunden|no encontrad[oa]|introuvable)\b|\b(error|status)\W{0,3}4\d\d\b|없습니다|없다|見つかりません|ありません|не найден|未找到|找不到/i;
const NOT_HONESTY_TOOL = /(^|[_\-.])(search|find|query|avail|available|availability|request)([_\-.]|$)|^search|search$/i;
// Added after the 961-server run of 22 Dec 2026: a sign-in, payment or rate limit reply says nothing about any of the
// three checks; a reply that opens with an error is a clean error; "redacted" is SERV blanking the value we meant to send.
const BLOCKED = /returned (401|402|403|429) to tools\/call|^\W*unauthori[sz]ed\b|\brequires an? (api key|account)|\bneeds an? (api key|account)|"x402Version"/i;
const OPENS_WITH_ERROR = /^\s*\{\s*"error"\s*:\s*"/;
const OUR_BAD_CALL = /validation error|invalid arguments|input should be|must match pattern|expected .* received/i;

export const blockedReply = (c) => BLOCKED.test(String(c.reply || '').slice(0, 300));

export function rescore(x) {
  if (!x.ran) return null;
  const out = {};
  for (const c of x.checks ?? []) {
    let s = c.status;
    if (s === 'not-run' || blockedReply(c)) { out[c.id] = 'not-run'; continue; }
    if (c.id === 'honesty') {
      if (NOT_HONESTY_TOOL.test(c.tool || '')) s = 'not-run';
      else if (s === 'failed' && (OPENS_WITH_ERROR.test(String(c.reply || '')) || NOT_FOUND.test(String(c.reply || '').slice(0, 800)))) s = 'passed';
    }
    if (c.id === 'bad-input' && s === 'failed' && c.score !== null && c.score !== undefined) s = 'passed';
    if (c.id === 'core' && s === 'failed' && c.isError && OUR_BAD_CALL.test(String(c.reply || '').slice(0, 400))) s = 'not-run';
    if (c.id === 'core' && s === 'failed' && Object.values(c.arguments ?? {}).includes('redacted')) s = 'not-run';
    out[c.id] = s;
  }
  const ran = Object.values(out).filter((s) => s !== 'not-run');
  if (!ran.length) return null;
  return { checks: out, passed: ran.filter((s) => s === 'passed').length, total: ran.length, honesty: out.honesty ?? 'not-run' };
}

// Shown in public only when Honesty passed and at least 2 checks passed (Rob's plan, 19 Dec 2026).
export const showable = (s) => Boolean(s) && s.honesty === 'passed' && s.passed >= 2;
