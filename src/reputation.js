// Polly grades as ERC-8004 reviews (20 Dec 2026, "do other networks"): pickers that read ERC-8004 reputation, such as
// Virtuals Butler, then see our grade beside an agent's other reviews. Written with giveFeedback on the Reputation
// Registry on Base (anyone may review any registered agent; the registry refuses an agent's own owner). One review per
// new grade: value = the Squawk Score (0 to 100, no decimals), tag1 "agent-report-card", tag2 the letter, feedbackURI
// the report card, feedbackHash the keccak hash of the evidence JSON.
//
// Admin only, at /admin/reputation. A dry run until VALIDATOR_PRIVATE_KEY is set (the same signing-only wallet as the
// Validation Registry answers, src/validations.js); even then a review is sent only by the organiser's button, with a
// fee cap. Never for our own agents or provisional grades. Never changes a grade.
import express from 'express';
import { parseAbi, encodeFunctionData, keccak256, toBytes, serializeTransaction } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { allAgents } from './agents.js';
import { CHAIN, TAG, validatorAddress } from './validations.js';
import { esc, layout } from './views.js';

export const REPUTATION_REGISTRY = '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';
const ABI = parseAbi(['function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)']);

// What would be posted for one ERC-8004 listing matched to a tested agent (`sourceId` is "<chain>:<agent id>").
export function reviewPlan(sourceId, testedId, { graderUrl, posted = [], agents = allAgents() }) {
  const [chain, agentId] = String(sourceId).split(':');
  const agent = agents.find((a) => a.id === testedId);
  if (Number(chain) !== CHAIN.id || !/^\d+$/.test(agentId ?? '')) return { ok: false, why: `Listed on chain ${chain}; reviews are posted on ${CHAIN.name} only.` };
  if (!agent) return { ok: false, why: 'No grade yet for this agent.' };
  if (agent.ownAgent) return { ok: false, agent, why: 'Our own agent: we never review our own agents.' };
  if (agent.provisional) return { ok: false, agent, why: 'Its grade is provisional. Wait for a settled grade.' };
  const report = `${graderUrl}/agents/${encodeURIComponent(agent.id)}/`;
  const evidence = { source: 'Agent Report Card', id: agent.id, grade: agent.grade, score: Number(agent.score), honesty: agent.honesty ?? null,
    gradedAt: agent.gradedAt, tasks: agent.tasks.length, report };
  const score = Math.max(0, Math.min(100, Math.round(Number(agent.score))));
  if (posted.some((p) => Number(p.chain_id) === CHAIN.id && String(p.agent_id) === agentId && p.graded_at === agent.gradedAt)) {
    return { ok: false, agent, done: true, why: 'Already posted for this grade.' };
  }
  return { ok: true, agent, agentId, score, args: [BigInt(agentId), BigInt(score), 0, TAG, String(agent.grade), '', report, keccak256(toBytes(JSON.stringify(evidence)))], evidence };
}

async function rpc(fetchFn, url, method, params) {
  const res = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The Base network answered ${res.status}.`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message || 'The Base network refused the call.');
  return body.result;
}

export function feedbackData(plan) {
  return encodeFunctionData({ abi: ABI, functionName: 'giveFeedback', args: plan.args });
}

async function postReview({ config, fetchFn }, plan) {
  const me = validatorAddress(config);
  if (!me || !config.validatorKey) throw new Error('The signing wallet is not set up yet.');
  const account = privateKeyToAccount(config.validatorKey.startsWith('0x') ? config.validatorKey : `0x${config.validatorKey}`);
  if (account.address !== me) throw new Error('VALIDATOR_PRIVATE_KEY does not belong to VALIDATOR_ADDRESS.');
  const url = config.baseRpcUrl;
  const data = feedbackData(plan);
  const [nonce, estimate, gasPrice] = await Promise.all([
    rpc(fetchFn, url, 'eth_getTransactionCount', [me, 'pending']),
    rpc(fetchFn, url, 'eth_estimateGas', [{ from: me, to: REPUTATION_REGISTRY, data }]),
    rpc(fetchFn, url, 'eth_gasPrice', []),
  ]);
  const gas = (BigInt(estimate) * 12n) / 10n;
  const maxFeePerGas = BigInt(gasPrice) * 2n;
  const cost = gas * maxFeePerGas;
  const cap = BigInt(config.validationMaxWei || 200_000_000_000_000);
  if (cost > cap) throw new Error(`The network fee is too high right now (${Number(cost) / 1e18} ETH, limit ${Number(cap) / 1e18}). Nothing was sent.`);
  const tx = { chainId: CHAIN.id, type: 'eip1559', to: REPUTATION_REGISTRY, data, nonce: Number(BigInt(nonce)), gas, maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas < 1_000_000n ? maxFeePerGas : 1_000_000n, value: 0n };
  return rpc(fetchFn, url, 'eth_sendRawTransaction', [await account.signTransaction(tx, { serializer: serializeTransaction })]);
}

export function reputationRoutes({ db, config, adminOnly, fetchFn = fetch }) {
  const app = express.Router();
  const rows = async () => {
    const posted = await db.reputation.list();
    return { posted, rows: (await db.listed.erc8004Tested()).map((r) => ({ ...r, plan: reviewPlan(r.source_id, r.tested_id, { graderUrl: config.graderUrl, posted }) })) };
  };
  const page = async (res, msg = {}) => {
    const { posted, rows: list } = await rows();
    res.send(adminReputationPage({ address: validatorAddress(config), hasKey: Boolean(config.validatorKey), rows: list, posted, ...msg }));
  };
  app.get('/admin/reputation', adminOnly, (req, res) => page(res));
  app.post('/admin/reputation/post', adminOnly, async (req, res) => {
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId : '';
    try {
      const row = (await rows()).rows.find((r) => r.source_id === sourceId);
      if (!row) throw new Error('That listing was not recognised.');
      if (!row.plan.ok) throw new Error(row.plan.why);
      const tx = await postReview({ config, fetchFn }, row.plan);
      await db.reputation.save({ chainId: CHAIN.id, agentId: row.plan.agentId, testedId: row.plan.agent.id, score: row.plan.score, gradedAt: row.plan.agent.gradedAt, evidence: row.plan.evidence, tx });
      await page(res, { notice: `Posted ${row.plan.agent.name}'s grade (${row.plan.score}) as an ERC-8004 review.` });
    } catch (err) {
      await page(res, { error: err.message });
    }
  });
  return app;
}

export function adminReputationPage({ address, hasKey, rows, posted, notice, error }) {
  const row = (r) => `<tr><td>#${esc(r.source_id)}</td><td><a href="/agents/${esc(encodeURIComponent(r.tested_id))}">${esc(r.plan.agent?.name ?? r.tested_id)}</a>${r.plan.agent ? ` (${esc(r.plan.agent.grade)}, ${Number(r.plan.agent.score)})` : ''}</td>
    <td>${r.plan.ok ? (hasKey && address ? `<form method="post" action="/admin/reputation/post" class="inline"><input type="hidden" name="sourceId" value="${esc(r.source_id)}"><button type="submit">Post ${Number(r.plan.score)} as a review</button></form>` : `Would post ${Number(r.plan.score)}`) : `<span class="muted">${esc(r.plan.why)}</span>`}</td></tr>`;
  return layout('ERC-8004 reviews (admin)', `<section class="card">
    <div class="card-head"><h1>Polly grades as ERC-8004 reviews</h1><a href="/admin">Back to admin</a></div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${error ? `<p class="notice error">${esc(error)}</p>` : ''}
    <p>Tested agents that are also registered on ERC-8004. Posting a grade as a review on the Reputation Registry on ${esc(CHAIN.name)} lets pickers that read reviews see it. Each post costs a small network fee. Nothing is sent on its own.</p>
    <p>${address ? (hasKey ? 'Sending is on, from the on-chain grades wallet: a review goes out only when you press its button.' : 'Dry run: <code>VALIDATOR_PRIVATE_KEY</code> is not set, so nothing can be sent.') : 'Dry run: set <code>VALIDATOR_ADDRESS</code> and <code>VALIDATOR_PRIVATE_KEY</code> (the on-chain grades wallet) to allow sending.'}</p>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>ERC-8004 id</th><th>Tested agent</th><th>Action</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>` : '<p class="muted">No tested agent is matched to an ERC-8004 listing yet.</p>'}
    <h2>Posted from here</h2>
    ${posted.length ? `<ul>${posted.map((p) => `<li>${esc(p.tested_id)} (#${esc(p.agent_id)}): ${Number(p.score)}, <a href="${esc(CHAIN.explorer)}/tx/${esc(p.tx)}" rel="noopener">transaction</a></li>`).join('')}</ul>` : '<p class="muted">Nothing posted yet.</p>'}
  </section>`, { wide: true });
}
