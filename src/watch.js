// Polly's watch log: a public, checkable record of what Polly caught. Two kinds of entry, newest first:
// - Outages: a watched agent (Polly Tested, claimed by its maker, or Peeked Strong) that our health check found down
//   after it had answered before, with the time we first saw it and, once it answered again, how long it was out.
//   Recorded by checkHealth (src/health.js) into watch_events. "First seen" is our check's time, not when it broke.
// - Downgrades: every downgrade in the rating actions log (src/rulebook.js), from the grade data.
//   GET /watch            the page (?kind=outages|downgrades)
//   GET /api/watch.json   the same, free, open CORS, crawlers allowed
// Nothing here changes a grade, and nothing is removed from the log.
import express from 'express';
import { esc, layout, pageOgImage } from './views.js';
import { allRatingActions } from './rulebook.js';
import { allAgents } from './agents.js';
import { listedPath } from './directory-views.js';

export const WATCH_DAYS = 90;

const hours = (ms) => ms / 3600e3;
export function outageLength(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const h = hours(ms);
  if (h < 36) return `${Math.max(1, Math.round(h))} hour${Math.round(h) === 1 ? '' : 's'}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
}

// Pair each "down" with the next "back" for the same agent. Rows come newest first.
export function outages(rows) {
  const byRef = new Map();
  for (const r of [...rows].sort((a, b) => new Date(a.at) - new Date(b.at))) {
    const list = byRef.get(r.ref) ?? [];
    if (r.kind === 'down') list.push({ ref: r.ref, source: r.source, sourceId: r.source_id, name: r.name, note: r.note, downAt: new Date(r.at).toISOString(), backAt: null });
    else if (r.kind === 'back' && list.length && !list[list.length - 1].backAt) list[list.length - 1].backAt = new Date(r.at).toISOString();
    byRef.set(r.ref, list);
  }
  return [...byRef.values()].flat().map((o) => ({ ...o, length: o.backAt ? outageLength(new Date(o.backAt) - new Date(o.downAt)) : null }))
    .sort((a, b) => b.downAt.localeCompare(a.downAt));
}

export const downgrades = (agents) => allRatingActions(agents).filter((a) => a.kind === 'downgraded');

const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const agentLink = (o) => (!o.ref.includes(':') ? `/agents/${encodeURIComponent(o.ref)}` : listedPath({ source: o.source, source_id: o.sourceId }));

export function watchPage({ outs, downs, kind = '' }) {
  const show = (k) => !kind || kind === k;
  const chips = [['', `All`], ['outages', `Outages ${outs.length}`], ['downgrades', `Downgrades ${downs.length}`]]
    .map(([k, label]) => `<a href="/watch${k ? `?kind=${k}` : ''}" class="chip${kind === k ? ' on' : ''}">${esc(label)}</a>`).join(' ');
  const outTable = outs.length ? `<div class="table-scroll"><table class="rr-table">
      <thead><tr><th>First seen down</th><th>Agent</th><th>Back after</th><th class="hide-sm">What our check saw</th></tr></thead>
      <tbody>${outs.map((o) => `<tr><td class="nowrap">${esc(when(o.downAt))}</td><td><a href="${esc(agentLink(o))}">${esc(o.name)}</a></td>
        <td class="nowrap">${o.backAt ? esc(o.length) : '<b>Still down</b>'}</td><td class="hide-sm small">${esc(o.note ?? '')}</td></tr>`).join('')}</tbody>
    </table></div>` : `<p class="muted">No outages in the last ${WATCH_DAYS} days.</p>`;
  const downTable = downs.length ? `<div class="table-scroll"><table class="rr-table">
      <thead><tr><th>Date</th><th>Agent</th><th>Rating action</th><th>Grade</th><th>Score</th></tr></thead>
      <tbody>${downs.map((a) => `<tr><td class="nowrap">${esc(day(a.date))}</td><td><a href="/agents/${encodeURIComponent(a.agentId)}">${esc(a.agentName)}</a>${a.ownAgent ? ' <span class="muted small">(our own agent)</span>' : ''}</td>
        <td>${esc(a.action)}</td><td><b class="ink-${esc(a.grade)}">${esc(a.grade)}</b></td><td>${Number(a.score)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">No downgrades yet.</p>';
  return layout("Polly's watch log", `
    <article class="card prose article methodology">
      <p class="eyebrow">Public record</p>
      <h1>Polly's watch log</h1>
      <p class="dek">What Polly caught, in the open: agents people rely on that stopped answering, and grades that went down on a retest. Nothing is removed from this log.</p>
      <p class="chips">${chips}</p>
      ${show('outages') ? `<h2 id="outages">Outages</h2>
      <p>Polly checks every Polly Tested, claimed and Peeked Strong agent about once a day. When one that answered before stops answering, it goes here with the time our check first saw it, and how long it was out once it answers again. Our check runs daily, so the real outage may have started earlier. Last ${WATCH_DAYS} days.</p>
      ${outTable}` : ''}
      ${show('downgrades') ? `<h2 id="downgrades">Downgrades</h2>
      <p>Every grade that went down on a retest. The full record, with upgrades and first ratings, is in <a href="/rating-actions">rating actions</a>.</p>
      ${downTable}` : ''}
      <p class="muted small">Free as JSON at <a href="/api/watch.json">/api/watch.json</a>. Builders: <a href="/claim">claim your agent</a> to get an email when it goes down. Spotted a mistake? Tell us and we'll check it.</p>
    </article>`, {
    description: "Polly's public watch log: outages of Polly Tested, claimed and Peeked Strong AI agents, and every grade downgrade, with dates.",
    ogImage: pageOgImage('methodology'),
  });
}

export function watchRoutes({ db, now = () => new Date() }) {
  const app = express.Router();
  const load = async () => ({ outs: outages(await db.watch.recent(WATCH_DAYS)), downs: downgrades(allAgents()) });
  app.get('/watch', async (req, res) => {
    const kind = ['outages', 'downgrades'].includes(req.query.kind) ? req.query.kind : '';
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.send(watchPage({ ...(await load()), kind }));
  });
  app.get('/api/watch.json', async (req, res) => {
    const { outs, downs } = await load();
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' });
    res.json({
      about: `Outages of watched agents (Polly Tested, claimed or Peeked Strong) first seen by our daily health check in the last ${WATCH_DAYS} days, and every grade downgrade. firstSeenDown is our check's time, not when it broke.`,
      updatedAt: now().toISOString(),
      outages: outs.map((o) => ({ ref: o.ref, name: o.name, firstSeenDown: o.downAt, backAt: o.backAt, stillDown: !o.backAt, note: o.note })),
      downgrades: downs.map((a) => ({ date: a.date, agentId: a.agentId, grade: a.grade, score: a.score, move: a.move, rulebook: a.rulebook, ownAgent: a.ownAgent })),
    });
  });
  return app;
}
