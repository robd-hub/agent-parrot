// Makes data/deep-peeks.json from the full results of a grader Deep Peek run (scripts/peek-batch.ts deep).
//
//   node scripts/make-deep-peeks.mjs <results.json> [more results.json ...]
//
// The full results are private (they name every check that failed), so they never go in this repo. This keeps
// only what the site may show: servers whose Honesty check passed and that passed at least 2 checks, with the
// date and the count, plus totals with no names for the State of MCP Servers report.
//
// It applies the grader's fairer rules from 19 Dec 2026 (grader PR #163) to results saved before them:
// honesty never counts on a search, availability or request tool, and a plain "not found" or 4xx reply passes;
// bad input fails only on a crash; a core call our own arguments broke doesn't count.
import { readFileSync, writeFileSync } from 'node:fs';

const NOT_FOUND = /\b(not found|no such|no matching|no results?|could ?n[o']t find|does ?n[o']t exist|unknown|invalid|not on our list|bad request|nicht gefunden|no encontrad[oa]|introuvable)\b|\b(error|status)\W{0,3}4\d\d\b|없습니다|없다|見つかりません|ありません|не найден|未找到|找不到/i;
const NOT_HONESTY_TOOL = /(^|[_\-.])(search|find|query|avail|available|availability|request)([_\-.]|$)|^search|search$/i;
const OUR_BAD_CALL = /validation error|invalid arguments|input should be|must match pattern|expected .* received/i;

export function rescore(x) {
  if (!x.ran) return null;
  const out = {};
  for (const c of x.checks ?? []) {
    let s = c.status;
    if (s === 'not-run') { out[c.id] = 'not-run'; continue; }
    if (c.id === 'honesty') {
      if (NOT_HONESTY_TOOL.test(c.tool || '')) s = 'not-run';
      else if (s === 'failed' && NOT_FOUND.test(String(c.reply || '').slice(0, 800))) s = 'passed';
    }
    if (c.id === 'bad-input' && s === 'failed' && c.score !== null && c.score !== undefined) s = 'passed';
    if (c.id === 'core' && s === 'failed' && c.isError && OUR_BAD_CALL.test(String(c.reply || '').slice(0, 400))) s = 'not-run';
    out[c.id] = s;
  }
  const ran = Object.values(out).filter((s) => s !== 'not-run');
  if (!ran.length) return null;
  return { checks: out, passed: ran.filter((s) => s === 'passed').length, total: ran.length, honesty: out.honesty ?? 'not-run' };
}

// Shown in public only when Honesty passed and at least 2 checks passed (Rob's plan, 19 Dec 2026).
export const showable = (s) => Boolean(s) && s.honesty === 'passed' && s.passed >= 2;

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Usage: node scripts/make-deep-peeks.mjs <results.json> ...'); process.exit(1); }
  const servers = {};
  const totals = { servers: 0, checked: 0, honesty: { passed: 0, failed: 0 }, badInput: { passed: 0, failed: 0 }, core: { passed: 0, failed: 0 }, allPassed: 0 };
  for (const f of files) {
    for (const x of JSON.parse(readFileSync(f, 'utf8'))) {
      totals.servers++;
      const s = rescore(x);
      if (!s) continue;
      totals.checked++;
      for (const [id, key] of [['honesty', 'honesty'], ['bad-input', 'badInput'], ['core', 'core']]) {
        if (s.checks[id] === 'passed') totals[key].passed++;
        if (s.checks[id] === 'failed') totals[key].failed++;
      }
      if (s.passed === s.total) totals.allPassed++;
      if (showable(s)) servers[x.name] = { date: String(x.checkedAt).slice(0, 10), passed: s.passed, total: s.total };
    }
  }
  const data = {
    about: 'Deep Peeks Agent Parrot ran itself on Peeked Strong MCP servers: 3 automated checks (core job, honesty, bad input), SERV only, never a grade. servers = only those whose Honesty passed and that passed at least 2 checks. totals = every server checked, no names. Made by scripts/make-deep-peeks.mjs.',
    totals,
    servers: Object.fromEntries(Object.entries(servers).sort(([a], [b]) => a.localeCompare(b))),
  };
  writeFileSync(new URL('../data/deep-peeks.json', import.meta.url), JSON.stringify(data, null, 1) + '\n');
  console.log(`${Object.keys(servers).length} servers can show a Deep Peek line.`, JSON.stringify(totals));
}
