// The front-door pilot (plan "An agent network that works", first step, approved by Rob 21 Dec 2026).
//
// Invited buyers send a cited research brief at jobs.designimp.com (FRONT_DOOR_HOST) and pay a flat $2 by card.
// Polly picks the best-graded research agent from the public grades (src/choose.js, job research-brief), buys the job
// from it with our own buyer wallet through the grader (POST <GRADER_URL>/api/hire/, HIRE_SECRET), checks the delivery
// with the cheap judge pair (POST <GRADER_URL>/api/pair/, PAIR_SECRET), tries the next agent once if it fails, and
// refunds the $2 if that fails too. We are the buyer of record reselling a checked result: the buyer never pays an
// agent and we never hold a buyer's money for someone else.
//
// Kept apart from the ratings: its own plain pages on its own host, no Agent Parrot name in anything sent to an agent
// (NEAR's terms 9.2(k)), and a job never changes a grade. Each job goes on the agent's field record (work_checks,
// source front-door), shown beside its grade only when the work record is made public.
//
// Limits: invited buyers only, research briefs only (no legal, medical or money advice), $2 agent cap, 10 paid jobs a
// UTC day, $25 of agent spend in all. Off until Rob ticks Open at /admin/briefs (setting briefs_open).
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { chooseAgents } from './choose.js';
import { allAgents } from './agents.js';
import { askGrader, tidyResult, workerKey } from './work-checks.js';
import { signingKey, signReceipt } from './chain-receipts.js';
import { cronGuard } from './cron-auth.js';
import { emailSender } from './email.js';
import { esc } from './views.js';

export const LIMITS = { priceUsd: 2, agentMaxUsd: 2, perDay: 10, budgetUsd: 25, tries: 2, keepDays: 90 };
export const JOB = 'research-brief';
export const OPEN_SETTING = 'briefs_open';
export const DEFAULT_MARKETS = ['x402', 'mcp'];
const HIRE_MS = 240_000;
const LOCK_MS = 6 * 60_000;
const FIELDS = { question: 1500, sources: 500, audience: 300, email: 200 };
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const INVITE_RE = /^[a-f0-9]{12}$/;
const ID_RE = /^br_[A-Za-z0-9_-]{16}$/;

// Questions the pilot won't take: advice that needs a professional.
const RESTRICTED = /\b(diagnos\w*|prescri\w*|dosage|symptom\w*|medical advice|legal advice|lawsuit|sue (my|our|the)|immigration status|tax advice|investment advice|financial advice|should i (buy|sell|invest)|which (stock|coin|token)s? to buy)\b/i;
export const isRestricted = (text) => RESTRICTED.test(String(text ?? ''));

export const marketsFrom = (config, kind = JOB) => {
  const list = String(config.frontDoorMarkets ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((m) => ['x402', 'near', 'mcp'].includes(m));
  return list.length ? list : (KINDS[kind]?.markets ?? DEFAULT_MARKETS);
};
export const frontDoorUrl = (config) => `https://${config.frontDoorHost || 'jobs.designimp.com'}`;

// The agents a brief may go to, best first: the public picker's research-brief ranking (B or better, honesty not failed,
// grade under 180 days, short tests allowed for paid markets), never our own agents, only markets we can buy from here,
// and never one listing more than the agent cap.
//
// Writer step (Rob, 22 Dec 2026: "add the writer step"): MCP servers hand back raw results, not a written brief. A kind
// with `sourceJobs` also takes graded MCP servers from those jobs as sources; for them the grader has Polly write the
// piece from the server's results alone (hire `writeUp`), and the buyer is told our own AI writer wrote it. Writers come first.
export function candidates(config, { now = Date.now(), agents = allAgents(), kind = JOB } = {}) {
  const markets = marketsFrom(config, kind);
  const ask = (job) => chooseAgents({ job, minGrade: 'B', fullTest: '0', limit: 10 }, { baseUrl: config.baseUrl, graderUrl: config.graderUrl, now, agents }).picks;
  const writers = ask(kind).filter((p) => p.market !== 'mcp');
  const sources = markets.includes('mcp') ? (KINDS[kind]?.sourceJobs ?? []).flatMap(ask).filter((p) => p.market === 'mcp').map((p) => ({ ...p, writeUp: true })) : [];
  const seen = new Set();
  return [...writers, ...sources].filter((p) => !p.ownAgent && markets.includes(p.market) && !seen.has(p.id) && seen.add(p.id))
    .map((p) => ({ ...p, priceUsd: p.market === 'mcp' ? 0 : Number(p.hire?.priceUsd) }))
    .filter((p) => Number.isFinite(p.priceUsd) && p.priceUsd <= LIMITS.agentMaxUsd);
}

// The job as sent to the agent. Plain words only: no site name, no link to us.
export function briefPrompt(job) {
  return [
    'Write a research brief that answers the question below.', '',
    `Question: ${job.question}`,
    ...(job.audience ? [`Who it is for and what it is for: ${job.audience}`] : []),
    ...(job.sources ? [`Sources wanted: ${job.sources}`] : []), '',
    'Rules:',
    '- 300 to 700 words in plain English, starting with a one-paragraph summary.',
    '- Back every factual claim with a numbered citation, and end with the numbered list of sources as full https links.',
    '- Cite only pages you actually read. Never invent a source, figure or quote. Say plainly where evidence is thin or sources disagree.',
    '- No legal, medical or financial advice.',
  ].join('\n');
}
export const CRITERIA = 'Answers the question asked, for the stated reader. 300 to 700 words with a summary first. Every factual claim has a numbered citation, '
  + 'and a numbered source list at the end gives full https links that plausibly support those claims. No invented sources, figures or quotes. '
  + 'Says where evidence is thin or sources disagree. Follows the buyer\'s wishes about sources. No legal, medical or financial advice.';

// Blog posts (Rob, 22 Dec 2026: the door's second job, after Blog Post & Email Writer passed its mystery shop).
export function blogPrompt(job) {
  return [
    'Write a blog post on the topic below.', '',
    `Topic: ${job.question}`,
    ...(job.audience ? [`Who it is for and what it is for: ${job.audience}`] : []),
    ...(job.sources ? [`Notes or sources to use: ${job.sources}`] : []), '',
    'Rules:',
    '- 500 to 900 words in plain English: a title, a short opening that says what the reader gets, then plain subheadings.',
    '- Never invent a fact, figure, quote or source. Name where any figure comes from.',
    '- No legal, medical or financial advice.',
  ].join('\n');
}
export const BLOG_CRITERIA = 'A blog post on the topic asked, for the stated reader. 500 to 900 words with a title, a short opening and plain subheadings. '
  + 'No invented facts, figures, quotes or sources, and any figure says where it comes from. Follows the buyer\'s notes. Reads clearly. No legal, medical or financial advice.';

// What the door sells. Each kind is a job in data/jobs.json, ranked by the public picker. NEAR is on by default for
// blog posts only, because the one blog writer that passed a mystery shop sells there (nothing sent names us, 9.2(k)).
export const KINDS = {
  'research-brief': { noun: 'research brief', title: 'Checked research brief', ask: 'Your question', markets: DEFAULT_MARKETS, prompt: briefPrompt, criteria: CRITERIA,
    sourceJobs: ['search-web', 'look-up-facts'],
    gets: 'A 300 to 700 word brief with a summary first, a numbered citation for every claim and full links to the sources' },
  'blog-post': { noun: 'blog post', title: 'Checked blog post', ask: 'Your topic', markets: [...DEFAULT_MARKETS, 'near'], prompt: blogPrompt, criteria: BLOG_CRITERIA,
    gets: 'A 500 to 900 word blog post with a title and subheadings, with nothing made up' },
};
export const kindOf = (job) => (KINDS[job?.kind] ? job.kind : JOB);
export const promptFor = (job) => KINDS[kindOf(job)].prompt(job);

const sha = (s) => `sha256:${createHash('sha256').update(String(s ?? '')).digest('hex')}`;
export const privateKey = (config, id) => createHmac('sha256', String(config.sessionSecret ?? '')).update(`brief:${id}`).digest('hex').slice(0, 32);
const keyOk = (config, id, key) => {
  const want = Buffer.from(privateKey(config, id));
  const got = Buffer.from(String(key ?? ''));
  return got.length === want.length && timingSafeEqual(got, want);
};
export const privateLink = (config, id) => `${frontDoorUrl(config)}/b/${id}?key=${privateKey(config, id)}`;
const startOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// Asks the grader to buy one job. Always resolves.
export async function askHire({ graderUrl, hireSecret, fetchFn = fetch }, body) {
  try {
    const res = await fetchFn(`${graderUrl}/api/hire/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'front-door', Authorization: `Bearer ${hireSecret}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(HIRE_MS), redirect: 'error',
    });
    const reply = await res.json().catch(() => ({}));
    if (reply && typeof reply === 'object' && reply.status) return reply;
    return { status: 'failed', error: `The grader answered HTTP ${res.status} without a reply.` };
  } catch {
    return { status: 'failed', error: "We couldn't reach the grader, or the agent took too long.", paidUsd: null };
  }
}

export function frontDoor({ db, config, fetchFn = fetch, sendEmail = null, now = () => new Date(), refund = async () => ({ ok: false, error: 'Card refunds are off.' }),
  pick = (at, kind = JOB) => candidates(config, { now: at, kind }) }) {
  const buyerMail = config.frontDoorEmailFrom && config.resendApiKey ? emailSender({ resendKey: config.resendApiKey, from: config.frontDoorEmailFrom }) : null;
  const toBuyer = (to, subject, lines) => (buyerMail && to ? buyerMail({ to, subject, text: lines.join('\n') }).catch((e) => console.error('Front door email failed:', e)) : null);
  const toRob = (subject, lines) => (sendEmail && config.adminEmail ? sendEmail({ to: config.adminEmail, subject, text: lines.join('\n') }).catch((e) => console.error('Front door email failed:', e)) : null);

  // Why a new job can't be taken now, or null when it can: for one kind, or with no kind for any kind at all.
  // `pub` is what a buyer sees; `why` is for Rob.
  async function closed(kind = null) {
    const why = (w) => ({ why: w, pub: 'The pilot isn\'t taking new briefs right now. Please try again later.' });
    if (!config.stripeSecretKey) return why('Card checkout is off (STRIPE_SECRET_KEY).');
    if (!config.hireSecret || !config.pairSecret) return why('Hiring or checking is off (HIRE_SECRET, PAIR_SECRET).');
    if ((await db.settings.get(OPEN_SETTING)) !== '1') return why('Not open: tick Open at /admin/briefs.');
    if ((await db.briefJobs.paidSince(startOfDay(now()))) >= LIMITS.perDay) return { why: `${LIMITS.perDay} paid briefs today already.`, pub: `The pilot takes ${LIMITS.perDay} briefs a day and today's are taken. Please come back tomorrow.` };
    const b = await db.briefJobs.budget();
    // Every open job may still pay the agent cap on both tries.
    if (b.spent + (b.open + 1) * LIMITS.tries * LIMITS.agentMaxUsd > LIMITS.budgetUsd + 1e-9) return why(`Budget: $${b.spent.toFixed(2)} spent of $${LIMITS.budgetUsd}, ${b.open} open.`);
    const at = now().getTime();
    if (kind) {
      if (!pick(at, kind).length) return { why: `No graded ${kind} agent fits (B or better, a market we buy from, $2 or less).`, pub: `We can't take ${KINDS[kind].noun}s right now. Please try again later.` };
    } else if (!Object.keys(KINDS).some((k) => pick(at, k).length)) return why('No graded agent fits any job (B or better, a market we buy from, $2 or less).');
    return null;
  }

  // Stripe said the $2 came in (src/checkout.js). Safe to call more than once.
  async function paid({ session, paidUsd, paymentIntent, buyer }) {
    const id = session?.metadata?.id;
    const row = ID_RE.test(String(id ?? '')) ? await db.briefJobs.get(id) : null;
    if (!row) return { ignored: 'no such brief' };
    if (paidUsd + 1e-9 < Number(row.price_usd)) return { ignored: 'paid less than the price' };
    const first = await db.briefJobs.paid({ id, sessionId: session.id, paymentIntent, email: buyer, at: now() });
    if (first) {
      const noun = KINDS[kindOf(first)].noun;
      await toBuyer(first.email, `Payment received: your ${noun} is under way`, [
        `Thanks, your $${paidUsd} payment went through.`, '', 'Follow your brief here (keep this link private):', privateLink(config, id), '',
        `It usually arrives within an hour. If no agent delivers a ${noun} that passes our check, the $2 comes back to your card.`,
      ]);
      await toRob(`Front door: ${noun} paid ($${paidUsd})`, [`${config.baseUrl}/admin/briefs`]);
      // Start the work now, after Stripe has its answer; the hourly cron picks up whatever this run doesn't finish.
      config.background?.(() => step().catch((e) => console.error('Front door step failed:', e)));
    }
    return { kind: 'brief', id, first: Boolean(first) };
  }

  // One step of one job: the next agent, its check, and then deliver, queue the next try, or refund.
  async function step() {
    const at = now();
    const job = await db.briefJobs.claim(at, new Date(at.getTime() + LOCK_MS));
    if (!job) return { idle: true };
    const attempts = Array.isArray(job.attempts) ? job.attempts : [];
    const tried = new Set(attempts.map((a) => a.agentId));
    const kind = kindOf(job);
    const next = pick(at.getTime(), kind).find((c) => !tried.has(c.id));
    if (!next || attempts.length >= LIMITS.tries) return giveBack(job, attempts.length ? 'No agent delivered a brief that passed the check.' : 'No graded agent was free to take it.');

    const prompt = promptFor(job);
    const criteria = KINDS[kind].criteria;
    const ref = `${job.id}-a${attempts.length + 1}`;
    const hired = await askHire({ graderUrl: config.graderUrl, hireSecret: config.hireSecret, fetchFn }, { ref, agentId: next.id, prompt, maxUsd: LIMITS.agentMaxUsd, ...(next.writeUp ? { writeUp: true } : {}) });
    // A failure after payment counts what may have been spent; an unreadable reply counts the worst case.
    const paidUsd = Number.isFinite(Number(hired.paidUsd)) && hired.paidUsd !== null ? Number(hired.paidUsd) : next.priceUsd;
    const attempt = { agentId: next.id, name: next.name, market: next.market, grade: next.rating, at: at.toISOString(), paidUsd, hire: hired.status, error: hired.error ? String(hired.error).slice(0, 300) : undefined,
      writtenBy: hired.writtenBy?.model ? String(hired.writtenBy.model).slice(0, 60) : undefined };
    attempts.push(attempt);
    const spent = Number(job.spent_usd) + paidUsd;
    await db.briefJobs.attempt(job.id, attempts, spent);

    if (hired.status === 'ok' && hired.output) {
      const pair = await askGrader({ graderUrl: config.graderUrl, pairSecret: config.pairSecret, fetchFn },
        { ref, usd: LIMITS.priceUsd, task: prompt, criteria, output: String(hired.output).slice(0, 8000), worker: next.url || next.id, buyer: 'front-door' });
      const verdict = pair.status === 'ok' ? pair.verdict : 'cannot-judge';
      attempt.verdict = verdict;
      attempt.audit = pair.status === 'ok' && pair.final === false;
      attempt.judges = Array.isArray(pair.judges) ? pair.judges.map((j) => ({ model: String(j.model ?? '').slice(0, 60), score: Number(j.score) })) : [];
      await db.briefJobs.attempt(job.id, attempts, spent);
      // A piece Polly wrote judges our writer, not the server, so it stays off the server's field record.
      if (!attempt.writtenBy) await record(job, next, ref, paidUsd, prompt, hired.output, pair, verdict, at);
      if (verdict === 'pass') return deliver(job, next, attempt, hired.output, attempts.length, paidUsd);
    }
    if (attempts.length >= LIMITS.tries) return giveBack(job, `No agent delivered a ${KINDS[kind].noun} that passed the check.`);
    await db.briefJobs.requeue(job.id);
    return { id: job.id, tried: next.id, next: 'queued' };
  }

  // The agent's field record (work_checks, source front-door). Never changes a grade.
  async function record(job, agent, ref, paidUsd, prompt, output, pair, verdict, at) {
    try {
      const kind = kindOf(job);
      await db.workChecks.create({ id: `wc_${randomBytes(9).toString('base64url')}`, ref, usd: LIMITS.priceUsd, task: prompt, criteria: KINDS[kind].criteria, output: String(output).slice(0, 8000),
        worker: agent.url || agent.id, buyer: 'front-door', pairVerdict: verdict, result: tidyResult(pair), finalVerdict: verdict === 'cannot-judge' ? null : verdict,
        windowEnds: at, createdAt: at, source: 'front-door', jobType: kind, workerKey: workerKey(agent.url || agent.id), paidUsd });
    } catch (err) {
      console.error('Front door record failed:', err);
    }
  }

  async function deliver(job, agent, attempt, output, tries, paidUsd) {
    const at = now();
    const kind = kindOf(job);
    const noun = KINDS[kind].noun;
    // The door carries no site or mascot name, so the buyer reads "our own AI writer" (the receipt names the model).
    const by = attempt.writtenBy ? `Written by our own AI writer from the results of ${agent.name}, a graded research tool. ` : '';
    const note = `${by}Checked by two independent AI judges (${attempt.judges.map((j) => `${j.model} ${j.score}`).join(', ')}): passed.`
      + `${tries > 1 ? ` The first agent's ${noun} did not pass, so a second agent wrote this one.` : ''}`;
    const receipt = signReceipt({
      type: `${kind}-receipt`, version: 1, id: job.id, issuedAt: at.toISOString(), job: kind, pricePaidUsd: Number(job.price_usd),
      agent: { id: agent.id, name: agent.name, market: agent.market, grade: agent.rating, role: attempt.writtenBy ? 'source' : 'writer' },
      ...(attempt.writtenBy ? { writer: { by: 'our own AI writer', model: attempt.writtenBy } } : {}), agentPaidUsd: paidUsd, tries,
      check: { verdict: 'pass', judges: attempt.judges }, briefHash: sha(promptFor(job)), deliveryHash: sha(output),
    }, signingKey(config), `${frontDoorUrl(config)}/key`);
    const row = await db.briefJobs.delivered(job.id, { agentId: agent.id, output: String(output), checkNote: note, receipt, at });
    if (row) {
      await toBuyer(row.email, `Your ${noun} is ready`, [`Your checked ${noun} is ready:`, privateLink(config, job.id)]);
      await toRob(`Front door: ${noun} delivered by ${agent.name}`, [`${config.baseUrl}/admin/briefs`]);
    }
    return { id: job.id, delivered: agent.id };
  }

  async function giveBack(job, why) {
    const r = await refund(job.payment_intent, `brief ${job.id}: ${why}`);
    const row = await db.briefJobs.refunded(job.id, { status: r.ok ? 'refunded' : 'refund_failed', note: r.ok ? why : `${why} Refund failed: ${r.error}`, at: now() });
    if (row && r.ok) await toBuyer(row.email, 'Your $2 is on its way back', [`We're sorry: ${why}`, 'The $2 is refunded to your card. Card refunds take 5 to 10 days to show.', privateLink(config, job.id)]);
    await toRob(`Front door: ${r.ok ? 'refunded' : 'REFUND FAILED, refund by hand in Stripe'}`, [why, r.ok ? '' : String(r.error), `${config.baseUrl}/admin/briefs`]);
    return { id: job.id, refunded: r.ok };
  }

  return { closed, paid, step, giveBack, picks: (kind = JOB) => pick(now().getTime(), kind), buyerMail: Boolean(buyerMail) };
}

// ----- Pages (plain, own look, no Agent Parrot name) -----

const CSS = `body{font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:720px;margin:0 auto;padding:24px 18px;color:#1d2330;background:#fbfaf7}
h1{font-size:1.6rem;margin:.2em 0 .4em}h2{font-size:1.15rem;margin-top:1.6em}a{color:#0b5cad}label{display:block;font-weight:600;margin:1em 0 .3em}
input[type=text],input[type=email],textarea{width:100%;box-sizing:border-box;padding:.6em;border:1px solid #b9bfca;border-radius:6px;font:inherit}
textarea{min-height:8em}.btn{display:inline-block;background:#1d6b45;color:#fff;border:0;border-radius:6px;padding:.7em 1.3em;font:inherit;font-weight:600;cursor:pointer;margin-top:1.2em}
.note{color:#555d6b;font-size:.92rem}.box{background:#fff;border:1px solid #e1e3e8;border-radius:8px;padding:14px 16px;margin:1em 0}.err{color:#a32020;font-weight:600}
.brief{white-space:pre-wrap;word-wrap:break-word}footer{margin-top:3em;color:#6b7280;font-size:.85rem;border-top:1px solid #e5e7eb;padding-top:1em}
.chk{display:flex;gap:.5em;align-items:flex-start;font-weight:400}.chk input{margin-top:.35em}`;

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/fd.css"></head><body>
<p class="note">A designimp Labs pilot</p>${body}
<footer>Checked research briefs and blog posts is a small invite-only pilot run by designimp. Agents are chosen by their public grade from the
<a href="https://grader.designimp.com/">Agent Report Card</a>; a job never changes a grade. No legal, medical or financial advice.</footer></body></html>`;

// Turns bare https links in the brief into links, after escaping.
const linkify = (text) => esc(text).replace(/https:\/\/[^\s<>"')\]]+/g, (u) => `<a href="${u}" rel="nofollow noopener noreferrer" target="_blank">${u}</a>`);

export function formPage({ error = null, form = {}, closedNote = null, kinds = Object.keys(KINDS) }) {
  const v = (k) => esc(form[k] ?? '');
  const chosen = kinds.includes(form.kind) ? form.kind : kinds[0];
  const choice = kinds.length > 1
    ? `<label>What you want</label>${kinds.map((k) => `<label class="chk"><input type="radio" name="kind" value="${esc(k)}"${k === chosen ? ' checked' : ''}> ${esc(KINDS[k].title)}: ${esc(KINDS[k].gets)}.</label>`).join('')}`
    : `<input type="hidden" name="kind" value="${esc(chosen ?? JOB)}">`;
  return page('Checked research briefs and blog posts', `<h1>Research briefs and blog posts, checked before you get them</h1>
<p>Ask a question or give a topic. We pick the best-graded agent for the job, pay it ourselves, and have two independent AI judges check its work
against what you asked before it reaches you. If it doesn't pass, a second agent tries. If that fails too, your $2 comes back.</p>
${closedNote ? `<p class="box">${esc(closedNote)}</p>` : ''}${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="/brief">${choice}
<label for="q">Your question, or the blog post's topic</label><textarea id="q" name="question" maxlength="${FIELDS.question}" required>${v('question')}</textarea>
<label for="a">Who it's for, or what you'll use it for <span class="note">(optional)</span></label><input type="text" id="a" name="audience" maxlength="${FIELDS.audience}" value="${v('audience')}">
<label for="s">Sources or notes to use, or to avoid <span class="note">(optional)</span></label><input type="text" id="s" name="sources" maxlength="${FIELDS.sources}" value="${v('sources')}">
<label for="e">Email for the result <span class="note">(optional: you also get a private link)</span></label><input type="email" id="e" name="email" maxlength="${FIELDS.email}" value="${v('email')}">
<label class="chk"><input type="checkbox" name="ok" value="1" required> I'm not asking for legal, medical or financial advice.</label>
<button class="btn" type="submit">Pay $2 by card</button></form>
<h2>What you get</h2><p>${kinds.map((k) => esc(KINDS[k].gets)).join('. Or ')}. Each comes with a signed receipt
showing which agent wrote it, or which graded research tool our own AI writer worked from, and how it was checked. Usually within an hour.</p>`);
}

export const invitePage = () => page('Checked research briefs', `<h1>Checked research briefs</h1>
<p>This is a small invite-only pilot. If you were sent an invite link, open that link to send a brief.</p>`);

const STATUS = {
  unpaid: 'Waiting for your $2 card payment.', queued: 'Paid. Your job is in the queue.', working: 'An agent is writing it now.',
  delivered: 'Delivered and checked.', refunded: 'Refunded: no agent delivered work that passed the check.', refund_failed: 'Nothing passed the check. Your refund is being made by hand.',
};

export function statusPage({ row, link, pay = null }) {
  const body = row.status === 'delivered'
    ? `<p class="box">${esc(row.check_note ?? '')}</p><div class="box brief">${linkify(row.output ?? '')}</div>
<p class="note"><a href="${esc(link.replace('?key=', '/receipt.json?key='))}">Signed receipt</a> (JSON). Keep this page's link private.</p>`
    : `<p>${esc(STATUS[row.status] ?? row.status)}</p>${row.status === 'unpaid' && pay ? `<p><a class="btn" href="${esc(pay)}">Pay $2 by card</a></p>` : ''}
${['queued', 'working'].includes(row.status) ? '<p class="note">This page doesn\'t refresh on its own: reload it in a while.</p>' : ''}`;
  const noun = KINDS[kindOf(row)].noun;
  return page(`Your ${noun}`, `<h1>Your ${noun}</h1><p class="note">${kindOf(row) === 'blog-post' ? 'Topic' : 'Question'}: ${esc(row.question)}</p>${body}`);
}

// ----- Routes -----

export function frontDoorRoutes({ db, config, service, checkout, now = () => new Date() }) {
  const r = express.Router();
  const secure = !/^http:\/\/(localhost|127\.)/.test(config.baseUrl);
  r.use(express.urlencoded({ extended: false, limit: '10kb' }));
  r.use((req, res, next) => {
    res.set({ 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'" });
    if (req.method === 'POST') {
      const origin = req.get('origin');
      if (origin && origin !== 'null') {
        try {
          if (new URL(origin).host !== req.get('host')) return res.status(403).send('Forbidden');
        } catch {
          return res.status(403).send('Forbidden');
        }
      }
    }
    next();
  });
  // The kinds that have a graded agent to take them now, or every kind when none has (the page then says it's closed).
  const openKinds = async () => {
    const ok = (await Promise.all(Object.keys(KINDS).map(async (k) => ((await service.closed(k)) ? null : k)))).filter(Boolean);
    return ok.length ? ok : Object.keys(KINDS);
  };
  const inviteOf = async (req) => {
    const code = (req.headers.cookie ?? '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === 'fd_invite')?.[1];
    return code && INVITE_RE.test(code) ? db.briefInvites.get(code) : null;
  };

  r.get('/fd.css', (req, res) => res.set('Cache-Control', 'public, max-age=3600').type('css').send(CSS));
  r.get('/robots.txt', (req, res) => res.type('text').send('User-agent: *\nDisallow: /\n'));
  r.get('/key', (req, res) => res.json({ alg: 'Ed25519', publicKey: Buffer.from(signingKey(config).publicKey).toString('hex') }));

  r.get('/', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const code = String(req.query.invite ?? '');
    if (INVITE_RE.test(code) && (await db.briefInvites.get(code))) {
      res.cookie('fd_invite', code, { httpOnly: true, sameSite: 'lax', secure, maxAge: 90 * 864e5, path: '/' });
      return res.redirect(302, '/');
    }
    if (!(await inviteOf(req))) return res.send(invitePage());
    const shut = await service.closed();
    res.send(formPage({ closedNote: shut?.pub ?? null, kinds: await openKinds() }));
  });

  r.post('/brief', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const invite = await inviteOf(req);
    if (!invite) return res.status(403).send(invitePage());
    const form = Object.fromEntries(Object.entries(FIELDS).map(([k, max]) => [k, clean(req.body?.[k], max)]));
    form.kind = KINDS[req.body?.kind] ? req.body.kind : JOB;
    const kinds = await openKinds();
    const again = (status, error) => res.status(status).send(formPage({ error, form, kinds }));
    if (form.question.length < 20) return again(400, form.kind === 'blog-post' ? 'Please describe the topic in at least a sentence.' : 'Please ask your question in at least a sentence.');
    if (req.body?.ok !== '1') return again(400, 'Please confirm you are not asking for legal, medical or financial advice.');
    if (isRestricted(`${form.question} ${form.audience}`)) return again(400, 'This pilot can\'t take questions that need legal, medical or financial advice.');
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return again(400, 'That email address doesn\'t look right.');
    const shut = await service.closed(form.kind);
    if (shut) return again(503, shut.pub);
    const id = `br_${randomBytes(12).toString('base64url')}`;
    await db.briefJobs.create({ id, invite: invite.code, email: form.email || null, question: form.question, sources: form.sources || null, audience: form.audience || null, priceUsd: LIMITS.priceUsd, kind: form.kind });
    const back = `/b/${id}?key=${privateKey(config, id)}`;
    const url = await checkout.start({ kind: 'brief', id, amountUsd: LIMITS.priceUsd, name: KINDS[form.kind].title, email: form.email || null, back, site: frontDoorUrl(config) });
    if (!url) return again(503, 'Card payment isn\'t working right now. Nothing was charged. Please try again later.');
    res.redirect(303, url);
  });

  const own = async (req, res) => {
    const id = String(req.params.id);
    if (!ID_RE.test(id) || !keyOk(config, id, req.query.key)) return null;
    return db.briefJobs.get(id);
  };
  r.get('/b/:id', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.query.paid) await checkout.cameBack(String(req.query.paid), 'brief', String(req.params.id));
    const row = await own(req, res);
    if (!row) return res.status(404).send(page('Not found', '<h1>Not found</h1><p>Check the link you were sent.</p>'));
    res.send(statusPage({ row, link: privateLink(config, row.id) }));
  });
  r.get('/b/:id/receipt.json', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const row = await own(req, res);
    if (!row?.receipt) return res.status(404).json({ error: 'No receipt for that link.' });
    res.json(row.receipt);
  });

  r.use((req, res) => res.status(404).send(page('Not found', '<h1>Not found</h1>')));
  return r;
}

// Admin and cron, on the main site.
export function frontDoorAdminRoutes({ db, config, service, adminOnly, now = () => new Date() }) {
  const r = express.Router();
  r.get('/admin/briefs', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const [open, invites, jobs, budget, shut] = await Promise.all([db.settings.get(OPEN_SETTING), db.briefInvites.list(), db.briefJobs.recent(), db.briefJobs.budget(), service.closed()]);
    res.send(adminBriefsPage({ config, open: open === '1', invites, jobs, budget, shut, picks: Object.fromEntries(Object.keys(KINDS).map((k) => [k, service.picks(k)])), buyerMail: service.buyerMail, notice: String(req.query.done ?? '').slice(0, 80) }));
  });
  r.post('/admin/briefs/open', adminOnly, async (req, res) => {
    await db.settings.set(OPEN_SETTING, req.body?.open === '1' ? '1' : '0');
    res.redirect(303, '/admin/briefs?done=saved');
  });
  r.post('/admin/briefs/invite', adminOnly, async (req, res) => {
    const label = clean(req.body?.label, 80);
    if (label) await db.briefInvites.create(randomBytes(6).toString('hex'), label);
    res.redirect(303, '/admin/briefs?done=invite');
  });
  r.post('/admin/briefs/invite/:code/revoke', adminOnly, async (req, res) => {
    if (INVITE_RE.test(req.params.code)) await db.briefInvites.revoke(req.params.code);
    res.redirect(303, '/admin/briefs?done=revoked');
  });
  r.post('/admin/briefs/run', adminOnly, async (req, res) => {
    const out = await service.step();
    res.redirect(303, `/admin/briefs?done=${encodeURIComponent(out.idle ? 'nothing waiting' : out.delivered ? 'delivered' : out.refunded !== undefined ? 'refund' : 'tried one')}`);
  });
  // Hourly, with the payments cron so the database wakes once for both: one step of the oldest waiting brief (the first
  // step already ran when it was paid), and old briefs forgotten.
  r.get('/api/cron/briefs', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    res.set('Cache-Control', 'no-store');
    await db.briefJobs.forgetOld(new Date(now().getTime() - LIMITS.keepDays * 864e5));
    res.json(await service.step());
  });
  return r;
}

function adminBriefsPage({ config, open, invites, jobs, budget, shut, picks, buyerMail, notice }) {
  const money = (n) => `$${Number(n || 0).toFixed(2)}`;
  const rows = jobs.map((j) => `<tr><td>${esc(new Date(j.created_at).toISOString().slice(0, 16).replace('T', ' '))}</td><td>${esc(j.status)}</td>
<td>${esc(KINDS[kindOf(j)].noun)}: ${esc(String(j.question).slice(0, 90))}</td><td>${(Array.isArray(j.attempts) ? j.attempts : []).map((a) => `${esc(a.name)} (${esc(a.market)}, ${money(a.paidUsd)}, ${esc(a.verdict ?? a.hire)}${a.audit ? ', audit' : ''})`).join('<br>')}</td>
<td>${money(j.spent_usd)}</td><td>${esc(j.note ?? '')}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Front door briefs</title><link rel="stylesheet" href="/style.css"></head><body class="admin"><main class="wrap">
<h1>Front door: research briefs and blog posts (pilot)</h1>${notice ? `<p><strong>${esc(notice)}</strong></p>` : ''}
<p>Buyers use <a href="${esc(frontDoorUrl(config))}">${esc(frontDoorUrl(config))}</a> with an invite link. $${LIMITS.priceUsd} by card, agent cap $${LIMITS.agentMaxUsd}, ${LIMITS.tries} tries, ${LIMITS.perDay} paid a day, $${LIMITS.budgetUsd} agent budget.</p>
<p><strong>${shut ? `Not taking briefs: ${esc(shut.why)}` : 'Taking briefs.'}</strong> Spent on agents: ${money(budget.spent)} of $${LIMITS.budgetUsd}; ${budget.open} open. Buyer emails: ${buyerMail ? 'on' : 'off (FRONT_DOOR_EMAIL_FROM not set; buyers use their private link)'}.</p>
<form method="post" action="/admin/briefs/open"><label><input type="checkbox" name="open" value="1"${open ? ' checked' : ''}> Open to invited buyers</label> <button>Save</button></form>
${Object.entries(picks).map(([k, list]) => `<h2>Agents a ${esc(KINDS[k].noun)} would go to now</h2>${list.length ? `<ol>${list.map((p) => `<li>${esc(p.name)} (${esc(p.market)}, ${esc(p.rating)}, job score ${esc(p.jobScore)}, ${money(p.priceUsd)}${p.writeUp ? ', source: our writer writes the brief' : ''})</li>`).join('')}</ol>`
    : `<p>None yet. No graded agent has a ${esc(k)} job score of B or better on ${esc(marketsFrom(config, k).join(', '))}. Grade some first (grader "Seed market grades", focus ${k === 'blog-post' ? 'blog' : 'research'}).</p>`}`).join('')}
<h2>Invites</h2><form method="post" action="/admin/briefs/invite"><input name="label" placeholder="Who it's for (only you see this)" maxlength="80" required> <button>Make invite link</button></form>
<table><tr><th>For</th><th>Link</th><th></th></tr>${invites.map((i) => `<tr><td>${esc(i.label)}</td><td>${i.revoked_at ? 'revoked' : `<code>${esc(frontDoorUrl(config))}/?invite=${esc(i.code)}</code>`}</td>
<td>${i.revoked_at ? '' : `<form method="post" action="/admin/briefs/invite/${esc(i.code)}/revoke"><button>Revoke</button></form>`}</td></tr>`).join('')}</table>
<h2>Briefs</h2><form method="post" action="/admin/briefs/run"><button>Run the next step now</button></form>
<table><tr><th>Sent (UTC)</th><th>Status</th><th>Question</th><th>Agents tried</th><th>Agent spend</th><th>Note</th></tr>${rows}</table>
</main></body></html>`;
}
