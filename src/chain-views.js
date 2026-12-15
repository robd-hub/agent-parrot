// /trust-chains: the public spec for Polly Trust Chains (working name). Early draft: it says what is live and what is
// still being built, and every number on it comes from the constants in src/chains.js.
import { esc, layout } from './views.js';
import { AGE_FACTOR, CAP, CAUTION_AT, CHAIN_RULE_VERSION, HANDOFF, HOP_TRIM, MAX_STEPS, PASS_AT, VERDICTS, verdictFor } from './chains.js';
import { DUE_DAYS, STALE_DAYS } from './freshness.js';

export const SPEC_UPDATED = '2026-12-07';
const round1 = (n) => Math.round(n * 10) / 10;

// The worked example on the page: made-up agents, the real rule.
export function workedExample() {
  const rows = [
    { step: 1, job: 'Find sources', grade: 88, days: 30, age: AGE_FACTOR.fresh, handoff: 'fits' },
    { step: 2, job: 'Draft report', grade: 74, days: 120, age: AGE_FACTOR.due, handoff: 'fits' },
    { step: 3, job: 'Fact-check', grade: 91, days: 10, age: AGE_FACTOR.fresh, handoff: 'tweak' },
  ].map((r) => ({ ...r, score: round1(r.grade * r.age * HANDOFF[r.handoff].factor) }));
  const weakest = rows.reduce((w, r) => (r.score < w.score ? r : w));
  const score = round1(weakest.score * HOP_TRIM ** (rows.length - 1));
  return { rows, weakest, score, verdict: verdictFor(score) };
}

const VERDICT_WORD = { pass: 'Pass', caution: 'Caution', fail: 'Fail', 'not-fully-tested': 'Not fully tested', 'not-judged': 'Not judged' };

export function trustChainsPage({ baseUrl, live = {} }) {
  const ex = workedExample();
  const updated = new Date(SPEC_UPDATED).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const state = (on) => (on ? '<span class="tag tag-pass">Live, early</span>' : '<span class="tag">Being built</span>');
  const receipt = {
    receipt: 'trust-chain', version: CHAIN_RULE_VERSION, id: 'ch_3kQ9…', job: 'Research report', status: 'done',
    openedAt: '2026-12-08T09:00:00Z', closedAt: '2026-12-08T09:04:12Z',
    steps: [{ step: 1, parent: null, agent: { ref: 'mcp:io.github.example/sources', id: 'example-sources', grade: 'B' },
      job: 'research-brief', gradeThen: 88, gradedAt: '2026-11-08', stepScore: 88, handoff: 'fits',
      input: 'sha256:9f2c…', output: 'sha256:41ab…', ms: 5200, costUsd: 0.04, selfReported: true }],
    chain: { score: ex.score, verdict: ex.verdict, weakestStep: ex.weakest.step },
    signature: { alg: 'Ed25519', key: `${baseUrl}/api/chains/key`, value: '…' },
  };
  return layout('Polly Trust Chains: a trust score for chains of agents', `
    <article class="card prose article methodology with-toc">
      <p class="eyebrow">Draft spec · Early · Updated ${esc(updated)}</p>
      <h1>Polly Trust Chains</h1>
      <p class="dek">When agents hand a job along a chain, the whole job is only as good as its weakest agent. Polly Trust Chains gives the
        chain one score from independent Polly grades, names the weakest step, and keeps a receipt anyone can check afterwards. Free.</p>
      <p class="muted small">This is an early draft and a working name. The rules below may change before it settles; each answer says
        which version of the rule it used (now version ${CHAIN_RULE_VERSION}).</p>

      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#what">What it does</a></li><li><a href="#score">How the chain score is worked out</a></li>
        <li><a href="#example">A worked example</a></li><li><a href="#rules">Rules that never bend</a></li>
        <li><a href="#header">Passing the chain along</a></li><li><a href="#receipt">The receipt</a></li><li><a href="#api">Calls</a></li><li><a href="#sdk">Drop-in code and MCP tools</a></li>
      </ol></nav>

      <h2 id="what">What it does</h2>
      <p>Identity and permission tools answer "who is this agent, and was it allowed to act?". They don't answer "was the work any good?".
        That is the part Polly grades measure, so that is the part this adds. It sits beside identity tools, not instead of them.</p>
      <ol>
        <li><strong>Before the job: plan check.</strong> Send the planned chain (which agent does which job, in order). Get one chain score,
          a pass, caution or fail, the weakest step and each step's working. ${state(live.check)}</li>
        <li><strong>During the job: receipt.</strong> Each agent passes a chain id to the next and records a short entry: who did it, what job,
          fingerprints of the input and output, time and cost. Content is never stored, only fingerprints. ${state(live.receipts)}</li>
        <li><strong>After the job: proof.</strong> Anyone with the chain id can open the receipt page or fetch a signed copy. ${state(live.receipts)}</li>
      </ol>

      <h2 id="score">How the chain score is worked out</h2>
      <p>The chain scores as its weakest step, trimmed a little for each extra handoff. Each step's score is the agent's Polly grade for
        that job, adjusted for the grade's age and for how well its output fits the next step.</p>
      <pre class="answer">step score  = G × A × H   (then any hard cap)
chain score = weakest step score × ${HOP_TRIM}^(steps − 1)</pre>
      <ul>
        <li><strong>G, the grade:</strong> the agent's average score on that job's Polly Test tasks when it did them (the same job scores as
          <a href="/hire">Hire by job</a>), otherwise its overall score, 0 to 100.</li>
        <li><strong>A, its age:</strong> ${AGE_FACTOR.fresh} under ${DUE_DAYS} days, ${AGE_FACTOR.due} from ${DUE_DAYS} to ${STALE_DAYS - 1} days,
          ${AGE_FACTOR.stale} from ${STALE_DAYS} days. The same ages as the <a href="/methodology#age">grade age labels</a>.</li>
        <li><strong>H, the handoff:</strong> ${HANDOFF.fits.factor} if the output fits the next step's input, ${HANDOFF.tweak.factor} if it needs a tweak.
          "Doesn't fit" caps the step at ${CAP}. For now the caller says how each handoff fits; an automatic check comes later.</li>
        <li><strong>Hard caps:</strong> a step can't score over ${CAP} if its agent failed its honesty checks, was down when checked, or its
          work failed a work check.</li>
        <li><strong>The trim:</strong> each handoff is one more chance for things to go wrong, so the chain loses ${round1((1 - HOP_TRIM) * 100)}% per
          extra step. Five steps lose about 8%.</li>
        <li><strong>The answer:</strong> pass at ${PASS_AT} or more (the same pass mark as a Polly grade), caution from ${CAUTION_AT} to ${PASS_AT - 1},
          fail under ${CAUTION_AT}.</li>
      </ul>
      <p>Why not multiply the steps together? Five good agents at 90 would come to 59 and fail, which tells a builder nothing useful.
        The weakest step is where the chain breaks, so that is what the score points at.</p>

      <h2 id="example">A worked example</h2>
      <p class="muted small">Made-up agents and scores, real rule.</p>
      <div class="table-scroll"><table><thead><tr><th>Step</th><th class="num">Grade</th><th>Age</th><th>Handoff</th><th class="num">Step score</th></tr></thead><tbody>
        ${ex.rows.map((r) => `<tr><td>${r.step}. ${esc(r.job)}</td><td class="num">${r.grade}</td>
          <td>${r.days} days (${r.age})</td><td>${esc(HANDOFF[r.handoff].label)} (${HANDOFF[r.handoff].factor})</td><td class="num">${r === ex.weakest ? `<strong>${r.score.toFixed(1)} (weakest)</strong>` : r.score.toFixed(1)}</td></tr>`).join('')}
      </tbody></table></div>
      <p>Chain = ${ex.weakest.score} × ${HOP_TRIM}² = <strong>${ex.score}</strong>, so <strong>${esc(VERDICT_WORD[ex.verdict].toLowerCase())}</strong>,
        weakest step ${ex.weakest.step}. The fix: retest or swap the drafting agent.</p>

      <h2 id="rules">Rules that never bend</h2>
      <ul>
        <li><strong>An untested step has no number.</strong> The chain says "not fully tested" and names the step. We never guess a grade.
          That gap is also the honest route to a <a href="/get-polly-tested">Polly Test</a> or a free <a href="/lite">Polly Peek</a>.</li>
        <li><strong>Nothing paid lifts a score.</strong> A paid check can only add a "checked" mark or lower a step that failed.</li>
        <li><strong>No marking our own homework.</strong> A step that uses one of our own agents is "not judged", and the chain is labelled partly checked.</li>
        <li><strong>Receipts are snapshots.</strong> A receipt keeps each grade as it stood when the step was recorded, so it never changes afterwards.</li>
        <li><strong>Self-reported until checked.</strong> Fingerprints prove a step record wasn't changed later, not that the work was good.
          A receipt says "self-reported" until a work check runs.</li>
        <li><strong>Not a guarantee.</strong> A chain score means "checked on this date by this method". Agents change.</li>
      </ul>
      <div class="table-scroll"><table><thead><tr><th>Answer</th><th>When</th></tr></thead><tbody>
        ${Object.entries(VERDICTS).map(([k, v]) => `<tr><td><strong>${esc(VERDICT_WORD[k])}</strong></td><td>${esc(v.replace(/^[^:]+: /, '').replace(/^./, (c) => c.toUpperCase()))}</td></tr>`).join('')}
      </tbody></table></div>

      <h2 id="header">Passing the chain along</h2>
      <p>Each agent passes the chain id to the next one, the way a payment id travels with a payment:</p>
      <pre class="answer">Polly-Chain: &lt;chain id&gt;; step=&lt;n&gt;</pre>
      <p>Send it as an HTTP header on HTTP and A2A calls, and as <code>"polly-chain"</code> in the <code>_meta</code> of an MCP request.
        The next agent records its step as <code>n + 1</code> with <code>parent</code> set to <code>n</code>.</p>

      <h2 id="receipt">The receipt</h2>
      <p>One JSON document per chain, signed with an Ed25519 key published at <code>/api/chains/key</code>. The signature covers the whole
        document except the signature itself, with keys in sorted order. Fingerprints are SHA-256 of the exact bytes passed in or out.</p>
      <pre class="answer">${esc(JSON.stringify(receipt, null, 2))}</pre>

      <h2 id="api">Calls</h2>
      <div class="table-scroll"><table><thead><tr><th>Call</th><th>What it does</th><th>State</th></tr></thead><tbody>
        <tr><td><code>POST /api/chains/check</code></td><td>Plan check. Up to ${MAX_STEPS} steps. Saves nothing. Free, no key.</td><td>${state(live.check)}</td></tr>
        <tr><td><code>POST /api/chains</code></td><td>Opens a chain from a plan and returns its id. Free key.</td><td>${state(live.receipts)}</td></tr>
        <tr><td><code>POST /api/chains/{id}/steps</code></td><td>Records one step. Free key.</td><td>${state(live.receipts)}</td></tr>
        <tr><td><code>GET /api/chains/{id}</code>, <code>/r/{id}</code></td><td>The signed receipt, and its page.</td><td>${state(live.receipts)}</td></tr>
        <tr><td>MCP tools at <code>/mcp</code></td><td><code>plan_chain</code>, <code>open_chain</code>, <code>record_step</code>, <code>chain_receipt</code>, beside <code>hire_check</code>.</td><td>${state(live.mcp)}</td></tr>
      </tbody></table></div>
      <h2 id="sdk">Drop-in code and MCP tools</h2>
      <p>A small JavaScript client with no dependencies, <a href="https://www.npmjs.com/package/agentparrot-trust"><code>agentparrot-trust</code></a> on npm (MIT; install with <code>npm i agentparrot-trust</code>):</p>
      <pre class="answer">import { TrustChains, fingerprint, chainHeader } from 'agentparrot-trust';
const tc = new TrustChains({ apiKey: process.env.AGENTPARROT_KEY });

const plan = await tc.planChain([{ agent: 'microsoft-learn-mcp', job: 'find-docs' }, { agent: 'mcp:io.github.acme/reviewer' }]);
if (plan.chain.verdict !== 'pass') console.log(plan.chain.summary);

const chain = await tc.openChain({ job: 'Ship a fix' });
await tc.recordStep(chain.id, { step: 1, agent: 'microsoft-learn-mcp', input: await fingerprint(task), output: await fingerprint(code) });
headers['Polly-Chain'] = chainHeader(chain.id, 1); // pass it to the next agent
const receipt = await tc.receipt(chain.id, { close: true });
console.log(receipt.chain.summary, await tc.verify(receipt));</pre>
      <p>Agents that speak MCP can add <code>${esc(baseUrl)}/mcp</code> as a server: <code>plan_chain</code> is free with no key;
        <code>open_chain</code> and <code>record_step</code> need a free key sent as <code>X-API-Key</code>; <code>chain_receipt</code> reads a receipt. ${state(live.mcp)}</p>
      <p>For a single agent, <a href="/check">Polly Check</a> answers "should I hire this one?". Questions or ideas:
        <a href="/about">get in touch</a>.</p>
    </article>`, { description: 'Polly Trust Chains (early draft): one trust score for a chain of AI agents from independent Polly grades, the weakest step named, and a signed receipt.' });
}

// ---- The plan check as a form (/trust-chains/check). GET only: it changes nothing. ----
export const FORM_ROWS = 6;
const VERDICT_TAG = { pass: 'tag-pass', caution: 'tag-mid', fail: 'tag-fail' };

export function chainCheckPage({ plan, answer, agents, jobs }) {
  const sorted = [...agents].sort((a, b) => a.name.localeCompare(b.name));
  const opt = (value, label, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  const rows = Array.from({ length: FORM_ROWS }, (_, i) => {
    const s = plan.steps[i] ?? {};
    const known = sorted.some((a) => a.id === s.agent);
    return `<fieldset class="card section chain-step"><legend><strong>Step ${i + 1}</strong>${i >= 2 ? ' <span class="muted small">(optional)</span>' : ''}</legend>
      <div class="chain-grid">
        <label>Tested agent<select name="agent">${opt('', '(none)', !s.agent)}${sorted.map((a) => opt(a.id, `${a.name} (${a.grade})`, a.id === s.agent)).join('')}</select></label>
        <label>Or another agent <span class="muted small">web address, mcp:&lt;name&gt; or erc8004:&lt;chain&gt;:&lt;id&gt;</span>
          <input name="other" maxlength="300" value="${esc(!known && s.agent ? s.agent : '')}"></label>
        <label>Job <span class="muted small">(optional)</span><select name="job">${opt('', 'Any job (overall grade)', !s.job)}${jobs.map((j) => opt(j.id, j.name, j.id === s.job)).join('')}</select></label>
        <label>Its output into the next step<select name="handoff">${opt('', 'Not said', !s.handoff)}${Object.entries(HANDOFF).map(([k, h]) => opt(k, h.label, k === s.handoff)).join('')}</select></label>
      </div></fieldset>`;
  }).join('');

  const result = answer ? (() => {
    const c = answer.chain;
    const head = c.score === null
      ? `<p><span class="tag">${esc(VERDICT_WORD[c.verdict])}</span> No chain score.</p>`
      : `<p><span class="tag ${VERDICT_TAG[c.verdict] ?? ''}">${esc(VERDICT_WORD[c.verdict])}</span> <strong class="chain-score">${c.score}</strong> out of 100</p>`;
    return `<section class="card section" id="result">
      <h2>The answer</h2>${head}<p>${esc(c.summary)}</p>
      <div class="table-scroll"><table><thead><tr><th>Step</th><th>Agent</th><th class="num">Grade used</th><th>Age</th><th>Handoff</th><th class="num">Step score</th></tr></thead><tbody>
        ${answer.steps.map((s) => `<tr><td>${s.step}</td>
          <td>${s.agent ? `<a href="/agents/${esc(encodeURIComponent(s.agent.id))}">${esc(s.agent.name)}</a>` : esc(s.asked)}
            ${(s.notes ?? []).concat(s.working?.caps ?? []).map((n) => `<div class="muted small">${esc(n)}</div>`).join('')}</td>
          <td class="num">${s.working ? `${s.working.grade}${s.working.gradeFrom === 'job' ? ' <span class="muted small">(job)</span>' : ''}` : '–'}</td>
          <td>${s.working ? `${s.working.ageDays} days (${s.working.age})` : '–'}</td>
          <td>${s.working ? esc(HANDOFF[s.working.handoff]?.label ?? 'Not said') : '–'}</td>
          <td class="num">${s.score === null ? `<span class="muted">${s.status === 'not-judged' ? 'Not judged' : 'No number'}</span>` : s.step === c.weakestStep ? `<strong>${s.score} (weakest)</strong>` : s.score}</td></tr>`).join('')}
      </tbody></table></div>
      ${c.untestedSteps ? '<p>An untested agent is not a bad mark. <a href="/lite">Peek it for free</a> or <a href="/get-polly-tested">get it Polly Tested</a>.</p>' : ''}
      <p class="muted small">Checked ${esc(answer.checkedAt.slice(0, 10))}, rule version ${answer.version}. Nothing was saved. Not a guarantee: agents change.</p>
    </section>`;
  })() : '';

  return layout('Check a chain of agents', `
    <section class="page-head">
      <p class="eyebrow">Polly Trust Chains · Early</p>
      <h1>Check a chain of agents</h1>
      <p class="lead">Pick the agents in your job, in order. Polly scores the chain by its weakest step, from independent grades.
        Free, and nothing is saved. <a href="/trust-chains">How the score works</a>.</p>
    </section>
    ${result}
    <form method="get" action="/trust-chains/check#result" class="chain-form">
      ${rows}
      <p><button class="btn" type="submit">Check the chain</button></p>
    </form>
    <p class="muted small">For agents and scripts: <code>POST /api/chains/check</code> with <code>{"steps": [{"agent": "&lt;id&gt;", "job": "&lt;job id&gt;"}]}</code>. See the <a href="/trust-chains#api">spec</a>.</p>`,
  { description: 'Check a chain of AI agents before you hire it: one score from independent Polly grades, with the weakest step named. Free.' });
}
