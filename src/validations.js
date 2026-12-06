// On-chain proof of a grade, through the ERC-8004 Validation Registry on Base.
//
// How the registry works (eips.ethereum.org/EIPS/eip-8004): the OWNER of an agent asks a validator to check it
// (validationRequest, they pay that gas), and only the validator they named can answer (validationResponse) with a
// score from 0 to 100 and a link to the evidence. So we can never write a grade for an agent whose owner has not asked.
//
// What this file does: reads the requests that name our validator wallet, matches each one to a tested agent by its
// ERC-8004 id, and shows the organiser what would be written. Nothing is sent on its own. A grade goes on-chain only
// when the organiser presses the button at /admin/validations, and only once VALIDATOR_PRIVATE_KEY is set in Vercel.
// It reads grades only and never changes one. We never answer for our own agents: we don't mark our own homework.
import express from 'express';
import { parseAbi, encodeFunctionData, decodeFunctionResult, keccak256, toBytes, serializeTransaction, isAddress, getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { testedAgentFor } from './directories.js';
import { esc, layout } from './views.js';

export const CHAIN = { id: 8453, name: 'Base', explorer: 'https://basescan.org' };
// The same address on every mainnet the registry is deployed to.
export const VALIDATION_REGISTRY = '0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58';
export const TAG = 'agent-report-card';
const MAX_SHOWN = 50;

const ABI = parseAbi([
  'function validationResponse(bytes32 requestHash, uint8 response, string responseURI, bytes32 responseHash, string tag)',
  'function getValidatorRequests(address validatorAddress) view returns (bytes32[] requestHashes)',
  'function getValidationStatus(bytes32 requestHash) view returns (address validatorAddress, uint256 agentId, uint8 response, bytes32 responseHash, string tag, uint256 lastUpdate)',
]);

const HASH_RE = /^0x[0-9a-f]{64}$/i;
export const validatorAddress = (config) => (isAddress(config.validatorAddress ?? '') ? getAddress(config.validatorAddress) : null);

async function rpc(fetchFn, url, method, params) {
  const res = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The Base network answered ${res.status}.`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message || 'The Base network refused the call.');
  return body.result;
}
const call = async (fetchFn, url, functionName, args) =>
  decodeFunctionResult({ abi: ABI, functionName, data: await rpc(fetchFn, url, 'eth_call', [{ to: VALIDATION_REGISTRY, data: encodeFunctionData({ abi: ABI, functionName, args }) }, 'latest']) });

// One request as the registry holds it.
export async function readRequest({ config, fetchFn = fetch }, hash) {
  const [validator, agentId, response, responseHash, tag, lastUpdate] = await call(fetchFn, config.baseRpcUrl, 'getValidationStatus', [hash]);
  return { hash, validator, agentId: agentId.toString(), response: Number(response), responseHash, tag, answered: lastUpdate > 0n, lastUpdate: Number(lastUpdate) };
}

// Every request that names our validator, newest first (the registry lists them oldest first).
export async function readRequests({ config, fetchFn = fetch }) {
  const me = validatorAddress(config);
  if (!me) return [];
  const hashes = await call(fetchFn, config.baseRpcUrl, 'getValidatorRequests', [me]);
  const latest = [...hashes].reverse().slice(0, MAX_SHOWN);
  return Promise.all(latest.map((h) => readRequest({ config, fetchFn }, h)));
}

// What we would answer to one request, or why we would not.
export function planFor(request, { graderUrl }) {
  const agent = testedAgentFor({ source: 'erc8004', source_id: `${CHAIN.id}:${request.agentId}`, url: '' });
  if (!agent) return { ok: false, why: 'No grade yet for this agent. It needs a test first.' };
  if (agent.ownAgent) return { ok: false, agent, why: 'This is our own agent. We never write our own grades on-chain.' };
  if (agent.provisional) return { ok: false, agent, why: 'Its grade is provisional. Wait for a settled grade.' };
  const report = `${graderUrl}/agents/${encodeURIComponent(agent.id)}/`;
  // The evidence is kept with the row, so anyone can hash it and compare with what is on-chain.
  const evidence = { source: 'Agent Report Card', id: agent.id, grade: agent.grade, score: Number(agent.score), honesty: agent.honesty, gradedAt: agent.gradedAt, tasks: agent.tasks.length, report };
  const responseHash = keccak256(toBytes(JSON.stringify(evidence)));
  const score = Math.max(0, Math.min(100, Math.round(Number(agent.score))));
  if (request.answered && request.response === score && request.responseHash === responseHash) return { ok: false, agent, done: true, why: 'Already on-chain with this grade.' };
  return { ok: true, agent, score, responseURI: report, responseHash, tag: TAG, evidence, update: request.answered };
}

// Send one answer. Refuses unless the key matches the public validator address and the fee is under the cap.
export async function writeResponse({ config, fetchFn = fetch }, hash, plan) {
  const me = validatorAddress(config);
  if (!me || !config.validatorKey) throw new Error('The validator wallet is not set up yet.');
  const account = privateKeyToAccount(config.validatorKey.startsWith('0x') ? config.validatorKey : `0x${config.validatorKey}`);
  if (account.address !== me) throw new Error('VALIDATOR_PRIVATE_KEY does not belong to VALIDATOR_ADDRESS.');
  const url = config.baseRpcUrl;
  const data = encodeFunctionData({ abi: ABI, functionName: 'validationResponse', args: [hash, plan.score, plan.responseURI, plan.responseHash, plan.tag] });
  const [nonce, estimate, gasPrice] = await Promise.all([
    rpc(fetchFn, url, 'eth_getTransactionCount', [me, 'pending']),
    rpc(fetchFn, url, 'eth_estimateGas', [{ from: me, to: VALIDATION_REGISTRY, data }]),
    rpc(fetchFn, url, 'eth_gasPrice', []),
  ]);
  const gas = (BigInt(estimate) * 12n) / 10n;
  const maxFeePerGas = BigInt(gasPrice) * 2n;
  const cost = gas * maxFeePerGas;
  const cap = BigInt(config.validationMaxWei || 200_000_000_000_000); // 0.0002 ETH, well above a normal Base fee
  if (cost > cap) throw new Error(`The network fee is too high right now (${Number(cost) / 1e18} ETH, limit ${Number(cap) / 1e18}). Nothing was sent.`);
  const tx = { chainId: CHAIN.id, type: 'eip1559', to: VALIDATION_REGISTRY, data, nonce: Number(BigInt(nonce)), gas, maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas < 1_000_000n ? maxFeePerGas : 1_000_000n, value: 0n };
  const signed = await account.signTransaction(tx, { serializer: serializeTransaction });
  return { tx: await rpc(fetchFn, url, 'eth_sendRawTransaction', [signed]), maxCostWei: cost.toString() };
}

export function validationRoutes({ db, config, adminOnly, fetchFn = fetch }) {
  const app = express.Router();
  const ctx = { config, fetchFn };

  const page = async (res, { notice, error } = {}) => {
    const me = validatorAddress(config);
    let rows = [];
    let readError = error;
    let balance = null;
    if (me) {
      try {
        rows = (await readRequests(ctx)).map((r) => ({ ...r, plan: planFor(r, config) }));
        balance = Number(BigInt(await rpc(fetchFn, config.baseRpcUrl, 'eth_getBalance', [me, 'latest']))) / 1e18;
      } catch (err) {
        readError = readError ?? `Could not read the registry: ${err.message}`;
      }
    }
    res.send(adminValidationsPage({ address: me, hasKey: Boolean(config.validatorKey), balance, rows, written: await db.validations.list(), notice, error: readError }));
  };

  app.get('/admin/validations', adminOnly, (req, res) => page(res));

  app.post('/admin/validations/write', adminOnly, async (req, res) => {
    const hash = typeof req.body?.hash === 'string' ? req.body.hash.toLowerCase() : '';
    if (!HASH_RE.test(hash)) return page(res, { error: 'That request was not recognised.' });
    try {
      // Read it again now, so the answer matches the registry and today's grade.
      const request = await readRequest(ctx, hash);
      if (request.validator !== validatorAddress(config)) throw new Error('That request names a different validator.');
      const plan = planFor(request, config);
      if (!plan.ok) throw new Error(plan.why);
      const sent = await writeResponse(ctx, hash, plan);
      await db.validations.save({ hash, chainId: CHAIN.id, agentId: request.agentId, testedId: plan.agent.id, score: plan.score, evidence: plan.evidence, tx: sent.tx });
      await page(res, { notice: `Sent ${plan.agent.name}'s grade (${plan.score}) to the registry. It shows as on-chain here once Base confirms it, usually within seconds.` });
    } catch (err) {
      await page(res, { error: err.message });
    }
  });

  return app;
}

const short = (h) => `${h.slice(0, 10)}…${h.slice(-6)}`;

export function adminValidationsPage({ address, hasKey, balance, rows, written, notice, error }) {
  const setup = !address
    ? `<p class="notice">Not set up yet, and nothing can be sent. To switch it on: make a new wallet used for this only, then in Vercel
        set <code>VALIDATOR_ADDRESS</code> (its public address). This page then lists requests, still without sending anything.
        To allow sending, also set <code>VALIDATOR_PRIVATE_KEY</code> and put a few cents of ETH on Base in the wallet.</p>`
    : `<p>Validator wallet: <a href="${esc(CHAIN.explorer)}/address/${esc(address)}" rel="noopener"><code>${esc(address)}</code></a>${balance === null ? '' : ` · ${esc(balance.toFixed(5))} ETH on Base`}.
        ${hasKey ? 'Sending is on: a grade goes on-chain only when you press its button.' : 'Dry run: <code>VALIDATOR_PRIVATE_KEY</code> is not set, so nothing can be sent.'}</p>`;
  const row = (r) => `<tr><td><code title="${esc(r.hash)}">${esc(short(r.hash))}</code></td><td>#${esc(r.agentId)}</td>
      <td>${r.plan.agent ? `<a href="/agents/${esc(encodeURIComponent(r.plan.agent.id))}">${esc(r.plan.agent.name)}</a> (${esc(r.plan.agent.grade)}, ${Number(r.plan.agent.score)})` : '<span class="muted">Not tested</span>'}</td>
      <td>${r.answered ? `On-chain: ${Number(r.response)}` : 'Waiting'}</td>
      <td>${r.plan.ok ? (hasKey ? `<form method="post" action="/admin/validations/write" class="inline"><input type="hidden" name="hash" value="${esc(r.hash)}">
          <button type="submit">${r.plan.update ? 'Update to' : 'Write'} ${Number(r.plan.score)} on-chain</button></form>` : `Would write ${Number(r.plan.score)}`) : `<span class="muted">${esc(r.plan.why)}</span>`}</td></tr>`;
  return layout('On-chain grades (admin)', `<section class="card">
    <div class="card-head"><h1>On-chain grades</h1><a href="/admin">Back to admin</a></div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${error ? `<p class="notice error">${esc(error)}</p>` : ''}
    <p>An agent's owner can ask the ERC-8004 Validation Registry on ${esc(CHAIN.name)} to have us check their agent. Only then can we
      answer with its grade. Each answer costs a small network fee (normally under a cent). Nothing is sent on its own.</p>
    ${setup}
    <h2>Requests that name us</h2>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Request</th><th>ERC-8004 id</th><th>Tested agent</th><th>Registry</th><th>Action</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`
    : `<p class="muted">${address ? 'No requests yet.' : 'Requests show here once the validator address is set.'}</p>`}
    <h2>Sent from here</h2>
    ${written.length ? `<div class="table-scroll"><table><thead><tr><th>When</th><th>Agent</th><th>Score</th><th>Transaction</th></tr></thead><tbody>
      ${written.map((w) => `<tr><td>${esc(new Date(w.written_at).toISOString().slice(0, 16).replace('T', ' '))}</td><td>${esc(w.tested_id)} (#${esc(w.agent_id)})</td><td>${Number(w.score)}</td>
        <td><a href="${esc(CHAIN.explorer)}/tx/${esc(w.tx)}" rel="noopener"><code>${esc(short(w.tx))}</code></a></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing sent yet.</p>'}
  </section>`, { wide: true });
}

// The public part, shown on /check once a validator address is set.
export function onChainSection({ address }) {
  if (!address) return '';
  return `<section class="card section" id="on-chain">
      <h2>On-chain proof (ERC-8004)</h2>
      <p>Is your agent registered on ERC-8004 on ${esc(CHAIN.name)} and already tested? Ask the Validation Registry to have us confirm
        its grade, and any agent can read the result straight from the chain. You send the request (a small network fee); we answer with
        the score and a link to the report card.</p>
      <ul class="plain-list">
        <li>Registry: <code>${esc(VALIDATION_REGISTRY)}</code></li>
        <li>Validator to name: <code>${esc(address)}</code></li>
        <li>Call <code>validationRequest(validator, agentId, requestURI, requestHash)</code> from the wallet that owns the agent.</li>
      </ul>
      <p class="muted">We only confirm grades that exist: <a href="/get-polly-tested">get tested</a> first. We never confirm grades for our own agents.</p>
    </section>`;
}
