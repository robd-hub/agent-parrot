// Search-friendly posts and the "State of MCP Servers" page, built from the same Peek batch data as the
// 4,638-server report (public/data/peek-report-2026-12.json, src/peek-report.js), so every figure matches it.
// They name no server. New edition each quarter: add a dated JSON file and report article, then add it to
// STATE_EDITIONS (newest first); /state-of-mcp-servers always leads with the newest.
import { PEEK_REPORT as R, PEEK_REPORT_ARTICLE, brokenTotal } from './peek-report.js';
import { esc, layout, siteUrl, pageOgImage } from './views.js';

const n = (x) => Number(x).toLocaleString('en-GB');
const pctNum = (x, of) => Math.round((100 * x) / of);
const pct = (x, of) => `${pctNum(x, of)}%`;
const f = R.firstContact;
const t = R.tools;
const big = R.byToolCount['26+'];
const mid = R.byToolCount['3-5'];

export const KEY_POST = {
  slug: 'why-40-percent-of-mcp-servers-ask-for-a-key',
  title: `Why ${pct(f.needsKeyOrSignIn, R.sample.tried)} of MCP servers ask for a key before saying hello`,
  dek: `${n(f.needsKeyOrSignIn)} of the ${n(R.sample.tried)} MCP servers we called wanted a key or a sign-in first, and ${n(brokenTotal)} didn't work at all. Here is why, and what builders can do about it.`,
  date: '2026-12-18',
  tag: 'MCP data',
  body: `
<p>When Polly called <b>${n(R.sample.tried)}</b> remote MCP servers from the Official MCP Registry on 10 and 11 December 2026, the first thing we learned was how many wouldn't talk to a stranger. <b>${n(f.needsKeyOrSignIn)}</b> of them, ${pct(f.needsKeyOrSignIn, R.sample.tried)}, wanted an API key or a sign-in before they would even list their tools. Another <b>${n(brokenTotal)}</b>, about 1 in 20, didn't work at all. The full figures are in <a href="/articles/${PEEK_REPORT_ARTICLE.slug}">What we found calling ${n(R.sample.tried)} MCP servers</a>.</p>

<h2>Why so many servers ask for a key</h2>
<ul>
<li><b>The data costs money.</b> Market prices, company records and search results are often paid for upstream, so the server has to know who is calling.</li>
<li><b>The tools act for a user.</b> Email, calendars, stores and CRMs only make sense signed in as someone.</li>
<li><b>Limits and abuse.</b> A key lets a builder rate-limit callers and switch off one who misbehaves.</li>
<li><b>Habit.</b> Many servers sit in front of an existing API that always needed a key, so the MCP server needs one too, even just to list its tools.</li>
</ul>
<p>Each of these is fair. The cost is that an agent can't try the server before a person signs up, and a directory can't check that it works. Only ${n(f.asksPaymentToConnect)} servers asked for payment just to connect, so the bar is usually the sign-up, not the price.</p>

<h2>Why 1 in 20 doesn't work at all</h2>
<table class="data-table">
<thead><tr><th>What went wrong</th><th class="num">Servers</th></tr></thead>
<tbody>
<tr><td>No connection, or it timed out</td><td class="num">${n(f.broken.noConnectionOrTimeout)}</td></tr>
<tr><td>Gone or moved (404 or 410)</td><td class="num">${n(f.broken.goneOrMoved404or410)}</td></tr>
<tr><td>Server error (5xx)</td><td class="num">${n(f.broken.serverError5xx)}</td></tr>
<tr><td>Other protocol faults</td><td class="num">${n(f.broken.otherProtocolFaults)}</td></tr>
<tr><td>Turned us away for calling too often (429)</td><td class="num">${n(f.broken.rateLimited429)}</td></tr>
</tbody></table>
<p>The registry records what builders publish. It doesn't recheck that the address still answers, so a server that moved or shut down stays listed as if it works.</p>

<h2>What builders can do</h2>
<ol>
<li><b>Let anyone list your tools,</b> and keep the key for the calls that need it. An agent can then see what you offer before anyone signs up.</li>
<li><b>Offer one read-only tool without a key,</b> such as a search or a sample, so agents and directories can try you.</li>
<li><b>Check your registry entry once a month.</b> Moved addresses were the most common fault we could have avoided.</li>
<li><b>Answer a missing key with a clear message</b> and a link to get one, not a bare error.</li>
</ol>
<p>Want to know how your own server looks to an agent? <a href="/lite">Run a free Polly Peek</a>: three real calls, one AI judge, about a minute. The servers that did well in our run are listed at <a href="/listed/peeked-strong">Peeked Strong</a>.</p>`,
};

export const SAFETY_POST = {
  slug: 'are-mcp-servers-safe-to-call',
  title: `Are MCP servers safe to call? What ${n(t.listed)} tools told us`,
  dek: `We read the tools of ${n(f.openWithoutKey)} open MCP servers. ${pct(t.lookReadOnly, t.listed)} look read-only, the median server has ${t.medianPerServer} tools, and big toolboxes did worst. What that means before you plug one into an agent.`,
  date: '2026-12-18',
  tag: 'MCP data',
  body: `
<p>An MCP server gives an AI agent tools: search this, book that, send this message. Before Polly called any of them on 10 and 11 December 2026, it read the tool list of every server that let it in: <b>${n(f.openWithoutKey)}</b> servers, <b>${n(t.listed)}</b> tools between them. This is what those lists say about safety. It comes from the same run as <a href="/articles/${PEEK_REPORT_ARTICLE.slug}">What we found calling ${n(R.sample.tried)} MCP servers</a>.</p>

<h2>Most tools only read</h2>
<p><b>${n(t.lookReadOnly)}</b> of the ${n(t.listed)} tools, ${pct(t.lookReadOnly, t.listed)}, look read-only: they fetch or search, and nothing in them says they change anything. That leaves about ${n(t.listed - t.lookReadOnly)} tools that may write, send, buy or delete. Polly only calls tools that look read-only, and ${n(f.onlyToolsThatChangeThings)} servers had nothing else, so we left them alone.</p>
<p>For anyone connecting a server to an agent, that is the first thing to check: which tools can change something, and does your client ask you before it calls them?</p>

<h2>Bigger toolboxes did worse</h2>
<table class="data-table">
<thead><tr><th>Tools on the server</th><th class="num">Servers</th><th class="num">Did well on a quick check</th></tr></thead>
<tbody>
${Object.entries(R.byToolCount).map(([k, v]) => `<tr><td>${k.replace('-', ' to ')}</td><td class="num">${n(v.servers)}</td><td class="num">${v.strongPct}%</td></tr>`).join('\n')}
</tbody></table>
<p>The median server lists ${t.medianPerServer} tools, and one lists ${t.maxPerServer}. Servers with 3 to 5 tools did well ${mid.strongPct}% of the time, and those with more than 25 only ${big.strongPct}%. Every tool an agent can see is one more it can pick by mistake, and a write tool picked by mistake is the costly kind.</p>

<h2>A key is a safety feature too</h2>
<p>${n(f.needsKeyOrSignIn)} servers (${pct(f.needsKeyOrSignIn, R.sample.tried)}) wanted a key before they would talk. That makes them harder for an agent to try, but it also means the builder knows who is calling and can cut off a caller who misbehaves. <a href="/articles/${KEY_POST.slug}">Why so many servers ask for a key</a>.</p>

<h2>Five checks before you connect one</h2>
<ol>
<li><b>Read the tool list.</b> Count the tools that can change something, and switch off the ones you don't need.</li>
<li><b>Look for read-only hints.</b> Servers that mark their read-only tools (the <code>readOnlyHint</code> annotation) let careful clients call them without asking.</li>
<li><b>Prefer a small toolbox</b> for the job, or a client that lets you pick tools.</li>
<li><b>Use a key with the least access</b> the job needs, and one you can cancel.</li>
<li><b>Check it still answers.</b> About 1 in 20 listed servers didn't. Each listing on Agent Parrot shows its last health check.</li>
</ol>
<p>A Polly Peek checks that a server answers a real question well. It doesn't audit security. For a full grade on real tasks with two independent judges, <a href="/get-polly-tested">get it Polly Tested</a>. To see what did well, start with <a href="/listed/peeked-strong">Peeked Strong</a>.</p>`,
};

export const MCP_DATA_POSTS = [KEY_POST, SAFETY_POST];

// Polly's note opens each edition, in her own words (first person, 80 to 120 words). Figures come from the edition's data.
const NOTE_2026_12 = `
<p>Hello, I'm Polly. Over two days in December I called ${n(R.sample.tried)} MCP servers and put a real question to the ones that let me in.</p>
<p>Plenty wanted a key first. Some had moved and left no forwarding address. But ${n(R.peeks.strong)} servers answered well, which made my week.</p>
<p>A registry tells you a server exists. I tell you what happens when you call it. If you're choosing a server, start with the ones that answered well. If you're building one, keep the toolbox small: servers with 3 to 10 tools did best.</p>
<p>I'll be calling again next quarter. Pick up when I do.</p>`;

// Every edition of the State of MCP Servers, newest first.
export const STATE_EDITIONS = [
  { id: '2026-12', label: 'December 2026', data: R, article: PEEK_REPORT_ARTICLE, file: '/data/peek-report-2026-12.json', note: NOTE_2026_12 },
];
export const NEXT_EDITION = 'March 2027';

export function stateOfMcpPage() {
  const [latest, ...older] = STATE_EDITIONS;
  const d = latest.data;
  const fc = d.firstContact;
  const broken = Object.values(fc.broken).reduce((a, b) => a + b, 0);
  const stat = (big, label) => `<div><strong>${big}</strong><span>${label}</span></div>`;
  return layout(`State of MCP Servers, ${latest.label}`, `
    <section class="page-head">
      <p class="eyebrow">State of MCP Servers · ${esc(latest.label)}</p>
      <h1>The State of MCP Servers</h1>
      <p class="lead">Every quarter Polly calls thousands of servers from the Official MCP Registry and reports what answers, what needs a key, what is broken and what does well. This is the ${esc(latest.label)} edition.</p>
    </section>
    ${latest.note ? `<section class="card prose polly-note">
      <img src="/polly/portrait.jpg" class="page-art section-art" width="140" height="140" alt="">
      <h2>A note from Polly</h2>${latest.note}
    </section>` : ''}
    <section class="stat-strip">
      ${stat(n(d.sample.tried), 'servers called')}
      ${stat(pct(fc.openWithoutKey, d.sample.tried), 'let us in without a key')}
      ${stat(pct(fc.needsKeyOrSignIn, d.sample.tried), 'wanted a key or sign-in')}
      ${stat(pct(broken, d.sample.tried), "didn't work")}
      ${stat(n(d.peeks.strong), 'did well on a quick check')}
      ${stat(n(d.tools.listed), 'tools read')}
    </section>
    <section class="card prose section">
      <h2>Read the ${esc(latest.label)} edition</h2>
      <ul>
        <li><a href="/articles/${esc(latest.article.slug)}">${esc(latest.article.title)}</a>: the full report</li>
        <li><a href="/articles/${esc(KEY_POST.slug)}">${esc(KEY_POST.title)}</a></li>
        <li><a href="/articles/${esc(SAFETY_POST.slug)}">${esc(SAFETY_POST.title)}</a></li>
        <li><a href="${esc(latest.file)}">The data as JSON</a> (free to reuse with a link back; names no server)</li>
        <li><a href="/listed/peeked-strong">The servers that did well</a></li>
      </ul>
      ${older.length ? `<h2>Earlier editions</h2><ul>${older.map((e) => `<li><a href="/articles/${esc(e.article.slug)}">${esc(e.label)}</a></li>`).join('')}</ul>` : ''}
      <p>Next edition: ${esc(NEXT_EDITION)}. Run an MCP server? <a href="/lite">Peek it yourself for free</a>. <a href="/methodology#batch-peeks">How a Peek works</a>.</p>
    </section>`,
  { description: `State of MCP Servers, ${latest.label}: Polly called ${n(d.sample.tried)} MCP servers. ${pct(fc.needsKeyOrSignIn, d.sample.tried)} wanted a key, ${pct(broken, d.sample.tried)} didn't work, ${n(d.peeks.strong)} did well. Free data.`,
    ogImage: pageOgImage('listed'),
    jsonLd: () => ({ '@type': 'Dataset', name: `State of MCP Servers, ${latest.label}`, description: `Results of calling ${n(d.sample.tried)} remote MCP servers from the Official MCP Registry: first contact, Peek results and tool counts. Names no server.`,
      url: siteUrl('/state-of-mcp-servers'), datePublished: d.published, temporalCoverage: `${d.peekedOn[0]}/${d.peekedOn.at(-1)}`,
      creator: { '@type': 'Organization', name: 'Agent Parrot', url: siteUrl('/') }, isAccessibleForFree: true,
      distribution: STATE_EDITIONS.map((e) => ({ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: siteUrl(e.file), name: e.label })) }) });
}

// Dates for the sitemap.
export const stateLastmod = () => STATE_EDITIONS[0].data.published;
