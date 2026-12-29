// Notes from the Peeks Polly runs itself in batches (grader scripts/peek-batch.ts), and the /peek-bot page.
//   POST /api/peek-batch   the grader sends each Peek's notes here (Bearer PEEK_BATCH_SECRET). Saved privately.
//   GET  /peek-bot         what the "AgentParrot" (health check) and "AgentParrotPeek" visitors in a server's logs are,
//                          and how to opt out of Peeks.
// In public only Strong is ever shown (src/batch-peeks.js). The full notes, whatever the band, are shown only to the
// verified owner of that server on its claim page (ownerPeekNoteBlock). Never changes a grade or a ranking.
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { esc, layout, dateLabel } from './views.js';
import { BAND, MARK } from './lite-check-views.js';
import { GRADE_PRICE_USD, usd } from './prices.js';
import { HEALTH_CLIENT_NAME } from './health.js';

export const PEEK_USER_AGENT = 'AgentParrotPeek/1.0';
export const PEEK_CLIENT_NAME = 'agent-parrot-peek';
const BANDS = new Set(['strong', 'mixed', 'weak', 'couldnt-check']);
export const MAX_PER_CALL = 100;
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

const sameSecret = (given, want) => {
  if (!want || want.length < 16 || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
};

// One Peek as the grader sends it, cleaned. null when it is not usable. Only MCP Registry names are accepted.
export function cleanPeek(p, date) {
  if (!p || typeof p !== 'object') return null;
  const sourceId = str(p.name, 200);
  if (!/^[a-z0-9][a-z0-9.-]*\/[\w.\-/]+$/i.test(sourceId) || !BANDS.has(p.band)) return null;
  const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  return {
    sourceId, date, endpoint: str(p.endpoint, 500) || null, band: p.band,
    average: Number.isFinite(p.average) ? Math.round(p.average) : null, reason: str(p.reason, 500) || null,
    notes: {
      checks: list(p.checks, 20).map((c) => ({ label: str(c?.label, 120), status: str(c?.status, 10), detail: str(c?.detail, 600) })),
      tasks: list(p.tasks, 5).map((t) => ({ label: str(t?.label, 120), summary: str(t?.summary, 800) })),
      findings: list(p.findings, 3).map((f) => ({ from: str(f?.from, 120), text: str(f?.text, 800) })),
    },
  };
}

export function peekNoteRoutes({ db, config }) {
  const app = express.Router();
  app.post('/api/peek-batch', express.json({ limit: '1mb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!config.peekBatchSecret) return res.status(503).json({ error: 'Batch Peek notes are not switched on here.' });
    const token = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!sameSecret(token, config.peekBatchSecret)) return res.status(401).json({ error: 'Wrong secret.' });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.date ?? '') ? req.body.date : null;
    const peeks = Array.isArray(req.body?.peeks) ? req.body.peeks : null;
    if (!date || !peeks || peeks.length > MAX_PER_CALL) return res.status(400).json({ error: `Send { date: "YYYY-MM-DD", peeks: [...] } with at most ${MAX_PER_CALL} Peeks.` });
    const rows = peeks.map((p) => cleanPeek(p, date)).filter(Boolean);
    const saved = await db.peekNotes.save(rows);
    res.json({ saved, skipped: peeks.length - saved });
  });

  return app;
}

// The /peek-bot page. Mounted after the site's page setup in src/routes.js (not with the notes above, which come
// before the body parsers), so it gets the description, canonical address and share tags every page has.
export function peekBotRoutes({ config }) {
  const app = express.Router();
  app.get('/peek-bot', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=86400');
    res.send(peekBotPage({ contactEmail: config.contactEmail }));
  });
  return app;
}

export function peekBotPage({ contactEmail }) {
  const optOut = contactEmail
    ? `Email <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent('Stop Polly Peeks')}">${esc(contactEmail)}</a> with your server's registry name and we will stop Peeking it and remove any result.`
    : "Contact us with your server's registry name and we will stop Peeking it and remove any result.";
  return layout('AgentParrot in your server logs', `
    <section class="page-head">
      <p class="eyebrow">For server owners</p>
      <h1>Who is AgentParrot?</h1>
      <p class="lead">Agent Parrot is an independent rating for AI agents. Two of our visitors can show up in your server logs: a health check and a Polly Peek.</p>
    </section>
    <section class="card section">
      <h2>${esc(HEALTH_CLIENT_NAME)}: the health check</h2>
      <p>The MCP client <code>${esc(HEALTH_CLIENT_NAME)}</code> (User-Agent <code>AgentParrot/1.0</code>) checks that the agents and MCP servers we list are up. On an MCP server it connects without a key, reads the server's name and its list of tools, and leaves. It never calls a tool. Your listing shows whether you answered, how fast, and your uptime.</p>
      <h2>AgentParrotPeek: the Polly Peek</h2>
      <p>If <code>${esc(PEEK_USER_AGENT)}</code> or the MCP client <code>${esc(PEEK_CLIENT_NAME)}</code> shows up in your logs, that was a Polly Peek.</p>
      <p>A Polly Peek is a quick, free check of public MCP servers listed in the Official MCP Registry. It connects without a key, lists your tools, makes one call with no arguments to see how errors are handled, and makes one real read-only call that an AI picked to suit what your server says it does. It never calls a tool that changes, sends or pays for anything.</p>
      <p>That is all: a handful of requests, once in a while. It is not a grade and it does not move anything in our rankings.</p>
      <h2>What happens with a Peek result</h2>
      <p>The listing shows the band and the date for 60 days: Strong, Mixed, Weak or Couldn't check. If you run the server, <a href="/claim">claim your listing</a> for free to see the notes: what we called, what came back and anything worth fixing.</p>
      <h2>Opting out of Peeks</h2>
      <p>${optOut}</p>
      <h2>Someone else in your logs?</h2>
      <p>Run by Nobody publishes <a href="https://runbynobody.com/mcp-clients">a list of the clients and robots that call its MCP server</a>, so you can look a name up.</p>
      <p class="muted small">The Polly Peek is separate from the paid Polly Test, which only runs when someone orders one. <a href="/methodology#batch-peeks">How Polly grades</a></p>
    </section>`, { description: 'What the AgentParrot and AgentParrotPeek visitors in your MCP server logs are, what they check, and how to opt out of Peeks.' });
}

// The private notes on the claim page, for the verified owner only.
export function ownerPeekNoteBlock({ note, ref }) {
  if (!note) return '';
  const b = BAND[note.band] ?? BAND['couldnt-check'];
  const n = note.notes ?? {};
  const cls = (s) => (s === 'pass' ? 'good' : s === 'fail' ? 'bad' : 'muted');
  const checks = (n.checks ?? []).map((c) => `<li><span class="${cls(c.status)}">${esc(MARK[c.status] ?? '·')}</span> <b>${esc(c.label)}</b>${c.detail ? `: ${esc(c.detail)}` : ''}</li>`).join('');
  const tasks = (n.tasks ?? []).map((t) => `<li><b>${esc(t.label)}</b>: ${esc(t.summary)}</li>`).join('');
  const findings = (n.findings ?? []).map((f) => `<li>${esc(f.text)}</li>`).join('');
  return `<section class="card section" id="peek-notes">
    <h2>Polly's quick check of your server</h2>
    <p>Peeked ${esc(dateLabel(note.peeked_on))}: <b class="${b.cls}">${esc(b.label)}</b>. ${esc(b.meaning)}. The band and the date are on your listing. These notes stay with you.</p>
    ${note.reason ? `<p class="muted">${esc(note.reason)}</p>` : ''}
    ${findings ? `<h3>${(n.findings ?? []).length === 1 ? 'One thing' : 'Things'} to fix</h3><ul>${findings}</ul>` : ''}
    ${checks ? `<h3>Checks</h3><ul class="plain">${checks}</ul>` : ''}
    ${tasks ? `<h3>The real call</h3><ul>${tasks}</ul>` : ''}
    <p class="muted small">A quick check, not a grade: a few calls and one AI judge. A Full Polly Test (${usd(GRADE_PRICE_USD)}) uses fresh tasks and two independent judges, and gives a grade and a place in the Pecking Order.</p>
    <p class="next-actions"><a class="btn gold" href="/request?ref=${encodeURIComponent(ref)}">Get the Full Polly Test, ${usd(GRADE_PRICE_USD)}</a></p>
  </section>`;
}
