// Request a Polly Test on Agent Parrot itself, instead of sending people to the grader's own page.
//
// The grade still comes from Agent Report Card (config.graderUrl). Its request form posts JSON to
// POST <graderUrl>/api/request/ (agent-report-card src/server/request.ts), and that is all we call:
//   {agent, whatItDoes, payment, name, model, task, contact}  -> {status: "opened", request: <GitHub issue url>}
//   the same with check: true and no payment                    -> {status: "ok", priceUsd, regrade}
//   anything wrong                                              -> {status: "invalid", field, error} or "unavailable"
// The grader checks the USDC payment on Base before it opens the request, so nothing here can start a free test.
// Card payments go through the grader's Stripe Payment Link, which collects the agent's link itself and opens its
// own request, so a card buyer never comes back through this form.
//
// Details first, payment second (Rob, 2 Dec 2026). Step 1 (/request) takes the agent's details, asks the grader to check
// it can test the agent (check: true, nothing paid) and saves a row in test_requests before anyone pays. Step 2
// (/request/<id>) is the payment page: USDC on Base (wallet button or a pasted transaction, then we send the saved
// details to the grader), the grader's Stripe card link (client_reference_id = our id, so Rob can match the payment),
// or the bundle (Polly Test + Cost Check), which carries on to the Cost Check order and its own Stripe link.
// Unpaid rows are leads: Rob sees every row at /admin/requests and links a card payment's grade request there.
//
// Once the grader has opened the request, /request/<id> is its status page. Its live state comes from the public
// GitHub issue the grader opened (open = being tested, closed = graded).
import express from 'express';
import { randomBytes } from 'node:crypto';
import { allAgents, agentById, OLD_LINKS } from './agents.js';
import { claimable } from './claims.js';
import { requestPage, requestPayPage, requestStatusPage, myRequestsBlock, adminRequestsPage } from './test-request-views.js';
import { pageNotFound } from './views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, BUNDLE_PRICE_USD } from './prices.js';

// Rob's public Base wallet for USDC grade payments (same as PAY_ADDRESS in agent-report-card src/lib/links.ts).
export const PAY_ADDRESS = '0x57dE743368Ef3cf200ea6295Ab4981C8784a1054';
export const USDC_ON_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
// Prices live in prices.js, one place to change them; re-exported here for older imports.
export { GRADE_PRICE_USD, REGRADE_PRICE_USD };
// The grader's own GitHub form, the fallback the grader itself offers when its form can't be reached.
export const GITHUB_REQUEST_URL = 'https://github.com/robd-hub/agent-report-card/issues/new?template=grade-request.yml';

const GRADER_MS = 25000; // the grader checks the payment on Base before it answers
const STATUS_MS = 6000;
const STATUS_EVERY_MS = 2 * 60 * 1000;
const PER_IP = { max: 10, windowMs: 10 * 60 * 1000 };
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

export const FIELDS = { agent: 500, model: 100, whatItDoes: 2000, name: 80, task: 1000, contact: 200, payment: 300, email: 200 };
export const PLANS = ['test', 'bundle'];
export { BUNDLE_PRICE_USD };
export const formFrom = (body = {}) => {
  const f = Object.fromEntries(Object.entries(FIELDS).map(([k, max]) => [k, clean(body[k], max)]));
  f.plan = body.plan === 'bundle' ? 'bundle' : 'test';
  return f;
};
// What the grader gets: never the private email or our plan.
const forGrader = ({ email, plan, ...rest }) => rest;
// A saved row back into form fields.
export const formOfRow = (r) => formFrom({ agent: r.agent, model: r.model, whatItDoes: r.what_it_does, name: r.name, task: r.task, contact: r.contact, email: r.email, plan: r.plan });

// The grader tests an OpenServ marketplace agent, a public https address that answers POST {"prompt": "..."}, an
// OpenAI-style /chat/completions address (with a model name), or a remote MCP server (agent-report-card PR #57).
// It treats an address as MCP when a path part is /mcp, it ends in /sse, or its host starts with mcp.; any other MCP
// address is sent as "mcp:<address>". Its check (check: true) connects to an MCP server before anyone pays.
export function looksLikeMcp(link) {
  const l = String(link ?? '').trim().split(/\s+/)[0] ?? '';
  if (/^mcp:/i.test(l)) return true;
  try {
    const u = new URL(l);
    return /(^|\/)mcp(\/|$)/i.test(u.pathname) || /\/sse\/?$/i.test(u.pathname) || /(^|\.)mcp\./i.test(u.hostname);
  } catch {
    return false;
  }
}

// The address as the grader should get it: an MCP server it wouldn't spot by its address gets "mcp:" in front.
export const asMcp = (link) => (!link || looksLikeMcp(link) ? link : `mcp:${link}`);

// What we can tell before calling the grader. Returns {field, error} or null.
export function checkForm(f, { needPayment = true } = {}) {
  const link = (f.agent.split(/\s+/)[0] ?? '').replace(/^mcp:/i, '');
  const openserv = /^\d{1,7}$/.test(link) || /openserv/i.test(link);
  if (!link) return { field: 'agent', error: 'Tell us where to find your agent.' };
  if (!openserv) {
    let u;
    try {
      u = new URL(link);
    } catch {}
    if (!u || u.protocol !== 'https:') return { field: 'agent', error: 'Use a public https address for your agent.' };
    if (/\/chat\/completions\/?$/.test(u.pathname) && !f.model) return { field: 'model', error: 'OpenAI-style addresses also need the model name.' };
  }
  if (f.whatItDoes.length < 10) return { field: 'whatItDoes', error: 'Tell us in a sentence what your agent does, so Polly can pick fair test tasks.' };
  if (f.email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(f.email)) return { field: 'email', error: 'That email doesn\'t look right. It\'s optional, so you can leave it blank.' };
  if (needPayment && !/0x[0-9a-f]{64}/i.test(f.payment)) return { field: 'payment', error: 'Paste the Basescan link or the transaction hash (it starts with 0x) for your USDC payment.' };
  return null;
}

// Sends the form to the grader. Always resolves to a reply object, never throws.
// secret (PARROT_GRADER_SECRET) goes with card-paid requests, the only ones the grader needs it for.
export async function sendToGrader({ graderUrl, fetchFn = fetch, secret = '' }, body) {
  try {
    const res = await fetchFn(`${graderUrl}/api/request/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'agent-parrot', ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GRADER_MS),
      redirect: 'error',
    });
    const reply = await res.json().catch(() => ({}));
    if (reply && typeof reply === 'object' && reply.status) return reply;
    return { status: 'unavailable', error: res.status === 429 ? 'Too many requests just now. Try again in a minute.' : "The grader didn't answer properly just now." };
  } catch {
    return { status: 'unavailable', error: "We couldn't reach the grader just now." };
  }
}

// owner/repo/number of a GitHub issue link, only for github.com issue links.
export function issueOf(url) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([\w.-]{1,100})\/issues\/(\d{1,9})$/.exec(String(url ?? ''));
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]) } : null;
}

// Reads the grade request issue's public state from GitHub. Null if it can't be read just now.
export async function readIssue(url, { fetchFn = fetch, githubToken } = {}) {
  const i = issueOf(url);
  if (!i) return null;
  try {
    const res = await fetchFn(`https://api.github.com/repos/${i.owner}/${i.repo}/issues/${i.number}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-parrot', ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {}) },
      signal: AbortSignal.timeout(STATUS_MS),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return { state: j.state === 'closed' ? 'closed' : 'open', comments: Number(j.comments) || 0, closedAt: j.closed_at ?? null, reason: j.state_reason ?? null };
  } catch {
    return null;
  }
}

// What the grader's check said, kept to what we show: the price, and for an MCP server its name and tools.
export function quoteOf(reply) {
  const m = reply.agentType === 'mcp' && reply.mcp && typeof reply.mcp === 'object' ? reply.mcp : null;
  const names = (v) => (Array.isArray(v) ? v.map((t) => String(typeof t === 'object' && t ? t.name ?? '' : t).slice(0, 80)).filter(Boolean).slice(0, 30) : []);
  return {
    status: 'ok', priceUsd: Number(reply.priceUsd), regrade: Boolean(reply.regrade),
    mcp: m ? { name: String(m.name ?? '').slice(0, 100), tools: Array.isArray(m.tools) ? m.tools.length : Number(m.tools) || 0, usable: names(m.usableTools) } : null,
  };
}

// A tested agent the grader would call by this link (marketplace number or the same address).
export function testedFor(link) {
  const l = (String(link ?? '').trim().split(/\s+/)[0] ?? '').replace(/^mcp:/i, '');
  if (!l) return null;
  const mp = /^\d{1,7}$/.test(l) ? Number(l) : /openserv/i.test(l) ? Number((/agents?\/(\d{1,7})(?!\d)/i.exec(l) ?? [])[1]) : NaN;
  const same = (a, b) => String(a ?? '').replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();
  return allAgents().find((a) => (Number.isFinite(mp) && a.marketplaceId === mp) || (a.endpoint && same(a.endpoint, l)) || (a.url && same(a.url, l))
    || (OLD_LINKS[a.id] ?? []).some((u) => same(u, l))) ?? null;
}

// What the form starts with when someone comes from an agent's page (?ref=) or an older link (?agent=).
export async function prefill(db, query) {
  const ref = clean(query.ref, 300);
  const out = { form: formFrom({ agent: query.agent, name: query.name }), agentRef: '', from: null };
  if (!ref) return out;
  const c = await claimable(db, ref).catch(() => null);
  if (!c) return out;
  const tested = c.tested ?? null;
  const isMcp = !tested && c.row?.source === 'mcp' && Boolean(c.row?.endpoint);
  // A tested agent is prefilled with the exact address Polly tested it at, so the grader sees a retest.
  const testedLink = tested && (tested.marketplaceId ? tested.url : tested.endpoint ? (tested.adapter === 'mcp' ? asMcp(tested.endpoint) : tested.endpoint) : tested.url);
  const link = tested ? (testedLink || '') : isMcp ? asMcp(c.row.endpoint) : (c.row?.endpoint || c.row?.url || '');
  out.agentRef = c.ref;
  out.from = { name: c.name, path: c.path, tested, mcp: isMcp || looksLikeMcp(link) };
  out.form.agent ||= link;
  out.form.name ||= c.name;
  if (tested?.adapter === 'openai-compatible' && tested.model) out.form.model ||= tested.model;
  if (!out.form.whatItDoes) out.form.whatItDoes = clean(tested?.description || c.row?.description, FIELDS.whatItDoes);
  return out;
}

// An automatic retest's order (src/credits.js): filled from what Polly tested, checked with the grader, nothing paid yet.
export async function prepareRetest({ db, config, fetchFn = fetch }, { id, ref, memberId }) {
  const p = await prefill(db, { ref });
  const f = p.form;
  const bad = p.from ? checkForm(f, { needPayment: false }) : { error: 'this agent is no longer listed.' };
  if (bad) return { error: bad.error };
  const reply = await sendToGrader({ graderUrl: config.graderUrl, fetchFn }, { ...forGrader(f), payment: undefined, check: true });
  if (reply.status !== 'ok' || Number(reply.priceUsd) !== REGRADE_PRICE_USD) return { error: reply.error ?? 'the grader did not answer properly just now.' };
  const m = await db.get(memberId);
  const row = await db.testRequests.draft({ id, memberId, agentRef: p.agentRef, agent: f.agent, name: f.name, whatItDoes: f.whatItDoes, model: f.model, task: '', contact: '',
    email: m?.email_verified ? m.email : '', plan: 'test', checkNote: { ...quoteOf(reply), regrade: true }, priceUsd: REGRADE_PRICE_USD });
  return { row };
}

export function testRequestRoutes({ db, config, adminOnly, fetchFn = fetch, now = () => new Date(), checkout = null, credits = null }) {
  const app = express.Router();
  const grader = { graderUrl: config.graderUrl, fetchFn };
  const cardLink = config.cardPaymentLink;
  const bundleOn = Boolean(config.costCheckBundleLink);
  const hits = new Map();
  const tooMany = (req) => {
    const key = req.ip ?? 'unknown';
    const t = now().getTime();
    const list = (hits.get(key) ?? []).filter((x) => x > t - PER_IP.windowMs);
    if (hits.size > 5000) hits.clear();
    if (list.length >= PER_IP.max) return true;
    list.push(t);
    hits.set(key, list);
    return false;
  };
  const member = async (req) => (req.session.uid && (await db.get(req.session.uid))) || null;
  const memberId = async (req) => (await member(req))?.id ?? null;
  const validId = (id) => /^[\w-]{6,40}$/.test(String(id ?? ''));
  const render = async (req, res, extra) => {
    const uid = await memberId(req);
    res.set('Cache-Control', 'private, no-store');
    res.send(requestPage({ cardLink, bundleOn, bundlePrice: BUNDLE_PRICE_USD, payAddress: PAY_ADDRESS, mine: uid ? await db.testRequests.mine(uid) : [], ...extra }));
  };
  const okPrice = (reply) => reply.status === 'ok' && [GRADE_PRICE_USD, REGRADE_PRICE_USD].includes(Number(reply.priceUsd));
  // Asks the grader whether it can test this agent and at what price. Nothing is paid.
  const check = async (f) => {
    const reply = await sendToGrader(grader, { ...forGrader(f), payment: undefined, check: true });
    return okPrice(reply) ? { ok: true, ...quoteOf(reply) } : { ok: false, field: reply.field, error: reply.error ?? "We couldn't check your agent just now. Nothing was paid; try again in a minute." };
  };
  const payLinkFor = (row) => {
    if (!cardLink) return null;
    try {
      const u = new URL(cardLink);
      u.searchParams.set('client_reference_id', row.id);
      if (row.email) u.searchParams.set('prefilled_email', row.email);
      return u.toString();
    } catch {
      return null;
    }
  };
  const unpaid = async (id) => {
    const row = validId(id) ? await db.testRequests.get(id) : null;
    return row && !row.request_url ? row : null;
  };

  app.get('/request', async (req, res) => {
    // Prefilled copies (?ref=, ?peek=, ?edit= ...) are one per agent: only the plain /request page is for search engines.
    if (Object.keys(req.query).length) res.set('X-Robots-Tag', 'noindex, follow');
    const draft = req.query.edit ? await unpaid(req.query.edit) : null;
    if (draft) {
      const form = formOfRow(draft);
      return render(req, res, { form, agentRef: draft.agent_ref ?? '', draftId: draft.id, tested: testedFor(form.agent) });
    }
    const p = await prefill(db, req.query);
    const m = await member(req);
    // From a Polly Peek result: fill what's still blank from the member's own Peek. A Peek is private, so only its
    // runner gets this; anyone else just gets the ref or address that's also in the link.
    const peek = m && validId(req.query.peek) ? await db.liteChecks.get(req.query.peek) : null;
    if (peek && peek.member_id === m.id) {
      const f = formFrom({ agent: peek.agent, model: peek.model, whatItDoes: peek.what_it_does, name: peek.name, task: peek.task });
      for (const k of ['agent', 'model', 'whatItDoes', 'name', 'task']) p.form[k] ||= f[k];
    }
    if (!p.form.email) p.form.email = m?.email ?? '';
    if (req.query.plan === 'bundle') p.form.plan = 'bundle';
    await render(req, res, { ...p, tested: p.from?.tested ?? testedFor(p.form.agent) });
  });

  // The wallet button asks first, so the buyer pays only once the details are right and pays the right price.
  // From the payment page it sends the saved request's id; older pages send the form itself.
  app.post('/request/quote', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const body = req.body || {};
    if (tooMany(req)) return res.status(429).json({ status: 'invalid', error: 'Too many tries. Wait a few minutes and try again.' });
    const row = body.id ? await unpaid(body.id) : null;
    if (body.id && !row) return res.status(404).json({ status: 'invalid', error: 'That request was already sent, or we can\'t find it. Reload the page.' });
    const f = row ? formOfRow(row) : formFrom(body);
    const bad = checkForm(f, { needPayment: false });
    if (bad) return res.status(400).json({ status: 'invalid', ...bad });
    const reply = await sendToGrader(grader, { ...forGrader(f), payment: undefined, check: true });
    if (okPrice(reply)) return res.json({ ...quoteOf(reply), payTo: PAY_ADDRESS, usdc: USDC_ON_BASE });
    res.status(reply.status === 'invalid' ? 400 : 503).json({ status: reply.status === 'invalid' ? 'invalid' : 'unavailable', field: reply.field, error: reply.error ?? "We couldn't check your details just now, so nothing was paid." });
  });

  // Sends a request with its payment to the grader. Returns {row} or {status, error, field}.
  const sendPaid = async (req, f, { agentRef, rowId = null }) => {
    const reply = await sendToGrader(grader, forGrader(f));
    if (reply.status !== 'opened' || !issueOf(reply.request)) {
      if (reply.status === 'invalid') return { status: 400, error: reply.error ?? 'Please check the form.', field: reply.field };
      return { status: 503, error: reply.error ?? "We couldn't open your request just now." };
    }
    const tx = (/0x[0-9a-f]{64}/i.exec(f.payment) ?? [''])[0].toLowerCase();
    const known = await db.testRequests.byRequestUrl(reply.request);
    if (known) return { row: known, existing: reply.existing };
    if (rowId) return { row: await db.testRequests.sent(rowId, { requestUrl: reply.request, tx, priceUsd: Number(reply.priceUsd) || null, paidBy: 'usdc' }), existing: reply.existing };
    const row = await db.testRequests.save({
      id: randomBytes(9).toString('base64url'), memberId: await memberId(req), agentRef: agentRef || null,
      agent: f.agent, name: f.name || testedFor(f.agent)?.name || '', requestUrl: reply.request, tx, priceUsd: Number(reply.priceUsd) || null,
    });
    return { row, existing: reply.existing };
  };

  app.post('/request', async (req, res) => {
    const body = req.body || {};
    const f = formFrom(body);
    const agentRef = clean(body.agentRef, 300);
    const draftId = validId(body.draftId) ? body.draftId : '';
    const tested = testedFor(f.agent);
    const again = async (status, error, field, extra = {}) => {
      res.status(status);
      await render(req, res, { form: f, agentRef, draftId, error, field, tested, fallback: status >= 500, ...extra });
    };
    if (tooMany(req)) return again(429, 'Too many tries. Wait a few minutes and try again (you never pay twice for one transaction).');

    // Older pages (paid first, then sent the whole form): still works, so nobody who already paid gets stuck.
    if (f.payment) {
      const bad = checkForm(f);
      if (bad) return again(400, bad.error, bad.field);
      const out = await sendPaid(req, f, { agentRef });
      if (!out.row) return again(out.status, out.error, out.field);
      return res.redirect(303, `/request/${encodeURIComponent(out.row.id)}${out.existing ? '?existing=1' : ''}`);
    }

    // Step 1: check the details with the grader, save them, then on to payment.
    const bad = checkForm(f, { needPayment: false });
    if (bad) return again(400, bad.error, bad.field, { check: body.intent === 'check' ? { ok: false, ...bad } : null });
    if (tested || !bundleOn) f.plan = 'test';
    const result = await check(f);
    if (!result.ok || body.intent === 'check') {
      res.status(result.ok ? 200 : 400);
      return render(req, res, { form: f, agentRef, draftId, check: result, field: result.ok ? undefined : result.field, tested });
    }
    const fields = {
      agentRef: agentRef || null, agent: f.agent, name: f.name || tested?.name || '', whatItDoes: f.whatItDoes, model: f.model, task: f.task,
      contact: f.contact, email: f.email, plan: f.plan, checkNote: { mcp: result.mcp, regrade: result.regrade }, priceUsd: f.plan === 'bundle' ? BUNDLE_PRICE_USD : result.priceUsd,
    };
    const draft = draftId ? await unpaid(draftId) : null;
    let row;
    if (draft) {
      await db.testRequests.updateDraft(draft.id, fields);
      row = draft;
    } else {
      row = await db.testRequests.draft({ id: randomBytes(9).toString('base64url'), memberId: await memberId(req), ...fields });
    }
    res.redirect(303, `/request/${encodeURIComponent(row.id)}`);
  });

  // Card: note when they left for Stripe, then hand over with our id as the client reference. With our own checkout
  // (src/checkout.js) Stripe asks only for the card and the test starts by itself once it's paid; otherwise the
  // grader's Payment Link, which asks for the agent's link again.
  const ownCheckout = Boolean(checkout?.on);
  app.get('/request/:id/card', async (req, res) => {
    const any = validId(req.params.id) ? await db.testRequests.get(req.params.id) : null;
    const row = any && !any.request_url && !any.paid_at ? any : null;
    const price = Number(row?.price_usd);
    const own = row && row.plan !== 'bundle' && ownCheckout && [GRADE_PRICE_USD, REGRADE_PRICE_USD].includes(price)
      ? await checkout.start({ kind: 'test', id: row.id, amountUsd: price, name: `Full Polly Test: ${row.name || 'your agent'}${row.check_note?.regrade ? ' (retest)' : ''}`, email: row.email, back: `/request/${encodeURIComponent(row.id)}` })
      : null;
    const link = own || (row && row.plan !== 'bundle' ? payLinkFor(row) : null);
    if (!link) return res.redirect(303, any ? `/request/${encodeURIComponent(any.id)}` : '/request');
    await db.testRequests.cardStarted(row.id);
    res.redirect(303, link);
  });

  // USDC: the saved details plus the payment go to the grader, which checks the payment on Base and opens the request.
  app.post('/request/:id/pay', async (req, res) => {
    const row = validId(req.params.id) ? await db.testRequests.get(req.params.id) : null;
    if (!row) return res.status(404).send(pageNotFound());
    if (row.request_url || row.paid_at) return res.redirect(303, `/request/${encodeURIComponent(row.id)}`);
    const f = { ...formOfRow(row), payment: clean(req.body.payment, FIELDS.payment) };
    const again = async (status, error, field) => res.status(status).set('Cache-Control', 'no-store').send(await payPageFor(row, { error, field, payment: f.payment, fallback: status >= 500 }));
    if (tooMany(req)) return again(429, 'Too many tries. Wait a few minutes and try again (you never pay twice for one transaction).');
    const bad = checkForm(f);
    if (bad) return again(400, bad.error, bad.field);
    const out = await sendPaid(req, f, { agentRef: row.agent_ref, rowId: row.id });
    if (!out.row) return again(out.status, out.error, out.field);
    res.redirect(303, `/request/${encodeURIComponent(out.row.id)}${out.existing ? '?existing=1' : ''}`);
  });

  const payPageFor = async (row, extra = {}) => requestPayPage({
    row, tested: (row.agent_ref && agentById(row.agent_ref)) || testedFor(row.agent), cardLink: ownCheckout || Boolean(payLinkFor(row)), ownCheckout, payAddress: PAY_ADDRESS,
    costCheck: row.plan === 'bundle' ? await db.costChecks.forTestRequest(row.id) : null, bundlePrice: BUNDLE_PRICE_USD, ...extra,
  });

  app.get('/request/:id', async (req, res) => {
    let row = validId(req.params.id) ? await db.testRequests.get(req.params.id) : null;
    if (!row) return res.status(404).send(pageNotFound());
    // Back from Stripe: start the test now rather than wait for the webhook (whichever comes first wins).
    if (req.query.paid && !row.paid_at && !row.request_url && checkout) {
      await checkout.cameBack(String(req.query.paid), 'test', row.id);
      row = await db.testRequests.get(row.id);
    }
    res.set('Cache-Control', 'no-store');
    if (!row.request_url) {
      const here = `/request/${encodeURIComponent(row.id)}`;
      const creditBox = credits?.on && !row.paid_at && row.plan !== 'bundle' ? await credits.payBox({ member: await member(req), amountUsd: Number(row.price_usd), action: `${here}/credits`, back: here }) : '';
      return res.send(await payPageFor(row, { creditBox }));
    }
    let live = row.issue_state ? { state: row.issue_state, comments: row.issue_comments, closedAt: row.issue_closed_at } : null;
    const stale = !row.issue_checked_at || now() - new Date(row.issue_checked_at) > STATUS_EVERY_MS;
    if (stale && row.issue_state !== 'closed') {
      const fresh = await readIssue(row.request_url, { fetchFn, githubToken: config.githubToken });
      if (fresh) {
        live = fresh;
        await db.testRequests.setIssue(row.id, fresh);
      }
    }
    const tested = (row.agent_ref && agentById(row.agent_ref)) || testedFor(row.agent);
    res.send(requestStatusPage({ row, live, tested, existing: req.query.existing === '1' }));
  });

  // Rob's list: every request, paid or not (unpaid ones are leads), and where a card or bundle payment's request goes.
  if (adminOnly) {
    app.get('/admin/requests', adminOnly, async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.send(adminRequestsPage({ rows: await db.testRequests.forAdmin(), notice: req.query.saved ? 'Linked.' : '', error: req.query.error, cardLink }));
    });
    app.post('/admin/requests/:id/link', adminOnly, async (req, res) => {
      const row = validId(req.params.id) ? await db.testRequests.get(req.params.id) : null;
      if (!row) return res.status(404).send(pageNotFound());
      const url = clean(req.body.requestUrl, 300);
      if (!issueOf(url)) return res.redirect(303, '/admin/requests?error=' + encodeURIComponent('Paste the GitHub link of the grade request (https://github.com/.../issues/123).'));
      const out = await db.testRequests.sent(row.id, { requestUrl: url, paidBy: row.plan === 'bundle' ? 'bundle' : 'card' });
      if (out.id !== row.id) return res.redirect(303, '/admin/requests?error=' + encodeURIComponent('That grade request is already linked to another row.'));
      res.redirect(303, '/admin/requests?saved=1');
    });
  }

  return app;
}

export { myRequestsBlock };
