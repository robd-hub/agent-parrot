// Work checks: the neutral-checker pilot. A buyer and a worker agent agree a job; we say whether the work meets what
// was agreed. Rules doc (Rob's decisions, 7 Dec 2026): https://claude.ai/artifact/T72hZopJhzpp6s2xaw4TtV
//
// The grader judges (agent-report-card src/server/pair.ts) behind a private endpoint:
//   POST <GRADER_URL>/api/pair/  Authorization: Bearer <PAIR_SECRET>
//   {ref, usd, task, criteria, output, worker, buyer} -> {status: "ok", verdict, judges, reasons, fullCheck, final}
// Two cheap judges from different makers score the work. Where they agree clearly, that is the verdict. Otherwise the
// grader says a full check is needed, and the organiser records its result here by hand.
//
// This file keeps the pilot's record and its limits. Everything is entered by the organiser at /admin/work-checks;
// nothing here is public, moves money or contacts anyone. It never reads or changes a grade.
// We never judge a job that involves our own agents or the grader: we don't mark our own homework.
import express from 'express';
import { randomBytes } from 'node:crypto';
import { allAgents } from './agents.js';
import { esc, layout } from './views.js';

export const LIMITS = {
  maxUsd: 25, // the biggest job the pilot checks (Rob, 7 Dec 2026)
  perDay: 10, // jobs in a UTC day
  openUsd: 100, // total value of jobs whose money has not moved yet
  windowHours: 2, // after a verdict, either side can object before money moves
  appealDays: 7, // an objection after the window is still heard for this long
};
const GRADER_MS = 58000;
const VERDICTS = new Set(['pass', 'fail', 'cannot-judge']);
export const VERDICT_LABEL = { pass: 'Pass', fail: 'Fail', 'cannot-judge': 'Cannot judge' };
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
export const FIELDS = { ref: 200, task: 4000, criteria: 4000, output: 8000, worker: 500, buyer: 500 };
export const formFrom = (body = {}) => ({ ...Object.fromEntries(Object.entries(FIELDS).map(([k, max]) => [k, clean(body[k], max)])), usd: clean(body.usd, 12) });

const host = (s) => {
  try {
    return new URL(String(s)).hostname.toLowerCase();
  } catch {
    return null;
  }
};

// A worker in a form an agent page can match: a web address becomes its host and path (no "www.", no trailing slash),
// anything else (an id or a wallet) is kept as it is, in lower case.
export function workerKey(s) {
  const v = String(s ?? '').trim().toLowerCase();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol)) return v;
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return v;
  }
}
// Every key a page's agent could have been named by in a work check.
export const workerKeysFor = (...names) => [...new Set(names.map(workerKey).filter(Boolean))];

// Settings for the paid service (src/work-check-api.js). Both start off; Rob turns them on at /admin/work-checks.
export const SERVICE_OPEN = 'work_api_open';
export const RECORD_PUBLIC = 'work_record_public';
// Checks are free until Rob ticks "Charge" (Rob, 7 Dec 2026: "free for now"). Unset means free.
export const CHARGE = 'work_charge';
export const isCharging = async (db) => (await db.settings.get(CHARGE)) === '1';
// What the service still needs before it can open, in plain words. Empty when it is ready. The fee wallet only
// matters once checks are charged for.
export function serviceMissing(config, { charging = false } = {}) {
  return [
    !config.pairSecret && 'PAIR_SECRET (the same value as on the grader)',
    charging && !config.x402PayTo && 'X402_PAY_TO (the wallet that receives the fees)',
    !config.workCheckKey && 'WORK_CHECK_SIGNING_KEY (a new wallet key used only to sign verdicts)',
  ].filter(Boolean);
}

// True when a party is one of our own agents (by tested id or web address, never by name) or the grader itself.
export function isOwnParty(party, graderUrl) {
  const p = String(party ?? '').trim().toLowerCase();
  if (!p) return false;
  const h = host(p);
  if (h && h === host(graderUrl)) return true;
  return allAgents().some((a) => a.ownAgent && (p === String(a.id).toLowerCase() || (h && [a.endpoint, a.url].some((u) => u && host(u) === h))));
}

// What we can tell before calling the grader. Returns {field, error} or null.
export function checkForm(f, graderUrl) {
  const usd = Number(f.usd);
  if (!f.ref) return { field: 'ref', error: "Give the job's reference." };
  if (!Number.isFinite(usd) || usd <= 0) return { field: 'usd', error: "Give the job's price in US dollars." };
  if (usd > LIMITS.maxUsd) return { field: 'usd', error: `The pilot only checks jobs up to $${LIMITS.maxUsd}.` };
  if (f.task.length < 10) return { field: 'task', error: 'Say what the worker was asked to do.' };
  if (f.criteria.length < 10) return { field: 'criteria', error: 'Say what a good answer needs, as agreed before the work started.' };
  if (!f.output) return { field: 'output', error: 'Paste the work to check.' };
  if (!f.worker || !f.buyer) return { field: f.worker ? 'buyer' : 'worker', error: 'Name both sides, so we can be sure neither is one of our own agents.' };
  for (const field of ['worker', 'buyer']) {
    if (isOwnParty(f[field], graderUrl)) return { field, error: "This job involves one of our own agents, so we don't judge it." };
  }
  return null;
}

const dayStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const monthStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

// Where a job stands right now. `settled` is worked out from the clock, so no timer has to run.
export function stageOf(row, now = new Date()) {
  if (row.decision) return row.decision; // 'upheld' or 'overturned'
  if (row.objected_at) return 'objected';
  if (!row.final_verdict) return 'needs-full-check';
  return now < new Date(row.window_ends) ? 'window' : 'settled';
}
export const STAGE_LABEL = {
  'needs-full-check': 'Needs the full check', window: 'Objection window open', settled: 'Settled', objected: 'Objection to read',
  upheld: 'Objection read: verdict stands', overturned: 'Objection read: verdict changed',
};
// Money has not moved while a job needs the full check, is inside its window or has an objection waiting.
const isOpen = (row, now) => ['needs-full-check', 'window', 'objected'].includes(stageOf(row, now));

// Whether a new job may be checked now. Returns {ok: true} or {ok: false, error}.
export async function mayStart(db, { usd, ref, now }) {
  if ((await db.settings.get('work_paused')) === '1') return { ok: false, error: 'Work checks are paused.' };
  if (await db.workChecks.byRef(ref)) return { ok: false, error: 'A job with this reference has already been checked.' };
  if ((await db.workChecks.countSince(dayStart(now).toISOString())) >= LIMITS.perDay) return { ok: false, error: `Today's ${LIMITS.perDay} jobs have been used. Try again tomorrow.` };
  const open = (await db.workChecks.recent()).filter((r) => isOpen(r, now)).reduce((n, r) => n + Number(r.usd), 0);
  if (open + usd > LIMITS.openUsd) return { ok: false, error: `Jobs worth $${open.toFixed(2)} are still open. The pilot holds at most $${LIMITS.openUsd} at once.` };
  return { ok: true };
}

// Asks the grader to judge. Always resolves, never throws.
export async function askGrader({ graderUrl, pairSecret, fetchFn = fetch }, body) {
  try {
    const res = await fetchFn(`${graderUrl}/api/pair/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'agent-parrot', Authorization: `Bearer ${pairSecret}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GRADER_MS),
      redirect: 'error',
    });
    const reply = await res.json().catch(() => ({}));
    if (reply && typeof reply === 'object' && reply.status) return reply;
    return { status: 'unavailable', error: "The grader didn't answer properly." };
  } catch {
    return { status: 'unavailable', error: "We couldn't reach the grader, or it took too long." };
  }
}

// Keeps only what the page shows, so a bad reply can't put anything odd on it.
export function tidyResult(r) {
  const str = (v, max) => String(v ?? '').slice(0, max);
  const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const score = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  return {
    verdict: VERDICTS.has(r.verdict) ? r.verdict : 'cannot-judge',
    // Anything unclear is treated as not final, so a bad reply can never settle a job.
    final: r.final === true && r.verdict !== 'cannot-judge' && VERDICTS.has(r.verdict),
    judges: list(r.judges, 2).map((j) => ({ model: str(j?.model, 80), score: score(j?.score), summary: str(j?.summary, 500) })),
    reasons: list(r.reasons, 4).map((x) => str(x, 300)),
    why: list(r.fullCheck?.why, 5).map((x) => str(x, 200)),
  };
}

// The share of read objections that changed the verdict, for jobs checked since the 1st.
export function overturnRate(rows, now = new Date()) {
  const since = monthStart(now);
  const month = rows.filter((r) => new Date(r.created_at) >= since);
  const read = month.filter((r) => r.decision);
  return { jobs: month.length, objections: month.filter((r) => r.objected_at).length, read: read.length, overturned: read.filter((r) => r.decision === 'overturned').length };
}

export function workCheckRoutes({ db, config, adminOnly, fetchFn = fetch, now = () => new Date() }) {
  const app = express.Router();
  const grader = { graderUrl: config.graderUrl, pairSecret: config.pairSecret, fetchFn };
  const switchedOn = () => Boolean(config.pairSecret);
  const newId = () => randomBytes(9).toString('base64url');
  const validId = (id) => /^[\w-]{6,40}$/.test(String(id ?? ''));
  const windowEnd = (t) => new Date(t.getTime() + LIMITS.windowHours * 36e5).toISOString();
  const page = async (res, extra = {}, status = 200) => {
    res.set('Cache-Control', 'private, no-store');
    const rows = await db.workChecks.recent();
    const [paused, open, recordPublic, charging] = await Promise.all(['work_paused', SERVICE_OPEN, RECORD_PUBLIC, CHARGE].map(async (k) => (await db.settings.get(k)) === '1'));
    const service = { missing: serviceMissing(config, { charging }), open, recordPublic, charging, usd: config.workCheckUsd };
    res.status(status).send(adminWorkChecksPage({ rows, now: now(), switchedOn: switchedOn(), paused, service, ...extra }));
  };

  app.get('/admin/work-checks', adminOnly, (req, res) => page(res));

  app.post('/admin/work-checks', adminOnly, async (req, res) => {
    const f = formFrom(req.body);
    if (!switchedOn()) return page(res, { form: f, error: 'Work checks are not switched on yet.' }, 409);
    const bad = checkForm(f, config.graderUrl);
    if (bad) return page(res, { form: f, error: bad.error, field: bad.field }, 400);
    const usd = Number(f.usd);
    const t = now();
    const may = await mayStart(db, { usd, ref: f.ref, now: t });
    if (!may.ok) return page(res, { form: f, error: may.error }, 409);
    const reply = await askGrader(grader, { ref: f.ref, usd, task: f.task, criteria: f.criteria, output: f.output, worker: f.worker, buyer: f.buyer });
    // A job the grader could not judge is not saved: there is no verdict to keep, and it can be sent again.
    if (reply.status !== 'ok') return page(res, { form: f, error: clean(reply.error ?? 'The check could not run.', 300) }, 502);
    const result = tidyResult(reply);
    await db.workChecks.create({
      id: newId(), ...f, usd, pairVerdict: result.verdict, result, workerKey: workerKey(f.worker),
      finalVerdict: result.final ? result.verdict : null, windowEnds: result.final ? windowEnd(t) : null, createdAt: t.toISOString(),
    });
    await page(res, { notice: result.final
      ? `${VERDICT_LABEL[result.verdict]}. Both sides have ${LIMITS.windowHours} hours to object before money moves.`
      : 'The cheap pair could not settle this one. It needs the full check before anyone is told pass or fail.' });
  });

  // The organiser records the full check's result (run by hand for now). The objection window starts then.
  app.post('/admin/work-checks/:id/full', adminOnly, async (req, res) => {
    const verdict = clean(req.body.verdict, 20);
    const row = validId(req.params.id) ? await db.workChecks.get(req.params.id) : null;
    if (!row) return page(res, { error: 'That job was not found.' }, 404);
    if (!VERDICTS.has(verdict)) return page(res, { error: 'Pick pass, fail or cannot judge.' }, 400);
    if (stageOf(row, now()) !== 'needs-full-check') return page(res, { error: 'That job already has its verdict.' }, 409);
    await db.workChecks.setFull(row.id, { verdict, note: clean(req.body.note, 1000), windowEnds: windowEnd(now()) });
    await page(res, { notice: `Recorded: ${VERDICT_LABEL[verdict]}. Both sides have ${LIMITS.windowHours} hours to object.` });
  });

  app.post('/admin/work-checks/:id/object', adminOnly, async (req, res) => {
    const row = validId(req.params.id) ? await db.workChecks.get(req.params.id) : null;
    const by = clean(req.body.by, 10);
    const text = clean(req.body.text, 2000);
    if (!row) return page(res, { error: 'That job was not found.' }, 404);
    const t = now();
    const stage = stageOf(row, t);
    if (!['window', 'settled'].includes(stage)) return page(res, { error: 'An objection can only be recorded once a job has its verdict, and only once.' }, 409);
    if (t - new Date(row.window_ends) > LIMITS.appealDays * 864e5) return page(res, { error: `Objections are heard for ${LIMITS.appealDays} days after the window closes.` }, 409);
    if (!['buyer', 'worker'].includes(by) || text.length < 5) return page(res, { error: 'Say which side objected and why.' }, 400);
    await db.workChecks.object(row.id, { by, text, at: t.toISOString() });
    await page(res, { notice: 'Objection recorded. Money stays where it is until you have read it.' });
  });

  app.post('/admin/work-checks/:id/decide', adminOnly, async (req, res) => {
    const row = validId(req.params.id) ? await db.workChecks.get(req.params.id) : null;
    const decision = clean(req.body.decision, 12);
    const verdict = clean(req.body.verdict, 20);
    if (!row) return page(res, { error: 'That job was not found.' }, 404);
    if (stageOf(row, now()) !== 'objected') return page(res, { error: 'There is no objection waiting on that job.' }, 409);
    if (!['upheld', 'overturned'].includes(decision)) return page(res, { error: 'Pick whether the verdict stands or changes.' }, 400);
    if (decision === 'overturned' && (!VERDICTS.has(verdict) || verdict === row.final_verdict)) return page(res, { error: 'To change the verdict, pick the new one.' }, 400);
    await db.workChecks.decide(row.id, { decision, verdict: decision === 'overturned' ? verdict : row.final_verdict, note: clean(req.body.note, 1000), at: now().toISOString() });
    await page(res, { notice: decision === 'upheld' ? 'Recorded: the verdict stands.' : `Recorded: the verdict is now ${VERDICT_LABEL[verdict]}.` });
  });

  app.post('/admin/work-checks/settings', adminOnly, async (req, res) => {
    await db.settings.set('work_paused', req.body.paused === '1' ? '1' : '0');
    res.redirect(303, '/admin/work-checks');
  });

  // The paid service's two switches. It can only open once everything it needs is set.
  app.post('/admin/work-checks/service', adminOnly, async (req, res) => {
    const open = req.body.open === '1';
    const charging = req.body.charge === '1';
    const missing = serviceMissing(config, { charging });
    if (open && missing.length) return page(res, { error: `The service can't open yet. Still needed: ${missing.join('; ')}.` }, 409);
    if (charging && !config.x402PayTo) return page(res, { error: 'Checks can only be charged for once X402_PAY_TO is set.' }, 409);
    await db.settings.set(SERVICE_OPEN, open ? '1' : '0');
    await db.settings.set(CHARGE, charging ? '1' : '0');
    await db.settings.set(RECORD_PUBLIC, req.body.record === '1' ? '1' : '0');
    res.redirect(303, '/admin/work-checks');
  });

  return app;
}

const when = (d) => new Date(d).toISOString().slice(0, 16).replace('T', ' ');
const verdictSelect = (skip) => `<select name="verdict">${[...VERDICTS].filter((v) => v !== skip).map((v) => `<option value="${v}">${VERDICT_LABEL[v]}</option>`).join('')}</select>`;

export function adminWorkChecksPage({ rows, now, switchedOn, paused, service = { missing: [] }, form = {}, error, field, notice }) {
  const rate = overturnRate(rows, now);
  const openUsd = rows.filter((r) => isOpen(r, now)).reduce((n, r) => n + Number(r.usd), 0);
  const today = rows.filter((r) => new Date(r.created_at) >= dayStart(now)).length;
  const input = (name, label, type = 'text') => `<label>${label}<input type="${type}" name="${name}" value="${esc(form[name] ?? '')}"${type === 'number' ? ` min="0.01" max="${LIMITS.maxUsd}" step="0.01"` : ''}${field === name ? ' aria-invalid="true"' : ''} required></label>`;
  const area = (name, label, rows_) => `<label>${label}<textarea name="${name}" rows="${rows_}"${field === name ? ' aria-invalid="true"' : ''} required>${esc(form[name] ?? '')}</textarea></label>`;
  const action = (r, stage) => {
    const id = esc(encodeURIComponent(r.id));
    if (stage === 'needs-full-check') return `<form method="post" action="/admin/work-checks/${id}/full" class="inline">${verdictSelect()}
      <input type="text" name="note" placeholder="Note (optional)"><button type="submit">${r.source === 'api' ? 'Record your review' : 'Record full check'}</button></form>
      ${r.source === 'api' ? `<details><summary>Read the job</summary><p><strong>Task:</strong></p><pre class="answer">${esc(r.task)}</pre>
        <p><strong>Agreed criteria:</strong></p><pre class="answer">${esc(r.criteria)}</pre><p><strong>The work:</strong></p><pre class="answer">${esc(r.output)}</pre></details>` : ''}`;
    if (stage === 'window' || stage === 'settled') return `<form method="post" action="/admin/work-checks/${id}/object" class="inline">
      <select name="by"><option value="buyer">Buyer</option><option value="worker">Worker</option></select>
      <input type="text" name="text" placeholder="Why they object" required><button type="submit">Record objection</button></form>`;
    if (stage === 'objected') return `<p><strong>${r.objection_by === 'buyer' ? 'Buyer' : 'Worker'} objects:</strong> ${esc(r.objection_text)}</p>
      <form method="post" action="/admin/work-checks/${id}/decide" class="inline"><input type="hidden" name="decision" value="upheld">
        <input type="text" name="note" placeholder="Note (optional)"><button type="submit">Verdict stands</button></form>
      <form method="post" action="/admin/work-checks/${id}/decide" class="inline"><input type="hidden" name="decision" value="overturned">
        ${verdictSelect(r.final_verdict)}<input type="text" name="note" placeholder="Note (optional)"><button type="submit">Change verdict</button></form>`;
    return r.decision_note ? `<span class="muted">${esc(r.decision_note)}</span>` : '';
  };
  const row = (r) => {
    const stage = stageOf(r, now);
    const judges = (r.result?.judges ?? []).map((j) => `${esc(j.model)} ${Number(j.score)}`).join(', ');
    const via = r.source === 'api' ? `<br><span class="muted">Paid check${r.paid_usd ? ` ($${Number(r.paid_usd).toFixed(2)})` : ''}${r.payer ? ` from ${esc(r.payer.slice(0, 10))}…` : ''}</span>` : '';
    return `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.ref)}<br><span class="muted">$${Number(r.usd).toFixed(2)}</span>${via}</td>
      <td>${esc(VERDICT_LABEL[r.pair_verdict] ?? r.pair_verdict)}<br><span class="muted">${judges || 'No scores'}</span></td>
      <td>${r.final_verdict ? `<strong>${esc(VERDICT_LABEL[r.final_verdict])}</strong>` : '<span class="muted">Not yet</span>'}</td>
      <td>${esc(STAGE_LABEL[stage])}${stage === 'window' ? `<br><span class="muted">until ${esc(when(r.window_ends))} UTC</span>` : ''}${stage === 'needs-full-check' && r.result?.why?.length ? `<br><span class="muted">${esc(r.result.why.join(' '))}</span>` : ''}</td>
      <td>${action(r, stage)}</td></tr>`;
  };
  return layout('Work checks (admin)', `<section class="card">
    <div class="card-head"><h1>Work checks</h1><a href="/admin">Back to admin</a></div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${error ? `<p class="notice error">${esc(error)}</p>` : ''}
    <p>The neutral-checker pilot. Enter a job both sides have agreed to have checked. Two cheap judges from different makers score the
      work; a clear result is the verdict, and anything unclear needs the full check. Nothing here is public, moves money or contacts anyone.</p>
    ${switchedOn ? '' : `<p class="notice">Not switched on yet, so no job can be checked. To switch it on, set the same long random value as
      <code>PAIR_SECRET</code> in both Vercel projects (this site and the grader), and <code>PAIR_ENABLED=1</code> on the grader.</p>`}
    <p>Limits: jobs up to $${LIMITS.maxUsd}, ${LIMITS.perDay} a day (${today} today), $${LIMITS.openUsd} open at once ($${openUsd.toFixed(2)} now),
      a ${LIMITS.windowHours}-hour objection window, objections heard for ${LIMITS.appealDays} days. Never our own agents.</p>
    <p>This month: ${rate.jobs} job${rate.jobs === 1 ? '' : 's'}, ${rate.objections} objection${rate.objections === 1 ? '' : 's'},
      ${rate.read} read, ${rate.overturned} changed the verdict.</p>
    <form method="post" action="/admin/work-checks/settings" class="inline">
      <label class="check"><input type="checkbox" name="paused" value="1"${paused ? ' checked' : ''}> Pause new work checks</label>
      <button type="submit">Save</button></form>
    <h2>Work-check service</h2>
    <p>Buyer agents and escrows send documentation answers to <code>POST /api/work-check</code>. ${service.charging
      ? `They pay $${esc(String(service.usd ?? ''))} a check in USDC over x402.`
      : `Checks are free while "Charge" is off (the $${esc(String(service.usd ?? ''))} fee is ready for later).`} Clear results come back signed. Jobs of $5 or more, close calls and 1 in 10 at random come to you here as
      "Needs the full check": read the job, record your verdict, and it is signed then. Rules for buyers: <a href="/work-check">/work-check</a>.</p>
    ${service.missing?.length ? `<p class="notice">Can't open yet. Still needed in Vercel: ${service.missing.map(esc).join('; ')}.</p>` : ''}
    <form method="post" action="/admin/work-checks/service" class="stack">
      <label class="check"><input type="checkbox" name="open" value="1"${service.open ? ' checked' : ''}${service.missing?.length ? ' disabled' : ''}> Open the service (the API and the /work-check page)</label>
      <label class="check"><input type="checkbox" name="charge" value="1"${service.charging ? ' checked' : ''}> Charge $${esc(String(service.usd ?? ''))} a check over x402 (off: free)</label>
      <label class="check"><input type="checkbox" name="record" value="1"${service.recordPublic ? ' checked' : ''}> Show each agent's work-check record on its page (counts only, never the work)</label>
      <button type="submit">Save</button></form>
    <h2>Check a job</h2>
    <form method="post" action="/admin/work-checks" class="stack">
      ${input('ref', "Job reference (the marketplace's job id, or your own)")}
      ${input('usd', 'Price in US dollars', 'number')}
      ${input('buyer', 'Buyer (web address or id)')}
      ${input('worker', 'Worker agent (web address or id)')}
      ${area('task', 'What the worker was asked to do', 4)}
      ${area('criteria', 'What a good answer needs, as agreed before the work started', 4)}
      ${area('output', 'The work', 8)}
      <button type="submit"${switchedOn && !paused ? '' : ' disabled'}>Check this work</button>
    </form>
    <h2>The record</h2>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>When (UTC)</th><th>Job</th><th>Cheap pair</th><th>Verdict</th><th>Stage</th><th>Next step</th></tr></thead>
      <tbody>${rows.map(row).join('')}</tbody></table></div>` : '<p class="muted">No jobs checked yet.</p>'}
  </section>`, { wide: true });
}
