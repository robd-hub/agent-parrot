// Health and security checks for graded servers that are in no registry we copy, such as OpenAI's. The twice-daily health
// check works through listings, so these would show no Security Check beside their grade (1 Jan 2027). Each is checked at
// its own address, and the result is kept in the settings table, shaped like a listing's.
import { allAgents } from './agents.js';
import { linkTested } from './directories.js';
import { checkAgent, logToRead } from './health.js';
import { lookup as dnsLookup } from 'node:dns/promises';
import { safeJson } from './clip.js';

const KEY = 'graded_health';
const servers = () => allAgents().filter((a) => a.adapter === 'mcp' && a.endpoint);
const read = async (db) => JSON.parse((await db.settings.get(KEY)) || '{}');

// The result for one agent, or null. A result for an older address is not used.
export async function ownHealth(db, agent) {
  if (agent?.adapter !== 'mcp' || !agent.endpoint) return null;
  const r = (await read(db))[agent.id];
  return r?.endpoint === agent.endpoint ? { source: 'graded', source_id: agent.id, name: agent.name, ...r } : null;
}

export async function checkGraded({ db, fetchFn = fetch, lookup = dnsLookup, now = () => new Date() }) {
  const linked = await linkTested({ db });
  const listed = new Set((await db.listed.maybeTested([])).filter((r) => r.endpoint).map((r) => r.tested_id));
  const before = await read(db);
  const due = servers().filter((a) => !listed.has(a.id));
  const after = Object.fromEntries(await Promise.all(due.map(async (a) => {
    const old = before[a.id]?.endpoint === a.endpoint ? before[a.id] : null;
    const { up, latency, ...health } = await checkAgent({ source: 'mcp', endpoint: a.endpoint, was_up: old?.up }, { fetchFn, lookup });
    if (health.security) logToRead(a.id, health.security.found);
    return [a.id, { endpoint: a.endpoint, checked_at: now().toISOString(), up: Boolean(up), latency_ms: latency ?? null, health,
      checks: (old?.checks ?? 0) + 1, up_checks: (old?.up_checks ?? 0) + (up ? 1 : 0) }];
  })));
  await db.settings.set(KEY, safeJson(after));
  return { linked, checked: due.length };
}
