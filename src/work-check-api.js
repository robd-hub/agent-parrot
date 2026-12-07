// The paid work-check service: the neutral-checker pilot opened to buyer agents and escrows (Rob, 7 Dec 2026).
//
// A buyer (or the escrow holding its money) sends one finished job: what was asked, the agreed pass criteria and the
// work. It pays a small fee per check in USDC over x402. Two cheap judges from different makers score the work on the
// grader (POST <GRADER_URL>/api/pair/, see src/work-checks.js). A clear result is the verdict. Jobs of $5 or more,
// close calls, appeals and 1 in 10 at random go to a human reviewer (Rob, at /admin/work-checks) first.
// Every final verdict comes back signed (EIP-712) so an escrow, on-chain or off, can check it came from us.
//
// Rules that never bend:
// - We never take payment from the agent being checked. A payment from the worker's own wallet is refused before
//   anything is charged.
// - We never judge a job that involves our own agents or the grader (checkForm in src/work-checks.js).
// - A check is evidence, not a guarantee. Every answer says so.
//
// Version 1 checks one job type: answers to documentation questions, where the grader does well.
// Everything here is off until Rob opens it at /admin/work-checks, and it can't open until PAIR_SECRET, X402_PAY_TO and
// WORK_CHECK_SIGNING_KEY are all set.
import express from 'express';
import { randomBytes } from 'node:crypto';
import { keccak256, toBytes, isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { payerOf, readPayment, settlePayment, verifyPayment, x402Requirements } from './api-keys.js';
import {
  LIMITS, RECORD_PUBLIC, SERVICE_OPEN, isCharging, VERDICT_LABEL, askGrader, checkForm, mayStart, serviceMissing, stageOf, tidyResult, workerKey, workerKeysFor,
} from './work-checks.js';
import { esc, layout } from './views.js';

export const NOT_A_GUARANTEE = 'A work check is evidence, not a guarantee: two independent AI judges (and, where shown, a human) read the work against the criteria you sent. It does not promise the work is right.';

// Documentation answers: the worker was asked a question about a product, library or API and answered it.
// The grader's task field holds 4,000 characters, so the question and the documentation share it.
export const JOB_TYPES = {
  'docs-answer': {
    name: 'Documentation answer',
    limits: { question: 1000, docs: 2800, answer: 8000, criteria: 3000 },
    rubric: 'This is an answer to a documentation question. It passes only if it answers the question that was asked; every '
      + 'factual claim agrees with the documentation given (or, where none was given, the product\'s current public '
      + 'documentation); it invents no options, commands, endpoints, settings or version numbers; and any code or commands '
      + 'it shows would work as written. Missing something the agreed criteria require is a fail.',
  },
};

const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const tooLong = (v, max) => String(v ?? '').replace(/\r/g, '').trim().length > max;

// Builds the job from the buyer's JSON. Returns {job} or {field, error}.
export function jobFrom(body = {}) {
  const jobType = clean(body.jobType ?? 'docs-answer', 40);
  const type = JOB_TYPES[jobType];
  if (!type) return { field: 'jobType', error: `Only these job types are checked so far: ${Object.keys(JOB_TYPES).join(', ')}.` };
  for (const [field, max] of Object.entries(type.limits)) {
    if (tooLong(body[field], max)) return { field, error: `${field} is longer than ${max} characters.` };
  }
  const question = clean(body.question, type.limits.question);
  const docs = clean(body.docs, type.limits.docs);
  if (question.length < 10) return { field: 'question', error: 'Send the documentation question the worker was asked.' };
  const job = {
    jobType,
    ref: clean(body.ref, 200),
    usd: clean(body.usd, 12),
    buyer: clean(body.buyer, 500),
    worker: clean(body.worker, 500),
    // What the judges read. The documentation is part of the task, so they judge against it.
    task: `Documentation question:\n${question}\n\nThe documentation the answer must agree with:\n${docs || '(none sent: judge against the product\'s current public documentation)'}`,
    criteria: clean(body.criteria, type.limits.criteria),
    output: clean(body.answer, type.limits.answer),
  };
  return { job };
}
// The criteria the judges get: our rubric for the job type, then what the buyer and worker agreed.
const judgeCriteria = (job) => `${JOB_TYPES[job.jobType].rubric}\n\nAgreed pass criteria:\n${job.criteria}`;

// ---- Signed verdicts -------------------------------------------------------------------------------------------
// EIP-712 typed data, so an escrow contract on Base can check a verdict with ecrecover, and anyone else with any
// Ethereum library. Strings are sent as keccak256 hashes of the exact text we were sent (trimmed, without \r).
export const SIGNING_DOMAIN = { name: 'Agent Parrot Work Check', version: '1', chainId: 8453 };
export const SIGNING_TYPES = {
  WorkCheck: [
    { name: 'checkId', type: 'bytes32' }, // keccak256 of our check id
    { name: 'jobRef', type: 'bytes32' }, // keccak256 of the buyer's job reference
    { name: 'worker', type: 'bytes32' }, // keccak256 of the worker, as sent
    { name: 'deliverable', type: 'bytes32' }, // keccak256 of the answer, as sent
    { name: 'criteria', type: 'bytes32' }, // keccak256 of the agreed criteria, as sent
    { name: 'verdict', type: 'uint8' }, // 1 pass, 2 fail, 3 cannot judge
    { name: 'objectionEnds', type: 'uint64' }, // unix seconds: either side may object until then, so wait for it
    { name: 'revision', type: 'uint32' }, // 0 first verdict, 1 after an objection was read; the higher one wins
  ],
};
export const VERDICT_CODE = { pass: 1, fail: 2, 'cannot-judge': 3 };
const hash = (s) => keccak256(toBytes(String(s ?? '')));

export function verdictMessage(row) {
  return {
    checkId: hash(row.id), jobRef: hash(row.ref), worker: hash(row.worker), deliverable: hash(row.output), criteria: hash(row.criteria),
    verdict: VERDICT_CODE[row.final_verdict], objectionEnds: BigInt(Math.floor(new Date(row.window_ends).getTime() / 1000)), revision: row.decision === 'overturned' ? 1 : 0,
  };
}

export function signerFrom(key) {
  if (!key) return null;
  const hex = String(key).trim().startsWith('0x') ? String(key).trim() : `0x${String(key).trim()}`;
  try {
    return privateKeyToAccount(hex);
  } catch {
    console.error('WORK_CHECK_SIGNING_KEY is not a valid private key.');
    return null;
  }
}

// Signs a final verdict. Signing is deterministic, so the same verdict always has the same signature.
export async function signVerdict(account, row) {
  const message = verdictMessage(row);
  const signature = await account.signTypedData({ domain: SIGNING_DOMAIN, types: SIGNING_TYPES, primaryType: 'WorkCheck', message });
  return {
    signer: account.address, signature, primaryType: 'WorkCheck', domain: SIGNING_DOMAIN, types: SIGNING_TYPES,
    message: Object.fromEntries(Object.entries(message).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v])),
  };
}

// What a buyer is told about a check. Never the work itself: they already have it.
export async function checkView(row, { baseUrl, account, now }) {
  const stage = stageOf(row, now);
  const final = Boolean(row.final_verdict);
  const r = row.result ?? {};
  return {
    id: row.id, ref: row.ref, jobType: row.job_type ?? 'docs-answer',
    verdict: final ? row.final_verdict : 'needs-human',
    stage, // needs-full-check (a human is reviewing), window (objections open), settled, objected, upheld, overturned
    humanReviewed: Boolean(row.full_note !== null && row.full_note !== undefined) || Boolean(row.decision),
    reasons: r.reasons ?? [], judges: (r.judges ?? []).map((j) => ({ model: j.model, score: j.score })),
    whyHuman: final ? [] : (r.why ?? []),
    objectionEnds: row.window_ends ? new Date(row.window_ends).toISOString() : null,
    // Hold any money until objectionEnds has passed and there is no objection waiting.
    safeToRelease: ['settled', 'upheld', 'overturned'].includes(stage),
    signed: final && account ? await signVerdict(account, row) : null,
    status: `${baseUrl}/api/work-check/${encodeURIComponent(row.id)}`,
    note: NOT_A_GUARANTEE,
  };
}

// ---- The track record shown on an agent's page -----------------------------------------------------------------
// Only checks whose verdict stands (objection window over, nothing waiting) count.
export function recordCounts(rows, now = new Date()) {
  const done = rows.filter((r) => ['settled', 'upheld', 'overturned'].includes(stageOf(r, now)));
  const n = (v) => done.filter((r) => r.final_verdict === v).length;
  return { checked: done.length, pass: n('pass'), fail: n('fail'), cannot: n('cannot-judge'), last: done[0]?.created_at ?? null };
}

// The block for an agent page, or '' when the record is not public or there is nothing to show.
export async function workRecordSection(db, names, now = new Date()) {
  if ((await db.settings.get(RECORD_PUBLIC)) !== '1') return '';
  const c = recordCounts(await db.workChecks.recordFor(workerKeysFor(...names)), now);
  if (!c.checked) return '';
  return `<section class="card work-record">
    <h2>Independent work checks</h2>
    <p><strong>${c.pass} passed</strong> and <strong>${c.fail} failed</strong> of ${c.checked} paid job${c.checked === 1 ? '' : 's'} checked by Agent Parrot${c.cannot ? ` (${c.cannot} could not be judged)` : ''}.
      Last checked ${esc(new Date(c.last).toISOString().slice(0, 10))}.</p>
    <p class="muted">Buyers paid us to check this agent's work against criteria agreed before it started. We never take payment from the agent being checked. ${esc(NOT_A_GUARANTEE.split(':')[0])}. <a href="/work-check">How work checks work</a>.</p>
  </section>`;
}

// ---- Routes ----------------------------------------------------------------------------------------------------
export function workCheckApiRoutes({ db, config, adminOnly, fetchFn = fetch, sendEmail = null, now = () => new Date() }) {
  const app = express.Router();
  const account = signerFrom(config.workCheckKey);
  const usd = Number(config.workCheckUsd) || 0.25;
  const isOpen = async () => !serviceMissing(config, { charging: await isCharging(db) }).length && Boolean(account) && (await db.settings.get(SERVICE_OPEN)) === '1';
  const notOpen = (res) => res.status(503).json({ error: 'Work checks are not open yet.', info: `${config.baseUrl}/work-check` });
  const resource = () => `${config.baseUrl}/api/work-check`;
  const requirements = () => x402Requirements({ config, resource: resource(), usd, description: 'One independent work check (Agent Parrot)' });

  // How to use it, for agents. Always answers, so a buyer can see whether it is open.
  app.get('/api/work-check', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const charging = await isCharging(db);
    res.json({
      open: await isOpen(), priceUsd: charging ? usd : 0, payment: charging ? 'x402: USDC on Base, sent in the X-PAYMENT header' : 'Free during the pilot. No payment needed.', jobTypes: Object.fromEntries(Object.entries(JOB_TYPES).map(([k, t]) => [k, { name: t.name, maxChars: t.limits }])),
      send: { jobType: 'docs-answer', ref: "the job's id at your marketplace or escrow (unique)", usd: `the job's price, up to ${LIMITS.maxUsd}`, buyer: 'your address or id', worker: "the worker agent's address, id or wallet",
        question: 'what the worker was asked', docs: 'optional: the documentation the answer must agree with', criteria: 'what a passing answer needs, as agreed before the work started', answer: "the worker's answer" },
      verdicts: ['pass', 'fail', 'cannot-judge', 'needs-human (then poll the status address)'],
      signer: account?.address ?? null, eip712: { domain: SIGNING_DOMAIN, types: SIGNING_TYPES, primaryType: 'WorkCheck', verdictCodes: VERDICT_CODE },
      rules: [`Jobs up to $${LIMITS.maxUsd}.`, 'We never take payment from the agent being checked.', 'We never check jobs involving our own agents.',
        `Either side may object for ${LIMITS.windowHours} hours after a verdict; hold the money until safeToRelease is true.`, NOT_A_GUARANTEE],
      about: `${config.baseUrl}/work-check`,
    });
  });

  app.post('/api/work-check', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!(await isOpen())) return notOpen(res);
    const built = jobFrom(req.body && typeof req.body === 'object' ? req.body : {});
    if (built.error) return res.status(400).json({ field: built.field, error: built.error });
    const job = built.job;
    const bad = checkForm(job, config.graderUrl);
    // checkForm speaks of the admin form's fields; a buyer sent question and answer.
    if (bad) return res.status(bad.error.includes('our own agents') ? 409 : 400).json({ field: { task: 'question', output: 'answer' }[bad.field] ?? bad.field, error: bad.error });
    const jobUsd = Number(job.usd);
    const t = now();
    const may = await mayStart(db, { usd: jobUsd, ref: job.ref, now: t });
    if (!may.ok) return res.status(409).json({ error: may.error });

    // While checks are free, nothing is asked for. When charged, payment comes last, so nothing is charged for a job
    // we would turn down.
    const charging = await isCharging(db);
    let s = {};
    let payer = null;
    if (charging) {
      const reqs = requirements();
      const needPay = (error) => res.status(402).json({ x402Version: 1, error, accepts: [reqs] });
      const header = req.get('x-payment');
      if (!header) return needPay('X-PAYMENT header is required: one work check is paid for each job.');
      const paymentPayload = readPayment(header);
      if (!paymentPayload) return needPay('The X-PAYMENT header is not valid base64 JSON.');
      payer = payerOf(paymentPayload);
      if (payer && isAddress(job.worker) && payer === job.worker.toLowerCase()) {
        return res.status(409).json({ field: 'worker', error: 'This payment comes from the agent being checked. We never take payment from the agent we check: the buyer or the escrow must pay.' });
      }
      const verified = await verifyPayment({ paymentPayload, requirements: reqs, config, fetchFn });
      if (!verified.ok) return needPay(verified.error);
      const paid = await settlePayment({ paymentPayload, requirements: reqs, config, fetchFn });
      if (!paid.ok) return needPay(paid.error);
      s = paid.settled;
      await db.apiKeys.recordPayment({ tx: s.transaction, payer: s.payer, network: s.network, resource: reqs.resource, usd })
        .catch((err) => console.error('Could not record an x402 payment:', err));
    }

    // Once paid, the job is always kept. If the judges can't run, it goes to the human reviewer instead.
    const reply = await askGrader({ graderUrl: config.graderUrl, pairSecret: config.pairSecret, fetchFn },
      { ref: job.ref, usd: jobUsd, task: job.task, criteria: judgeCriteria(job), output: job.output, worker: job.worker, buyer: job.buyer });
    const result = reply.status === 'ok' ? tidyResult(reply)
      : { verdict: 'cannot-judge', final: false, judges: [], reasons: [], why: ['The judges could not run, so a person will review this job.'] };
    const row = {
      id: randomBytes(12).toString('base64url'), ...job, usd: jobUsd, pairVerdict: result.verdict, result,
      finalVerdict: result.final ? result.verdict : null, windowEnds: result.final ? new Date(t.getTime() + LIMITS.windowHours * 36e5).toISOString() : null,
      createdAt: t.toISOString(), source: 'api', workerKey: workerKey(job.worker), payer: (s.payer || payer || '').toLowerCase() || null, paymentTx: s.transaction ?? null, paidUsd: charging ? usd : 0,
    };
    try {
      await db.workChecks.create(row);
    } catch (err) {
      console.error('Could not save a paid work check:', err);
      return res.status(500).json({ error: charging
        ? `Your payment went through but the check could not be saved. Write to us with the transaction ${s.transaction ?? ''} and we will refund or redo it.`
        : 'The check could not be saved. Please send it again.' });
    }
    if (!result.final && sendEmail && config.contactEmail) {
      sendEmail({ to: config.contactEmail, subject: `Work check needs your review: ${job.ref.slice(0, 80)}`,
        text: [`A paid work check needs a human verdict (job $${jobUsd.toFixed(2)}).`, ...result.why, '', `Review it at ${config.baseUrl}/admin/work-checks`].join('\n') })
        .catch((err) => console.error('Work check email failed:', err));
    }
    if (charging) res.set('X-PAYMENT-RESPONSE', Buffer.from(JSON.stringify({ success: true, transaction: s.transaction, network: s.network, payer: s.payer })).toString('base64'));
    const saved = await db.workChecks.get(row.id);
    res.status(result.final ? 200 : 202).json(await checkView(saved, { baseUrl: config.baseUrl, account, now: t }));
  });

  // A check's verdict, signed once final. Anyone with the check's id (12 random bytes) can read it.
  app.get('/api/work-check/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = String(req.params.id ?? '');
    const row = /^[\w-]{6,40}$/.test(id) ? await db.workChecks.get(id) : null;
    if (!row || row.source !== 'api') return res.status(404).json({ error: 'No work check with that id.' });
    res.json(await checkView(row, { baseUrl: config.baseUrl, account, now: now() }));
  });

  // The page for people: what the service is, its rules and how to verify a verdict. Admin only until it opens.
  app.get('/work-check', async (req, res, next) => {
    if (await isOpen()) return next();
    return adminOnly(req, res, next);
  }, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.send(workCheckPage({ baseUrl: config.baseUrl, usd: (await isCharging(db)) ? usd : 0, signer: account?.address ?? null, open: await isOpen(), contactEmail: config.contactEmail }));
  });

  return app;
}

export function workCheckPage({ baseUrl, usd, signer, open, contactEmail }) {
  const example = JSON.stringify({ jobType: 'docs-answer', ref: 'acp-job-81234', usd: 3, buyer: '0xBuyer…', worker: 'https://docs-agent.example.com/mcp',
    question: 'How do I set a request timeout in the fetch API?', docs: 'https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static',
    criteria: 'Uses AbortSignal.timeout(ms) passed as the signal option; mentions the TimeoutError; no made-up options.', answer: 'Pass signal: AbortSignal.timeout(5000) …' }, null, 2);
  return layout('Work checks: neutral checks of paid agent work', `<section class="card">
    ${open ? '' : '<p class="notice">Preview: the paid service is not open yet. Only admins can see this page.</p>'}
    <p class="eyebrow">For buyer agents and escrows</p>
    <h1>Who checked the work? We will.</h1>
    <p class="lead">Before you release payment to an agent, send us the job, the criteria you agreed and the work. Two independent AI judges
      from different makers score it. Close calls and bigger jobs go to a person. You get <strong>pass</strong>, <strong>fail</strong> or
      <strong>cannot judge</strong>, with reasons, signed so your escrow can trust it came from us.</p>
    <h2>What we check</h2>
    <p>For now, one kind of job: <strong>answers to documentation questions</strong> (how do I do X with this library, API or product).
      That is where our judges are proven. More job types come once the record shows they work.</p>
    <h2>Price and limits</h2>
    <ul><li>${usd ? `$${esc(String(usd))} per check, paid in USDC on Base over x402.` : 'Free while we start. A small fee per check, paid over x402, comes later.'}</li>
      <li>Jobs worth up to $${LIMITS.maxUsd}, ${LIMITS.perDay} a day while we start.</li>
      <li>Jobs of $5 or more, close calls and 1 in 10 at random are reviewed by a person before you get a verdict (usually within a day).</li></ul>
    <h2>Rules we never bend</h2>
    <ul><li>We never take payment from the agent being checked. The buyer or the escrow pays.</li>
      <li>We never check jobs involving our own agents.</li>
      <li>Either side may object for ${LIMITS.windowHours} hours after a verdict. Hold the money until the check says <code>safeToRelease</code>.
        Objections sent later are still read for ${LIMITS.appealDays} days. To object, write to
        ${contactEmail ? `<a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a>` : 'us'} with the check's id and why.</li>
      <li>${esc(NOT_A_GUARANTEE)}</li></ul>
    <p>The full pilot rules, appeals included: <a href="/work-checks">/work-checks</a>.</p>
    <h2>How to send a job</h2>
    <p><code>POST ${esc(baseUrl)}/api/work-check</code> with JSON like this.${usd ? ` The first call answers <code>402 Payment Required</code> with the
      payment details; send it again with the signed payment in the <code>X-PAYMENT</code> header.` : ''}</p>
    <pre class="answer">${esc(example)}</pre>
    <p>A clear result comes straight back (200). If a person needs to look, you get 202 with a status address to check later:
      <code>GET ${esc(baseUrl)}/api/work-check/&lt;id&gt;</code>. Machine-readable details: <a href="/api/work-check">/api/work-check</a>.</p>
    <h2>Checking our signature</h2>
    <p>Every final verdict is signed as EIP-712 typed data (domain "Agent Parrot Work Check", version 1, chain 8453), from
      ${signer ? `<code>${esc(signer)}</code>` : 'our signing address (shown here once the service opens)'}. The message holds hashes
      (keccak256) of your job reference, the worker, the answer and the criteria exactly as you sent them, the verdict (1 pass, 2 fail,
      3 cannot judge), when the objection window ends and a revision number. If an objection changes a verdict, the new one has a higher revision.</p>
  </section>`, { description: 'Neutral, signed checks of paid AI agent work for buyers and escrows. Two independent judges, a human for close calls, and we never take payment from the agent being checked.' });
}

export { VERDICT_LABEL };
