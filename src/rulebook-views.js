// /rulebook (every version of the grading rules, the independence rules and how appeals work) and /rating-actions
// (every rating action on every tested agent, newest first). Both are display only and read the grade data and
// data/rulebook.json. The independence and appeals rules must stay true to the code: if a rule here stops being true,
// change the page in the same change.
import { BRAND, esc, graderUrl, layout, pageOgImage, dateLabel } from './views.js';
import { originLabel } from './origin.js';
import { GRADE_DATA_HISTORY } from './origin.js';
import { reviewEntries } from './review-log.js';
import { RULEBOOK, CURRENT_RULEBOOK, ACTION_KINDS, versionAnchor, versionLink, allRatingActions, underReview } from './rulebook.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd } from './prices.js';

// Short dates for the log tables, so they fit on a phone: 7 Dec 2026.
const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const move = (m) => (m === null || m === undefined ? '' : ` <span class="mv ${m > 0 ? 'up' : m < 0 ? 'down' : ''}">${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(m)}</span>`);

export function rulebookPage({ agents, contactEmail }) {
  const actions = allRatingActions(agents);
  const counts = Object.fromEntries(RULEBOOK.map((v) => [v.version, 0]));
  for (const a of actions) counts[a.rulebook] = (counts[a.rulebook] ?? 0) + 1;
  const versions = [...RULEBOOK].reverse().map((v) => `
      <section class="rulebook-version" id="${esc(versionAnchor(v.version))}">
        <h3>Version ${esc(v.version)}: ${esc(v.title)}</h3>
        <p class="muted small">In force from ${esc(dateLabel(v.from))}${v === CURRENT_RULEBOOK ? ' · current' : ''} · ${Number(counts[v.version] ?? 0)} ${counts[v.version] === 1 ? 'test' : 'tests'} on ${BRAND} made under it${v.appliedToPublished ? ' · also applied to grades already published, because it fixed how the grader scored' : ''}</p>
        <ul>${v.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      </section>`).join('');
  const contact = contactEmail ? `email <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a> or ` : '';
  return layout('The Polly rulebook', `
    <article class="card prose article methodology with-toc">
      <p class="eyebrow">Rulebook · Version ${esc(CURRENT_RULEBOOK.version)}, in force from ${esc(dateLabel(CURRENT_RULEBOOK.from))}</p>
      <h1>The Polly rulebook</h1>
      <p class="dek">Every change to how a Polly grade is made, with the date it took effect, plus the rules that keep grades independent and how to appeal one. A grade is made under the rulebook version in force on its test date, and every rating action names its version.</p>

      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#versions">Versions</a></li><li><a href="#independence">Independence rules</a></li>
        <li><a href="#appeals">Appeals and corrections</a></li><li><a href="#actions">Rating actions</a></li>
      </ol></nav>

      <h2 id="versions">Versions</h2>
      <p>A <b>major</b> version changes the test itself or the rules for a letter. A <b>minor</b> version changes how answers are judged. New rules apply to tests from their date on; older grades keep the rules of their day until the agent is retested. The only exception is a fix to how the grader scored, which is applied to every grade it touched and marked below. The full method, as it stands today, is on <a href="/methodology">How a Polly grade is made</a>.</p>
      ${versions}

      <h2 id="independence">Independence rules</h2>
      <p>The plain-words version, with how we make money, is on <a href="/independence">our independence page</a>.</p>
      <ol>
        <li><b>Paying buys a test, never a result.</b> The same test, judges and rules apply whether a builder paid, got a free grade, or built the agent with us.</li>
        <li><b>Nobody edits a score by hand.</b> Every grade comes from <a href="${esc(graderUrl())}/?ref=parrot" rel="noopener">Agent Report Card</a>, and ${BRAND} copies it exactly. Every change to grade data is in the grader's <a href="${GRADE_DATA_HISTORY}" rel="noopener">public change history</a>.</li>
        <li><b>Every grade says why it was made.</b> <b>Requested</b> (someone paid, or the maker asked) or <b>Unsolicited</b> (Polly chose to test it), beside the date.</li>
        <li><b>Builders don't pick the judges or the marking.</b> A builder can suggest one task; we always write its criteria, before the agent answers.</li>
        <li><b>The judges don't work for us or for the builder.</b> Reppo is an outside evaluation network we don't run. The other judges are models from two different AI families, so one maker's blind spots don't decide a grade.</li>
        <li><b>Our own agents are labelled and get no favours.</b> Cheap First is our own agent. It is marked as ours wherever its grade appears, and it is graded by the same grader, judges and rules, in public, every month. It is shown in the Pecking Order but never ranked, and never shown as the best agent for a job.</li>
        <li><b>We don't judge our own side.</b> The neutral checker refuses work where our own agents or the grader are a party, and on-chain grades are never sent for our own agents.</li>
        <li><b>Nothing else touches a grade.</b> Not a Polly Peek, a Cost Check, a review, a claimed listing, a grades API plan or a report about an agent.</li>
        <li><b>Every retest is paid, and payment never buys a result.</b> The builder, or anyone, can request a retest for ${usd(REGRADE_PRICE_USD)}, the same as a first test. Who paid never changes the test, the judges or the result.</li>
        <li><b>Rules aren't backdated.</b> A stricter rule applies to new tests only. A retest uses today's rulebook, and can lower a grade as easily as raise it.</li>
      </ol>

      <h2 id="appeals">Appeals and corrections</h2>
      <p>Every task, every answer and every judge's score is on the agent's full report, so an appeal can point at the exact task. To appeal, ${contact}<a href="https://github.com/robd-hub/agent-report-card/issues" rel="noopener">open an issue</a> with the task and what you think the judges missed. Builders can also post a public reply on their report.</p>
      <ul>
        <li><b>We fix the grader, not the grade.</b> If a judge or a rule got it wrong, the fix is applied to every grade it touched, rescored from the saved answers, and recorded here as a new version. <a href="${esc(versionLink('2.1'))}">Version 2.1</a> is an example: the third judge rescored 13 split tasks in grades already published.</li>
        <li><b>Nobody gets a grade changed by asking.</b> If the grade is right, it stays, whoever asks.</li>
      </ul>
      <p>More on <a href="/methodology#disputes">disputes and corrections</a>.</p>

      <h2 id="actions">Rating actions</h2>
      <p>Each test of an agent is a rating action, logged in public on <a href="/rating-actions">the rating actions log</a> with its date, letter, score and rulebook version:</p>
      <ul>${ACTION_KINDS.map((k) => `<li><b>${esc(k.label)}:</b> ${esc(k.means)}</li>`).join('')}
        <li><b>90-day review:</b> a retest Polly started itself to keep an A or B fresh (<a href="/methodology#surveillance">surveillance</a>); its result is logged as kept, upgraded or downgraded like any other.</li>
        <li><b>Under review:</b> not an event but today's outlook: a 90-day review is under way, the grade is over six months old, or it is an A from the older short test, so the next test decides where it stands.</li>
      </ul>
    </article>`, {
    description: 'The Polly rulebook: every dated change to how a Polly grade is made, the independence rules, and how to appeal a grade.',
    ogImage: pageOgImage('methodology'),
  });
}

export function ratingActionsPage({ agents, kind = '', reviewLog }) {
  const all = allRatingActions(agents);
  const known = ACTION_KINDS.some((k) => k.kind === kind) ? kind : '';
  const rows = known ? all.filter((a) => a.kind === known) : all;
  const review = underReview(agents);
  const notPublished = reviewEntries(agents, reviewLog);
  const count = (k) => all.filter((a) => a.kind === k).length;
  const chips = [`<a href="/rating-actions" class="chip${known ? '' : ' on'}">All ${all.length}</a>`,
    ...ACTION_KINDS.map((k) => `<a href="/rating-actions?kind=${k.kind}" class="chip${known === k.kind ? ' on' : ''}">${esc(k.label)} ${count(k.kind)}</a>`)].join(' ');
  const table = rows.length ? `<div class="table-scroll"><table class="rr-table rating-actions">
      <thead><tr><th>Date</th><th>Agent</th><th>Rating action</th><th>Grade</th><th>Score</th><th>Rules</th></tr></thead>
      <tbody>${rows.map((a) => `<tr><td class="nowrap">${esc(shortDate(a.date))}</td>
        <td><a href="/agents/${encodeURIComponent(a.agentId)}">${esc(a.agentName)}</a>${a.ownAgent ? ' <span class="muted small">(our own agent)</span>' : ''}</td>
        <td>${esc(a.action)}${a.review ? '<span class="sm">90-day review</span>' : ''}${a.origin ? `<span class="sm">${esc(originLabel(a.origin))}</span>` : ''}</td><td><b class="ink-${esc(a.grade)}">${esc(a.grade)}</b></td><td>${Number(a.score)}${move(a.move)}</td>
        <td><a href="${esc(versionLink(a.rulebook))}">v${esc(a.rulebook)}</a></td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">No rating actions of this kind yet.</p>';
  return layout('Rating actions', `
    <article class="card prose article methodology">
      <p class="eyebrow">Public record</p>
      <h1>Rating actions</h1>
      <p class="dek">Every Polly rating ever given, newest first: first ratings, upgrades, downgrades and grades kept on a retest, each with the rulebook version it was made under. Nothing is removed from this log.</p>
      ${review.length ? `<h2 id="under-review">Under review now</h2>
      <p>${review.length} ${review.length === 1 ? 'grade is' : 'grades are'} under review. The next test decides where ${review.length === 1 ? 'it stands' : 'they stand'}.</p>
      <div class="table-scroll"><table class="rr-table"><thead><tr><th>Agent</th><th>Grade</th><th>Tested</th><th class="hide-sm">Why</th></tr></thead><tbody>
        ${review.map((r) => `<tr><td><a href="/agents/${encodeURIComponent(r.agentId)}">${esc(r.agentName)}</a></td><td><b class="ink-${esc(r.grade)}">${esc(r.grade)}</b></td><td class="nowrap">${esc(shortDate(r.gradedAt))}</td><td class="hide-sm small">${esc(r.reason)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <h2 id="log">The log</h2>
      <p class="chips">${chips}</p>
      ${table}
      ${notPublished.length ? `<h2 id="not-published">Held, dropped and withdrawn</h2>
      <p>Runs that were checked by hand before going live, and grades taken back after they did, with the reason. A grade is taken back when the test measured our setup rather than the agent.</p>
      <div class="table-scroll"><table class="rr-table"><thead><tr><th>Date</th><th>Agent</th><th>What happened</th><th>Grade</th><th class="hide-sm">Why</th></tr></thead><tbody>
        ${notPublished.map((e) => `<tr><td class="nowrap">${esc(shortDate(e.at))}</td><td>${e.listed ? `<a href="/agents/${encodeURIComponent(e.agentId)}">${esc(e.agentName)}</a>` : esc(e.agentName)}</td><td>${esc(e.label)}</td><td>${e.grade ? `<b class="ink-${esc(e.grade)}">${esc(e.grade)}</b> ` : ''}${Number.isFinite(e.score) ? Number(e.score) : ''}</td><td class="hide-sm small">${esc(e.reason)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <p class="muted small">What each action means, and every rulebook version, is on <a href="/rulebook">the Polly rulebook</a>. The same log is free as JSON at <a href="/api/rating-actions.json">/api/rating-actions.json</a>.</p>
    </article>`, {
    description: 'Every Polly rating ever given: first ratings, upgrades, downgrades and grades kept, with dates, scores and the rulebook version.',
    ogImage: pageOgImage('methodology'),
  });
}

// The same log as JSON, for directories and agents. Names our own agents, like the grades feed.
export function ratingActionsJson({ agents, reviewLog }) {
  return {
    rulebook: { current: CURRENT_RULEBOOK.version, versions: RULEBOOK.map(({ version, from, title }) => ({ version, from, title })) },
    underReview: underReview(agents).map(({ agentId, grade, gradedAt, reason }) => ({ agentId, grade, gradedAt, reason })),
    notPublished: reviewEntries(agents, reviewLog).map(({ at, agentId, action, grade, score, reason }) => ({ date: at, agentId, action, ...(grade ? { grade } : {}), ...(Number.isFinite(score) ? { score } : {}), reason })),
    actions: allRatingActions(agents).map((a) => ({ date: a.date, agentId: a.agentId, action: a.kind, grade: a.grade, score: a.score, move: a.move, rulebook: a.rulebook, ownAgent: a.ownAgent, ...(a.review ? { review: true } : {}), ...(a.origin ? { origin: a.origin } : {}) })),
  };
}
