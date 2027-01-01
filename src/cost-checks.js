// Cost Check: a paid, private report on whether a cheap model could do a builder's agent's job, and what it would save.
// Plan (Rob, 1 Dec 2026): Phase 1 is by hand. The builder orders here and pays the Cost Check price (src/prices.js; more with a Polly Test) through a
// Stripe Payment Link; Rob runs the savings pilot in the Cheap First repo (npm run pilot, docs/pilot.md) on their
// questions and emails them report.html. The runbook is docs/cost-check.md.
//
// Rules:
// - The builder's questions and system prompt are private. Only /admin/cost-checks shows them, they are never shown
//   on the site, and they are wiped 30 days after the order (or sooner, from the admin page).
// - The "Cost Checked" card on an agent's page shows only when the builder ticks that it may, and never shows a question.
// - A card always gives the saving together with the quality gap and the slowdown. Never "same quality".
// - Nothing here changes a grade, the Squawk Score, the Pecking Order, the digest or maker reputation.
import express from 'express';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { claimable } from './claims.js';
import { costCheckPage, bundleHref, orderPage, orderStatusPage, adminCostChecksPage, adminCostCheckPage, myCostChecksBlock, costCheckedCard, STATUSES } from './cost-check-views.js';
import { pageNotFound } from './views.js';
import { parseCookies } from './session.js';
import { COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD, usd } from './prices.js';

export const PRICE = { single: COST_CHECK_PRICE_USD, bundle: BUNDLE_PRICE_USD };
export const LIMITS = { maxQuestions: 100, minQuestions: 10, maxBytes: 200_000, keepDays: 30, perMemberDay: 3, perVisitorDay: 3, guestsPerDay: 30 };

// Since 9 Dec 2026 nobody has to sign in to order (Rob: signing in first may lose buyers, as it did for the Peek).
// A visitor's order is opened by its private link, /cost-check/<id>?key=<key>, which is emailed to the address on the
// order. The key is worked out from the order id and SESSION_SECRET, so nothing extra is stored and the payment email
// can rebuild it. Opening the link puts the key in a cookie for that one order (ap_cc_<id>) and drops it from the
// address bar, so the pay button and Stripe's way back still work. A member who opens it while signed in gets the order
// moved to their account (/me).
export const ORDER_COOKIE = 'ap_cc_';
const ORDER_COOKIE_DAYS = 90;
export const orderKey = (secret, id) => createHmac('sha256', String(secret ?? '')).update(`costcheck:${id}`).digest('base64url').slice(0, 32);
export const privateLink = (config, id) => `${config.baseUrl}/cost-check/${encodeURIComponent(id)}?key=${orderKey(config.sessionSecret, id)}`;
const sameKey = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};
export { STATUSES };

const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const EXTENSIONS = ['csv', 'txt', 'jsonl', 'json'];
export const FIELDS = { agentName: 100, contactEmail: 200, currentModel: 100, whatItDoes: 2000, systemPrompt: 20000, fileName: 120 };

// One CSV line into cells, with "quoted, cells" and "" for a quote inside one.
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push(cell), (cell = '');
    else if (ch === '\n') row.push(cell), rows.push(row), (row = []), (cell = '');
    else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows;
}

// The same formats the pilot reads (Cheap First docs/pilot.md): a CSV with a "question" column, one question per line,
// questions split by a line holding only ---, or JSON lines / a JSON list of {"question": "..."}.
// Returns {format, questions: [text]} or {error}.
export function readQuestions(raw, fileName = '') {
  const text = String(raw ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { questions: [], format: 'txt' };
  const ext = (/\.([a-z]+)$/i.exec(fileName)?.[1] ?? '').toLowerCase();
  const asJson = ext === 'json' || ext === 'jsonl' || /^[[{]/.test(text);
  if (asJson) {
    try {
      const items = text.startsWith('[') ? JSON.parse(text) : text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
      if (!Array.isArray(items)) throw new Error('not a list');
      const questions = items.map((x) => clean(typeof x === 'string' ? x : x?.question, 20000)).filter(Boolean);
      return { format: text.startsWith('[') ? 'json' : 'jsonl', questions };
    } catch {
      return { error: "That file looks like JSON but couldn't be read. Each line needs {\"question\": \"...\"}." };
    }
  }
  const firstLine = text.split('\n')[0];
  if (ext === 'csv' || /(^|,)\s*"?question"?\s*(,|$)/i.test(firstLine)) {
    const rows = csvRows(text);
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = head.indexOf('question');
    if (col < 0) return { error: 'The CSV needs a column headed "question" (and, if you have them, "reference" for the answer you expect).' };
    return { format: 'csv', questions: rows.slice(1).map((r) => clean(r[col], 20000)).filter(Boolean) };
  }
  const parts = /^---$/m.test(text) ? text.split(/^---$/m) : text.split('\n');
  return { format: 'txt', questions: parts.map((p) => p.trim()).filter(Boolean) };
}

const number = (v) => {
  const s = String(v ?? '').replace(/[$,\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

export function formFrom(body = {}) {
  const f = Object.fromEntries(Object.entries(FIELDS).map(([k, max]) => [k, clean(body[k], max)]));
  f.questions = String(body.questions ?? '').slice(0, LIMITS.maxBytes + 1);
  f.priceIn = clean(body.priceIn, 20);
  f.priceOut = clean(body.priceOut, 20);
  f.monthlyVolume = clean(body.monthlyVolume, 20);
  f.draftSample = body.draftSample === 'yes';
  f.bundle = body.bundle === 'yes';
  f.shareOk = body.shareOk === 'yes';
  f.fileName = f.fileName.replace(/[^\w. -]/g, '').slice(0, 120);
  return f;
}

// What's wrong with the order, as {field, error}, or {ok: true, parsed} with the numbers and questions read.
export function checkOrder(f) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail)) return { field: 'contactEmail', error: 'Give an email address for the report.' };
  if (!f.currentModel) return { field: 'currentModel', error: 'Say which model your agent uses now, for example GPT-5.5 or Claude Opus.' };
  const priceIn = number(f.priceIn);
  const priceOut = number(f.priceOut);
  if (Number.isNaN(priceIn) || Number.isNaN(priceOut)) return { field: 'priceIn', error: 'Prices are dollars per million tokens, for example 5 and 25. Leave them blank if you are not sure.' };
  const volume = number(f.monthlyVolume);
  if (Number.isNaN(volume) || (volume !== null && !Number.isInteger(volume))) return { field: 'monthlyVolume', error: 'Monthly volume is a whole number of questions, for example 50000.' };
  if (f.questions.length > LIMITS.maxBytes) return { field: 'questions', error: 'That file is too big. Keep it under 200 KB, or get in touch and we will sort it out.' };
  const read = readQuestions(f.questions, f.fileName);
  if (read.error) return { field: 'questions', error: read.error };
  const count = read.questions.length;
  if (count > LIMITS.maxQuestions) return { field: 'questions', error: `That's ${count} questions. A Cost Check covers up to ${LIMITS.maxQuestions}: send your best ${LIMITS.maxQuestions}, or get in touch for a bigger run.` };
  if (!count && !f.draftSample) return { field: 'questions', error: 'Add your questions file, or tick the box to have us draft a sample from your agent\'s description.' };
  if (count && count < LIMITS.minQuestions && !f.draftSample) return { field: 'questions', error: `That's only ${count}. Send at least ${LIMITS.minQuestions} (50 to 100 is best), or tick the box and we'll draft the rest from your agent's description.` };
  if (f.draftSample && f.whatItDoes.length < 20) return { field: 'whatItDoes', error: 'To draft sample questions we need a couple of sentences on what your agent does.' };
  return { ok: true, parsed: { priceIn, priceOut, volume, count, format: read.format } };
}

// The Stripe Payment Link for this order. client_reference_id lets Rob match the payment to the order in Stripe.
export function payLink(row, config) {
  const base = row.bundle ? config.costCheckBundleLink : config.costCheckLink;
  if (!base) return null;
  try {
    const u = new URL(base);
    u.searchParams.set('client_reference_id', row.id);
    if (row.contact_email) u.searchParams.set('prefilled_email', row.contact_email);
    return u.toString();
  } catch {
    return null;
  }
}

// The summary card Rob fills in after the run. Every part is needed, so a saving never shows without its quality gap
// and slowdown. Returns {summary} or {error}.
export const SUMMARY_FIELDS = {
  verdict: 160, questions: 6, savedPct: 6, costTheirs: 80, costCheap: 80, okTheirs: 40, okCheap: 40, speedTheirs: 40, speedCheap: 40, monthly: 200,
};
export function summaryFrom(body = {}) {
  const s = Object.fromEntries(Object.entries(SUMMARY_FIELDS).map(([k, max]) => [k, clean(body[k], max)]));
  const missing = Object.keys(SUMMARY_FIELDS).filter((k) => k !== 'monthly' && !s[k]);
  if (missing.length) return { summary: s, error: 'Fill in every part except the monthly line: the card never shows a saving without the quality and speed beside it.' };
  if (/same quality/i.test(Object.values(s).join(' '))) return { summary: s, error: 'Never write "same quality". Give the judge\'s counts instead.' };
  return { summary: s };
}

export function costCheckRoutes({ db, config, adminOnly, sendEmail = null, now = () => new Date(), checkout = null, credits = null }) {
  const app = express.Router();
  const member = async (req) => (req.session.uid && (await db.get(req.session.uid))) || null;
  const newId = () => randomBytes(9).toString('base64url');
  const validId = (id) => /^[\w-]{6,40}$/.test(id);
  const links = { single: Boolean(config.costCheckLink), bundle: Boolean(config.costCheckBundleLink) };
  // Questions older than 30 days are wiped whenever an order or the admin list is opened, as well as by the daily cron.
  const wipeOld = () => db.costChecks.wipeBefore(new Date(now() - LIMITS.keepDays * 864e5).toISOString()).catch((err) => console.error('Cost Check wipe failed:', err));

  app.get('/cost-check', async (req, res) => {
    const m = await member(req);
    res.set('Cache-Control', m ? 'private, no-store' : 'public, s-maxage=600, stale-while-revalidate=3600');
    const ref = clean(req.query.ref, 300);
    const from = ref ? await claimable(db, ref).catch(() => null) : null;
    res.send(costCheckPage({ from, price: PRICE }));
  });

  const bundleRequest = async (id) => {
    if (!validId(String(id ?? ''))) return null;
    const row = await db.testRequests.get(id);
    return row && !row.request_url && row.plan === 'bundle' ? row : null;
  };

  app.get('/cost-check/order', async (req, res) => {
    // An order form, one copy per agent linked to it: kept out of search engines (the /cost-check page is the one to find).
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, follow' });
    const m = await member(req);
    const ref = clean(req.query.ref, 300);
    const from = ref ? await claimable(db, ref).catch(() => null) : null;
    // From /request's bundle option: the saved Polly Test request fills in what it can, and the order is a bundle.
    const tr = await bundleRequest(req.query.request);
    // An old "Order both" link without saved Polly Test details: the bundle starts on /request instead.
    if (req.query.bundle === '1' && !tr && !from?.tested) return res.redirect(303, bundleHref(from));
    const form = { agentName: tr?.name || from?.name || '', contactEmail: m?.email || tr?.email || '', bundle: Boolean(tr),
      whatItDoes: clean(tr?.what_it_does || from?.tested?.description || from?.row?.description, FIELDS.whatItDoes) };
    res.send(orderPage({ member: m, form, agentRef: from?.ref ?? '', from, price: PRICE, limits: LIMITS, requestId: tr?.id ?? '' }));
  });

  // Never the visitor's network address itself: a keyed hash, only for the orders-a-day limit.
  const visitorHash = (req) => createHmac('sha256', String(config.sessionSecret ?? '')).update(`costcheck:${req.ip ?? ''}`).digest('hex');
  const secure = config.baseUrl?.startsWith('https://') ?? false;
  const keepKey = (res, id) => res.cookie(`${ORDER_COOKIE}${id}`, orderKey(config.sessionSecret, id),
    { httpOnly: true, sameSite: 'lax', secure, maxAge: ORDER_COOKIE_DAYS * 864e5, path: `/cost-check/${id}` });

  app.post('/cost-check/order', async (req, res) => {
    const m = await member(req);
    // Signed in but never agreed to the terms: same as everywhere else on the site.
    if (m && !m.consent_at) return res.redirect(303, '/join');
    const f = formFrom(req.body);
    const agentRef = clean(req.body.agentRef, 300);
    const from = agentRef ? await claimable(db, agentRef).catch(() => null) : null;
    const tr = await bundleRequest(req.body.requestId);
    // Only a saved Polly Test request makes an order the bundle; without one the test would have no agent address.
    f.bundle = Boolean(tr);
    const again = (status, error, field) => res.status(status).set('Cache-Control', 'private, no-store')
      .send(orderPage({ member: m, form: f, agentRef: from?.ref ?? '', from, price: PRICE, limits: LIMITS, error, field, requestId: tr?.id ?? '' }));
    const dayAgo = new Date(now() - 864e5).toISOString();
    const visitor = m ? null : visitorHash(req);
    if (m && (await db.costChecks.countForMember(m.id, dayAgo)) >= LIMITS.perMemberDay) return again(429, `You've placed ${LIMITS.perMemberDay} orders today. Get in touch if you need more.`);
    if (!m && (await db.costChecks.countForVisitor(visitor, dayAgo)) >= LIMITS.perVisitorDay) return again(429, `You've placed ${LIMITS.perVisitorDay} orders today. Get in touch if you need more.`);
    // A cap on orders from visitors across the site, so the order emails can't be used to flood inboxes.
    if (!m && (await db.costChecks.countGuestsSince(dayAgo)) >= LIMITS.guestsPerDay) return again(429, 'We have had a lot of orders today. Try again tomorrow, or sign in to order now.');
    const bad = checkOrder(f);
    if (!bad.ok) return again(400, bad.error, bad.field);
    const { priceIn, priceOut, volume, count, format } = bad.parsed;
    const ext = EXTENSIONS.includes(format) ? format : 'txt';
    const row = await db.costChecks.create({
      id: newId(), memberId: m?.id ?? null, visitorHash: visitor, agentRef: from?.ref ?? null, agentName: f.agentName || from?.name || '', contactEmail: f.contactEmail,
      currentModel: f.currentModel, priceIn, priceOut, monthlyVolume: volume, systemPrompt: f.systemPrompt, questions: count ? f.questions : null,
      fileName: count ? (f.fileName || `questions.${ext}`) : '', questionCount: count, draftSample: f.draftSample, whatItDoes: f.whatItDoes,
      bundle: f.bundle, shareOk: f.shareOk && Boolean(from), createdAt: now().toISOString(), testRequestId: tr?.id ?? null,
    });
    if (sendEmail && config.adminEmail) {
      // Only the order's outline goes in the email. The questions stay in the database, behind the admin password.
      await sendEmail({
        to: config.adminEmail,
        subject: `New Cost Check order: ${row.agent_name || 'an agent'} (${row.bundle ? `${usd(PRICE.bundle)} with a Polly Test` : usd(PRICE.single)})`,
        text: [
          m ? `${m.name || 'A member'} ordered a Cost Check.` : `A visitor (not signed in) ordered a Cost Check. Email: ${row.contact_email}`,
          `Agent: ${row.agent_name || '(not named)'}${row.agent_ref ? ` (${config.baseUrl}${from.path})` : ''}`,
          `Their model: ${row.current_model}${priceIn !== null || priceOut !== null ? ` at $${priceIn ?? '?'} / $${priceOut ?? '?'} per million tokens` : ''}`,
          `Questions: ${count}${row.draft_sample ? ' (asked us to draft a sample)' : ''}. Monthly volume: ${volume ?? 'not given'}.`,
          `Payment: waiting. Look for client reference ${row.id} in Stripe.`,
          ...(tr ? [`Its Polly Test details (from /request): ${config.baseUrl}/admin/requests`] : []),
          '',
          `Open the order: ${config.baseUrl}/admin/cost-checks/${row.id}`,
          'Runbook: docs/cost-check.md in the agent-parrot repo. Always --dry-run first.',
        ].join('\n'),
      }).catch((err) => console.error('Cost Check order email failed:', err));
    }
    // The buyer gets their private link, so they can come back on any device, signed in or not.
    if (sendEmail) {
      await sendEmail({
        to: row.contact_email,
        subject: `Your Cost Check order: ${row.agent_name || 'your agent'}`,
        text: [
          `Thanks for ordering a Cost Check${row.bundle ? ' with a Full Polly Test' : ''}.`, '',
          `Your order, private to you (keep this email, the link opens it on any device):`,
          privateLink(config, row.id), '',
          `If you haven't paid yet, the pay button is there (${usd(row.bundle ? PRICE.bundle : PRICE.single)}). The report comes back by email, usually within a day of payment.`,
          "Didn't order this? Ignore this email: nothing is charged without a card payment.", '',
          'Polly at Agent Parrot',
        ].join('\n'),
      }).catch((err) => console.error('Cost Check buyer email failed:', err));
    }
    if (!m) keepKey(res, row.id);
    res.redirect(303, `/cost-check/${encodeURIComponent(row.id)}`);
  });

  // An order's page is only for whoever placed it: the member who ordered it, or anyone holding its private key (in
  // the emailed link, or the cookie that browser got when ordering or opening the link). Returns {row, m, key} or null.
  const access = async (req) => {
    if (!validId(req.params.id)) return null;
    const row = await db.costChecks.get(req.params.id);
    if (!row) return null;
    const m = await member(req);
    if (m && row.member_id === m.id) return { row, m };
    const want = orderKey(config.sessionSecret, row.id);
    const fromLink = typeof req.query.key === 'string' && sameKey(req.query.key, want);
    if (fromLink || sameKey(parseCookies(req.headers.cookie)[`${ORDER_COOKIE}${row.id}`], want)) return { row, m, key: fromLink ? 'link' : 'cookie' };
    return null;
  };
  const ownRow = async (req) => (await access(req))?.row ?? null;

  // With our own checkout (src/checkout.js) the pay button goes through /cost-check/<id>/pay and the order moves to
  // "Paid, in the queue" by itself; otherwise it is the fixed Payment Link and Rob marks it paid.
  const payFor = (row) => (checkout?.on ? `/cost-check/${encodeURIComponent(row.id)}/pay` : payLink(row, config));

  app.get('/cost-check/:id/pay', async (req, res) => {
    const row = await ownRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    const back = `/cost-check/${encodeURIComponent(row.id)}`;
    if (row.status !== 'new' || row.paid_at) return res.redirect(303, back);
    const url = checkout?.on ? await checkout.start({ kind: 'costcheck', id: row.id, amountUsd: row.bundle ? PRICE.bundle : PRICE.single,
      name: row.bundle ? `Cost Check + Full Polly Test: ${row.agent_name || 'your agent'}` : `Cost Check: ${row.agent_name || 'your agent'}`, email: row.contact_email, back }) : null;
    // With our own checkout on, a failed start never falls back to the fixed Payment Links: they may carry an old
    // price (in Dec 2026 they still charged $19 and $25 after the launch prices became $5 and $7.50).
    if (checkout?.on) return res.redirect(303, url || `${back}?saved=payfailed`);
    res.redirect(303, payLink(row, config) || back);
  });

  app.get('/cost-check/:id', async (req, res) => {
    const own = await access(req);
    if (!own) return res.status(404).send(pageNotFound());
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Robots-Tag', 'noindex');
    // From the emailed link: this browser keeps the key, and the key leaves the address bar.
    if (own.key === 'link') {
      keepKey(res, own.row.id);
      const q = new URLSearchParams(Object.entries(req.query).filter(([k, v]) => k !== 'key' && typeof v === 'string'));
      return res.redirect(303, `/cost-check/${encodeURIComponent(own.row.id)}${q.size ? `?${q}` : ''}`);
    }
    let { row } = own;
    const { m } = own;
    // A visitor's order, opened while signed in: it moves to their account so it shows on /me.
    if (own.key && m?.consent_at && !row.member_id) row = (await db.costChecks.adopt(row.id, m.id)) ?? row;
    if (req.query.paid && !row.paid_at && checkout) {
      await checkout.cameBack(String(req.query.paid), 'costcheck', row.id);
      row = await db.costChecks.get(row.id);
    }
    const from = row.agent_ref ? await claimable(db, row.agent_ref).catch(() => null) : null;
    res.send(orderStatusPage({ row, from, pay: payFor(row), price: PRICE, statuses: STATUSES, limits: LIMITS, saved: req.query.saved, guest: !m, creditBox: credits?.on && row.status === 'new' && !row.paid_at ? await credits.payBox({ member: m, amountUsd: row.bundle ? PRICE.bundle : PRICE.single, action: `/cost-check/${encodeURIComponent(row.id)}/credits`, back: `/cost-check/${encodeURIComponent(row.id)}` }) : '' }));
  });

  // Pay from the member's credits (src/credits.js). A bundle pays for its Full Polly Test in the same step.
  if (credits?.on) {
    app.post('/cost-check/:id/credits', async (req, res) => {
      const own = await access(req);
      if (!own) return res.status(404).send(pageNotFound());
      const { row, m } = own;
      const here = `/cost-check/${encodeURIComponent(row.id)}`;
      if (!m?.consent_at) return res.redirect(303, `/signin?next=${encodeURIComponent(here)}`);
      if (row.status !== 'new' || row.paid_at) return res.redirect(303, here);
      const test = row.bundle && row.test_request_id ? await db.testRequests.get(row.test_request_id) : null;
      if (row.bundle && !test) return res.redirect(303, here);
      const out = await credits.payFor({ memberId: m.id, test, costCheck: row });
      res.redirect(303, out.status === 'short' ? `/me/credits?saved=short&for=${encodeURIComponent(here)}` : here);
    });
  }

  // The builder's choice to show (or stop showing) the summary card on their agent's page.
  app.post('/cost-check/:id/share', async (req, res) => {
    const row = await ownRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    if (row.agent_ref) await db.costChecks.setShare(row.id, req.body.share === 'yes');
    res.redirect(303, `/cost-check/${encodeURIComponent(row.id)}?saved=share`);
  });

  // ----- Admin -----

  app.get('/admin/cost-checks', adminOnly, async (req, res) => {
    await wipeOld();
    res.set('Cache-Control', 'private, no-store');
    res.send(adminCostChecksPage({ rows: await db.costChecks.forAdmin(), statuses: STATUSES, links, emailOn: Boolean(sendEmail && config.adminEmail), price: PRICE }));
  });

  const adminRow = async (req) => (validId(req.params.id) ? db.costChecks.get(req.params.id) : null);

  app.get('/admin/cost-checks/:id', adminOnly, async (req, res) => {
    await wipeOld();
    const row = await adminRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    res.set('Cache-Control', 'private, no-store');
    const from = row.agent_ref ? await claimable(db, row.agent_ref).catch(() => null) : null;
    res.send(adminCostCheckPage({ row, from, statuses: STATUSES, limits: LIMITS, pay: payLink(row, config), notice: req.query.saved, error: req.query.error }));
  });

  // The questions file exactly as the builder sent it, ready for: npm run pilot -- <file> --dry-run
  app.get('/admin/cost-checks/:id/questions', adminOnly, async (req, res) => {
    const row = await adminRow(req);
    if (!row?.questions) return res.status(404).send(pageNotFound());
    const ext = (/\.([a-z]+)$/i.exec(row.file_name)?.[1] ?? 'txt').toLowerCase();
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="cost-check-${row.id}.${EXTENSIONS.includes(ext) ? ext : 'txt'}"` });
    res.type('text/plain').send(row.questions);
  });

  app.get('/admin/cost-checks/:id/system-prompt', adminOnly, async (req, res) => {
    const row = await adminRow(req);
    if (!row?.system_prompt) return res.status(404).send(pageNotFound());
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="cost-check-${row.id}-prompt.txt"` });
    res.type('text/plain').send(row.system_prompt);
  });

  app.post('/admin/cost-checks/:id/status', adminOnly, async (req, res) => {
    const row = await adminRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    if (STATUSES[req.body.status]) await db.costChecks.setStatus(row.id, req.body.status);
    await db.costChecks.setNote(row.id, clean(req.body.note, 2000));
    res.redirect(303, `/admin/cost-checks/${encodeURIComponent(row.id)}?saved=status`);
  });

  app.post('/admin/cost-checks/:id/summary', adminOnly, async (req, res) => {
    const row = await adminRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    if (req.body.clear === 'yes') {
      await db.costChecks.setSummary(row.id, null);
      return res.redirect(303, `/admin/cost-checks/${encodeURIComponent(row.id)}?saved=summary`);
    }
    const { summary, error } = summaryFrom(req.body);
    if (error) {
      const from = row.agent_ref ? await claimable(db, row.agent_ref).catch(() => null) : null;
      return res.status(400).set('Cache-Control', 'private, no-store')
        .send(adminCostCheckPage({ row: { ...row, summary }, from, statuses: STATUSES, limits: LIMITS, pay: payLink(row, config), error }));
    }
    await db.costChecks.setSummary(row.id, summary);
    res.redirect(303, `/admin/cost-checks/${encodeURIComponent(row.id)}?saved=summary`);
  });

  app.post('/admin/cost-checks/:id/wipe', adminOnly, async (req, res) => {
    const row = await adminRow(req);
    if (!row) return res.status(404).send(pageNotFound());
    await db.costChecks.wipe(row.id);
    res.redirect(303, `/admin/cost-checks/${encodeURIComponent(row.id)}?saved=wiped`);
  });

  return app;
}

// The "Cost Checked" card for an agent's page, or '' when its builder hasn't agreed to show one.
export async function costCheckedSection(db, agentRef) {
  if (!agentRef) return '';
  const row = await db.costChecks.sharedFor(agentRef).catch(() => null);
  return row ? costCheckedCard(row) : '';
}

export { myCostChecksBlock };
