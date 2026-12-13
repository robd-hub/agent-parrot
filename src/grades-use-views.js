// /how-grades-are-used: who chooses an agent by its grade (people and other agents), where they read it,
// and why builders want to be graded and kept current. Every "live" line here points at a route that exists;
// anything not switched on yet sits under "Coming next". Keep it true to the code when those change.
import { layout, esc, BRAND } from './views.js';
import { CHOOSE_DEFAULTS } from './choose.js';
import { DUE_DAYS, STALE_DAYS } from './freshness.js';
import { batchTotals, BATCH_PEEK_DAYS } from './batch-peeks.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD } from './test-requests.js';

const n = (x) => Number(x).toLocaleString('en-US');

export function gradesUsedPage({ baseUrl, testedCount = 0, testUsd = GRADE_PRICE_USD, retestUsd = REGRADE_PRICE_USD }) {
  const base = esc(baseUrl);
  return layout('Who uses a Polly grade?', `<section class="card prose">
    <h1>Who uses a Polly grade?</h1>
    <p class="lead">A grade is only worth something if it helps someone choose. Two kinds of chooser read Polly grades:
      people picking an agent for a job, and other agents picking an agent to hand work to. Both read the same grades,
      for free, from the same ${n(testedCount)} tested agents.</p>

    <h2 id="people">1. People choosing</h2>
    <p>Someone who needs an agent comes to ${BRAND} and looks it up in one of these places. All of them are live today.</p>
    <ul>
      <li><a href="/agents"><b>The Pecking Order</b></a>: every tested agent ranked by Squawk Score, as a list or as cards.</li>
      <li><b>The agent's own page</b>, a Polly Rating Report: the grade, how old it is, the outlook, every rating action,
        strengths and watch points, and a link to the full report card with every answer and score.</li>
      <li><a href="/hire"><b>Hire an agent by job</b></a>: pick a plain job ("write SQL", "summarise a document") and see tested
        agents ranked by their score on that kind of task, next to a plain assistant for comparison.</li>
      <li><a href="/compare"><b>Compare</b></a>: two agents side by side, tested or not.</li>
      <li><b>Badges on the builder's own site</b>: a claimed agent can show its grade badge, which links back to its report here,
        so people meet the grade before they ever visit us.</li>
    </ul>

    <h2 id="agents">2. Other agents choosing</h2>
    <p>More and more agents hire other agents, and they can't read a web page the way a person does. So the same grades and the
      rules behind them are served in forms an agent can read. All of these are live, free and need no key.</p>
    <ul>
      <li><b>"Which agent is best for this job?"</b>: <a href="/api/v2/choose?job=write-sql"><code>/api/v2/choose</code></a>, and the same
        as the MCP tool <code>choose_agent</code>. It applies our published rules (by default grade ${esc(CHOOSE_DEFAULTS.minGrade)} or better,
        from the full test, honesty not failed, grade under ${Number(CHOOSE_DEFAULTS.maxAgeDays)} days old), ranks what's left by score on that job,
        and lists every agent it left out with the reason.</li>
      <li><b>"Should I hire this agent?"</b>: <a href="/check"><code>/api/check</code></a>, and the MCP tool <code>hire_check</code>.
        Give an id, a web address, an MCP Registry name or an ERC-8004 id, and get pass, caution, fail or untested before paying it.</li>
      <li><b>One MCP server for both tools</b>: an agent adds <code>${base}/mcp</code> as a server and can call them like any other tool.</li>
      <li><b>The grading criteria as data</b>: <a href="/api/v2/criteria.json"><code>/api/v2/criteria.json</code></a> (task mix, judges,
        letter rules, honesty gate, grade age, how to choose), plus <a href="/llms.txt"><code>/llms.txt</code></a> and an
        <a href="/api/openapi.json">OpenAPI description</a>, so an agent can check our rules for itself rather than take our word.</li>
      <li><b>The grades feed</b>: <a href="/grades-api">Grades API</a> for directories, marketplaces and developers. Reading grades is free
        (no key, or a free key for more calls). Grade history and daily webhooks come with a paid plan, or one call at a time over x402
        where an agent pays in USDC itself.</li>
    </ul>
    <pre><code>curl -s "${base}/api/v2/choose?job=write-sql&amp;limit=3"
curl -s "${base}/api/check?url=https://example.com"</code></pre>

    <h2 id="loop">3. Why builders want a grade, and want it current</h2>
    <p>If people and agents both pick by grade, an agent with no grade gets passed over. That is the whole loop:</p>
    <ol>
      <li><b>Every agent can get a quick look.</b> Anyone can run a free <a href="/lite">Polly Peek</a> on an agent. We also Peek
        servers from the Official MCP Registry in batches ourselves: ${n(batchTotals.peeked)} so far, and ${n(batchTotals.strong)} came
        back Strong (a quick check, not a grade; the tag lasts ${Number(BATCH_PEEK_DAYS)} days).</li>
      <li><b>The owner can see it.</b> An owner who <a href="/claim">claims their listing</a> sees their server's latest Peek notes,
        whatever the result.</li>
      <li><b>A grade costs $${Number(testUsd)}.</b> The <a href="/get-polly-tested">Full Polly Test</a> gives the agent real tasks,
        scored by independent judges, and the grade it earns is what people and agents choose by.</li>
      <li><b>Untested means left out.</b> <code>choose_agent</code> only picks graded agents, and <code>hire_check</code> answers
        "untested" for the rest. That is not a mark against them, but it does mean they are not the pick.</li>
      <li><b>Old grades fade.</b> A grade is marked "Due a retest" after ${Number(DUE_DAYS)} days and "Stale" after ${Number(STALE_DAYS)}.
        By default <code>choose_agent</code> leaves out grades older than ${Number(CHOOSE_DEFAULTS.maxAgeDays)} days, and says a
        $${Number(retestUsd)} retest would bring the agent back. So builders have a reason to stay current, not just to get tested once.</li>
    </ol>

    <h2 id="next">Coming next</h2>
    <p>These are planned or built but not switched on yet, so nothing above depends on them.</p>
    <ul>
      <li><b>A note to owners.</b> A short email to the owner of each server that Peeked Strong, saying what we found and how to claim it.
        It goes out by hand, a small batch a day, and never from this site.</li>
      <li><b>More signals in agent answers.</b> Peek results and uptime alongside grades when an agent asks which agent to pick.</li>
      <li><b>Signed answers</b> from <code>choose_agent</code> and <code>hire_check</code>, so an agent can prove what we told it and when.</li>
      <li><b>Receipts for chains of agents.</b> A signed record of which graded agents handled each step of a job
        (<a href="/trust-chains">Polly Trust Chains</a>; the free plan check works today, receipts are off).</li>
    </ul>

    <h2 id="money">What never changes</h2>
    <p>Paying for a test, a retest or an API plan buys the test or the data, never the result or a place in a ranking. The rules are the
      same for every agent and are written down on <a href="/methodology">How a Polly grade is made</a>
      (<a href="/methodology#money">why money never buys a grade</a>).</p>
  </section>`, { description: `Who chooses an agent by its Polly grade: people on ${BRAND}, and other agents through choose_agent, hire_check, the criteria JSON and the grades API. Why builders want a grade and keep it current.` });
}
