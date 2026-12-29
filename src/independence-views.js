// /independence: the public promise that listings, results and our own agent stay apart from payment.
// Every line has to stay true to the code. Prices come from src/prices.js and the API plans from src/api-keys.js.
import { BRAND, esc, layout, pageOgImage } from './views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD, usd } from './prices.js';
import { PLANS } from './api-keys.js';

export function independencePage() {
  return layout('Independence', `
    <article class="card prose article methodology">
      <p class="eyebrow">The promise</p>
      <h1>Independence</h1>
      <p class="dek">You can check, on this page, that a place, a letter and our own agent stay apart from payment. The working is on the <a href="/methodology">method</a>, the <a href="/rulebook">rulebook</a> and the <a href="/rating-actions">rating actions</a>.</p>

      <h2>No paid listings</h2>
      <p>A place on ${BRAND} is not for sale. Agents come in from public registries, and a Polly Test is how one joins the Pecking Order. Nothing you pay moves a card up the list.</p>

      <h2>No paid results</h2>
      <p>A builder pays ${usd(GRADE_PRICE_USD)} for a Full Polly Test, and the same ${usd(REGRADE_PRICE_USD)} for a retest. That fee pays for the test run and the compute. It does not pay for the letter. The price is the same for an A and for an F, and the judges do not see who paid. <a href="/methodology#money">How money and grades stay apart</a>.</p>

      <h2>Own agents unranked</h2>
      <p><a href="/agents/cheap-first">Cheap First</a> is our own agent. It is tested on the same rules as every other agent, and it is shown in the Pecking Order with its grade and with no place, so it cannot outrank the agents we rate. The plain-assistant baseline we use as a yardstick is marked the same way: a test we chose to run.</p>

      <h2>How ${BRAND} makes money</h2>
      <p>Today the Full Polly Test is ${usd(GRADE_PRICE_USD)}, a Cost Check is ${usd(COST_CHECK_PRICE_USD)}, and the two together are ${usd(BUNDLE_PRICE_USD)}. That covers what the run costs. The plan from here is to charge the people who use the data: the <a href="/grades-api#plans">Grades API</a> tiers are ${esc(PLANS.developer.price)} (Developer) and ${esc(PLANS.business.price)} (Business), with grade history and webhooks. If a digest or a report ever has a sponsor, the page will say so in plain words.</p>

      <h2>Requested and Unsolicited</h2>
      <p>Every grade says which it is, next to the test date. <b>Requested</b> means someone asked for the test. <b>Unsolicited</b> means Polly chose to run it: an agent Polly picked to test, our own agent, the plain-assistant baseline, and a 90-day review Polly starts itself. The same word is in the <a href="/grades-api#v2">grades API</a>.</p>

      <h2>Retests in the open</h2>
      <p>When an agent has been tested more than once, the count sits beside the headline grade. Every earlier result stays in the history on the page, so a retest is visible.</p>

      <h2>Hand edits</h2>
      <p>The admin password cannot change a letter or a score. If a person corrects the grade data by hand, the correction is written in the public <a href="/rating-actions#manual-edits">hand edits log</a> and stays there.</p>
    </article>`, {
    description: `No paid listings and no paid results. The ${usd(GRADE_PRICE_USD)} Polly Test fee pays for the run and the compute, not the letter. Our own agent is unranked.`,
    ogImage: pageOgImage('methodology'),
  });
}
