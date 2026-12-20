// Looking up a grade by Virtuals ACP wallet (?acp=), for the grader's "check an agent's Polly grade" offering on Virtuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents, agentByAcpWallet } from '../src/agents.js';
import { pollyCheck } from '../src/check.js';

const config = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const WALLET = '0x7E23593F2b56B63fB8ab3B8FbB0BFf4cB5B39607';
const OTHER = '0x0000000000000000000000000000000000000001';

// Gives one tested agent a Virtuals wallet for the length of a test, as sync-grades would.
function withWallet(fn) {
  const a = allAgents().find((x) => !x.ownAgent) ?? allAgents()[0];
  a.acpWallet = WALLET.toLowerCase();
  return Promise.resolve(fn(a)).finally(() => { delete a.acpWallet; });
}

async function start() {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => { const r = await fetch(base + path); return { status: r.status, body: await r.json() }; };
  const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  return { get, post, close: () => server.close() };
}

test('agentByAcpWallet matches a wallet in any case and refuses anything that is not one', () => withWallet((a) => {
  assert.equal(agentByAcpWallet(WALLET)?.id, a.id);
  assert.equal(agentByAcpWallet(` ${WALLET.toUpperCase().replace('0X', '0x')} `)?.id, a.id);
  assert.equal(agentByAcpWallet(OTHER), null);
  assert.equal(agentByAcpWallet('0x123'), null);
  assert.equal(agentByAcpWallet(undefined), null);
}));

test('the hire check finds a tested Virtuals agent by wallet, and an unknown wallet is untested', () => withWallet((a) => {
  const out = pollyCheck({ acp: WALLET }, { baseUrl: config.baseUrl, graderUrl: config.graderUrl, now: Date.parse(a.gradedAt) });
  assert.equal(out.tested, true);
  assert.equal(out.agent.id, a.id);
  assert.equal(out.asked.acp, WALLET);
  const none = pollyCheck({ acp: OTHER }, { baseUrl: config.baseUrl, graderUrl: config.graderUrl });
  assert.equal(none.verdict, 'untested');
}));

test('GET /api/check, /api/v2/grades/lookup and the hire_check tool take acp', async () => {
  const app = await start();
  try {
    await withWallet(async (a) => {
      const check = await app.get(`/api/check?acp=${WALLET}`);
      assert.equal(check.status, 200);
      assert.equal(check.body.agent.id, a.id);
      const lookup = await app.get(`/api/v2/grades/lookup?acp=${WALLET}`);
      assert.equal(lookup.body.graded, true);
      assert.equal(lookup.body.agent.id, a.id);
      const tool = await app.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'hire_check', arguments: { acp: WALLET } } });
      assert.equal(tool.body.result.structuredContent.agent.id, a.id);
    });
    const unknown = await app.get(`/api/check?acp=${OTHER}`);
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.verdict, 'untested');
    assert.equal((await app.get(`/api/v2/grades/lookup?acp=${OTHER}`)).body.graded, false);
    const list = await app.post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.ok(list.body.result.tools.find((t) => t.name === 'hire_check').inputSchema.properties.acp);
  } finally {
    app.close();
  }
});
