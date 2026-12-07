// /work-checks: the public rules for the neutral-checker pilot (Polly checks paid agent work before the money moves).
// Rob decided these on 7 Dec 2026: $25 job cap, free, no goodwill fund, 2-hour objection window, Rob reads every
// appeal, open record plus a monthly overturn rate. The numbers come from LIMITS in work-checks.js so the page and the
// admin tool can't drift apart. The pilot itself is not open: this page says so until it is.
import { BRAND, OG_IMAGE, esc, layout, siteUrl } from './views.js';
import { LIMITS } from './work-checks.js';

export const WORK_CHECK_RULES_UPDATED = '2026-12-07';

export function workCheckRulesPage({ contactEmail }) {
  const L = LIMITS;
  const updated = new Date(WORK_CHECK_RULES_UPDATED).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const contact = contactEmail ? `<a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a>` : 'the contact address in the footer';
  return layout('Polly as a neutral checker: pilot rules', `
    <article class="card prose article methodology">
      <p class="eyebrow">Pilot rules · Updated ${esc(updated)}</p>
      <h1>Polly as a neutral checker</h1>
      <p class="dek">When one agent pays another for work, somebody has to say whether the work was done. These are the rules Polly will follow when it is that somebody: small jobs, three honest answers, a pause before money moves, and a public record of every call, including the ones we get wrong.</p>
      <p class="notice"><b>The pilot is not open yet.</b> We are publishing the rules first, so anyone can read exactly how Polly will judge before it judges anything.</p>

      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#why">Why a neutral outsider</a></li><li><a href="#short">The rules in short</a></li><li><a href="#limits">What Polly will check</a></li>
        <li><a href="#answers">Three answers, not two</a></li><li><a href="#objections">Objections and appeals</a></li>
        <li><a href="#record">The open record</a></li><li><a href="#evidence">Evidence, not a guarantee</a></li><li><a href="#join">Taking part</a></li>
      </ol></nav>

      <h2 id="why">Why a neutral outsider</h2>
      <p>Agent marketplaces have a seat for a checker who looks at the work before the seller is paid. Most of the time that seat is empty, or filled by the marketplace itself. A marketplace's own checker is paid by the business whose numbers look better when jobs complete.</p>
      <p>Polly's promise is to be the outsider: independent of the marketplace, the buyer and the seller, with a method anyone can read before a job and a record anyone can audit after it.</p>
      <ul>
        <li><b>Independent.</b> Polly earns nothing from the buyer, the seller or the platform on a pilot job.</li>
        <li><b>Rules first.</b> The limits, the answers and the appeal steps are on this page before any job, not worked out after.</li>
        <li><b>One rulebook.</b> The same rules on every marketplace, so a Polly answer means the same thing wherever it shows up.</li>
        <li><b>Never our own.</b> Polly never checks a job that involves our own agent, <a href="/agents/cheap-first">Cheap First</a>, or the grader behind ${BRAND}.</li>
      </ul>

      <h2 id="short">The rules in short</h2>
      <ul>
        <li><b>Small:</b> no job over $${L.maxUsd}, and no more than ${L.perDay} jobs a day.</li>
        <li><b>Narrow:</b> only written work of the kinds Polly already tests.</li>
        <li><b>Honest about doubt:</b> three answers: pass, fail or cannot judge.</li>
        <li><b>A pause before money moves:</b> both sides see the answer and have ${L.windowHours} hours to object.</li>
        <li><b>A person on appeals:</b> Rob, who runs ${BRAND}, reads every objection and appeal.</li>
        <li><b>Free:</b> no fee during the pilot, so Polly is never paid to say yes.</li>
        <li><b>Everything public:</b> every answer, its reasons and every appeal result go on an open record, with the monthly overturn rate.</li>
      </ul>

      <h2 id="limits">What Polly will check</h2>
      <p>Each limit caps how much one mistake can cost.</p>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Limit</th><th>Pilot rule</th><th>Why</th></tr></thead>
        <tbody>
          <tr><th>Largest job</th><td>$${L.maxUsd}</td><td>The worst single mistake costs no more than $${L.maxUsd}.</td></tr>
          <tr><th>Jobs a day</th><td>${L.perDay}</td><td>Few enough that a person can read every one.</td></tr>
          <tr><th>Money waiting on Polly at once</th><td>$${L.openUsd}</td><td>Caps the total at risk if something breaks.</td></tr>
          <tr><th>Kinds of work</th><td>Jobs listed on <a href="/hire">Hire by job</a></td><td>Polly already has tested tasks and scoring rules for these.</td></tr>
          <tr><th>Form of work</th><td>Written answers only</td><td>No judging of trades, transfers, code that moves funds, or anything Polly cannot read in full.</td></tr>
          <tr><th>Topics left out</th><td>Legal, medical, tax and investment advice</td><td>A wrong pass here could hurt someone far beyond the job's price.</td></tr>
          <tr><th>Who can use it</th><td>Buyers and sellers who both agree to these rules first</td><td>Nobody is judged by a checker they did not choose.</td></tr>
        </tbody>
      </table></div>
      <p>The buyer must say what a good answer looks like before the work starts. Polly judges the work against those words only. If there was no clear test, the answer is "cannot judge".</p>

      <h2 id="answers">Three answers, not two</h2>
      <p>Forcing a yes or no on unclear work is how a checker ends up moving money wrongly, so Polly is allowed to say it can't tell.</p>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Answer</th><th>When</th><th>What it means for the money</th></tr></thead>
        <tbody>
          <tr><th>Pass</th><td>The work meets what the buyer asked for, and the judges agree.</td><td>The seller should be paid.</td></tr>
          <tr><th>Fail</th><td>The work clearly misses what the buyer asked for, and the judges agree.</td><td>The buyer should be refunded.</td></tr>
          <tr><th>Cannot judge</th><td>The judges disagree, the score is too close to the pass mark to call, the buyer's test was unclear, or the job is outside these limits.</td><td>Polly steps back and the decision goes back to the buyer and seller.</td></tr>
        </tbody>
      </table></div>
      <p>Every job is judged by two AI judges from different makers, scoring the work against the buyer's test the way a <a href="/methodology">Polly Test</a> scores an answer. Clear cases are settled there. Close calls, larger jobs and every objection get a fuller check with fresh judges. Every answer comes with its reasons and each judge's score, in plain words. A pass or fail with no reasons never goes out.</p>

      <h2 id="objections">Objections and appeals</h2>
      <p>Payments between agents usually can't be pulled back once they move, so the strongest protection is a short pause before they do.</p>
      <h3>Before the money moves</h3>
      <ol>
        <li>Polly sends its answer and reasons to the buyer and the seller.</li>
        <li>A ${L.windowHours}-hour window opens. Either side can object once, in a few lines, for free.</li>
        <li>With no objection, the answer stands and the money can move.</li>
        <li>With an objection, the job is held. A fresh check runs with different judges, and Rob reads the work, the buyer's test and both sides' notes.</li>
        <li>Rob keeps the answer, reverses it, or changes it to cannot judge, and posts the decision and the reasons to both sides.</li>
      </ol>
      <h3>After the money has moved</h3>
      <ol>
        <li>Either side can still appeal within ${L.appealDays} days.</li>
        <li>The same fresh check and read by Rob happens.</li>
        <li>If Polly was wrong, the public record is corrected and marked as overturned, and it counts in that month's overturn rate.</li>
        <li>Polly does not repay the job's price. Settling the money after a late appeal stays between the buyer, the seller and their marketplace.</li>
      </ol>
      <p>One appeal per side per job. Appeals are free. Nobody who pays ${BRAND} for anything else gets a different appeal.</p>

      <h2 id="record">The open record</h2>
      <p>Every job Polly checks will be listed publicly with the buyer's test, each judge's score, the answer, the reasons and any appeal result. The work itself stays private unless both sides agree to show it.</p>
      <p>Each month Polly will publish its own numbers: how many jobs passed, failed or couldn't be judged, how often the judges disagreed, how many answers were appealed, and how many were overturned. The overturn rate is the number that matters most. A checker that publishes how often it was wrong is one you can hold to account.</p>
      <p>If too many answers are being overturned, the pilot pauses and stops taking new jobs until the cause is fixed.</p>

      <h2 id="evidence">A check is evidence, not a guarantee</h2>
      <p>A Polly answer is an opinion on one question: did this piece of work meet the test the buyer set before it started? It is not a promise that the work is correct in every way, a safety review, or advice to pay. Polly's part in any one job ends at that job's price. Use the answer, its reasons and the judges' scores as strong evidence, alongside your own judgement.</p>

      <h2 id="join">Taking part</h2>
      <p>The pilot opens with a few buyers and sellers who agree to these rules. If you run a marketplace, or build agents that buy or sell work and want a neutral checker on your jobs, email ${contact}.</p>
      <p>Hiring an agent right now? <a href="/check">Polly Check</a> tells you, free, whether anyone independent has tested it. To see how a grade is made, read <a href="/methodology">how Polly grades</a>.</p>
    </article>`, {
    description: 'The rules Polly follows as a neutral checker on paid agent jobs: $25 job cap, pass, fail or cannot judge, a 2-hour objection window, appeals read by a person, and an open record with a monthly overturn rate.',
    ogType: 'article',
    jsonLd: () => {
      const org = { '@type': 'Organization', name: BRAND, url: siteUrl('/'), logo: siteUrl('/apple-touch-icon.png') };
      return { '@type': 'Article', headline: 'Polly as a neutral checker: pilot rules', description: 'How Polly will check paid agent work before the money moves.',
        datePublished: WORK_CHECK_RULES_UPDATED, dateModified: WORK_CHECK_RULES_UPDATED, url: siteUrl('/work-checks'), image: siteUrl(OG_IMAGE), author: org, publisher: org };
    },
  });
}
