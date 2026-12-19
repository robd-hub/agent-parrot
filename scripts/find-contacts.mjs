// Finds company contact addresses for Peeked Strong MCP servers, for the owner-notice queue (src/notices.js).
// Runs on GitHub Actions ("Find owner contacts", by hand), because the servers' websites are not reachable from
// everywhere. For each current Strong server it reads the maker's own website (the domain in its registry name):
// the home page, /contact, /about and /.well-known/security.txt. It keeps only role addresses on that domain
// (hello@, contact@, info@ ...) and an x.com handle. Never GitHub, never a person's address, never .de or .at.
// It sends what it found to POST <SITE>/api/notice-contacts with PEEK_BATCH_SECRET. Nothing is emailed here.
// It first asks the site which servers it already looked at in the last 30 days and skips those (--all checks them
// again), and it saves every 50 servers as it goes, so a run cut short still keeps what it found.
//   node scripts/find-contacts.mjs [--max 200] [--dry] [--all]
import { readFileSync } from 'node:fs';
import { cleanContact, domainOf, realHandle, skippedDomain } from '../src/notices.js';

const args = process.argv.slice(2);
const flag = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
const MAX = Math.min(2000, Number(flag('--max', 200)) || 200);
const DRY = args.includes('--dry');
const ALL = args.includes('--all');
const SAVE_EVERY = 50;
const SITE = process.env.SITE_URL || 'https://agentparrot.app';
const SECRET = process.env.PEEK_BATCH_SECRET;
const UA = 'AgentParrotContactFinder/1.0 (+https://agentparrot.app/peek-bot)';
const PAGES = ['/', '/contact', '/about', '/.well-known/security.txt'];
const DAYS = 60;

const data = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const cutoff = Date.now() - DAYS * 864e5;
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${SECRET}` };
let done = new Set();
if (SECRET && !ALL) {
  const res = await fetch(`${SITE}/api/notice-contacts/checked`, { headers });
  if (!res.ok) { console.error(`Could not read the servers already checked: ${res.status}`); process.exit(1); }
  done = new Set((await res.json()).ids);
}
const eligible = Object.entries(data.servers ?? {})
  .filter(([id, date]) => Date.parse(`${date}T00:00:00Z`) > cutoff && !/^io\.github\./i.test(id) && !skippedDomain(domainOf(id)))
  .map(([id]) => id);
const ids = eligible.filter((id) => !done.has(id)).slice(0, MAX);
console.log(`${eligible.length} Peeked Strong servers, ${eligible.length - eligible.filter((id) => !done.has(id)).length} already checked in the last 30 days, checking ${ids.length} now.`);

async function get(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return '';
    const text = await res.text();
    return text.slice(0, 500_000);
  } catch { return ''; }
}

async function find(id) {
  const domain = domainOf(id);
  let email = null; let x = null; let foundOn = null;
  for (const path of PAGES) {
    const url = `https://${domain}${path}`;
    const text = await get(url);
    if (!text) continue;
    for (const m of text.matchAll(/[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
      const c = cleanContact({ name: id, email: m[0] });
      if (c?.email && !email) { email = c.email; foundOn = url; }
    }
    if (!x) {
      // The first link to a real account; skips x.com/en, x.com/intent/... and the like.
      x = [...text.matchAll(/(?:twitter|x)\.com\/([A-Za-z0-9_]{1,15})(?=["'/?\s])/gi)].map((m) => m[1]).find(realHandle) ?? null;
    }
    if (email && x) break;
  }
  return (email || x) ? { name: id, email, x, foundOn } : null;
}

const found = [];
const queue = [...ids];
let pending = { contacts: [], checked: [] };
async function save(force = false) {
  if (DRY || !SECRET) return;
  if (!force && pending.checked.length < SAVE_EVERY) return;
  const batch = pending; pending = { contacts: [], checked: [] };
  if (!batch.checked.length) return;
  const res = await fetch(`${SITE}/api/notice-contacts`, { method: 'POST', headers, body: JSON.stringify(batch) });
  console.log(`Saved ${batch.checked.length} checked, ${batch.contacts.length} with a contact: ${res.status} ${await res.text()}`);
  if (!res.ok) process.exitCode = 1;
}
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) {
    const id = queue.shift();
    const c = await find(id);
    if (c) { found.push(c); pending.contacts.push(c); }
    pending.checked.push(id);
    await save();
  }
}));
await save(true);
const withEmail = found.filter((c) => c.email).length;
console.log(`Checked ${ids.length} Peeked Strong servers: ${withEmail} with a company address, ${found.length - withEmail} with only an X handle.`);

if (DRY || !SECRET) {
  console.log(DRY ? 'Dry run: nothing sent.' : 'No PEEK_BATCH_SECRET: nothing sent.');
  console.log(`Domains with an address: ${found.filter((c) => c.email).map((c) => domainOf(c.name)).join(', ')}`);
}
