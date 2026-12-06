import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAbi, encodeFunctionResult, decodeFunctionData, parseTransaction, recoverTransactionAddress, keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents } from '../src/agents.js';
import { planFor, readRequests, writeResponse, VALIDATION_REGISTRY, TAG } from '../src/validations.js';

// A throwaway key that exists only in this test.
const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const account = privateKeyToAccount(KEY);
const base = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {}, baseRpcUrl: 'https://rpc.example' };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const ABI = parseAbi([
  'function validationResponse(bytes32 requestHash, uint8 response, string responseURI, bytes32 responseHash, string tag)',
  'function getValidatorRequests(address validatorAddress) view returns (bytes32[] requestHashes)',
  'function getValidationStatus(bytes32 requestHash) view returns (address validatorAddress, uint256 agentId, uint8 response, bytes32 responseHash, string tag, uint256 lastUpdate)',
]);
const ZERO = `0x${'0'.repeat(64)}`;
const hashOf = (n) => `0x${String(n).padStart(64, '0')}`;
// Cheap First is ERC-8004 #1202503 (data/listed-on.json), and it is our own agent.
const OWN_ID = 1202503n;

// A pretend Base network: `requests` maps a request hash to what the registry holds for it.
function chain(requests, { gasPrice = 10_000_000n } = {}) {
  const sent = [];
  const fetchFn = async (url, init) => {
    assert.equal(url, 'https://rpc.example');
    const { method, params } = JSON.parse(init.body);
    const ok = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { headers: { 'content-type': 'application/json' } });
    if (method === 'eth_call') {
      assert.equal(params[0].to, VALIDATION_REGISTRY);
      const { functionName, args } = decodeFunctionData({ abi: ABI, data: params[0].data });
      if (functionName === 'getValidatorRequests') return ok(encodeFunctionResult({ abi: ABI, functionName, result: Object.keys(requests) }));
      const r = requests[args[0]];
      return ok(encodeFunctionResult({ abi: ABI, functionName, result: [r.validator ?? account.address, r.agentId, r.response ?? 0, r.responseHash ?? ZERO, r.tag ?? '', r.lastUpdate ?? 0n] }));
    }
    if (method === 'eth_getTransactionCount') return ok('0x7');
    if (method === 'eth_estimateGas') return ok('0x186a0'); // 100,000
    if (method === 'eth_gasPrice') return ok(`0x${gasPrice.toString(16)}`);
    if (method === 'eth_getBalance') return ok('0x38d7ea4c68000'); // 0.001 ETH
    if (method === 'eth_sendRawTransaction') { sent.push(params[0]); return ok(`0x${'ab'.repeat(32)}`); }
    throw new Error(`unexpected ${method}`);
  };
  return { fetchFn, sent };
}

async function start(config, fetchFn) {
  const db = await connect();
  const server = createApp({ db, config, fetchFn, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  return { db, url, close: () => server.close() };
}

test('a request is matched to a tested agent only by its ERC-8004 id, and never to our own agent', () => {
  const own = planFor({ agentId: OWN_ID.toString(), answered: false }, base);
  assert.equal(own.ok, false);
  assert.match(own.why, /our own agent/);
  const unknown = planFor({ agentId: '42', answered: false }, base);
  assert.equal(unknown.ok, false);
  assert.match(unknown.why, /No grade yet/);
});

test('with no validator address nothing is read and the admin page says how to switch it on', async (t) => {
  const net = chain({});
  assert.deepEqual(await readRequests({ config: base, fetchFn: async () => { throw new Error('no calls expected'); } }), []);
  const s = await start(base, net.fetchFn);
  t.after(s.close);
  assert.equal((await fetch(`${s.url}/admin/validations`)).status, 401);
  const page = await (await fetch(`${s.url}/admin/validations`, { headers: admin })).text();
  assert.match(page, /Not set up yet/);
  assert.doesNotMatch(await (await fetch(`${s.url}/check`)).text(), /On-chain proof/);
});

test('dry run: requests are listed with what would be written, and nothing can be sent without the key', async (t) => {
  const net = chain({ [hashOf(1)]: { agentId: OWN_ID }, [hashOf(2)]: { agentId: 42n } });
  const config = { ...base, validatorAddress: account.address };
  const s = await start(config, net.fetchFn);
  t.after(s.close);
  const page = await (await fetch(`${s.url}/admin/validations`, { headers: admin })).text();
  assert.match(page, /Dry run/);
  assert.match(page, /our own agent/);
  assert.match(page, /No grade yet/);
  assert.doesNotMatch(page, /admin\/validations\/write/);
  const tried = await (await fetch(`${s.url}/admin/validations/write`, { method: 'POST', headers: { ...admin, 'content-type': 'application/x-www-form-urlencoded' }, body: `hash=${hashOf(1)}` })).text();
  assert.match(tried, /our own agent/);
  assert.equal(net.sent.length, 0);
  assert.match(await (await fetch(`${s.url}/check`)).text(), /On-chain proof/);
  assert.match(await (await fetch(`${s.url}/robots.txt`)).text(), /^Allow: \/api\/check$/m);
});

test('a signed answer carries the grade, the report link and a hash of the evidence', async () => {
  const agent = allAgents().find((a) => !a.ownAgent && !a.provisional);
  const report = `https://grader.example/agents/${agent.id}/`;
  const evidence = { source: 'Agent Report Card', id: agent.id, grade: agent.grade, score: Number(agent.score), honesty: agent.honesty, gradedAt: agent.gradedAt, tasks: agent.tasks.length, report };
  const plan = { score: Number(agent.score), responseURI: report, responseHash: keccak256(toBytes(JSON.stringify(evidence))), tag: TAG };
  const net = chain({});
  const config = { ...base, validatorAddress: account.address, validatorKey: KEY };
  const out = await writeResponse({ config, fetchFn: net.fetchFn }, hashOf(9), plan);
  assert.match(out.tx, /^0x[0-9a-f]{64}$/);
  assert.equal(net.sent.length, 1);
  const tx = parseTransaction(net.sent[0]);
  assert.equal(tx.chainId, 8453);
  assert.equal(tx.to.toLowerCase(), VALIDATION_REGISTRY.toLowerCase());
  assert.equal(tx.nonce, 7);
  assert.equal(tx.value ?? 0n, 0n);
  assert.equal(await recoverTransactionAddress({ serializedTransaction: net.sent[0] }), account.address);
  const { functionName, args } = decodeFunctionData({ abi: ABI, data: tx.data });
  assert.equal(functionName, 'validationResponse');
  assert.deepEqual(args, [hashOf(9), Number(agent.score), report, plan.responseHash, TAG]);
});

test('sending is refused when the fee is over the cap or the key is not the validator wallet', async () => {
  const plan = { score: 90, responseURI: 'https://grader.example/agents/x/', responseHash: ZERO, tag: TAG };
  const pricey = chain({}, { gasPrice: 10_000_000_000_000n });
  const config = { ...base, validatorAddress: account.address, validatorKey: KEY };
  await assert.rejects(writeResponse({ config, fetchFn: pricey.fetchFn }, hashOf(9), plan), /fee is too high/);
  assert.equal(pricey.sent.length, 0);
  const net = chain({});
  await assert.rejects(writeResponse({ config: { ...config, validatorAddress: '0x000000000000000000000000000000000000dEaD' }, fetchFn: net.fetchFn }, hashOf(9), plan), /does not belong/);
  await assert.rejects(writeResponse({ config: { ...base, validatorAddress: account.address }, fetchFn: net.fetchFn }, hashOf(9), plan), /not set up/);
  assert.equal(net.sent.length, 0);
});
