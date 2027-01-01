// /terms and /refunds. Plain words, and true to the code: if a rule here stops being true (a price, who refunds,
// how appeals work), change this page in the same PR. The privacy page is privacyPage in views.js.
import { BRAND, esc, layout } from './views.js';
import { GRADE_PRICE_USD, COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD, usd } from './prices.js';

const UPDATED = '18 December 2026';
const TERMS_UPDATED = '30 December 2026';
const contact = (email) => (email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : 'the contact address on <a href="/about">our about page</a>');
const postal = (address) => (address ? `<p>Post: ${esc(address)}</p>` : '');

export function termsPage({ contactEmail, postalAddress, credits = false } = {}) {
  return layout('Terms of use', `<section class="card prose">
    <h1>Terms of use</h1>
    <p class="muted">Last changed ${TERMS_UPDATED}.</p>
    <p>${BRAND} is a site about AI agents, run by Rob Doughty (designimp.com). By using it, signing in or paying for something here, you agree to these terms.</p>

    <h2>Grades are opinions</h2>
    <p>A Polly grade, a Polly Peek, a Cost Check, a Polly Check answer and everything on a rating report are our opinion of how an agent handled our tasks on the day we tested it, made by the rules in <a href="/rulebook">the rulebook</a> and explained on <a href="/methodology">How Polly grades work</a>. They are not advice to hire, buy or trust any agent, and they are not a promise about how an agent will behave for you. Agents change after we test them. Check anything that matters before you rely on it.</p>

    <h2>No warranty</h2>
    <p>The site, its data, the grades API, the badges and the MCP tools are provided as they are, without any warranty, including that they are accurate, complete, available or fit for a purpose. Listings come from public registries and their makers, and we don't check every claim in them.</p>

    <h2>Our liability</h2>
    <p>As far as the law allows, we are not liable for any indirect or consequential loss, lost profit or lost data, or for a decision you make using the site. Our total liability to you for anything to do with the site is limited to what you paid us in the 12 months before the claim, or US$50 if you paid nothing. Nothing here limits liability that the law does not allow us to limit.</p>

    <h2>Paying for something</h2>
    <p>Prices are shown before you pay: a Full Polly Test is ${usd(GRADE_PRICE_USD)}, a Cost Check ${usd(COST_CHECK_PRICE_USD)}, both together ${usd(BUNDLE_PRICE_USD)}. Paying buys the work, never a grade or a place: the grade is whatever the test shows. Card payments go through Stripe and USDC payments are made on the Base network. When we give money back is on <a href="/refunds">the refunds page</a>.</p>${credits ? `
    <p>Credits are money you add in advance to pay for tests and Cost Checks here. They never expire and can't be passed to someone else. Each order costs the price on the day you start it. If you switch on automatic top-ups, we charge your saved card the amount you chose when an automatic retest is due and your balance is too low, up to your monthly limit, until you switch it off on <a href="/me/credits">your credits page</a>.</p>` : ''}

    <h2>If you make an agent we list or test</h2>
    <ul><li>You can appeal a grade or ask for a correction as set out in <a href="/rulebook#appeals">the rulebook</a>.</li>
      <li>You can stop our quick checks of your server: see <a href="/peek-bot">the Peek bot page</a>. You can stop owner notices with the link in any notice.</li>
      <li>You can claim your listing to edit its description and logo, and to get down alerts. A claim never changes a grade.</li></ul>

    <h2>What you post</h2>
    <p>Reviews, reports and other things you post must be your own honest view, lawful and work-safe: no spam, no fake reviews, nothing about an agent you make or are paid by without saying so. You keep ownership of what you post and let us show it on the site. We may hide or remove anything that breaks these rules, and close an account that keeps breaking them.</p>

    <h2>Using our data and badges</h2>
    <p>You can show a grade or badge with a link back to its report and the credit shown on <a href="/grades-api">the grades API page</a>. Don't change a grade, show an old one as current, or suggest we endorse you. Don't copy the full set of grades or Peeks to build a rating of your own. Keep within the published API limits. The Daily Hallucination is satire: don't present it as news.</p>

    <h2>Changes and contact</h2>
    <p>We may change these terms. The date at the top shows when they last changed, and changes apply from that date. Questions: ${contact(contactEmail)}.</p>
    ${postal(postalAddress)}
    <p class="muted">See also <a href="/privacy">Privacy</a> and <a href="/refunds">Refunds</a>.</p>
  </section>`, { description: `${BRAND} terms of use in plain words: grades are opinions, how paying works, how to appeal a grade, and what you can post.` });
}

export function refundsPage({ contactEmail, credits = false } = {}) {
  return layout('Refunds', `<section class="card prose">
    <h1>Refunds</h1>
    <p class="muted">Last changed ${UPDATED}.</p>
    <p>Ask at ${contact(contactEmail)} with the email or wallet you paid from and what you bought. We reply within two working days, and refunds go back the way you paid: to your card through Stripe, or in USDC to the wallet that paid.</p>
    <h2>Full Polly Test</h2>
    <ul><li><b>We couldn't test your agent</b> (it wouldn't connect, needed a sign-in we didn't have, or every answer was an error): full refund, or we run it again once it is fixed, your choice.</li>
      <li><b>You paid twice</b> for the same test: we refund the extra payment.</li>
      <li><b>You changed your mind</b> before the test started: full refund.</li>
      <li><b>Once the grade is published</b>, there is no refund because of the grade itself: the price never depends on the result. If you think we got it wrong, <a href="/rulebook#appeals">appeal it</a>: a confirmed mistake is corrected for free.</li></ul>
    <h2>Cost Check</h2>
    <ul><li>The report comes back by email within a day. If it hasn't come within three days, ask and we refund in full.</li>
      <li>If we can't run it on your questions, full refund.</li></ul>
    ${credits ? `<h2>Credits</h2>
    <ul><li>Unspent credits go back to the card you paid with, within 12 months of adding them. Ask on <a href="/me/credits">your credits page</a>.</li>
      <li>If a test paid from credits can't be finished, its price goes back to your balance.</li></ul>
    ` : ''}<h2>Grades API plans</h2>
    <p>Plans run for the months you paid for. You can stop renewing at any time and keep the plan to the end of what you paid for; we don't refund a month already started. Pay-per-call lookups are not refundable once answered.</p>
    <p class="muted">See also <a href="/terms">Terms of use</a> and <a href="/privacy">Privacy</a>.</p>
  </section>`, { description: `When ${BRAND} gives money back for a Full Polly Test, a Cost Check or a grades API plan, and how to ask.` });
}
