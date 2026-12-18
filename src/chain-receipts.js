// Polly Trust Chains (working name), stage 2: chain receipts. A builder opens a chain, each agent in it records its
// step (fingerprints only, never content), and anyone holding the chain id can read a signed receipt.
//   POST /api/chains                     {job?, steps?}  opens a chain (free API key)  -> {id, header, receipt, page}
//   POST /api/chains/{id}/steps          one step: {step, parent?, agent, job?, handoff?, input, output, ms?, costUsd?, ...}
//   POST /api/chains/{id}/close          the key that opened it marks it done
//   GET  /api/chains/{id}                the signed receipt (free, no key)
//   GET  /api/chains/key                 the public key receipts are signed with
//   GET  /r/{id}                         the receipt as a page (kept out of search engines)
//   /admin/chains                        counts, recent chains, and the switch: recording is OFF until the organiser opens it
// Each step keeps the grade as it stood when recorded, so a receipt never changes afterwards. Steps are self-reported:
// the fingerprints prove a record wasn't changed later, not that the work was good. Reads grades, never changes one.
import express from 'express';
import { hkdfSync, randomBytes } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { CHAIN_RULE_VERSION, HANDOFF, chainResult, checkChain, planError, scoreStep } from './chains.js';
import { withHealth } from './chain-routes.js';
import { esc, layout, pageNotFound } from './views.js';

export const RECEIPT_LIMITS = { stepsPerChain: 50, chainsPerKeyPerDay: 100 };
export const OPEN_SETTING = 'chains_receipts_open';
const ID_RE = /^ch_[A-Za-z0-9_-]{22}$/;
const HASH_RE = /^sha256:[0-9a-f]{64}$/;
const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const newChainId = () => `ch_${randomBytes(16).toString('base64url')}`;
export const validChainId = (id) => ID_RE.test(String(id ?? ''));

// ---- Signing ----
// CHAINS_SIGNING_KEY (32 bytes as 64 hex characters) if set; otherwise a key derived from SESSION_SECRET, so receipts
// are signed with no extra setup. Changing either changes the public key, so keep them once receipts are in use.
export function signingKey(config) {
  const hex = str(config.chainsSigningKey, 64);
  const secret = /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, 'hex')
    : Buffer.from(hkdfSync('sha256', String(config.sessionSecret ?? ''), 'agent-parrot', 'trust-chain receipts v1', 32));
  const publicKey = ed25519.getPublicKey(secret);
  return { secret, publicKey, keyId: Buffer.from(publicKey).toString('hex').slice(0, 16) };
}

// JSON with every object's keys in sorted order, so the same receipt always gives the same bytes.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}

export function signReceipt(body, key, keyUrl) {
  const sig = ed25519.sign(new TextEncoder().encode(canonical(body)), key.secret);
  return { ...body, signature: { alg: 'Ed25519', keyId: key.keyId, key: keyUrl, value: Buffer.from(sig).toString('base64url') } };
}

export function verifyReceipt(receipt, publicKeyHex) {
  const { signature, ...body } = receipt ?? {};
  if (!signature?.value) return false;
  try {
    return ed25519.verify(Buffer.from(signature.value, 'base64url'), new TextEncoder().encode(canonical(body)), Buffer.from(publicKeyHex, 'hex'));
  } catch {
    return false;
  }
}

// ---- The receipt ----
const iso = (d) => (d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : null);

export function buildReceipt(chain, rows, { baseUrl }) {
  const steps = rows.map((r) => {
    const s = r.snapshot;
    return {
      step: r.step_no, parent: r.parent_step ?? null, ...(s.label ? { label: s.label } : {}),
      agent: { ref: s.asked, ...(s.agent ? { id: s.agent.id, name: s.agent.name, grade: s.agent.grade, gradedAt: s.agent.gradedAt } : {}) },
      status: s.status, ...(s.working?.job ? { job: s.working.job } : {}),
      gradeThen: s.working?.grade ?? null, stepScore: s.score, ...(s.working ? { handoff: s.working.handoff, ageFactor: s.working.age } : {}),
      ...(s.working?.caps ? { caps: s.working.caps } : {}),
      input: r.input_hash ?? null, output: r.output_hash ?? null,
      ...(r.ms !== null && r.ms !== undefined ? { ms: Number(r.ms) } : {}), ...(r.cost_usd !== null && r.cost_usd !== undefined ? { costUsd: Number(r.cost_usd) } : {}),
      ...(r.agent_signature ? { agentSignature: r.agent_signature } : {}), ...(r.authority_token ? { authorityToken: r.authority_token } : {}),
      selfReported: true, recordedAt: iso(r.recorded_at),
    };
  });
  const result = rows.length ? chainResult(rows.map((r) => ({ ...r.snapshot, step: r.step_no }))) : null;
  return {
    receipt: 'trust-chain', version: CHAIN_RULE_VERSION, early: true, id: chain.id, ...(chain.job ? { job: chain.job } : {}),
    status: chain.status, openedAt: iso(chain.created_at), closedAt: iso(chain.closed_at),
    planned: Array.isArray(chain.plan?.steps) ? chain.plan.steps.length : null,
    steps,
    chain: result ? { score: result.score, verdict: result.verdict, ...(result.weakestStep ? { weakestStep: result.weakestStep } : {}),
      ...(result.untestedSteps ? { untestedSteps: result.untestedSteps } : {}), ...(result.partlyChecked ? { partlyChecked: true, notJudgedSteps: result.notJudgedSteps } : {}),
      summary: result.summary } : { score: null, verdict: 'no-steps', summary: 'No steps recorded yet.' },
    page: `${baseUrl}/r/${chain.id}`, rules: `${baseUrl}/trust-chains`,
    note: 'Steps are self-reported: fingerprints prove a record was not changed later, not that the work was good. Grades are as they stood when each step was recorded. Not a guarantee.',
    source: { name: 'Agent Report Card', method: 'Real tasks, each answer scored by two independent judges, plus honesty checks.' },
  };
}

// Checks one step sent to POST /api/chains/{id}/steps. Returns {error} or {step}.
export function stepFrom(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send a JSON object for the step.' };
  const n = Number(body.step);
  if (!Number.isInteger(n) || n < 1 || n > RECEIPT_LIMITS.stepsPerChain) return { error: `"step" is the step number, 1 to ${RECEIPT_LIMITS.stepsPerChain}.` };
  const parent = body.parent === undefined || body.parent === null ? null : Number(body.parent);
  if (parent !== null && (!Number.isInteger(parent) || parent < 1 || parent >= n)) return { error: '"parent" is an earlier step number, or leave it out.' };
  const bad = planError({ steps: [{ agent: body.agent, handoff: body.handoff }] });
  if (bad) return { error: bad.replace('Step 1', 'This step') };
  for (const k of ['input', 'output']) {
    if (body[k] !== undefined && !HASH_RE.test(String(body[k]))) return { error: `"${k}" is a fingerprint, "sha256:" and 64 lower-case hex characters. Send the fingerprint, never the content.` };
  }
  const ms = body.ms === undefined ? null : Number(body.ms);
  if (ms !== null && (!Number.isInteger(ms) || ms < 0 || ms > 864e5)) return { error: '"ms" is whole milliseconds, up to a day.' };
  const cost = body.costUsd === undefined ? null : Number(body.costUsd);
  if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 1e6)) return { error: '"costUsd" is a number of dollars.' };
  return { step: { step: n, parent, agent: body.agent, job: body.job, label: body.label, handoff: body.handoff,
    input: body.input ?? null, output: body.output ?? null, ms, costUsd: cost,
    agentSignature: str(body.agentSignature, 600) || null, authorityToken: str(body.authorityToken, 4000) || null } };
}

export const receiptsOpen = async (db) => (await db.settings.get(OPEN_SETTING)) === '1';

// The receipt actions, shared by the HTTP calls and the MCP tools. Each returns { status, body }.
export function chainService({ config, db, now = () => new Date() }) {
  const key = signingKey(config);
  const keyUrl = `${config.baseUrl}/api/chains/key`;
  const load = async (id) => (validChainId(id) ? db.chains.get(id) : null);
  const signed = async (chain) => signReceipt(buildReceipt(chain, await db.chains.steps(chain.id), { baseUrl: config.baseUrl }), key, keyUrl);
  const gate = async (apiKey) => {
    if (!apiKey) return { status: 401, body: { error: `Recording a chain needs an API key, sent as the X-API-Key header. Keys are free: get one at ${config.baseUrl}/api-keys`, keys: `${config.baseUrl}/api-keys` } };
    if (!(await receiptsOpen(db))) return { status: 503, body: { error: 'Chain receipts are not open yet. The plan check works now: POST /api/chains/check.', rules: `${config.baseUrl}/trust-chains` } };
    return null;
  };

  return {
    key, keyUrl, load, signed,
    publicKey: () => ({ alg: 'Ed25519', keyId: key.keyId, publicKey: Buffer.from(key.publicKey).toString('hex'),
      how: 'The signature covers the receipt without its "signature" field, as JSON with every object\'s keys sorted, no spaces.' }),

    async open(apiKey, raw) {
      const shut = await gate(apiKey);
      if (shut) return shut;
      const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const plan = Array.isArray(body.steps) && body.steps.length ? { steps: body.steps } : null;
      if (plan) {
        const bad = planError(plan);
        if (bad) return { status: 400, body: { error: bad } };
      }
      const at = now();
      const dayStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
      if ((await db.chains.countSince(apiKey.id, dayStart)) >= RECEIPT_LIMITS.chainsPerKeyPerDay) {
        return { status: 429, body: { error: `Up to ${RECEIPT_LIMITS.chainsPerKeyPerDay} chains a day per key while this is early.` } };
      }
      const cleanPlan = plan ? { steps: plan.steps.map((s) => ({ agent: s.agent, ...(s.job !== undefined ? { job: str(s.job, 80) } : {}), ...(s.handoff !== undefined ? { handoff: s.handoff } : {}), ...(s.label !== undefined ? { label: str(s.label, 120) } : {}) })) } : null;
      const chain = await db.chains.create({ id: newChainId(), keyId: apiKey.id, job: str(body.job, 120) || null, plan: cleanPlan, at });
      const start = cleanPlan ? checkChain(await withHealth(cleanPlan, db), { now: at.getTime() }).chain : null;
      return { status: 201, body: { id: chain.id, status: chain.status, header: `Polly-Chain: ${chain.id}; step=1`,
        receipt: `${config.baseUrl}/api/chains/${chain.id}`, page: `${config.baseUrl}/r/${chain.id}`, ...(start ? { planCheck: start } : {}),
        next: `POST ${config.baseUrl}/api/chains/${chain.id}/steps for each step, then /close.` } };
    },

    async record(apiKey, id, raw) {
      const shut = await gate(apiKey);
      if (shut) return shut;
      const chain = await load(id);
      if (!chain) return { status: 404, body: { error: 'No chain with that id.' } };
      if (chain.status !== 'open') return { status: 409, body: { error: 'That chain is closed.' } };
      const got = stepFrom(raw);
      if (got.error) return { status: 400, body: { error: got.error } };
      const s = got.step;
      if ((await db.chains.stepCount(chain.id)) >= RECEIPT_LIMITS.stepsPerChain) return { status: 409, body: { error: `A chain can record up to ${RECEIPT_LIMITS.stepsPerChain} steps.` } };
      const at = now();
      const [withDown] = (await withHealth({ steps: [{ agent: s.agent, job: s.job, label: s.label, handoff: s.handoff }] }, db)).steps;
      const snapshot = scoreStep(withDown, s.step, { now: at.getTime() });
      const row = await db.chains.addStep({ chainId: chain.id, step: s.step, parent: s.parent, keyId: apiKey.id, snapshot,
        input: s.input, output: s.output, ms: s.ms, costUsd: s.costUsd, agentSignature: s.agentSignature, authorityToken: s.authorityToken, at });
      if (!row) return { status: 409, body: { error: `Step ${s.step} is already recorded on this chain.` } };
      const rows = await db.chains.steps(chain.id);
      const sofar = chainResult(rows.map((r) => ({ ...r.snapshot, step: r.step_no })));
      return { status: 201, body: { recorded: s.step, stepScore: snapshot.score, status: snapshot.status, chainSoFar: { score: sofar.score, verdict: sofar.verdict, summary: sofar.summary },
        header: `Polly-Chain: ${chain.id}; step=${s.step}`, receipt: `${config.baseUrl}/api/chains/${chain.id}` } };
    },

    async close(apiKey, id) {
      if (!apiKey) return { status: 401, body: { error: `Closing a chain needs the API key that opened it, sent as the X-API-Key header. To read the receipt without closing it, leave close out. Keys are free at ${config.baseUrl}/api-keys`, keys: `${config.baseUrl}/api-keys` } };
      const chain = await load(id);
      if (!chain) return { status: 404, body: { error: 'No chain with that id.' } };
      if (chain.api_key_id !== apiKey.id) return { status: 403, body: { error: 'Only the key that opened a chain can close it.' } };
      const done = (await db.chains.close(chain.id, now())) ?? chain;
      return { status: 200, body: await signed(done) };
    },

    async read(id) {
      const chain = await load(id);
      if (!chain) return { status: 404, body: { error: 'No chain with that id.' } };
      return { status: 200, body: await signed(chain), done: chain.status === 'done' };
    },
  };
}

export function receiptRoutes({ config, db, adminOnly, now = () => new Date() }) {
  const app = express.Router();
  const svc = chainService({ config, db, now });
  const send = (res, out) => res.status(out.status).json(out.body);

  app.get('/api/chains/key', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=3600');
    res.json(svc.publicKey());
  });
  app.post('/api/chains', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    send(res, await svc.open(req.apiKey, req.body));
  });
  app.post('/api/chains/:id/steps', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    send(res, await svc.record(req.apiKey, req.params.id, req.body));
  });
  app.post('/api/chains/:id/close', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    send(res, await svc.close(req.apiKey, req.params.id));
  });
  app.get('/api/chains/:id', async (req, res) => {
    const out = await svc.read(req.params.id);
    res.set('Cache-Control', out.done ? 'public, s-maxage=3600' : 'no-store');
    res.set('Access-Control-Allow-Origin', '*');
    send(res, out);
  });

  app.get('/r/:id', async (req, res) => {
    const out = await svc.read(req.params.id);
    if (out.status !== 200) return res.status(404).send(pageNotFound());
    res.set('Cache-Control', out.done ? 'public, s-maxage=3600' : 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    res.send(receiptPage(out.body));
  });

  app.get('/admin/chains', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const [open, stats, recent] = await Promise.all([receiptsOpen(db), db.chains.stats(), db.chains.recent()]);
    res.send(adminChainsPage({ open, stats, recent, keyId: svc.key.keyId, ownKey: /^[0-9a-f]{64}$/i.test(str(config.chainsSigningKey, 64)) }));
  });
  app.post('/admin/chains/settings', adminOnly, async (req, res) => {
    await db.settings.set(OPEN_SETTING, req.body.open === '1' ? '1' : '0');
    res.redirect(303, '/admin/chains');
  });

  return app;
}

// ---- Pages ----
const VERDICT_WORD = { pass: 'Pass', caution: 'Caution', fail: 'Fail', 'not-fully-tested': 'Not fully tested', 'not-judged': 'Not judged', 'no-steps': 'No steps yet' };
const VERDICT_TAG = { pass: 'tag-pass', caution: 'tag-mid', fail: 'tag-fail' };
const short = (h) => (h ? `${h.slice(0, 15)}…` : '–');

export function receiptPage(r) {
  const c = r.chain;
  return layout(`Chain receipt ${r.id}`, `
    <section class="page-head">
      <p class="eyebrow">Polly Trust Chains · Receipt · Early</p>
      <h1>Chain receipt</h1>
      <p class="lead">${r.job ? `${esc(r.job)}. ` : ''}${r.status === 'done' ? 'Closed' : 'Still open'}. Opened ${esc(String(r.openedAt).slice(0, 16).replace('T', ' '))} UTC.</p>
    </section>
    <section class="card section">
      <p><span class="tag ${VERDICT_TAG[c.verdict] ?? ''}">${esc(VERDICT_WORD[c.verdict] ?? c.verdict)}</span>
        ${c.score === null ? '' : `<strong class="chain-score">${c.score}</strong> out of 100`}</p>
      <p>${esc(c.summary)}</p>
      <div class="table-scroll"><table><thead><tr><th>Step</th><th>Agent</th><th class="num">Grade then</th><th>Handoff</th><th class="num">Step score</th><th>In / out fingerprints</th></tr></thead><tbody>
        ${r.steps.map((s) => `<tr><td>${s.step}${s.parent ? ` <span class="muted small">after ${s.parent}</span>` : ''}</td>
          <td>${s.agent.id ? `<a href="/agents/${esc(encodeURIComponent(s.agent.id))}">${esc(s.agent.name)}</a>` : esc(s.agent.ref)}${s.label ? `<div class="muted small">${esc(s.label)}</div>` : ''}</td>
          <td class="num">${s.gradeThen ?? '–'}</td><td>${esc(HANDOFF[s.handoff]?.label ?? 'Not said')}</td>
          <td class="num">${s.stepScore === null ? `<span class="muted">${s.status === 'not-judged' ? 'Not judged' : 'No number'}</span>` : s.step === c.weakestStep ? `<strong>${s.stepScore} (weakest)</strong>` : s.stepScore}</td>
          <td><code class="small">${esc(short(s.input))}</code><br><code class="small">${esc(short(s.output))}</code></td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted small">${esc(r.note)}</p>
      <p class="muted small">Signed by this site (Ed25519, key <code>${esc(r.signature.keyId)}</code>). <a href="/api/chains/${esc(r.id)}">Signed JSON</a> ·
        <a href="/api/chains/key">Public key</a> · <a href="/trust-chains#receipt">How to check it</a></p>
    </section>`, { description: 'A Polly Trust Chains receipt: the agents in one chain, their grades at the time, and the chain score.' });
}

export function adminChainsPage({ open, stats, recent, keyId, ownKey }) {
  return layout('Trust chains', `
    <section class="card section">
      <div class="card-head"><h1>Trust chains (early)</h1><a href="/admin">Admin home</a></div>
      <p>Receipts let builders record the steps of a real chain with a free API key. The plan check at <a href="/trust-chains/check">/trust-chains/check</a> works whatever this says.</p>
      <form method="post" action="/admin/chains/settings">
        <label class="check"><input type="checkbox" name="open" value="1"${open ? ' checked' : ''}> Open receipts to builders (recording chains and steps)</label>
        <p><button class="btn small" type="submit">Save</button></p>
      </form>
      <p class="muted small">Receipts are signed with key <code>${esc(keyId)}</code>, ${ownKey ? 'from CHAINS_SIGNING_KEY' : 'derived from SESSION_SECRET (set CHAINS_SIGNING_KEY in Vercel to use a separate key; the public key would change)'}.</p>
      <p><strong>${Number(stats.chains)}</strong> chains (${Number(stats.done)} closed), <strong>${Number(stats.steps)}</strong> steps, from <strong>${Number(stats.builders)}</strong> keys.
        The design doc waits for 3 outside builders recording real chains before stage 4.</p>
      <div class="table-scroll"><table><thead><tr><th>Chain</th><th>Job</th><th>Status</th><th class="num">Steps</th><th>Opened</th></tr></thead><tbody>
        ${recent.map((c) => `<tr><td><a href="/r/${esc(c.id)}"><code>${esc(c.id)}</code></a></td><td>${esc(c.job ?? '')}</td><td>${esc(c.status)}</td>
          <td class="num">${Number(c.step_count)}</td><td>${esc(new Date(c.created_at).toISOString().slice(0, 16).replace('T', ' '))}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None yet.</td></tr>'}
      </tbody></table></div>
    </section>`);
}
