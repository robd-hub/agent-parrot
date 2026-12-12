// Finds company contact addresses for Peeked Strong MCP servers, for the owner-notice queue (src/notices.js).
// Runs on GitHub Actions ("Find owner contacts", by hand), because the servers' websites are not reachable from
// everywhere. For each current Strong server it reads the maker's own website (the domain in its registry name):
// the home page, /contact, /about and /.well-known/security.txt. It keeps only role addresses on that domain
// (hello@, contact@, info@ ...) and an x.com handle. Never GitHub, never a person's address, never .de or .at.
// It sends what it found to POST <SITE>/api/notice-contacts with PEEK_BATCH_SECRET. Nothing is emailed here.
//   node scripts/find-contacts.mjs [--max 200] [--dry]
import { readFileSync } from 'node:fs';
import { cleanContact, domainOf, skippedDomain } from '../src/notices.js';

const args = process.argv.slice(2);
const flag = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
const MAX = Math.min(2000, Number(flag('--max', 200)) || 200);
const DRY = args.includes('--dry');
const SITE = process.env.SITE_URL || 'https://agentparrot.app';
const SECRET = process.env.PEEK_BATCH_SECRET;
const UA = 'AgentParrotContactFinder/1.0 (+https://agentparrot.app/peek-bot)';
const PAGES = ['/', '/contact', '/about', '/.well-known/security.txt'];
const DAYS = 60;

const data = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const cutoff = Date.now() - DAYS * 864e5;
const ids = Object.entries(data.servers ?? {})
  .filter(([id, date]) => Date.parse(`${date}T00:00:00Z`) > cutoff && !/^io\.github\./i.test(id) && !skippedDomain(domainOf(id)))
  .map(([id]) => id).slice(0, MAX);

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
      const h = /(?:twitter|x)\.com\/([A-Za-z0-9_]{1,15})(?=["'/?\s])/i.exec(text)?.[1];
      if (h && !['intent', 'share', 'home', 'search', 'i'].includes(h.toLowerCase())) x = h;
    }
    if (email && x) break;
  }
  return (email || x) ? { name: id, email, x, foundOn } : null;
}

const found = [];
const queue = [...ids];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) { const c = await find(queue.shift()); if (c) found.push(c); }
}));
const withEmail = found.filter((c) => c.email).length;
console.log(`Checked ${ids.length} Peeked Strong servers: ${withEmail} with a company address, ${found.length - withEmail} with only an X handle.`);

if (DRY || !SECRET) {
  console.log(DRY ? 'Dry run: nothing sent.' : 'No PEEK_BATCH_SECRET: nothing sent.');
  console.log(`Domains with an address: ${found.filter((c) => c.email).map((c) => domainOf(c.name)).join(', ')}`);
} else {
  for (let i = 0; i < found.length; i += 200) {
    const res = await fetch(`${SITE}/api/notice-contacts`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SECRET}` }, body: JSON.stringify({ contacts: found.slice(i, i + 200) }) });
    console.log(`Sent ${Math.min(200, found.length - i)}: ${res.status} ${await res.text()}`);
    if (!res.ok) process.exitCode = 1;
  }
}
