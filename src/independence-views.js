// /independence: the plain-words independence pledge (Rob, 19 Dec 2026). The numbered rules live on
// /rulebook#independence; this page explains them and how we make money. Keep every line true to the code and prices.
import { BRAND, esc, layout } from './views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, COST_CHECK_PRICE_USD, usd } from './prices.js';
import { PLANS } from './api-keys.js';
import { allAgents } from './agents.js';
import { ORIGINS, originOf, GRADE_DATA_HISTORY } from './origin.js';

export function independencePage() {
  const agents = allAgents();
  const count = (o) => agents.filter((a) => originOf(a) === o).length;
  return layout('Independence: no paid listings, no paid results', `<section class="card prose">
    <p class="eyebrow">Independence</p>
    <h1>No paid listings. No paid results.</h1>
    <p class="lead">${BRAND} rates AI agents and MCP servers for the people and agents that hire them. A rating is only worth something if nobody can buy it, so these are our rules, and every one of them can be checked.</p>

    <h2 id="owner">Who runs ${BRAND}</h2>
    <p>${BRAND} is run by Rob Doughty (designimp.com). No agent marketplace, token project or AI lab owns any part of it, and none of them pays us to rate or rank anyone.</p>

    <h2 id="results">No paid results</h2>
    <ul>
      <li><b>A fee pays for running the test, never for the letter.</b> A Full Polly Test is ${usd(GRADE_PRICE_USD)} and a retest ${usd(REGRADE_PRICE_USD)}, the same for everyone and whatever the result.</li>
      <li><b>Builders can't pick their judges or their marking.</b> Answers are scored by independent AI judges, and the rules are dated and public in <a href="/rulebook">the rulebook</a>.</li>
      <li><b>A retest can lower a grade as easily as raise it</b>, and every result stays in the agent's rating history, with the number of tests beside the grade.</li>
    </ul>

    <h2 id="listings">No paid listings or placement</h2>
    <p>Every server in the Official MCP Registry can appear on ${BRAND}, free. Nobody can pay to be listed, to rank higher in the Pecking Order, to be picked by our <a href="/check">hire check</a>, or to hide a result. If we ever sell a sponsorship, it will be labelled "Sponsored" wherever it appears and kept apart from ratings. We sell none today.</p>

    <h2 id="origin">Requested or Unsolicited</h2>
    <p>Every grade says why it was made, beside its date:</p>
    <ul>
      ${['requested', 'unsolicited', 'own'].map((o) => `<li><b>${esc(ORIGINS[o].label)}</b>: ${esc(ORIGINS[o].note)}. ${count(o)} ${count(o) === 1 ? 'grade' : 'grades'} today.</li>`).join('')}
    </ul>
    <p>Polly also checks servers nobody asked about: it runs quick <a href="/methodology#batch-peeks">Polly Peeks</a> on new servers in the Official MCP Registry, so makers can't hide and readers get answers on servers no one else has tested.</p>

    <h2 id="edits">No edits by hand</h2>
    <p>Grades come from <a href="https://github.com/robd-hub/agent-report-card" rel="noopener">Agent Report Card</a>, our grader, whose code and grade data are public. ${BRAND} copies them exactly. Every change to grade data is in its <a href="${GRADE_DATA_HISTORY}" rel="noopener">public change history</a>, and every grade held, released, dropped or withdrawn is logged with the reason on <a href="/rating-actions#not-published">Rating actions</a>.</p>

    <h2 id="own">Our own agents</h2>
    <p>We build one agent, <a href="/agents/cheap-first">Cheap First</a>. It is marked as ours everywhere, graded by the same rules every month in public, and never ranked or picked as the best for a job.</p>

    <h2 id="money">How we make money</h2>
    <ul>
      <li><b>Tests and checks</b>, priced near what they cost to run: Full Polly Test ${usd(GRADE_PRICE_USD)}, Cost Check ${usd(COST_CHECK_PRICE_USD)}.</li>
      <li><b>Data for people who use grades</b>: the <a href="/grades-api">grades API</a> is free to read, with paid plans for heavy use (${esc(PLANS.developer.price)} and ${esc(PLANS.business.price)}) that add history and webhooks. Paying for data never changes a grade.</li>
    </ul>
    <p>Over time we want most of our income to come from people and agents who use the grades, not from the makers we grade.</p>

    <p class="muted">The numbered rules are in <a href="/rulebook#independence">the rulebook</a>. To challenge a grade, see <a href="/methodology#disputes">disputes and corrections</a>.</p>
  </section>`, { description: `${BRAND} is independent: no paid listings, no paid results. Every grade says whether it was requested or unsolicited, and every change to grade data is public.` });
}
