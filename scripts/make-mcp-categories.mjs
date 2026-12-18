// Makes data/mcp-categories.json, the static file the /mcp-servers hubs read (src/mcp-categories.js): for each
// Peeked Strong server in data/batch-peeks.json, its title and description from the Official MCP Registry and the
// category the rules give it. Servers with no clear category are left out. No database. Run after each Peek batch:
//
//   node scripts/make-mcp-categories.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { categorise } from '../src/mcp-categories.js';

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0/servers';
const names = Object.keys(JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8')).servers ?? {});
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

async function lookup(name) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${REGISTRY}?limit=5&search=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(String(res.status));
      const hit = (await res.json()).servers?.find((s) => s.server?.name === name)?.server;
      return hit ? { title: String(hit.title ?? '').trim(), description: String(hit.description ?? '').trim() } : null;
    } catch { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); }
  }
  return null;
}

const servers = {};
let next = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < names.length) {
    const name = names[next++];
    const entry = await lookup(name);
    const category = entry && categorise(entry);
    if (category) servers[name] = { category, title: cut(entry.title || name, 80), description: cut(entry.description, 200) };
  }
}));
const sorted = Object.fromEntries(Object.entries(servers).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL('../data/mcp-categories.json', import.meta.url), `${JSON.stringify({
  about: 'Categories of Peeked Strong MCP servers for the /mcp-servers hubs: registry title and description, category from the rules in src/mcp-categories.js. Made by scripts/make-mcp-categories.mjs.',
  made: new Date().toISOString().slice(0, 10), servers: sorted }, null, 1)}\n`);
console.log(`${Object.keys(sorted).length} of ${names.length} Peeked Strong servers have a category.`);
