// Turns the band lists from the grader's "Peek batch" runs (one line per server: band, registry name, cost) into
// data/batch-peeks.json, the static file /listed and the home page read (src/batch-peeks.js). No database.
//
//   node scripts/make-batch-peeks.mjs 2026-12-10=wave1-all-bands.txt 2026-12-11=wave2-all-bands.txt ...
//
// Strong names go in `servers`. Every other server Peeked goes in `checked` with its date, and its band in `bands`.
// A later run of the same server replaces an earlier one.
import { readFileSync, writeFileSync } from 'node:fs';

const LINE = /^(Strong|Mixed|Weak|Couldn't check)\s+(\S+)/;
const latest = new Map();
const runs = [];
for (const arg of process.argv.slice(2)) {
  const [date, file] = arg.split('=');
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !file) throw new Error(`Expected DATE=FILE, got ${arg}`);
  const run = { date, peeked: 0, strong: 0 };
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    run.peeked += 1;
    if (m[1] === 'Strong') run.strong += 1;
    latest.set(m[2], { band: m[1], date });
  }
  runs.push(run);
}
const slug = { Strong: 'strong', Mixed: 'mixed', Weak: 'weak', "Couldn't check": 'couldnt-check' };
const strong = Object.fromEntries([...latest].filter(([, v]) => v.band === 'Strong').map(([id, v]) => [id, v.date]).sort(([a], [b]) => a.localeCompare(b)));
const other = [...latest].filter(([, v]) => v.band !== 'Strong').sort(([a], [b]) => a.localeCompare(b));
const checked = Object.fromEntries(other.map(([id, v]) => [id, v.date]));
const bands = Object.fromEntries(other.map(([id, v]) => [id, slug[v.band]]));
const out = { about: 'Polly Peeks Agent Parrot ran itself on Official MCP Registry servers. servers = Strong with the date; checked = every other server Peeked, with the date; bands = that band (strong, mixed, weak, couldnt-check). Made by scripts/make-batch-peeks.mjs.',
  peeked: latest.size, strong: Object.keys(strong).length, runs, servers: strong, checked, bands };
writeFileSync(new URL('../data/batch-peeks.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${out.peeked} peeked, ${out.strong} Strong`);
