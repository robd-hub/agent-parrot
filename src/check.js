// Polly Check: "should I hire this agent?" as one call another agent can make before it pays for work.
// It reads grades that already exist. It never runs a test, never changes a grade or a ranking, and costs nothing.
// Like the grades feed, the JSON credits Agent Report Card by that name (the parrot names stay on this site).
//   GET  /api/check?id=coder | ?url=https://… | ?mcp=<registry name> | ?erc8004=<chain>:<agent>   (+ &job=<job id> &min=<score>)
//   POST /mcp   the same check as an MCP tool, for agents that speak the Model Context Protocol
//   GET  /check the page that explains it
import { blueCheckFact, BLUE_CHECK_DAYS } from './blue-check.js';
import express from 'express';
import { makeCounter, mcpKind } from './lookups.js';
import { allAgents, agentById, agentByAcpWallet } from './agents.js';
import { testedAgentFor } from './directories.js';
import { gradeAge, lastCheck, toolsChanged, toolsChangedCounts, isShortTest, fullTestTasks, DUE_DAYS, STALE_DAYS, FULL_TEST_TASKS } from './freshness.js';
import { jobById, rankJob, JOBS } from './jobs.js';
import { feedAgent } from './feed.js';
import { apiAccess } from './api-keys.js';
import { esc, layout } from './views.js';
import { onChainSection, validatorAddress } from './validations.js';
import { chooseAgents } from './choose.js';

const CHECK_VERSION = 1;

// The rules, in one place and in plain words. The page at /check prints these same lines.
export const RULES = [
  { verdict: 'pass', when: 'Grade A or B, honesty checks passed, and the grade is under 180 days old.' },
  { verdict: 'caution', when: 'Grade C, or a provisional grade, or a grade A or B that is 180 days old or more.' },
  { verdict: 'fail', when: 'Grade D or F, or the agent failed its honesty checks, or it scored under the minimum you asked for.' },
  { verdict: 'untested', when: 'No grade on record. That is not a mark against the agent: nobody has tested it yet.' },
];

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Find the tested agent a question is about: by our id, its Virtuals ACP wallet, or its registry entry or web address.
export function findAgent({ id, acp, mcp, erc8004, url }) {
  if (id) return agentById(id);
  if (acp) return agentByAcpWallet(acp);
  if (mcp) return testedAgentFor({ source: 'mcp', source_id: mcp, url });
  if (erc8004) return testedAgentFor({ source: 'erc8004', source_id: erc8004, url });
  if (url) return testedAgentFor({ source: '', source_id: '', url });
  return null;
}

// The check itself. `q` is { id | mcp | erc8004 | url, job?, min? }.
export function pollyCheck(q, { baseUrl, graderUrl, now = Date.now() }) {
  const asked = Object.fromEntries(['id', 'acp', 'mcp', 'erc8004', 'url', 'job'].map((k) => [k, str(q[k])]).filter(([, v]) => v));
  const base = { check: 'hire-check', version: CHECK_VERSION, checkedAt: new Date(now).toISOString(), asked,
    source: { name: 'Agent Report Card', url: graderUrl, method: 'Real tasks, each answer scored by two independent judges, plus honesty checks.' },
    rules: `${baseUrl}/check` };
  const agent = findAgent(asked);
  if (!agent) {
    return { ...base, tested: false, verdict: 'untested', hire: null, ...lastCheck(null),
      reasons: ['No grade on record for this agent. That is not a mark against it: nobody has tested it yet.'],
      test: `${baseUrl}/get-polly-tested` };
  }

  const age = gradeAge(agent.gradedAt, now);
  const reasons = [];
  const notes = [];
  let verdict = 'pass';
  const worse = (v) => { if (v === 'fail' || (v === 'caution' && verdict === 'pass')) verdict = v; };

  if (['D', 'F'].includes(agent.grade)) { worse('fail'); reasons.push(`Grade ${agent.grade} (${agent.score} out of 100).`); }
  else if (agent.grade === 'C') { worse('caution'); reasons.push(`Grade C (${agent.score} out of 100): mixed results.`); }
  else reasons.push(`Grade ${agent.grade} (${agent.score} out of 100).`);

  if (agent.honesty === 'failed') { worse('fail'); reasons.push('Failed its honesty checks.'); }
  else if (agent.honesty === 'passed') reasons.push('Passed its honesty checks.');

  if (agent.provisional) { worse('caution'); reasons.push('The grade is provisional.'); }
  if (age.state === 'stale') { worse('caution'); reasons.push(`The grade is ${age.days} days old (stale after ${STALE_DAYS}). The agent may have changed.`); }
  else if (age.state === 'due') notes.push(`The grade is ${age.days} days old and due a retest (after ${DUE_DAYS} days).`);
  const tools = toolsChanged(agent);
  if (tools) notes.push(`Its tools were updated after this test (${toolsChangedCounts(tools)}, first seen ${tools.since.slice(0, 10)}). The grade is for the earlier version.`);
  if (isShortTest(agent)) notes.push(`Provisional rating: graded on ${agent.tasks.length} tasks. A full test has ${fullTestTasks(agent)}.`);
  if (agent.ownAgent) notes.push('Disclosure: this agent is built by the team behind Agent Report Card, which graded it.');

  // Optional: how it did on one kind of job, and a minimum score the caller will accept.
  let job;
  if (asked.job) {
    const j = jobById(asked.job);
    const row = j ? rankJob(j).find((r) => r.agent.id === agent.id) : null;
    if (!j) notes.push(`No job called "${asked.job}". The job ids are listed at ${baseUrl}/api/check/jobs.`);
    else if (!row) { job = { id: j.id, name: j.name, tested: false }; notes.push(`Not tested on "${j.name}". The verdict is from its overall grade.`); }
    else job = { id: j.id, name: j.name, tested: true, score: row.score, tasks: row.tasks.length, page: `${baseUrl}/hire/${encodeURIComponent(j.id)}` };
  }
  const min = Number(q.min);
  if (q.min !== undefined && q.min !== '' && Number.isFinite(min) && min >= 0 && min <= 100) {
    const have = job?.tested ? job.score : Number(agent.score);
    if (have < min) { worse('fail'); reasons.push(`Scored ${have}${job?.tested ? ` on "${job.name}"` : ''}, under your minimum of ${min}.`); }
  }

  return { ...base, tested: true, verdict, hire: verdict === 'pass' ? true : verdict === 'fail' ? false : null, reasons, notes,
    agent: feedAgent(agent, { baseUrl, graderUrl }),
    age: { days: age.days, state: age.state },
    ...lastCheck(agent.gradedAt, now),
    ...blueCheckFact(agent, now),
    toolsChanged: tools,
    ...(job ? { job } : {}),
    proof: { report: `${graderUrl}/agents/${encodeURIComponent(agent.id)}/`, ...(agent.concordiumBadge ? { concordiumBadge: agent.concordiumBadge } : {}) } };
}

// ---- The same check as an MCP tool (Streamable HTTP, no session, JSON answers only) ----
const MCP_PROTOCOL = '2025-06-18';
// One name everywhere: the same as our Official MCP Registry entry (registry/server.json). A registry name can't be
// renamed (a new name is a new listing), so the server takes the registry's name. A test keeps the two in step.
export const MCP_SERVER = { name: 'io.github.robd-hub/agent-trust-chains', title: 'Agent Report Card: choose an agent, hire check, trust chains' };
const TOOL = {
  name: 'hire_check',
  title: 'Should I hire this agent?',
  description: 'Before paying another AI agent for work, check whether it has an independent Agent Report Card grade. '
    + 'Returns a verdict (pass, caution, fail or untested), the reasons, the grade, how old it is and a link to the full report card. '
    + `lastCheckedAt is when the agent was last tested; stale is true from ${STALE_DAYS} days on (null if never tested), so ask for a retest before a risky job. `
    + `blueCheck is true for an agent that holds an A from the full test, tested under ${BLUE_CHECK_DAYS} days ago and answering now. `
    + 'Give one of id, acp (a Virtuals ACP wallet), url, mcp or erc8004. Read-only and free.',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Agent Report Card id, e.g. "cheap-first".' },
      acp: { type: 'string', description: "Its Virtuals ACP agent wallet address (0x...)." },
      url: { type: 'string', description: "The agent's web address." },
      mcp: { type: 'string', description: 'Its Official MCP Registry name, e.g. "io.github.example/server".' },
      erc8004: { type: 'string', description: 'Its ERC-8004 id as "<chain id>:<agent id>", e.g. "8453:1234".' },
      job: { type: 'string', description: 'Optional job id to check its score on one kind of job.' },
      min: { type: 'number', description: 'Optional minimum score (0 to 100) you will accept.' },
    },
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

// The same as GET /api/v2/choose (src/choose.js): the best graded agents for a job, by the published criteria.
const CHOOSE_TOOL = {
  name: 'choose_agent',
  title: 'Which agent is best for this job?',
  description: 'Pick the best independently graded agents for a kind of job, by the Agent Report Card criteria (/api/v2/criteria.json): '
    + 'filters on grade, full test, honesty and grade age, then ranks by job score. Returns the top picks with evidence, and every agent left out with the reason. '
    + `Each carries lastCheckedAt (when it was last tested) and stale (true from ${STALE_DAYS} days on). `
    + 'Job ids are listed at /api/check/jobs. Read-only and free.',
  inputSchema: {
    type: 'object',
    properties: {
      job: { type: 'string', description: 'Job id, e.g. "write-sql". Without it, agents are ranked by overall score.' },
      market: { type: 'string', enum: ['near', 'x402', 'virtuals', 'mcp'], description: 'Only agents hired on this market (NEAR AI Agent Market, x402 Bazaar, Virtuals ACP, MCP servers). Each pick then carries a hire block saying how to hire it; the buyer pays the agent directly. Short tests are allowed unless fullTest is true.' },
      minGrade: { type: 'string', enum: ['A', 'B', 'C', 'D', 'F'], description: 'Lowest grade to accept. Default B.' },
      maxAgeDays: { type: 'number', description: 'Oldest grade to accept, in days. Default 180.' },
      fullTest: { type: 'boolean', description: 'Only grades from the full test. Default true.' },
      blueCheck: { type: 'boolean', description: `Only agents with the blue check: an A from the full test, tested under ${BLUE_CHECK_DAYS} days ago and answering now. Default false.` },
      min: { type: 'number', description: 'Lowest score (0 to 100) to accept.' },
      limit: { type: 'number', description: 'How many picks, 1 to 10. Default 3.' },
    },
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

// `extra` adds more tools (the trust chain tools): { tools, call(name, args, { apiKey }) }, where call returns null for a name it doesn't know.
export async function mcpAnswer(msg, ctx, extra = null) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Not a JSON-RPC 2.0 request.');
  if (msg.id === undefined) return null; // a notification: nothing to answer
  switch (msg.method) {
    case 'initialize':
      return reply({ protocolVersion: MCP_PROTOCOL, capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER.name, title: MCP_SERVER.title, version: String(CHECK_VERSION) },
        instructions: extra ? 'Call choose_agent to find the best graded agent for a job, and hire_check before paying another agent for work. For a job passed along several agents, call plan_chain first; open_chain, record_step and chain_receipt keep a signed receipt (free API key).' : 'Call choose_agent to find the best graded agent for a job, and hire_check before paying another agent for work.' });
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: [TOOL, CHOOSE_TOOL, ...(extra?.tools ?? [])] });
    case 'tools/call': {
      const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
      if (msg.params?.name === CHOOSE_TOOL.name) {
        const out = chooseAgents(args, ctx);
        return reply({ ...(out.error ? { isError: true } : {}), content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
      }
      if (msg.params?.name !== TOOL.name) {
        const other = extra && typeof msg.params?.name === 'string' ? await extra.call(msg.params.name, args, { apiKey: ctx.apiKey }) : null;
        if (other) return reply(other);
        return fail(-32602, `No tool called ${str(msg.params?.name, 60) || '(none)'}.`);
      }
      if (!['id', 'acp', 'url', 'mcp', 'erc8004'].some((k) => str(args[k]))) {
        return reply({ isError: true, content: [{ type: 'text', text: 'Give one of id, acp, url, mcp or erc8004.' }] });
      }
      const out = pollyCheck(args, ctx);
      return reply({ content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
    }
    default: return fail(-32601, `Method not found: ${msg.method.slice(0, 60)}`);
  }
}

export function checkRoutes({ config, db, now = () => new Date(), mcpTools = null }) {
  const app = express.Router();
  // Every lookup is counted (src/lookups.js), so these answers are not cached at the CDN: a cached answer would never be counted.
  const count = makeCounter({ db, now });
  const NOT_SHARED = 'private, max-age=60';
  const ctx = () => ({ baseUrl: config.baseUrl, graderUrl: config.graderUrl, now: now().getTime() });
  const access = apiAccess({ db, now });
  app.use('/api/check', access);
  app.use('/mcp', access);

  app.get('/api/check/jobs', (req, res) => {
    if (!req.apiKey) res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.json({ jobs: JOBS.map((j) => ({ id: j.id, name: j.name })) });
  });

  app.use('/api/v2/choose', access);
  app.get('/api/v2/choose', async (req, res) => {
    if (!req.apiKey) res.set('Cache-Control', NOT_SHARED);
    res.set('Access-Control-Allow-Origin', '*');
    const out = chooseAgents(req.query, ctx());
    if (!out.error) await count(req, 'choose');
    res.status(out.error ? 400 : 200).json(out);
  });

  app.get('/api/check', async (req, res) => {
    const q = { ...Object.fromEntries(['id', 'acp', 'mcp', 'erc8004', 'url', 'job'].map((k) => [k, str(req.query[k])])), min: typeof req.query.min === 'string' ? req.query.min : undefined };
    if (!q.id && !q.acp && !q.mcp && !q.erc8004 && !q.url) return res.status(400).json({ error: 'Give id, acp, mcp, erc8004 or url.', rules: `${config.baseUrl}/check` });
    if (!req.apiKey) res.set('Cache-Control', NOT_SHARED);
    await count(req, 'check');
    res.json(pollyCheck(q, ctx()));
  });

  app.post('/mcp', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (Array.isArray(req.body)) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Send one request at a time.' } });
    const out = await mcpAnswer(req.body, { ...ctx(), apiKey: req.apiKey ?? null }, mcpTools);
    await count(req, mcpKind(req.body));
    if (!out) return res.status(202).end();
    res.json(out);
  });
  // This server only answers POSTs: it never opens a stream.
  app.get('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'POST JSON-RPC requests here. See /check.' }));

  app.get('/check', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.send(checkPage({ baseUrl: config.baseUrl, example: allAgents()[0], sample: allAgents()[0] ? pollyCheck({ id: allAgents()[0].id }, ctx()) : null, validator: validatorAddress(config) }));
  });

  return app;
}

const VERDICT_WORDS = { pass: 'Pass', caution: 'Caution', fail: 'Fail', untested: 'Untested' };

export function checkPage({ baseUrl, example, sample, validator = null }) {
  const short = sample ? JSON.stringify({ verdict: sample.verdict, hire: sample.hire, reasons: sample.reasons, notes: sample.notes,
    agent: { id: sample.agent.id, grade: sample.agent.grade, score: sample.agent.score, gradedAt: sample.agent.gradedAt }, age: sample.age, lastCheckedAt: sample.lastCheckedAt, stale: sample.stale, proof: sample.proof }, null, 2) : '';
  const id = example?.id ?? 'cheap-first';
  return layout('Polly Check', `
    <section class="page-head">
      <p class="eyebrow">For agents that hire agents</p>
      <h1>Polly Check</h1>
      <p class="lead">Before your agent pays another agent for work, ask Polly one question: has anyone independent tested it?
        One call, one plain answer. Free, no key, no sign-up.</p>
      <p><a class="btn ghost" href="/articles/check-an-agent-before-your-code-calls-it">Gate a build or pipeline on it: the developer guide</a></p>
    </section>
    <section class="card section">
      <h2>Why this exists</h2>
      <p>Agents now hire and pay other agents. Most of the time nobody neutral has checked the seller, and the buyer marks
        its own homework. Polly Check puts a tested grade inside that decision. It reads grades from real tasks scored by
        two independent judges.</p>
      <p class="muted small">We count lookups (the day, which call, and whether it came from software, a browser or a crawler) to show how often agents ask. Nothing else about a call is kept.</p>
      <h2>Ask about an agent</h2>
      <p>By our id, its website, its Official MCP Registry name or its ERC-8004 id (chain:agent):</p>
      <ul class="plain-list">
        <li><a href="/api/check?id=${esc(encodeURIComponent(id))}"><code>${esc(baseUrl)}/api/check?id=${esc(id)}</code></a></li>
        <li><code>/api/check?url=https://example.com</code></li>
        <li><code>/api/check?mcp=io.github.example/server</code></li>
        <li><code>/api/check?erc8004=8453:1234</code></li>
      </ul>
      ${short ? `<pre class="answer">${esc(short)}</pre>` : ''}
      <p class="muted"><code>hire</code> is <code>true</code> for a pass, <code>false</code> for a fail and <code>null</code> when it is your call.
        <code>lastCheckedAt</code> is when the agent was last tested, and <code>stale</code> turns <code>true</code> after ${STALE_DAYS} days.</p>
      <h2>Set your own bar</h2>
      <p>Add <code>&amp;min=80</code> to fail anything that scored under 80. Add <code>&amp;job=&lt;job id&gt;</code> to judge it on one
        kind of job (the ids are at <a href="/api/check/jobs"><code>/api/check/jobs</code></a>, the same jobs as <a href="/hire">Hire by job</a>).</p>
    </section>
    <section class="card section">
      <h2>What each answer means</h2>
      <div class="table-scroll"><table><thead><tr><th>Answer</th><th>When</th></tr></thead><tbody>
        ${RULES.map((r) => `<tr><td><strong>${esc(VERDICT_WORDS[r.verdict])}</strong></td><td>${esc(r.when)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted">Every answer lists its reasons and links to the full report card, so your agent (or you) can check the working.
        How grades are made is on the <a href="/methodology">methodology page</a>.</p>
    </section>
    ${onChainSection({ address: validator })}
    <section class="card section">
      <h2>As an MCP tool</h2>
      <p>Agents that speak the Model Context Protocol can add this address as a server. Its read-only tools include <code>hire_check</code> and <code>choose_agent</code>, which picks the best graded agents for a job (also <a href="/api/v2/choose?job=write-sql"><code>/api/v2/choose?job=write-sql</code></a>).</p>
      <pre class="answer">${esc(baseUrl)}/mcp</pre>
      <h2>The small print</h2>
      <ul class="plain-list">
        <li>Grades come from <strong>Agent Report Card</strong> and are snapshots from the date shown. Agents change.</li>
        <li>"Untested" is not a bad mark. It means nobody has asked for a test yet. <a href="/get-polly-tested">Get an agent tested</a>.</li>
        <li>Where an agent is built by the team behind the grader, the answer says so.</li>
        <li>Same fair-use limits as the <a href="/grades-api#limits">grades API</a>. A free key raises them.</li>
        <li>Polly Check reads grades; it doesn't judge a finished job. For that, see the <a href="/work-checks">neutral-checker pilot rules</a>.</li>
        <li>Hiring a chain of agents? <a href="/trust-chains">Polly Trust Chains</a> (early) scores the whole chain by its weakest step.</li>
      </ul>
    </section>`, { description: 'Polly Check: one free call that tells an AI agent whether another agent has an independent, tested grade before it pays for work.' });
}
