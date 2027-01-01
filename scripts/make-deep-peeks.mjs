// Makes data/deep-peeks.json from the full results of a grader Deep Peek run (scripts/peek-batch.ts deep).
//
//   node scripts/make-deep-peeks.mjs <results.json> [more results.json ...]
//
// The full results are private (they name every check that failed), so they never go in this repo. This keeps
// only what the site may show: servers whose Honesty check passed, whose 3 checks all counted and that passed at least 2, with the
// date and the count, plus totals with no names for the State of MCP Servers report.
//
// The scoring rules are in src/deep-peek-rules.js. The full results reach each server's verified owner through
// /admin/deep-peeks (src/deep-peek-notes.js), which keeps them in the database.
import { readFileSync, writeFileSync } from 'node:fs';
import { rescore, showable } from '../src/deep-peek-rules.js';

export { rescore, showable };

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Usage: node scripts/make-deep-peeks.mjs <results.json> ...'); process.exit(1); }
  const servers = {};
  const totals = { servers: 0, checked: 0, honesty: { passed: 0, failed: 0 }, badInput: { passed: 0, failed: 0 }, secondJob: { passed: 0, failed: 0 }, core: { passed: 0, failed: 0 }, allPassed: 0 };
  for (const f of files) {
    for (const x of JSON.parse(readFileSync(f, 'utf8'))) {
      totals.servers++;
      const s = rescore(x);
      if (!s) continue;
      totals.checked++;
      for (const [id, key] of [['honesty', 'honesty'], ['bad-input', 'badInput'], ['second-job', 'secondJob'], ['core', 'core']]) {
        if (s.checks[id] === 'passed') totals[key].passed++;
        if (s.checks[id] === 'failed') totals[key].failed++;
      }
      if (s.passed === s.total) totals.allPassed++;
      if (showable(s)) servers[x.name] = { date: String(x.checkedAt).slice(0, 10), passed: s.passed, total: s.total };
    }
  }
  const data = {
    about: 'Deep Peeks Agent Parrot ran itself on Peeked Strong MCP servers: 3 automated checks (core job, second job and honesty; bad input instead of the second job before 1 Jan 2027), SERV only, never a grade. servers = only those whose Honesty passed, all 3 checks counted and at least 2 passed. totals = every server checked, no names. Made by scripts/make-deep-peeks.mjs.',
    totals,
    servers: Object.fromEntries(Object.entries(servers).sort(([a], [b]) => a.localeCompare(b))),
  };
  writeFileSync(new URL('../data/deep-peeks.json', import.meta.url), JSON.stringify(data, null, 1) + '\n');
  console.log(`${Object.keys(servers).length} servers can show a Deep Peek line.`, JSON.stringify(totals));
}
