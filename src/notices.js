// Owner notices: telling the makers of Peeked Strong servers that their server passed, and inviting them to claim it.
// The site NEVER sends these. It drafts one message per server, Rob approves or skips each at /admin/notices, and
// exports the approved ones as CSV for his own sending tool (Instantly or a mailbox on a separate outreach domain).
//   POST /api/notice-contacts   the contact finder (scripts/find-contacts.mjs, GitHub Actions) saves company contact
//                               addresses it found on makers' own websites (Bearer PEEK_BATCH_SECRET)
//   GET  /admin/notices         today's drafts, follow-ups due, opt-outs; approve, skip, export
//   GET  /notices/stop          the opt-out page linked from every message (signed link, no sign-in)
// Rules (plan https://claude.ai/artifact/F5onjoKEdc6rVMp6CcuV41): company role addresses only (never a person's,
// never one taken from GitHub), no .de or .at domains, one first message and one follow-up after 7 days per server,
// a daily cap, a postal address in every message, one-click opt-out honoured for good. Never touches grades.
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { esc, layout } from './views.js';
import { BATCH_PEEK_DAYS, batchTotals, strongIds, gonePeeks } from './batch-peeks.js';

export const NOTICE_LIMITS = { perDay: 30, followupAfterDays: 7, skipTlds: ['de', 'at'] };
export const ROLE_PREFIXES = ['hello', 'contact', 'info', 'team', 'hi', 'support', 'help', 'partners', 'partnerships', 'business', 'sales', 'press', 'security'];

const roleEmail = (email) => {
  const m = /^([a-z0-9._+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(String(email ?? '').trim());
  return m && ROLE_PREFIXES.includes(m[1].toLowerCase()) ? `${m[1].toLowerCase()}@${m[2].toLowerCase()}` : null;
};
export const skippedDomain = (domain) => NOTICE_LIMITS.skipTlds.includes(String(domain).toLowerCase().split('.').pop());
export const domainOf = (sourceId) => String(sourceId).split('/')[0].split('.').reverse().join('.').toLowerCase();

const sign = (secret, domain) => createHmac('sha256', String(secret)).update(`notice-stop|${domain}`).digest('base64url').slice(0, 32);
const signedOk = (secret, domain, t) => {
  const a = Buffer.from(sign(secret, domain));
  const b = Buffer.from(String(t ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};
export const stopUrl = (baseUrl, secret, domain) => `${baseUrl}/notices/stop?d=${encodeURIComponent(domain)}&t=${sign(secret, domain)}`;

// One contact as the finder sends it. Only a role address on the server's own domain (or a subdomain of it) is kept.
// x.com paths that look like handles in page links (x.com/en, x.com/join, x.com/i/...) but are not accounts.
const NOT_HANDLES = new Set(['i', 'intent', 'share', 'home', 'search', 'join', 'login', 'signup', 'explore', 'settings',
  'privacy', 'tos', 'about', 'hashtag', 'messages', 'notifications', 'compose', 'api', 'products', 'specials', 'download']);
export const realHandle = (h) => typeof h === 'string' && /^[A-Za-z0-9_]{3,15}$/.test(h) && !NOT_HANDLES.has(h.toLowerCase());

export function cleanContact(c) {
  const sourceId = typeof c?.name === 'string' ? c.name.slice(0, 200) : '';
  if (!/^[a-z0-9][a-z0-9.-]*\/[\w.\-/]+$/i.test(sourceId)) return null;
  const domain = domainOf(sourceId);
  const email = roleEmail(c.email);
  const okEmail = email && (email.endsWith(`@${domain}`) || email.split('@')[1].endsWith(`.${domain}`)) ? email : null;
  const xHandle = realHandle(c.x) ? c.x : null;
  if (!okEmail && !xHandle) return null;
  return { sourceId, domain, email: okEmail, xHandle, foundOn: typeof c.foundOn === 'string' ? c.foundOn.slice(0, 300) : null };
}

export function noticeText({ kind = 'first', name, sourceId, peekedOn, baseUrl, stop, postal, signer = 'Rob', totals = batchTotals }) {
  const claim = `${baseUrl}/claim?ref=${encodeURIComponent(`mcp:${sourceId}`)}&from=notice`;
  const footer = `\n\n${signer}, Agent Parrot\n\nIf you would rather not be checked or contacted, reply "stop" or use this link and we will remove it and not contact you again: ${stop}\n${postal}`;
  if (kind === 'followup') {
    return { subject: `Re: ${name} passed Polly's check`,
      body: `Hi, a short follow-up in case my last note got buried. ${name} is marked Peeked Strong on Agent Parrot. Claiming it is free and shows you exactly what we called and what came back: ${claim}${footer}` };
  }
  // Live counts from data/batch-peeks.json, so the figure stays true after each Peek batch.
  const share = totals?.strong && totals?.peeked ? `, one of ${totals.strong.toLocaleString('en-GB')} of the ${totals.peeked.toLocaleString('en-GB')} servers we've checked` : '';
  return { subject: `${name} passed Polly's check`,
    body: `Hi, I'm ${signer}. I run Agent Parrot, which checks AI agents and MCP servers independently.\n\n`
      + `On ${peekedOn} we called the tools of ${name} (${sourceId}) the way a normal client would, and it answered well. It's now marked Peeked Strong${share}. It's a quick check, not a full grade, and it lasts ${BATCH_PEEK_DAYS} days.\n\n`
      + `If it's yours, these are free:\n`
      + `- Claim the listing to see exactly what we called and what came back: ${claim}\n`
      + `- A README badge that turns grey when the check goes out of date:\n  ${badgeMd(baseUrl, sourceId)}\n`
      + `- An email from us if it goes down\n\n`
      + `No reply needed. Thanks for building it.${footer}` };
}

// The README badge for a Peeked Strong server (src/peek-feed.js), as Markdown.
export const badgeMd = (baseUrl, sourceId) => `[![Peeked Strong by Polly, Agent Parrot](${baseUrl}/peeked-strong.svg?mcp=${encodeURIComponent(sourceId)})](${baseUrl}/listed/mcp/${String(sourceId).split('/').map(encodeURIComponent).join('/')}?from=badge)`;

export const toXCsv = (rows, nameOf, baseUrl) => ['x_handle,server,name,has_email,listing', ...rows.map((r) => [`@${r.x_handle}`, r.source_id, nameOf.get(r.source_id) || r.source_id, r.email ? 'yes' : 'no',
  `${baseUrl}/listed/mcp/${String(r.source_id).split('/').map(encodeURIComponent).join('/')}`].map(csvCell).join(','))].join('\n') + '\n';
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const toCsv = (rows) => ['email,server,domain,subject,body', ...rows.map((r) => [r.email, r.source_id, r.domain, r.subject, r.body].map(csvCell).join(','))].join('\n') + '\n';

// The day's drafts: Strong servers with a found address, not suppressed, never contacted, up to the daily cap.
export async function buildDrafts({ db, config, now = new Date(), peekedOn = () => null }) {
  const ids = strongIds(now, await gonePeeks(db));
  if (!ids.length) return { drafts: [], left: 0, sentToday: 0, cap: NOTICE_LIMITS.perDay };
  const [contacts, existing, suppressed, names, sentToday] = await Promise.all([
    db.notices.contactsFor(ids), db.notices.forSources(ids), db.notices.suppressed(), db.notices.names(ids),
    db.notices.sentSince(new Date(now.getTime() - 24 * 3600e3).toISOString()),
  ]);
  const blocked = new Set(suppressed.map((s) => s.key));
  const done = new Set(existing.map((n) => n.source_id));
  const nameOf = new Map(names.map((n) => [n.source_id, n.name]));
  const ready = contacts.filter((c) => c.email && !done.has(c.source_id) && !blocked.has(c.domain) && !blocked.has(c.email) && !skippedDomain(c.domain));
  const room = Math.max(0, NOTICE_LIMITS.perDay - sentToday);
  const stop = (d) => stopUrl(config.baseUrl, config.sessionSecret, d);
  const drafts = ready.slice(0, room).map((c) => ({ ...c, name: nameOf.get(c.source_id) || c.source_id,
    ...noticeText({ name: nameOf.get(c.source_id) || c.source_id, sourceId: c.source_id, peekedOn: peekedOn(c.source_id) || 'a recent date', baseUrl: config.baseUrl, stop: stop(c.domain), postal: config.noticePostalAddress || '[postal address needed]' }) }));
  return { drafts, left: ready.length - drafts.length, sentToday, cap: NOTICE_LIMITS.perDay, xOnly: contacts.filter((c) => !c.email && realHandle(c.x_handle) && !done.has(c.source_id)) };
}

// The contact finder skips a server it looked at in the last 30 days.
export const RECHECK_DAYS = 30;

export function noticeRoutes({ db, config, adminOnly, now = () => new Date(), peekedOn = () => null }) {
  const app = express.Router();
  const secretOk = (req) => {
    const want = config.peekBatchSecret;
    const given = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!want || want.length < 16) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(want);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  app.post('/api/notice-contacts', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!config.peekBatchSecret) return res.status(503).json({ error: 'Owner notices are not switched on here.' });
    if (!secretOk(req)) return res.status(401).json({ error: 'Wrong secret.' });
    const list = Array.isArray(req.body?.contacts) ? req.body.contacts.slice(0, 200) : [];
    const rows = list.map(cleanContact).filter(Boolean);
    const checked = (Array.isArray(req.body?.checked) ? req.body.checked : [])
      .filter((id) => typeof id === 'string' && /^[\w.-]+\/[\w./-]+$/.test(id) && id.length <= 200).slice(0, 500);
    await db.notices.markChecked(checked);
    res.json({ saved: await db.notices.saveContacts(rows), skipped: list.length - rows.length, checked: checked.length });
  });

  // Which servers the finder already looked at in the last RECHECK_DAYS, so a new run starts with the rest.
  app.get('/api/notice-contacts/checked', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!config.peekBatchSecret) return res.status(503).json({ error: 'Owner notices are not switched on here.' });
    if (!secretOk(req)) return res.status(401).json({ error: 'Wrong secret.' });
    const since = new Date(now().getTime() - RECHECK_DAYS * 864e5);
    res.json({ days: RECHECK_DAYS, ids: await db.notices.checkedSince(since) });
  });

  app.get('/admin/notices', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const t = now();
    const [{ drafts, left, sentToday, cap, xOnly }, due, toExport, suppressed] = await Promise.all([
      buildDrafts({ db, config, now: t, peekedOn }), db.notices.followupsDue(NOTICE_LIMITS.followupAfterDays),
      db.notices.approvedToExport('first'), db.notices.suppressed(),
    ]);
    res.send(adminNoticesPage({ drafts, left, sentToday, cap, xOnly, due, toExport, suppressed, postal: Boolean(config.noticePostalAddress), notice: req.query.done }));
  });

  // Approve or skip drafts. An approved row stores the exact text, so the export is what Rob read.
  app.post('/admin/notices', adminOnly, async (req, res) => {
    const pick = [].concat(req.body?.approve ?? []).map(String);
    const skip = [].concat(req.body?.skip ?? []).map(String);
    const t = now();
    const { drafts } = await buildDrafts({ db, config, now: t, peekedOn });
    if (pick.length && !config.noticePostalAddress) return res.redirect(303, '/admin/notices?done=postal');
    for (const d of drafts) {
      if (pick.includes(d.source_id)) await db.notices.add({ sourceId: d.source_id, domain: d.domain, email: d.email, kind: 'first', status: 'approved', subject: d.subject, body: d.body });
      else if (skip.includes(d.source_id)) await db.notices.add({ sourceId: d.source_id, domain: d.domain, email: d.email, kind: 'first', status: 'skipped', subject: null, body: null });
    }
    res.redirect(303, '/admin/notices?done=saved');
  });

  // Follow-ups: one per server, 7 days after the first, approved in one go from the list.
  app.post('/admin/notices/followups', adminOnly, async (req, res) => {
    if (!config.noticePostalAddress) return res.redirect(303, '/admin/notices?done=postal');
    const pick = new Set([].concat(req.body?.approve ?? []).map(String));
    const claimed = await db.claims.which([...pick].map((id) => `mcp:${id}`));
    for (const n of await db.notices.followupsDue(NOTICE_LIMITS.followupAfterDays)) {
      if (!pick.has(n.source_id) || claimed[`mcp:${n.source_id}`]) continue;
      const name = (await db.notices.names([n.source_id]))[0]?.name || n.source_id;
      const text = noticeText({ kind: 'followup', name, sourceId: n.source_id, baseUrl: config.baseUrl, stop: stopUrl(config.baseUrl, config.sessionSecret, n.domain), postal: config.noticePostalAddress });
      await db.notices.add({ sourceId: n.source_id, domain: n.domain, email: n.email, kind: 'followup', status: 'approved', ...text });
    }
    res.redirect(303, '/admin/notices?done=saved');
  });

  // The CSV for the sending tool. Exporting marks the rows as sent, so nothing goes out twice.
  app.post('/admin/notices/export', adminOnly, async (req, res) => {
    const kind = req.body?.kind === 'followup' ? 'followup' : 'first';
    const rows = await db.notices.approvedToExport(kind);
    await db.notices.markExported(rows.map((r) => r.id));
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="owner-notices-${kind}-${now().toISOString().slice(0, 10)}.csv"` })
      .type('text/csv').send(toCsv(rows));
  });

  // Every current Peeked Strong server with an X account the finder found (with or without an email), for tag posts.
  // Read only: nothing is marked, and opted-out domains are left out.
  app.get('/admin/notices/x.csv', adminOnly, async (req, res) => {
    const ids = strongIds(now(), await gonePeeks(db));
    const [contacts, suppressed, names] = ids.length
      ? await Promise.all([db.notices.contactsFor(ids), db.notices.suppressed(), db.notices.names(ids)]) : [[], [], []];
    const blocked = new Set(suppressed.map((x) => x.key));
    const nameOf = new Map(names.map((n) => [n.source_id, n.name]));
    const rows = contacts.filter((c) => realHandle(c.x_handle) && !blocked.has(c.domain) && !(c.email && blocked.has(c.email)))
      .sort((a, b) => a.source_id.localeCompare(b.source_id));
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="peeked-strong-x-${now().toISOString().slice(0, 10)}.csv"` })
      .type('text/csv').send(toXCsv(rows, nameOf, config.baseUrl));
  });

  // Opt-out from a message: a page with two buttons (mail apps' one-click unsubscribe posts here too).
  app.get('/notices/stop', (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const d = String(req.query.d ?? '').toLowerCase();
    if (!signedOk(config.sessionSecret, d, req.query.t)) return res.status(400).send(layout('That link did not work', '<section class="card section"><p>The link looks incomplete. Email us instead and we will stop.</p></section>'));
    res.send(stopPage({ domain: d, t: String(req.query.t), done: req.query.done }));
  });
  app.post('/notices/stop', async (req, res) => {
    const d = String(req.query.d ?? req.body?.d ?? '').toLowerCase();
    const t = String(req.query.t ?? req.body?.t ?? '');
    if (!signedOk(config.sessionSecret, d, t)) return res.status(400).send('Bad link.');
    const level = req.body?.level === 'nopeek' ? 'nopeek' : 'email';
    await db.notices.suppress(d, level);
    res.redirect(303, `/notices/stop?d=${encodeURIComponent(d)}&t=${encodeURIComponent(t)}&done=${level}`);
  });
  return app;
}

export function stopPage({ domain, t, done }) {
  const form = (level, label) => `<form method="post" action="/notices/stop"><input type="hidden" name="d" value="${esc(domain)}"><input type="hidden" name="t" value="${esc(t)}"><input type="hidden" name="level" value="${level}"><button type="submit"${level === 'email' ? '' : ' class="ghost"'}>${esc(label)}</button></form>`;
  return layout('Stop these emails', `<section class="card section">
    <h1>Stop hearing from Agent Parrot</h1>
    ${done ? `<p><b>Done.</b> ${done === 'nopeek' ? `We won't email ${esc(domain)} again, and we will stop Peeking its servers and take down any Peeked Strong tag (within a few days).` : `We won't email ${esc(domain)} again.`}</p>` : `<p>For <b>${esc(domain)}</b>:</p>
    <p>${form('email', 'No more emails')}</p>
    <p>${form('nopeek', 'No more emails, and stop Peeking my servers')}</p>`}
    <p class="muted small"><a href="/peek-bot">What a Polly Peek is</a></p></section>`, { description: 'Stop emails from Agent Parrot.' });
}

export function adminNoticesPage({ drafts, left, sentToday, cap, xOnly = [], due, toExport, suppressed, postal, notice }) {
  const note = notice === 'postal' ? '<p class="notice bad">Set NOTICE_POSTAL_ADDRESS in Vercel first: the law needs a postal address in every email.</p>'
    : notice === 'saved' ? '<p class="notice good">Saved.</p>' : '';
  const row = (d) => `<tr><td><b>${esc(d.name)}</b><br><span class="small muted">${esc(d.source_id)}</span></td><td>${esc(d.email)}<br><span class="small muted">found on ${esc(d.found_on || '?')}</span></td>
    <td><details><summary>${esc(d.subject)}</summary><pre class="answer">${esc(d.body)}</pre></details></td>
    <td><label><input type="checkbox" name="approve" value="${esc(d.source_id)}"> Approve</label><br><label><input type="checkbox" name="skip" value="${esc(d.source_id)}"> Skip</label></td></tr>`;
  return layout('Owner notices: admin', `<section class="card section">
    <h1>Owner notices</h1>
    <p>Messages to makers of Peeked Strong servers. <b>Nothing is sent from here.</b> Approve the ones you're happy with, export them as CSV and send them from your outreach tool. Today: ${Number(sentToday)} of ${Number(cap)} approved. ${Number(left)} more waiting after these.</p>
    ${postal ? '' : '<p class="notice bad">No postal address set (NOTICE_POSTAL_ADDRESS). You can read drafts, but not approve them.</p>'}
    ${note}
    ${drafts.length ? `<form method="post" action="/admin/notices"><div class="table-scroll"><table><thead><tr><th>Server</th><th>Address</th><th>Message</th><th></th></tr></thead><tbody>${drafts.map(row).join('')}</tbody></table></div>
      <p><button type="submit">Save choices</button></p></form>` : '<p class="muted">No drafts right now. Run the contact finder (GitHub Actions, "Find owner contacts") to find more addresses.</p>'}
  </section>
  <section class="card section"><h2>Ready to send</h2>
    <p>${toExport.length} approved first messages not exported yet.</p>
    <form method="post" action="/admin/notices/export"><input type="hidden" name="kind" value="first"><button type="submit">Download CSV (marks them sent)</button></form>
    <form method="post" action="/admin/notices/export"><input type="hidden" name="kind" value="followup"><button type="submit" class="ghost">Download follow-ups CSV</button></form>
  </section>
  <section class="card section"><h2>Follow-ups due</h2>
    ${due.length ? `<form method="post" action="/admin/notices/followups"><ul class="plain">${due.map((n) => `<li><label><input type="checkbox" name="approve" value="${esc(n.source_id)}"> ${esc(n.source_id)} (${esc(n.email)})</label></li>`).join('')}</ul>
      <p class="muted small">Servers already claimed are skipped.</p><button type="submit">Approve follow-ups</button></form>` : '<p class="muted">None due.</p>'}
  </section>
  <section class="card section"><h2>Only on X</h2>
    <p><a href="/admin/notices/x.csv">Download every X account (CSV)</a> <span class="muted small">All Peeked Strong servers with an X account, including ones with an email. Marks nothing.</span></p>
    ${xOnly.length ? `<ul class="plain">${xOnly.slice(0, 50).map((c) => `<li>${esc(c.source_id)}: <a href="https://x.com/${esc(c.x_handle)}" rel="noopener">@${esc(c.x_handle)}</a></li>`).join('')}</ul>` : '<p class="muted">None.</p>'}
  </section>
  <section class="card section"><h2>Opted out</h2>
    ${suppressed.length ? `<ul class="plain">${suppressed.map((s) => `<li>${esc(s.key)}: ${s.level === 'nopeek' ? '<b>stop Peeking too</b> (remove from the next Peek batch and data/batch-peeks.json)' : 'no email'}</li>`).join('')}</ul>` : '<p class="muted">Nobody yet.</p>'}
  </section>`, { wide: true });
}
