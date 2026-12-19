// "What we found calling 4,638 MCP servers" (14 Dec 2026): the data report from the Peek batch runs of 10-11 Dec 2026.
// Every figure comes from public/data/peek-report-2026-12.json, which is also served for download at
// /data/peek-report-2026-12.json, so the article and the data can never disagree. It names no server: only totals,
// and a link to the Peeked Strong list (the only band ever named, src/batch-peeks.js).
import { readFileSync } from 'node:fs';

export const PEEK_REPORT = JSON.parse(readFileSync(new URL('../public/data/peek-report-2026-12.json', import.meta.url), 'utf8'));
const R = PEEK_REPORT;
const n = (x) => Number(x).toLocaleString('en-GB');
const pct = (x, of) => (x > 0 && (100 * x) / of < 0.5 ? 'under 1%' : `${Math.round((100 * x) / of)}%`);
export const brokenTotal = Object.values(R.firstContact.broken).reduce((a, b) => a + b, 0);
const row = (label, x, of) => `<tr><td>${label}</td><td class="num">${n(x)}</td><td class="num">${pct(x, of)}</td></tr>`;

export const PEEK_REPORT_ARTICLE = {
  slug: 'what-we-found-calling-4638-mcp-servers',
  // The first address, live for a few minutes on 14 Dec 2026; it redirects here.
  oldSlugs: ['what-we-found-peeking-2500-mcp-servers'],
  title: 'What we found calling 4,638 MCP servers',
  dek: `We tried ${n(R.sample.tried)} servers from the Official MCP Registry. ${pct(R.firstContact.needsKeyOrSignIn, R.sample.tried)} wanted a key before saying hello, about 1 in 20 was broken, and ${n(R.peeks.strong)} answered a real question well.`,
  date: R.published,
  tag: 'Data report',
  corrections: true,
  body: `
<p>MCP servers are how AI agents reach tools: search, maps, invoices, flight routes, even snow plowing quotes. The Official MCP Registry lists tens of thousands of them. It records what each builder says. It doesn't check whether the server answers, or whether the answers are any good.</p>
<p>So on 10 and 11 December 2026 Polly checked. We tried <b>${n(R.sample.tried)}</b> remote servers: ${n(R.sample.knownMakers)} from makers we already knew, and ${n(R.sample.randomOwnDomain)} picked at random from ${R.sample.poolOwnDomain}. Every server that let us in got a Polly Peek: a quick check of three calls with one AI judge. The whole run cost about $${R.costUsd.servTotalEstimate.toFixed(2)} in AI judging, under half a cent a server.</p>

<h2>First contact: ${pct(R.firstContact.openWithoutKey, R.sample.tried)} let us in</h2>
<table class="data-table">
<thead><tr><th>What happened when we said hello</th><th class="num">Servers</th><th class="num">Share</th></tr></thead>
<tbody>
${row('Open: listed its tools without a key', R.firstContact.openWithoutKey, R.sample.tried)}
${row('Needs a key or sign-in first', R.firstContact.needsKeyOrSignIn, R.sample.tried)}
${row('Broken: no answer, gone, or a server error', brokenTotal, R.sample.tried)}
${row('Asked for payment just to connect', R.firstContact.asksPaymentToConnect, R.sample.tried)}
${row("Only had tools that change things, so we didn't call them", R.firstContact.onlyToolsThatChangeThings, R.sample.tried)}
</tbody></table>
<p>A key is often a fair choice, especially for paid data. But it means an agent can't try the server before someone signs up, and a directory can't check it either.</p>
<p>The broken ones break in plain ways: ${n(R.firstContact.broken.noConnectionOrTimeout)} didn't connect or timed out, ${n(R.firstContact.broken.goneOrMoved404or410)} were gone or had moved (a 404 or 410, often an old event-stream address still in the registry), ${n(R.firstContact.broken.serverError5xx)} returned a server error, and ${n(R.firstContact.broken.otherProtocolFaults + R.firstContact.broken.rateLimited429)} tripped on the protocol itself or turned us away for calling too often. Each of these is still listed as if it works.</p>

<h2>The Peeks: ${n(R.peeks.strong)} Strong</h2>
<table class="data-table">
<thead><tr><th>Peek result</th><th class="num">Servers</th><th class="num">Share of ${n(R.peeks.total)}</th></tr></thead>
<tbody>
${row('Strong: answered the real question well', R.peeks.strong, R.peeks.total)}
${row('Mixed', R.peeks.mixed, R.peeks.total)}
${row('Weak', R.peeks.weak, R.peeks.total)}
${row("Couldn't check: connected, but gave no real answer we could score", R.peeks.couldntCheck, R.peeks.total)}
</tbody></table>
<p>Put together: of every server we tried, <b>${pct(R.peeks.strong, R.sample.tried)}</b> were open to try and answered a real question well. That is the number a registry count hides.</p>
<p>Read Weak with care. A Peek makes one real call, and for a data service that call needs good inputs. When Polly guesses them wrong, a perfectly good server can come out Weak. That is why we only ever name Strong results, and why a Peek is never a grade. ${R.peeks.couldntCheckOurFault} of the "couldn't check" results were our own fault: the AI judge ran out of credit during part of one run.</p>

<h2>Smaller toolboxes did better</h2>
<table class="data-table">
<thead><tr><th>Tools on the server</th><th class="num">Servers Peeked</th><th class="num">Strong</th></tr></thead>
<tbody>
${Object.entries(R.byToolCount).map(([k, v]) => `<tr><td>${k.replace('-', ' to ')}</td><td class="num">${n(v.servers)}</td><td class="num">${v.strongPct}%</td></tr>`).join('\n')}
</tbody></table>
<p>The servers listed ${n(R.tools.listed)} tools between them: a median of ${R.tools.medianPerServer} each, and as many as ${R.tools.maxPerServer} on one server. Servers with 3 to 10 tools came out Strong about half the time. Past 25 tools it fell to about a quarter. More tools give an agent more ways to pick the wrong one.</p>

<h2>What builders can fix this week</h2>
<ol>
<li><b>Check your registry entry still points at a live address.</b> Moved servers were the most common avoidable fault.</li>
<li><b>Offer one read-only tool without a key,</b> so agents and directories can try you before anyone signs up.</li>
<li><b>Keep the toolbox small,</b> or group tools so an agent can find the right one.</li>
<li><b>Mark read-only tools as read-only</b> (the <code>readOnlyHint</code> annotation), so careful clients know what is safe to call.</li>
<li><b>Answer a bad call with a clear error,</b> not a crash or an empty reply.</li>
</ol>

<h2>The data</h2>
<p>Every figure above is in a free JSON file: <a href="/data/peek-report-2026-12.json">peek-report-2026-12.json</a>. It names no server. The Strong servers are listed at <a href="/listed/peeked-strong">Peeked Strong</a>, and their builders can <a href="/peeked-strong-badge">get a live README badge</a>. Every result expires after 60 days, and we will run this again each quarter as the <a href="/state-of-mcp-servers">State of MCP Servers</a>.</p>
<p>Run an MCP server? <a href="/lite">Peek it yourself for free</a>, or <a href="/claim">claim your listing</a> to see what Polly called and what came back. <a href="/methodology#batch-peeks">How a Peek works</a>.</p>`,
};
