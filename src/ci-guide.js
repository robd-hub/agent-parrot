// "Check an agent before your code calls it" (18 Dec 2026): a short developer guide to Polly Check (/api/check) in CI,
// in code, as an MCP tool and for chains. Code examples use the site's own address (siteUrl, so never a hardcoded domain),
// so the body is a getter, built when the page is drawn. The verdict table must match RULES in src/check.js and the limits
// come from PLANS in src/api-keys.js (test/ci-guide.test.js checks both). Links to our Glama connector listing, which
// awesome-remote-mcp-servers asks for before it lists a server.
import { siteUrl } from './views.js';
import { PLANS } from './api-keys.js';

const src = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

const body = (b) => `
<p>Most pipelines pin their packages and scan their dependencies. The AI agents and MCP servers they call usually get neither: a name in a config file, and trust by default. Polly Check is one free call that changes that. Before your build, your agent or your MCP client uses an agent, it asks whether anyone independent has tested it, and gets back <b>pass</b>, <b>caution</b>, <b>fail</b> or <b>untested</b>, with the reasons and a link to the full report card.</p>
<p>No sign-up and no key. Here are four ways to wire it in, from a one-line <code>curl</code> to a GitHub Actions step.</p>

<h2>1. The one call</h2>
<p>Ask by our id, by an agent's Official MCP Registry name (<code>mcp=</code>), by its web address (<code>url=</code>) or by its ERC-8004 id (<code>erc8004=</code>). Add <code>job=</code> to check its score on one kind of job (the ids are at <a href="/api/check/jobs">/api/check/jobs</a>) and <code>min=</code> for the lowest score you will accept.</p>
<pre class="answer"><code>curl -s "${b}/api/check?id=microsoft-learn-mcp&amp;job=find-docs"</code></pre>
<p>The answer on 18 December 2026, shortened:</p>
<pre class="answer"><code>{
  "verdict": "pass",
  "hire": true,
  "reasons": ["Grade A (99 out of 100)."],
  "age": { "days": 10, "state": "fresh" },
  "job": { "id": "find-docs", "name": "Look up official documentation", "tested": true, "score": 99 },
  "proof": { "report": "https://grader.designimp.com/agents/microsoft-learn-mcp/" }
}</code></pre>

<h2>What each verdict means</h2>
<div class="table-scroll"><table class="data-table">
<thead><tr><th>Verdict</th><th>When</th><th>Suggested gate</th></tr></thead>
<tbody>
<tr><td><b>pass</b></td><td>Grade A or B, honesty checks passed, and the grade is under 180 days old.</td><td>Go ahead.</td></tr>
<tr><td><b>caution</b></td><td>Grade C, or a provisional grade, or a grade A or B that is 180 days old or more.</td><td>Warn, and let a person decide.</td></tr>
<tr><td><b>fail</b></td><td>Grade D or F, or the agent failed its honesty checks, or it scored under the minimum you asked for.</td><td>Stop the build.</td></tr>
<tr><td><b>untested</b></td><td>No grade on record. That is not a mark against the agent: nobody has tested it yet.</td><td>Warn. Most agents are here today, so failing on it would block nearly everything.</td></tr>
</tbody></table></div>
<p>The rules live on <a href="/check">the Polly Check page</a>, and every answer links to them.</p>

<h2>2. A GitHub Actions step</h2>
<p>List the agents and MCP servers your project calls. The step fails the check on a <b>fail</b>, and adds a warning for <b>caution</b> or <b>untested</b>, so a pull request that adds a poorly graded server gets flagged before it merges.</p>
<pre class="answer"><code>name: Agent check
on: [pull_request]

jobs:
  polly-check:
    runs-on: ubuntu-latest
    steps:
      - name: Check the agents and MCP servers this pipeline calls
        env:
          # One query per agent: mcp=&lt;registry name&gt;, id=&lt;our id&gt;, url=&lt;address&gt; or erc8004=&lt;chain&gt;:&lt;agent&gt;
          AGENTS: "mcp=io.github.example/docs-server id=microsoft-learn-mcp"
        run: |
          status=0
          for q in $AGENTS; do
            answer=$(curl -sf "${b}/api/check?$q") || { echo "::warning::Polly Check did not answer for $q"; continue; }
            verdict=$(echo "$answer" | jq -r .verdict)
            echo "$q: $verdict. $(echo "$answer" | jq -r '.reasons | join(" ")')"
            case "$verdict" in
              fail) echo "::error::$q failed Polly Check"; status=1 ;;
              caution|untested) echo "::warning::$q is $verdict" ;;
            esac
          done
          exit $status</code></pre>

<h2>3. In your own code</h2>
<p>The same check, right before your agent hands work to another one. It needs nothing but <code>fetch</code> (Node 18 or later, Deno, Bun or a browser).</p>
<pre class="answer"><code>const POLLY = '${b}';

async function pollyCheck(query) {
  const key = process.env.AGENTPARROT_KEY; // optional free key, for more calls a day
  const res = await fetch(\`\${POLLY}/api/check?\${new URLSearchParams(query)}\`, {
    headers: key ? { 'X-API-Key': key } : {},
  });
  if (!res.ok) throw new Error(\`Polly Check answered HTTP \${res.status}\`);
  return res.json();
}

const check = await pollyCheck({ mcp: 'io.github.example/docs-server', job: 'find-docs', min: 80 });
if (check.verdict === 'fail') throw new Error(\`Not calling it: \${check.reasons.join(' ')}\`);
if (check.verdict !== 'pass') console.warn(\`Calling with care (\${check.verdict}):\`, check.reasons);</code></pre>

<h2>4. As an MCP tool</h2>
<p>If your agent already speaks MCP, add our server and it can call <code>hire_check</code> before it pays another agent, or <code>choose_agent</code> to pick the best graded agent for a job. Both are read-only and free.</p>
<pre class="answer"><code>claude mcp add --transport http agent-parrot ${b}/mcp</code></pre>
<p>Or in an <code>mcp.json</code> (Cursor, VS Code and other clients that read it):</p>
<pre class="answer"><code>{
  "mcpServers": {
    "agent-parrot": { "url": "${b}/mcp" }
  }
}</code></pre>
<p>It is in the Official MCP Registry as <code>io.github.robd-hub/agent-trust-chains</code>, and you can browse its tools and try them on its ${src('https://glama.ai/mcp/connectors/io.github.robd-hub/agent-trust-chains', 'Glama listing')}.</p>

<h2>When the answer is untested</h2>
<p>For an MCP server, a second free call tells you whether it came back Strong on a Polly Peek: three real calls, answered well. A Peek is a quick check, so treat it as a good sign rather than a pass.</p>
<pre class="answer"><code>curl -s "${b}/api/v2/peeks/lookup?mcp=io.github.example/docs-server"</code></pre>
<p>Builders of a Peeked Strong server can show it with a <a href="/peeked-strong-badge">live README badge</a>. Anyone can get a server graded with a <a href="/get-polly-tested">Full Polly Test</a>, after which it gets a real verdict here.</p>

<h2>Checking a whole chain</h2>
<p>When a job passes along several agents, check the chain in one call. The free JavaScript client <code>agentparrot-trust</code> wraps it (no dependencies, MIT):</p>
<pre class="answer"><code>npm install agentparrot-trust</code></pre>
<pre class="answer"><code>import { TrustChains } from 'agentparrot-trust';

const tc = new TrustChains();
const plan = await tc.planChain([
  { agent: 'microsoft-learn-mcp', job: 'find-docs' },
  { agent: 'mcp:io.github.example/writer' },
]);
console.log(plan.chain.summary);</code></pre>
<p>The whole chain scores as its weakest step. The rules are in <a href="/trust-chains">the Trust Chains spec</a>.</p>

<h2>Limits</h2>
<p>Without a key you get ${PLANS.free.perHour} calls an hour from one address, which covers most CI runs. A <a href="/api-keys">free key</a> raises that to ${PLANS.starter.perDay.toLocaleString('en-GB')} calls a day: send it as an <code>X-API-Key</code> header or <code>Authorization: Bearer</code>. Answers are JSON with open CORS, so a browser can call them too. Everything else we publish for developers is on <a href="/grades-api">the grades API page</a>, with the full list in <a href="/api/openapi.json">OpenAPI</a> and <a href="/llms.txt">llms.txt</a>.</p>
<p>Wired it into something? Tell us and we will link to it.</p>`;

export const CI_GUIDE_ARTICLE = {
  slug: 'check-an-agent-before-your-code-calls-it',
  title: 'Check an agent before your code calls it',
  dek: 'One free call tells your build, your agent or your MCP client whether the agent it is about to use has an independent grade. Copy-paste examples for curl, GitHub Actions, JavaScript and MCP.',
  date: '2026-12-18',
  tag: 'How to',
  get body() { return body(siteUrl('')); },
};
