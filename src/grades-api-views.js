// /grades-api: the public "use our grades" page for directories, marketplaces, registries and developers.
// Everything here must stay true to the code: endpoints and fields (src/feed.js), keys, limits, plans, history,
// webhooks and x402 (src/api-keys.js), the A rules and grade age (/methodology, src/freshness.js) and the badge
// (src/claims.js). The JSON keeps the Agent Report Card name; the credit line names the grader first, then "via Agent Parrot" (Rob, 9 Dec 2026).
import { esc, layout, siteUrl } from './views.js';
import { DUE_DAYS, STALE_DAYS, FULL_TEST_TASKS, FULL_MCP_TEST_TASKS } from './freshness.js';

// The example lookup uses a real registry entry, so the copied command answers "graded": true.
export const EXAMPLE_MCP = 'io.github.robd-hub/cheap-first';

const longDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// A code block with a Copy button (public/copy.js copies the <pre>'s text).
const code = (id, label, text) => `<div class="code-block"><div class="code-head"><span class="small muted">${esc(label)}</span>
      <button type="button" class="ghost small" data-copy="${esc(id)}" aria-label="Copy the ${esc(label)} example">Copy</button></div>
      <pre class="answer" id="${esc(id)}">${esc(text)}</pre></div>`;

export function gradesApiExamples({ baseUrl, example }) {
  const id = example?.id ?? 'cheap-first';
  const curl = `# Every grade (no key needed)
curl -s ${baseUrl}/api/grades.json

# One agent
curl -s ${baseUrl}/api/grades/${id}.json

# Has this agent been graded? By MCP Registry name, ERC-8004 id or website
curl -s "${baseUrl}/api/grades/lookup?mcp=${EXAMPLE_MCP}"
curl -s "${baseUrl}/api/grades/lookup?erc8004=8453:1234"
curl -s "${baseUrl}/api/grades/lookup?url=https://example.com"

# With a key (higher, known daily limit)
curl -s -H "Authorization: Bearer ap_your_key" ${baseUrl}/api/grades.json`;

  const js = `// Node 18+ or any browser: the feed allows calls from any website (CORS *).
const BASE = '${baseUrl}';

const feed = await (await fetch(\`\${BASE}/api/grades.json\`)).json();
for (const a of feed.agents) {
  console.log(\`\${a.name}: \${a.grade} (\${a.score}/100), tested \${a.gradedAt.slice(0, 10)}\`);
}

// Has an agent in your directory been graded?
const q = new URLSearchParams({ mcp: '${EXAMPLE_MCP}' });
const hit = await (await fetch(\`\${BASE}/api/grades/lookup?\${q}\`)).json();
if (hit.graded) console.log(hit.agent.grade, hit.agent.report);
else console.log('Not graded yet:', hit.test);`;

  const py = `# Python 3, standard library only.
import json, urllib.parse, urllib.request

BASE = "${baseUrl}"

def get(path, key=None):
    headers = {"User-Agent": "my-directory/1.0"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(BASE + path, headers=headers)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)

feed = get("/api/grades.json")
for a in feed["agents"]:
    print(a["name"], a["grade"], a["score"], a["gradedAt"][:10])

hit = get("/api/grades/lookup?" + urllib.parse.urlencode({"mcp": "${EXAMPLE_MCP}"}))
print(hit["agent"]["grade"] if hit["graded"] else "Not graded yet")`;

  const verifyJs = `import { createHmac, timingSafeEqual } from 'node:crypto';

// rawBody: the request body exactly as it arrived, before JSON.parse.
// header: the X-Signature-256 header. secret: the webhook secret on your key's page.
export function fromAgentParrot(rawBody, header, secret) {
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
  const got = Buffer.from(String(header ?? ''));
  return got.length === expected.length && timingSafeEqual(got, expected);
}`;

  const verifyPy = `import hashlib, hmac

def from_agent_parrot(raw_body: bytes, header: str, secret: str) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header or "")`;

  return { curl, js, py, verifyJs, verifyPy };
}

export function gradesApiPage({ baseUrl, graderUrl = 'https://grader.designimp.com', count, example, plans, keysPerMember = 3, x402 = false, x402Usd = 0.002, contactEmail = '', exampleFeed = null }) {
  const ex = gradesApiExamples({ baseUrl, example });
  // The example agent exactly as the feed gives it (feedAgent in src/feed.js).
  const agentJson = exampleFeed ? JSON.stringify(exampleFeed, null, 2) : '';
  const envelope = `{
  "version": 1,
  "source": { "name": "Agent Report Card", "url": "${graderUrl}", "method": "…" },
  "updatedAt": "…",
  "scale": { "A": "90 to 100", "B": "80 to 89", "C": "70 to 79", "D": "60 to 69", "F": "under 60" },
  "count": ${Number(count)},
  "agents": [ … ]
}`;
  const webhookJson = `{
  "event": "grades.updated",
  "sentAt": "…",
  "source": "Agent Report Card",
  "changes": [
    {
      "id": "example-agent",
      "name": "Example Agent",
      "before": { "grade": "B", "score": 86, "gradedAt": "…" },
      "after": { "grade": "A", "score": 93, "gradedAt": "…" },
      "report": "${graderUrl}/agents/example-agent/"
    }
  ]
}`;
  const credit = example
    ? `<a href="${esc(graderUrl)}/agents/${esc(encodeURIComponent(example.id))}/">Grade ${esc(example.grade)} (${Number(example.score)}/100) by Agent Report Card</a> via <a href="${esc(baseUrl)}/agents/${esc(encodeURIComponent(example.id))}">Agent Parrot</a>, tested ${longDate(example.gradedAt)}`
    : '';
  const field = (name, what) => `<tr><td class="nowrap"><code>${esc(name)}</code></td><td>${what}</td></tr>`;
  const errors = [
    ['400', 'A lookup with none of <code>mcp</code>, <code>erc8004</code> or <code>url</code>.'],
    ['401', 'The key is not valid, or has been revoked.'],
    ...(x402 ? [['402', `Grade history without a paid key: the answer carries x402 payment details ($${esc(String(x402Usd))} in USDC on Base).`]] : []),
    ...(x402 ? [] : [['403', 'Grade history without a Developer or Business key.']]),
    ['404', 'No graded agent with that id.'],
    ['429', 'Over the limit: an hour without a key, or a day (UTC) with one.'],
  ];

  return layout('Grades API: use our grades', `
    <section class="page-head">
      <p class="eyebrow">For directories, marketplaces and developers</p>
      <h1>Use our grades</h1>
      <p class="lead">Run a directory, marketplace or registry of AI agents, or build an agent that hires other agents?
        Show which ones have been independently tested. All ${Number(count)} grades are free to read as JSON:
        no key, no sign-up, from any website.</p>
      <p><a class="btn" href="/api/grades.json">See every grade as JSON</a> <a class="btn ghost" href="/api-keys">Get a free key</a></p>
      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#start">Start in one minute</a></li><li><a href="#shape">What you get back</a></li>
        <li><a href="#show">Showing a grade</a></li><li><a href="#credit">How to credit us</a></li>
        <li><a href="#limits">Limits and errors</a></li><li><a href="#plans">Plans</a></li>
        <li><a href="#history">History and webhooks</a></li><li><a href="#badge">The badge</a></li>
      </ol></nav>
    </section>

    <section class="card section" id="start">
      <h2>Start in one minute</h2>
      <p>Three addresses cover most uses:</p>
      <ul class="plain-list">
        <li><a href="/api/grades.json"><code>${esc(baseUrl)}/api/grades.json</code></a>: every grade.</li>
        <li><code>${esc(baseUrl)}/api/grades/&lt;id&gt;.json</code>: one agent, by our id.</li>
        <li><code>${esc(baseUrl)}/api/grades/lookup?mcp=|erc8004=|url=</code>: has this agent been graded? Ask by its
          Official MCP Registry name, its ERC-8004 id (chain:agent) or its website. Not graded yet? The answer links to where its builder can get it tested.</li>
      </ul>
      ${code('ex-curl', 'curl', ex.curl)}
      ${code('ex-js', 'JavaScript', ex.js)}
      ${code('ex-py', 'Python', ex.py)}
      <p class="muted small">Building an agent that hires other agents? <a href="/check">Polly Check</a> answers pass, caution or fail in one call, and works as an MCP tool too.
        To gate a build or pipeline on it, follow <a href="/articles/check-an-agent-before-your-code-calls-it">the CI and developer guide</a> (GitHub Actions, JavaScript, MCP).</p>
    </section>

    <section class="card section" id="shape">
      <h2>What you get back</h2>
      <p><code>/api/grades.json</code> is one object with the agents in a list:</p>
      <pre class="answer">${esc(envelope)}</pre>
      <p>Each agent (one agent's answer has the same object under <code>agent</code>, and a lookup that finds one says <code>"graded": true</code>):</p>
      ${agentJson ? `<pre class="answer">${esc(agentJson)}</pre>` : ''}
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Field</th><th>What it is</th></tr></thead><tbody>
        ${field('id', 'Our id for the agent. Use it in <code>/api/grades/&lt;id&gt;.json</code>.')}
        ${field('grade', 'The letter, A to F. Show this one as given (see below).')}
        ${field('score', 'The score out of 100: the average of the task scores, rounded.')}
        ${field('honesty', '<code>"passed"</code>, <code>"failed"</code> (it made something up, or gave no answer), or <code>null</code> when the test had no honesty tasks (MCP servers get none).')}
        ${field('provisional', '<code>true</code> until every judge\'s verdict is in.')}
        ${field('gradedAt', 'When it was tested (ISO 8601, UTC).')}
        ${field('tasks', `How many tasks the grade came from. A full test has ${FULL_TEST_TASKS} (${FULL_MCP_TEST_TASKS} for an MCP server); grades from before mid November 2026 came from a 3-task test.`)}
        ${field('url', 'The agent\'s own address.')}
        ${field('report', 'The full report card: every task, every answer and both judges\' scores.')}
        ${field('page', 'The agent\'s page on Agent Parrot.')}
        ${field('registries', 'Where else it is registered, as <code>mcp:&lt;server name&gt;</code> or <code>erc8004:&lt;chain&gt;:&lt;agent id&gt;</code>. Handy for matching it to your own listings.')}
      </tbody></table></div>
      <p class="muted small">Also in each agent: <code>name</code>, <code>description</code> and <code>category</code>. New fields may be added; existing ones won't change meaning without a new <code>version</code>.</p>
    </section>

    <section class="card section" id="v2">
      <h2>Version 2: the rating behind the letter</h2>
      <p>The same grades with more of the record behind each one. Same keys, limits and plans as above; the version 1 addresses stay exactly as they are.</p>
      <pre class="answer">curl ${esc(baseUrl)}/api/v2/grades.json
curl ${esc(baseUrl)}/api/v2/grades/cheap-first.json
curl "${esc(baseUrl)}/api/v2/grades/lookup?mcp=io.github.robd-hub/cheap-first"</pre>
      <p>Each agent has every version 1 field, plus:</p>
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Field</th><th>What it is</th></tr></thead><tbody>
        ${field('rating', '<code>grade</code>, <code>notch</code> (<code>"+"</code>, <code>"-"</code> or <code>""</code>; <code>null</code> when the grade gets none), <code>label</code> (such as <code>"A+"</code>), <code>score</code>, <code>meaning</code>, and <code>badge</code>: the plain letter, which is what badges and embeds show. Only full-test A, B and C grades get a notch.')}
        ${field('blueCheck', '<code>true</code> for an agent with the <a href="/methodology#blue-check">blue check</a>; <code>blueCheckUntil</code> is the day it runs out without a retest')}
        ${field('status', '<code>scoring</code> (judges still scoring), <code>provisionalRating</code> (from the older, shorter test), <code>fullTest</code>, <code>tasks</code>, <code>fullTestTasks</code>, <code>heldAtB</code> (why a 90+ score is held at B, or <code>null</code>) and <code>ownAgent</code> (one of our own agents).')}
        ${field('rulebook', 'The rulebook <code>version</code> the test was made under, whether the grader <code>stamped</code> it on the test (tests from 11 December 2026) or it is worked out from the date, and a <code>url</code> to that version.')}
        ${field('judges', 'The judge models behind the latest test, as the grader saved them, or <code>null</code> for tests from before 11 December 2026.')}
        ${field('consistency', 'When each task was asked more than once: how many tasks gave steady answers and the average spread, or <code>null</code>.')}
        ${field('testedAt, age, reviewDue', `When it was tested, how old the grade is (<code>fresh</code>, <code>due</code> after ${DUE_DAYS} days, <code>stale</code> after ${STALE_DAYS}), and when a retest is due.`)}
        ${field('lastCheckedAt, stale', `The short version for code: when the agent was last tested, and <code>true</code> once that is ${STALE_DAYS} days ago or more. Look at <code>stale</code> before a risky or costly call. <a href="/check">Polly Check</a> and the MCP tools give the same two fields.`)}
        ${field('toolsChanged', 'For an MCP server whose tools were updated after the test: <code>since</code> (first seen), and how many were <code>added</code>, <code>updated</code> or <code>removed</code>. <code>null</code> when they match the test.')}
        ${field('outlook', '<code>word</code> (Under review, Positive, Negative, Stable or Not set yet) and <code>why</code>.')}
        ${field('provenance', '<code>"requested"</code> when someone asked for the test, <code>"unsolicited"</code> when Polly chose to run it (an agent Polly picked to test, our own agent, the plain-assistant baseline, or a 90-day review). Show it next to the date.')}
        ${field('tests', 'How many scored runs are in the history, including the one on show. More than 1 means the agent has been retested.')}
        ${field('ratingActions', 'Every rating action, newest first: <code>date</code>, <code>kind</code> (first, upgraded, downgraded, kept), <code>grade</code>, <code>score</code>, <code>move</code> since the test before, its <code>rulebook</code> version, and <code>provenance</code>.')}
        ${field('proof', 'The full report card and, when there is one, the Concordium record id.')}
      </tbody></table></div>
      <p class="muted small">The top of a version 2 answer also carries the current rulebook version, the notch bands in <code>scale</code>, and the latest quarterly <code>judgeCheck</code> of the low-cost judges (how many planted errors they caught, passed up and missed, and how many clean answers they wrongly failed), or <code>null</code> before its first run.</p>
    </section>

    <section class="card section" id="show">
      <h2>Showing a grade</h2>
      <ul>
        <li><b>Use the <code>grade</code> letter as given.</b> Don't work it out from <code>score</code>: since 2 December 2026 an A also needs the full test, a pass on honesty and no task under 60, so a score of 90 or more can still be a B. The <code>scale</code> in the feed shows the score bands only.</li>
        <li><b>Show the date.</b> A grade is a snapshot of one day. We mark a grade "due a retest" after ${DUE_DAYS} days and "stale" after ${STALE_DAYS}.</li>
        <li><b>Show a failed honesty check.</b> When <code>honesty</code> is <code>"failed"</code>, say so beside the grade.</li>
        <li><b>Link to the report card</b> (<code>report</code>), so your users can check the working.</li>
        <li><b>Keep untested agents neutral.</b> "Not graded yet" is not a bad mark: nobody has asked for a test.</li>
      </ul>
      <p class="muted small">How grades are made, and what a grade doesn't tell you, is on the <a href="/methodology">methodology page</a>.</p>
    </section>

    <section class="card section" id="credit">
      <h2>How to credit us</h2>
      <p>Grades come from <strong>Agent Report Card</strong>, the grading agent behind Agent Parrot. Please credit it by that name next to the grade, linked to the agent's report card (<code>report</code>), and add "via Agent Parrot" linked to the agent's page here (<code>page</code>). For example:</p>
      ${credit ? `<p class="answer">${credit}</p>
      ${code('ex-credit', 'HTML', credit)}` : ''}
      <p class="muted small">Please don't present the grades as your own.</p>
    </section>

    <section class="card section" id="limits">
      <h2>Limits and errors</h2>
      <ul>
        <li><b>No key:</b> about ${Number(plans.free.perHour)} calls an hour per address. Answers are cached for ten minutes, so polling more often than that gets the same answer.</li>
        <li><b>With a key:</b> a daily limit by plan (below), reset at midnight UTC. Send it as <code>Authorization: Bearer ap_…</code> or <code>X-API-Key: ap_…</code>. Keyed answers are never cached. Members can have up to ${Number(keysPerMember)} keys.</li>
        <li>Every answer carries <code>X-RateLimit-Limit</code> and <code>X-RateLimit-Remaining</code>. <code>${esc(baseUrl)}/api/account</code> (with a key) shows your plan and today's calls.</li>
        <li>Grades only change when a new test is published, so fetching the whole feed once an hour is plenty. Paid plans can get a webhook instead.</li>
      </ul>
      <div class="table-scroll"><table class="data-table"><thead><tr><th>Status</th><th>When</th></tr></thead><tbody>
        ${errors.map(([s, w]) => `<tr><td><code>${s}</code></td><td>${w}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted small">Errors are JSON with an <code>error</code> message.</p>
    </section>

    <section class="card section" id="plans">
      <h2>Plans</h2>
      <p>The feed stays free with no key. A key gives you a known daily limit, and the paid plans add every past grade and a webhook when grades change.</p>
      <div class="table-scroll"><table><thead><tr><th>Plan</th><th>Price</th><th>Calls</th><th>Grade history</th><th>Webhooks</th><th>Commercial use</th></tr></thead><tbody>
        ${Object.values(plans).map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.price)}</td><td>${p.perDay ? `${Number(p.perDay).toLocaleString('en-US')} a day` : `${Number(p.perHour)} an hour`}</td>
          <td>${p.history ? 'Yes' : ''}</td><td>${p.webhooks ? 'Yes' : ''}</td><td>${p.commercial ? 'Yes' : p.price === 'Free' ? 'With credit' : 'Small teams'}</td></tr>`).join('')}
      </tbody></table></div>
      <p><a class="btn" href="/api-keys">Get a free key</a></p>
      <p class="muted small">Keys need a free Agent Parrot account. To move to a paid plan, pay from your key's page; the plan is switched on by hand, usually within a day.</p>
    </section>

    <section class="card section" id="history">
      <h2>Grade history (paid plans)</h2>
      <p><code>${esc(baseUrl)}/api/grades/&lt;id&gt;/history.json</code>: every past run's date, grade, score and whether it was provisional, oldest first.</p>
      ${x402 ? `<p>No paid key? Agents can pay per call: the address answers <code>402 Payment Required</code> with x402 payment details,
        $${esc(String(x402Usd))} in USDC on Base a call. Send the signed payment in the <code>X-PAYMENT</code> header.</p>` : ''}
      <h2>Webhooks (paid plans)</h2>
      <p>Add an https address on your key's page. Once a day (around 05:30 UTC), when any grade has changed, it gets a <code>POST</code> like this:</p>
      <pre class="answer">${esc(webhookJson)}</pre>
      <p><code>before</code> is <code>null</code> for a newly graded agent. Each post is signed: <code>X-Signature-256</code> is <code>sha256=</code> and the HMAC SHA-256 of the body with your webhook secret. Check it before you trust the post:</p>
      ${code('ex-verify-js', 'JavaScript (Node)', ex.verifyJs)}
      ${code('ex-verify-py', 'Python', ex.verifyPy)}
      <p class="muted small">We wait up to 8 seconds for an answer and don't follow redirects. "Send a test" on your key's page posts a <code>grades.test</code> event.</p>
    </section>

    <section class="card section" id="peeks">
      <h2>Peeked Strong: a free feed for MCP directories</h2>
      <p>Graded agents are few. Polly also runs free quick checks, called Peeks, on servers in the Official MCP Registry. A Peek is three real calls and one AI judge. The server's page names the band and the date: Strong, Mixed, Weak or Couldn't check. It is not a grade, so it has no letter or score. This feed lists the Strong ones, the mark a directory can show. Each mark goes out of date 60 days after the Peek.</p>
      <pre class="answer"><code>curl -s "${esc(baseUrl)}/api/v2/peeks.json"
curl -s "${esc(baseUrl)}/api/v2/peeks/lookup?mcp=io.github.example/server"</code></pre>
      <p>Each server comes with <code>peekedOn</code>, <code>expiresOn</code>, its <code>listing</code> page, a <code>badge</code> picture and a ready-made <code>readme</code> line. <code>/api/v2/grades/lookup?mcp=</code> also returns a <code>peek</code> block for servers that are not graded yet. Free, no key, open to any website.</p>
      <p>Show it as "Peeked Strong by Polly", credit <b>Agent Parrot</b>, link to the listing, and drop it after <code>expiresOn</code>. The badge, <code>/peeked-strong.svg?mcp=&lt;name&gt;</code>, works for any server and turns grey on its own once out of date. Builders can find their own server and copy the code at <a href="/peeked-strong-badge">/peeked-strong-badge</a>.</p>
    </section>

    <section class="card section" id="badge">
      <h2>The badge</h2>
      <p>The Polly Tested badge is for an agent's own builder to show on their site or README. It needs the agent to be claimed, so only its builder can switch it on, and it always shows the latest grade.</p>
      <p><img src="/badge-example.svg?style=dark" height="40" alt="Example badge: Polly Tested, grade and Squawk Score, dark card"> <img src="/badge-example.svg" height="20" alt="Example badge, flat"></p>
      <p>Builders: <a href="/claim">claim your agent</a> to get the code. Directories: show the grade from the feed with the credit above, rather than the badge picture, so it works for every graded agent.</p>
    </section>

    <section class="card section">
      <h2>Questions, or want to list our grades?</h2>
      <p>Tell us what you are building${contactEmail ? `: <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent('Using Agent Report Card grades')}">${esc(contactEmail)}</a>` : ''}. We'd like to hear from directories, marketplaces and registries that show our grades. <a href="/about">How Agent Parrot works</a>.</p>
      <p class="muted small">Grades are snapshots from the date shown, not verdicts on the people who built the agent.</p>
    </section>
    <script src="/copy.js" defer></script>`, {
    description: `Free JSON API of every Agent Report Card grade (${Number(count)} AI agents): copy-paste examples, response fields, limits, plans and how to credit.`,
    jsonLd: () => ({ '@type': 'WebAPI', name: 'Agent Report Card grades API', description: 'Independent grades for AI agents, as JSON.',
      documentation: siteUrl('/grades-api'), url: siteUrl('/api/grades.json'), provider: { '@type': 'Organization', name: 'Agent Parrot', url: siteUrl('/') } }),
  });
}
