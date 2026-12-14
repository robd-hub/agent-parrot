// Agent lookups: how often other software asks Polly to choose or check an agent. The long-term story is agents choosing
// agents by Polly grade, so we count it, and show it on the home page once the weekly number is real.
//   Counted: GET /api/check, GET /api/v2/choose, and tools/call on the MCP server at POST /mcp (hire_check, choose_agent,
//   and the trust chain tools), per UTC day in the `lookups` table.
//   Caller: `bot` (a search or AI crawler, src/crawlers.js), `browser` (a person opening the address in a web browser,
//   such as the example links on /check), otherwise `agent`. Only `agent` calls make the public number.
//   Kept: day, kind, caller and a count. Never the address, key, user agent or what was asked.
//   GET /admin/lookups   daily counts for the organiser
// A count that fails to save never fails the lookup itself. Nothing here reads or changes a grade.
import express from 'express';
import { esc, layout } from './views.js';
import { isCrawler } from './crawlers.js';

// The home page line appears once agents made at least this many lookups in the last 7 days.
export const SHOW_FROM = 100;
export const WEEK_DAYS = 7;
export const MCP_TOOLS = ['hire_check', 'choose_agent', 'plan_chain', 'open_chain', 'record_step', 'chain_receipt'];

const day = (d) => d.toISOString().slice(0, 10);
export const dayBefore = (now, days) => day(new Date(now.getTime() - days * 864e5));

export function callerOf(req) {
  const h = (k) => String(req.headers?.[k] ?? '');
  if (isCrawler(h('user-agent'))) return 'bot';
  // A person who opened the address in a browser tab: browsers send these on page loads; agents and scripts don't.
  if (h('sec-fetch-mode') === 'navigate' || h('sec-fetch-dest') === 'document' || /\btext\/html\b/.test(h('accept'))) return 'browser';
  return 'agent';
}

// The kind of an MCP request body, or null when it is not a tool call (initialize, tools/list and pings aren't lookups).
export function mcpKind(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.method !== 'tools/call') return null;
  const name = String(body.params?.name ?? '');
  return MCP_TOOLS.includes(name) ? `mcp:${name}` : 'mcp:other';
}

export function makeCounter({ db, now = () => new Date() }) {
  return (req, kind) => {
    if (!kind || !db?.lookups) return Promise.resolve();
    return db.lookups.add(day(now()), kind, callerOf(req)).catch((err) => console.error('lookup count', err.message));
  };
}

// Agent lookups in the last 7 days (today included), and whether that is enough to show in public.
export async function weeklyLookups(db, now = new Date()) {
  const n = await db.lookups.total(dayBefore(now, WEEK_DAYS - 1));
  return { n, show: n >= SHOW_FROM };
}

export function lookupLine(weekly) {
  if (!weekly?.show) return '';
  return `<p class="market-line lookup-line">Polly answered <strong>${Number(weekly.n).toLocaleString('en-US')}</strong> agent lookups this week: other software asking which agent to hire, or whether one is safe to pay. <a class="muted" href="/check">How agents ask</a></p>`;
}

const KIND_LABEL = { check: '/api/check', choose: '/api/v2/choose' };
const kindLabel = (k) => KIND_LABEL[k] ?? (k.startsWith('mcp:') ? `MCP ${k.slice(4)}` : k);

export function adminLookupsPage({ rows, days, weekly }) {
  const kinds = [...new Set(rows.map((r) => r.kind))].sort();
  const byDay = {};
  for (const r of rows) {
    const d = (byDay[r.day] ??= { agent: 0, browser: 0, bot: 0, kinds: {} });
    d[r.caller] = (d[r.caller] ?? 0) + Number(r.calls);
    if (r.caller === 'agent') d.kinds[r.kind] = (d.kinds[r.kind] ?? 0) + Number(r.calls);
  }
  const body = Object.keys(byDay).sort().reverse().map((d) => `<tr><td>${esc(d)}</td><td class="num"><strong>${byDay[d].agent}</strong></td>
    ${kinds.map((k) => `<td class="num">${byDay[d].kinds[k] ?? 0}</td>`).join('')}<td class="num muted">${byDay[d].browser}</td><td class="num muted">${byDay[d].bot}</td></tr>`).join('');
  return layout('Agent lookups', `<section class="card">
    <h1>Agent lookups</h1>
    <p>Calls to <code>/api/check</code>, <code>/api/v2/choose</code> and the MCP tools at <code>/mcp</code>, per UTC day, last ${days} days.
      Only calls from software count as agent lookups; people opening the address in a browser and search or AI crawlers are shown apart.</p>
    <div class="stat-strip small"><div><strong>${Number(weekly.n).toLocaleString('en-US')}</strong><span>agent lookups, last 7 days</span></div>
      <div><strong>${SHOW_FROM}</strong><span>needed before the home page shows it</span></div>
      <div><strong>${weekly.show ? 'Showing' : 'Hidden'}</strong><span>on the home page now</span></div></div>
    <div class="table-scroll"><table><thead><tr><th>Day</th><th class="num">Agent lookups</th>${kinds.map((k) => `<th class="num">${esc(kindLabel(k))}</th>`).join('')}<th class="num">Browser</th><th class="num">Crawlers</th></tr></thead>
      <tbody>${body || `<tr><td colspan="${kinds.length + 4}" class="muted">No lookups yet.</td></tr>`}</tbody></table></div>
    <p class="muted small">Kind columns count agent calls only. Nothing is kept but the day, the kind, the caller type and a count.</p>
  </section>`, { wide: true });
}

export function lookupRoutes({ db, adminOnly, now = () => new Date() }) {
  const app = express.Router();
  const DAYS = 30;
  app.get('/admin/lookups', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const [rows, weekly] = await Promise.all([db.lookups.since(dayBefore(now(), DAYS - 1)), weeklyLookups(db, now())]);
    res.send(adminLookupsPage({ rows, days: DAYS, weekly }));
  });
  return app;
}
