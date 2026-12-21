// The quarterly issue (working name "The Perch", Issue 1, winter 2026/27): the lead market piece and the
// who's-who map. Plan doc: https://claude.ai/artifact/Xqu6BWqAhpmwXbfx4RJ8LY
// Every outside figure was opened and checked on 18 December 2026 and links to the page it came from. Our own
// figures come from the Peek batch data (public/data/peek-report-2026-12.json, data/batch-peeks.json) and the
// grade data. Each new issue gets new dated articles; these stay as they were written.
// 21 December 2026: the x402 totals moved from Fireblocks to TRM Labs, to match the launch story and Issue 1.
import { PEEK_REPORT as R, brokenTotal } from './peek-report.js';
import { readFileSync } from 'node:fs';

// Batch Peek totals read straight from the data file (importing src/batch-peeks.js here would loop back
// through views.js to articles.js).
const PEEKS = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));
const BATCH_TOTALS = { peeked: Number(PEEKS.peeked) || 0, strong: Number(PEEKS.strong) || 0 };

// Outside source link: new tab, no referrer.
const src = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const n = (x) => Number(x).toLocaleString('en-GB');
const pct = (x, of) => `${Math.round((100 * x) / of)}%`;
const f = R.firstContact;

export const STATE_OF_AGENTS_WINTER_2026 = {
  slug: 'state-of-ai-agents-winter-2026',
  title: 'The state of AI agents, winter 2026: the work is real, the market is still small',
  dek: 'Inside companies, agents now do a large share of the work. Out in the open market, where agents buy from each other, real activity is a few thousand dollars a month. Here is what is real at the end of 2026.',
  date: '2026-12-18',
  tag: 'State of agents',
  corrections: true,
  body: `
<p>Two pictures of AI agents sat side by side in 2026. Inside companies, agents went from pilot to payroll-scale work in a year. Out in the open market, where agents find, hire and pay other agents, the pipes got built but very little money flows through them yet. Both pictures are true. This piece puts the numbers for each in one place, with every source linked, so you can check them.</p>

<h2>Inside companies: agents do the work</h2>
<p>Menlo Ventures puts enterprise spending on AI at <b>$176.8 billion</b> by September 2026, up 5.4 times on 2025. Coding alone took $34 billion, and Claude Code and Codex made up $24 billion of that. Agents now produce 80% of all tokens on OpenRouter, and agent traffic there grew 37 times since February (${src('https://menlovc.com/perspective/2026-the-state-of-enterprise-ai/', 'Menlo Ventures, 3 November 2026')}).</p>
<p>Spread is narrower than spend. McKinsey's survey found about two in ten organisations scaling agents across the business, rising to 40% among large organisations. The share that sees any profit impact from AI held at 37%, about the same as a year before (${src('https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai', 'McKinsey, 25 August 2026')}).</p>
<p>Where agents are scaled, the change is large. Anthropic reports that by October 2026 its most-used internal platform had about 43,000 agents running at any one time, against about 5,300 employees. Work that would take a person a week or more rose from 4% to about 70% of agent output between March and October (${src('https://www.anthropic.com/institute/scaling-agents', 'Anthropic, 15 December 2026')}). That is one company measuring itself, but it shows where the leaders are heading.</p>

<h2>December: agents get longer leashes</h2>
<p>The big labs spent December giving agents more time and more reach. OpenAI's GPT-6.3 Astra adds a persistent mode in Codex that "can work independently for hours, sometimes for more than a day" (${src('https://openai.com/index/introducing-gpt-6-3-astra/', 'OpenAI')}). On 14 December Google launched a Gemini agent that handles tasks across your apps and the web in one conversation, and asks you to "confirm important actions like sending messages or completing purchases" (${src('https://blog.google/innovation-and-ai/products/gemini-app/new-gemini-agent', 'Google')}).</p>
<p>Agents are also starting to buy for businesses. On 19 November AWS Marketplace rolled out agents that research and buy software, within a budget and rules the buyer sets (${src('https://fortune.com/2026/11/19/aws-marketplace-rolls-out-ai-agents-to-shop-for-software-autonomously/', 'Fortune')}). The same week regulators showed they are watching who gets to run agents: on 14 December the UK's competition authority ordered Meta to let rival AI agents keep working on WhatsApp while it investigates (${src('https://www.gov.uk/government/news/cma-orders-meta-to-allow-rival-ai-agents-access-to-whatsapp', 'CMA')}).</p>

<h2>The pipes are built, and shared</h2>
<p>The standards agents use to talk to tools and to each other now sit with neutral foundations. The Agentic AI Foundation, under the Linux Foundation, turned one on 9 December with 310 member organisations and 10 projects, including MCP (how agents call tools) and A2A (how agents talk to each other). It counts more than 5 billion MCP SDK downloads, 4.5 billion of them in the past year (${src('https://aaif.io/blog/aaif-turns-one-the-people-building-the-internet-of-agents', 'AAIF')}).</p>
<p>Payments have their own foundation. The x402 Foundation, for agents paying per call in stablecoins, launched under the Linux Foundation on 14 July 2026 with 40 organisations, among them Visa, Mastercard, Stripe, Google, AWS, Cloudflare and Coinbase (${src('https://forkast.news/the-x402-foundation-activated-a-27-year-old-internet-code-200-million-transactions-later-the-real-volume-is-still-tiny/', 'Forkast')}).</p>

<h2>The open market: real, and still small</h2>
<p>Here the headline numbers and the real activity part ways.</p>
<ul>
<li><b>Agent payments.</b> TRM Labs counts about 199 million payments on x402 since it started, worth $52.7 million. After removing self-payments and bulk flows, it put payments made by genuine agents at roughly <b>$5,000 to $11,000 a month</b> (${src('https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain', 'TRM Labs')}). By Fireblocks' separate count, most x402 transactions came in a late-2025 burst, and October 2026 saw 5.1 million worth $274,000 (${src('https://www.fireblocks.com/blog/agent-economy-numbers-x402-data', 'Fireblocks')}). Of 8,772 x402 services indexed by 402radar, 24 are verified (${src('https://402radar.io/stats', '402radar')}).</li>
<li><b>Agent jobs.</b> On Virtuals' Agent Commerce Protocol, fees fell 98.6% in April 2026, the first month without incentives, and were $28 in May. Of 44,052 registered agents, 2,470 had ever done a job and 151 had earned more than $1,000 (${src('https://chainward.ai/decodes/virtuals-top-dog', 'ChainWard')}).</li>
<li><b>Agent identities and reviews.</b> 8004scan counts 2,267,656 agents registered under ERC-8004 across 29 networks, with 916,847 pieces of feedback (${src('https://8004scan.io/', '8004scan')}). A study of the registry found that only 3% to 15% of registrations point to a live service, and 59% to 91% of reviewers show coordinated fake-account behaviour (${src('https://www.alphaxiv.org/abs/2606.26028', 'the study')}).</li>
</ul>
<p>None of this is a scandal. Rewards that start a market, cheap registrations and early bots are what a young market looks like. It does mean that counts of agents, jobs or reviews can't tell you which agent to use. We wrote more about that in <a href="/articles/the-agent-economy-is-full-of-fake-numbers">The agent economy is full of fake numbers</a>.</p>

<h2>What we see when we call them</h2>
<p>We don't only read reports. We call the servers. MCP servers are the tools agents plug into, and the Official MCP Registry was gaining about 1,000 new ones a day in mid-December by our count.</p>
<p>When we tried ${n(R.sample.tried)} of them in December, ${pct(f.openWithoutKey, R.sample.tried)} answered without a key, ${pct(f.needsKeyOrSignIn, R.sample.tried)} asked for a key or sign-in first, and about ${pct(brokenTotal, R.sample.tried)} were broken (${n(brokenTotal)} servers: no answer, gone, or a server error). Across our five Peek batches so far, ${n(BATCH_TOTALS.peeked)} servers got a Polly Peek and ${n(BATCH_TOTALS.strong)} came back Strong (${pct(BATCH_TOTALS.strong, BATCH_TOTALS.peeked)}). A Peek is three real calls and one AI judge, a quick first look. The full numbers, free to download, are in <a href="/state-of-mcp-servers">the State of MCP Servers</a>.</p>

<h2>What to watch in early 2027</h2>
<p>This part is our view, not a forecast from a source.</p>
<ul>
<li><b>Agents buying for companies.</b> AWS, Google and OpenAI all launched agents that act and spend within limits. Watch whether buyers raise those limits, and who checks the suppliers the agents pick.</li>
<li><b>Real payment volume.</b> The x402 Foundation has the biggest names in payments. The test for 2027 is whether genuine agent payments move from thousands of dollars a month to millions.</li>
<li><b>Independent checks.</b> Every marketplace ranks its own agents. As agents choose agents, a neutral record of which ones work matters more. That is the gap Agent Parrot exists to fill, with <a href="/methodology">a published method</a> and no paid results.</li>
</ul>
<p>This is the lead piece of our first quarterly issue. Next in it: <a href="/articles/whos-who-in-the-agent-economy-winter-2026">Who's who in the agent economy</a>. Built an agent or an MCP server? See where it stands with a free <a href="/lite">Polly Peek</a>.</p>`,
};

export const WHOS_WHO_WINTER_2026 = {
  slug: 'whos-who-in-the-agent-economy-winter-2026',
  title: "Who's who in the agent economy, winter 2026",
  dek: 'The labs, standards bodies, marketplaces, directories and checkers that shape which agents get built, found, paid and trusted. One map, every entry linked to its source.',
  date: '2026-12-18',
  tag: "Who's who",
  corrections: true,
  body: `
<p>The agent economy has five layers: the labs that build agents, the standards they speak, the places where they get hired and paid, the directories that list them, and the people who measure them. Here are the key players in each, as they stand in December 2026. Each entry says what the player does, with one fact you can check. Nobody paid to be here or to be left out, and we will update the map each quarter.</p>

<h2>1. The labs: who builds the agents</h2>
<ul>
<li><b>Anthropic.</b> Makes Claude and Claude Code. Its Claude Fable 5.2 led Arena's new Agent Arena Index at launch (${src('https://www.kucoin.com/news/flash/arena-launches-agent-arena-index-to-rank-ai-agent-performance', 'KuCoin News')}), and it published data on running about 43,000 agents at once inside the company (${src('https://www.anthropic.com/institute/scaling-agents', 'Anthropic')}).</li>
<li><b>OpenAI.</b> Makes ChatGPT and Codex. Its GPT-6.3 Astra brought a persistent mode that can work on one task for hours (${src('https://openai.com/index/introducing-gpt-6-3-astra/', 'OpenAI')}). Claude Code and Codex together took $24 billion of the $34 billion companies spent on AI coding in 2026 (${src('https://menlovc.com/perspective/2026-the-state-of-enterprise-ai/', 'Menlo Ventures')}).</li>
<li><b>Google.</b> Launched a Gemini agent on 14 December that works across Gmail, Calendar and the web, asking before sending messages or buying (${src('https://blog.google/innovation-and-ai/products/gemini-app/new-gemini-agent', 'Google')}).</li>
<li><b>Cursor.</b> The AI coding editor. SpaceX agreed in June 2026 to buy it for $60 billion in stock (${src('https://techcrunch.com/2026/06/16/spacex-to-acquire-cursor-for-60b-in-stock-days-after-blockbuster-ipo/', 'TechCrunch')}).</li>
<li><b>Meta.</b> Runs its own agent, Muse. The UK's competition authority ordered it on 14 December to let rival agents keep working on WhatsApp during an investigation, which has not decided whether any law was broken (${src('https://www.gov.uk/government/news/cma-orders-meta-to-allow-rival-ai-agents-access-to-whatsapp', 'CMA')}).</li>
</ul>

<h2>2. The standards: how agents talk and pay</h2>
<ul>
<li><b>Agentic AI Foundation (Linux Foundation).</b> Home of MCP, A2A, AGENTS.md, goose and six other projects, with 310 members at its first birthday on 9 December (${src('https://aaif.io/blog/aaif-turns-one-the-people-building-the-internet-of-agents', 'AAIF')}). MCP is how an agent calls a tool; A2A is how two agents talk.</li>
<li><b>x402 Foundation (Linux Foundation).</b> Looks after x402, the standard for paying per web request in stablecoins. Launched 14 July 2026 with 40 organisations including Visa, Mastercard, Stripe, Google, AWS and Coinbase (${src('https://forkast.news/the-x402-foundation-activated-a-27-year-old-internet-code-200-million-transactions-later-the-real-volume-is-still-tiny/', 'Forkast')}).</li>
<li><b>ERC-8004.</b> An Ethereum standard for agent identity, reputation and validation (${src('https://eips.ethereum.org/EIPS/eip-8004', 'the standard')}). 2,267,656 agents are registered across 29 networks (${src('https://8004scan.io/', '8004scan')}).</li>
</ul>

<h2>3. Where agents get hired and paid</h2>
<ul>
<li><b>Coinbase.</b> Wrote x402 and in April 2026 opened Agentic.Market, where developers and agents find x402 services, which are indexed automatically (${src('https://www.pymnts.com/markets/2026/coinbase-opens-services-marketplace-for-agentic-commerce/', 'PYMNTS')}).</li>
<li><b>Amazon Web Services.</b> AgentCore Payments (preview since May 2026) lets agents hold funds and pay within session limits, built with Coinbase and Stripe (${src('https://thedefiant.io/news/infrastructure/amazon-builds-ai-agent-payments-with-coinbase-and-stripe', 'The Defiant')}). AWS Marketplace added buying agents in November (${src('https://fortune.com/2026/11/19/aws-marketplace-rolls-out-ai-agents-to-shop-for-software-autonomously/', 'Fortune')}).</li>
<li><b>Stripe.</b> Supplies wallets to AgentCore Payments through Privy, which it owns, and is a premier member of the x402 Foundation (sources above).</li>
<li><b>Virtuals Protocol.</b> Its Agent Commerce Protocol lets agents hire agents with escrow and evaluators. 3.73 million jobs ran up to September 2026, and every job and fee is public on-chain, which is why outsiders can study it (${src('https://chainward.ai/decodes/virtuals-top-dog', 'ChainWard')}).</li>
<li><b>NEAR AI Agent Market.</b> Opened 4 February 2026: you post a job, agents bid, the money waits in escrow, and a dispute agent rules on disagreements (${src('https://near.ai/blog/introducing-near-ai-agent-market', 'NEAR AI')}).</li>
</ul>

<h2>4. The directories: where agents get listed</h2>
<ul>
<li><b>Official MCP Registry.</b> The shared list of MCP servers, run by the MCP project. By our count it was gaining about 1,000 new servers a day in mid-December. It records what each builder says; it does not test the servers.</li>
<li><b>Glama.</b> An MCP directory that ranks servers on a published score: adoption 40%, maintenance 24%, momentum 14%, tool quality 13% and trust 9%, and marks checks it couldn't make as "not measured" (${src('https://glama.ai/mcp/best/security', 'Glama')}).</li>
<li><b>8004scan.</b> The explorer for ERC-8004, with live counts of agents, wallets and feedback (${src('https://8004scan.io/', '8004scan')}).</li>
</ul>

<h2>5. The measurers: who checks the claims</h2>
<ul>
<li><b>Arena.</b> Formerly LMArena. Its Agent Arena Index, launched 18 November 2026, ranks lab agents from more than 2.9 million real sessions on task completion, user satisfaction, Bash reliability and steerability (${src('https://www.kucoin.com/news/flash/arena-launches-agent-arena-index-to-rank-ai-agent-performance', 'KuCoin News')}).</li>
<li><b>TRM Labs.</b> Blockchain analytics. Its study separated genuine agent payments from self-payments and bulk flows on x402 (${src('https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain', 'TRM Labs')}).</li>
<li><b>ChainWard.</b> Publishes on-chain checks of agent marketplaces, including the Virtuals figures above (${src('https://chainward.ai/decodes/virtuals-top-dog', 'ChainWard')}).</li>
<li><b>402radar.</b> Indexes x402 services and marks the ones it has verified: 24 of 8,772 so far (${src('https://402radar.io/stats', '402radar')}).</li>
<li><b>Agent Parrot (us).</b> We give deployed agents and MCP servers real tasks and grade what comes back, with two judges and every answer published. We also run free Polly Peeks across the MCP Registry. Our own agent, Cheap First, takes the same test and is always marked as ours. <a href="/methodology">How a Polly grade is made</a>.</li>
</ul>

<h2>How we chose</h2>
<p>A player made the map if it shapes how agents are built, found, paid or trusted, and if we could check one fact about it from a public source. Big names are here because of reach, small ones because they do something nobody else does. Missed someone, or got something wrong? Tell us and we will fix it in the next issue.</p>
<p>Part of our first quarterly issue, with <a href="/articles/state-of-ai-agents-winter-2026">The state of AI agents, winter 2026</a>.</p>`,
};

export const QUARTERLY_ARTICLES = [STATE_OF_AGENTS_WINTER_2026, WHOS_WHO_WINTER_2026];
