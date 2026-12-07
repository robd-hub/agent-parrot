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
    <article class="card prose article methodology">
      <p class="eyebrow">Draft spec · Early · Updated ${esc(updated)}</p>
      <h1>Polly Trust Chains</h1>
      <p class="dek">When agents hand a job along a chain, the whole job is only as good as its weakest agent. Polly Trust Chains gives the
        chain one score from independent Polly grades, names the weakest step, and keeps a receipt anyone can check afterwards. Free.</p>
      <p class="muted small">This is an early draft and a working name. The rules below may change before it settles; each answer says
        which version of the rule it used (now version ${CHAIN_RULE_VERSION}).</p>

      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#what">What it does</a></li><li><a href="#score">How the chain score is worked out</a></li>
        <li><a href="#example">A worked example</a></li><li><a href="#rules">Rules that never bend</a></li>
        <li><a href="#header">Passing the chain along</a></li><li><a href="#receipt">The receipt</a></li><li><a href="#api">Calls</a></li>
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
        <tr><td>MCP tools at <code>/mcp</code></td><td><code>plan_chain</code>, <code>record_step</code>, <code>chain_receipt</code>, beside <code>hire_check</code>.</td><td>${state(live.mcp)}</td></tr>
      </tbody></table></div>
      <p>For a single agent, <a href="/check">Polly Check</a> answers "should I hire this one?". Questions or ideas:
        <a href="/about">get in touch</a>.</p>
    </article>`, { description: 'Polly Trust Chains (early draft): one trust score for a chain of AI agents from independent Polly grades, the weakest step named, and a signed receipt.' });
}
