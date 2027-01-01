// Pages for Cost Check: /cost-check (what you get, a sample report, price), /cost-check/order (the form),
// /cost-check/<id> (the order, private to whoever placed it: their account or the emailed private link), /admin/cost-checks and the "Cost Checked" card
// for agent pages. See src/cost-checks.js.
import { layout, esc, dateLabel } from './views.js';
import { pageVideos } from './videos.js';
import { COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD, usd } from './prices.js';

export const STATUSES = {
  new: 'Waiting for payment',
  paid: 'Paid, in the queue',
  running: 'Running',
  delivered: 'Report sent',
  cancelled: 'Cancelled',
};
const HONEST = 'Cost Check never says "same quality". Every saving comes with the quality gap and the slowdown beside it, and the decision stays yours.';
const NO_GRADE = "It doesn't change your grade, your Squawk Score or your place in the Pecking Order.";

// A made-up example, laid out like the real report, so builders can see what they get before paying.
function sampleReport() {
  return `<section class="card section cc-sample" aria-labelledby="sample-h">
    <p class="eyebrow">Sample report · made-up numbers, to show the layout</p>
    <h2 id="sample-h">Cost Check: Invoice Helper</h2>
    <p class="cc-verdict">Cheap is enough for about 9 in 10 of your questions.</p>
    <div class="cc-tiles">
      <div class="cc-tile"><span class="muted small">Your model (Premium Model X)</span><b>$4.10</b><span class="small">for these 100 questions</span></div>
      <div class="cc-tile"><span class="muted small">Cheap first, premium if the check fails</span><b>$1.55</b><span class="small">for the same 100</span></div>
      <div class="cc-tile cc-hl"><span class="muted small">Saved</span><b>62%</b><span class="small">88 of 100 stayed on the cheap model</span></div>
    </div>
    <p><b>Monthly projection:</b> at 50,000 questions a month, about $775 against $2,050. This is a straight projection from your 100 questions, not a promise.</p>
    <h3>Quality, answer by answer</h3>
    <p class="small muted">A separate judge model read both answers to every question, unlabelled and in a random order. With no reference answers it gives its own reading: a second opinion, not proof.</p>
    <div class="table-scroll"><table class="cc-table">
      <thead><tr><th>Way</th><th class="num">Judge marked ok</th></tr></thead>
      <tbody><tr><td>Always your model</td><td class="num">97 of 100</td></tr>
        <tr><td>Cheap first</td><td class="num">94 of 100</td></tr>
        <tr><td>Cheap model alone</td><td class="num">81 of 100</td></tr></tbody>
    </table></div>
    <p><b>3 possible misses</b> are listed first: the cheap answer went back to the user and the judge marked it not ok. You see each question, both answers and the judge's note.</p>
    <h3>Speed</h3>
    <p>Cheap first is slower: median 3.4 s against 2.1 s on your model alone (slowest 1 in 10: 7.9 s against 4.6 s).</p>
    <h3>What you also get</h3>
    <ul class="plain-list"><li>Every escalation, so you can see what the check sent up to the premium model and why.</li>
      <li>A shareable summary with no questions or answers in it. It goes on your agent's page only if you say so.</li></ul>
  </section>`;
}

// The bundle starts on /request, so the Polly Test has the agent's address and description before anyone pays.
// Not offered for an agent Polly already tested: that is a retest on its own.
export const bundleHref = (from) => `/request?plan=bundle${from ? `&ref=${encodeURIComponent(from.ref)}` : ''}`;

export function costCheckPage({ from = null, price }) {
  const orderHref = `/cost-check/order${from ? `?ref=${encodeURIComponent(from.ref)}` : ''}`;
  return layout('Cost Check', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">For builders · ${usd(price.single)}</p>
      <h1>Cost Check</h1>
      <p class="lead">Could a cheap model do your agent's job, and what would you save? We run your own questions both ways and show you the cost, the quality and the speed side by side. Then you decide.</p>
      <div class="hero-actions"><a class="btn" href="${esc(orderHref)}">Order a Cost Check (${usd(price.single)})</a><a class="btn ghost" href="#sample-h">See a sample report</a></div>
      ${from ? `<p class="notice">For <a href="${esc(from.path)}"><b>${esc(from.name)}</b></a>.</p>` : ''}
    </div><img src="/polly/cost-check.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    ${pageVideos('/cost-check')}
    <div class="price-grid">
      <div class="card price"><h2>Cost Check</h2><p class="amount">${usd(price.single)}</p><ul>
        <li>Up to 100 of your own questions, run on your model and cheap first</li>
        <li>Cost each way, in dollars and as a percentage saved, plus a monthly projection</li>
        <li>Quality answer by answer from a separate judge model, misses first</li>
        <li>Median and slowest times: cheap first is slower, and the report says by how much</li>
        <li>A one-line verdict, from "Cheap is enough for 9 in 10" to "Stay on your model"</li>
        <li>A private report, back within a day</li></ul>
        <a class="btn" href="${esc(orderHref)}">Order a Cost Check</a></div>
      ${from?.tested ? '' : `<div class="card price"><h2>Cost Check + Full Polly Test</h2><p class="amount">${usd(price.bundle)}</p><ul>
        <li>Everything in the Cost Check</li>
        <li>A Full Polly Test: up to ten real tasks, two independent judges and a public grade</li>
        <li>How good your agent is, and how much it overpays, in one go</li></ul>
        <a class="btn ghost" href="${esc(bundleHref(from))}">Order both</a></div>`}
    </div>
    <section class="card section">
      <h2>Who it's for</h2>
      <p>Builders running an agent on an expensive model, such as GPT-5.5 or Claude Opus, with a real monthly bill. The Full Polly Test says how good your agent is. Cost Check says how much it overpays.</p>
      <p>A "Stay on your model" result is still worth having: it saves you testing it yourself.</p>
      <h2>How it works</h2>
      <ol class="plain-list">
        <li>Order here and pay ${usd(price.single)} by card.</li>
        <li>Upload your questions: a CSV with a <code>question</code> column (add <code>reference</code> if you know the right answer), or a text file with one question per line. 50 to 100 is best. Tell us your model, its price and roughly how many questions a month.</li>
        <li>We answer every question twice: on your model, and with Cheap First (a cheap model answers, a checker marks it, and only answers that fail go to your premium model). A separate judge reads both answers.</li>
        <li>You get the report by email within a day.</li>
      </ol>
      <p>No questions ready? Tick the box on the form and we'll draft a sample from your agent's description. The report labels it as a sample.</p>
    </section>
    ${sampleReport()}
    <section class="card section">
      <h2>Your questions stay private</h2>
      <ul class="plain-list">
        <li>Only the person running your Cost Check sees them. They are never shown on the site, used in benchmarks or posts, or put in a code repository.</li>
        <li>They are deleted 30 days after your order, or sooner if you ask.</li>
        <li>The summary card on your agent's page leaves out every question and answer, and appears only if you tick that it may.</li>
      </ul>
      <p class="muted small">${esc(HONEST)} A "Stay on your model" verdict is only shown if you choose.</p>
    </section>`, { description: `Cost Check: we run up to 100 of your own questions on your model and cheap first, and show the cost, the quality and the speed side by side. ${usd(COST_CHECK_PRICE_USD)}, private, back within a day.` });
}

function field({ name, label, help = '', value = '', bad, textarea = false, required = false, max, rows = 3, placeholder = '', type = 'text', inputmode = '' }) {
  const attrs = `name="${name}" id="cc-${name}"${required ? ' required' : ''}${max ? ` maxlength="${max}"` : ''} placeholder="${esc(placeholder)}"${inputmode ? ` inputmode="${inputmode}"` : ''}${bad ? ' aria-invalid="true" autofocus' : ''}`;
  return `<label class="${bad ? 'field-bad' : ''}" for="cc-${name}"><span>${esc(label)}${required ? ' <span class="muted">(needed)</span>' : ''}</span>
      ${textarea ? `<textarea ${attrs} rows="${rows}">${esc(value)}</textarea>` : `<input type="${type}" ${attrs} value="${esc(value)}">`}
      ${help ? `<small class="muted">${help}</small>` : ''}</label>`;
}

export function orderPage({ member, form = {}, agentRef = '', from = null, price, limits, error, field: badField, requestId = '' }) {
  const bad = (n) => badField === n;
  const signIn = member ? '' : `<p class="notice">No account needed. We email you a private link to your order, and only you get it. <a href="/signin?next=${esc(encodeURIComponent('/cost-check/order'))}">Sign in</a> if you'd like it on your account too.</p>`;
  return layout('Order a Cost Check', `
    <section class="page-head">
      <p class="eyebrow">${requestId ? `Full Polly Test + Cost Check · ${usd(price.bundle)}` : `Cost Check · ${usd(price.single)}`}</p>
      <h1>Order a Cost Check</h1>
      <p class="lead">Send up to ${Number(limits.maxQuestions)} of your agent's real questions. You pay on the next step, and the report comes back by email within a day.</p>
    </section>
    ${from ? `<p class="notice">For <a href="${esc(from.path)}"><b>${esc(from.name)}</b></a>.</p>` : ''}
    ${signIn}
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <form method="post" action="/cost-check/order" class="card section stack" id="cc-form">
      <input type="hidden" name="agentRef" value="${esc(agentRef)}">
      ${requestId ? `<input type="hidden" name="requestId" value="${esc(requestId)}">` : ''}
      <input type="hidden" name="fileName" id="cc-fileName" value="${esc(form.fileName ?? '')}">
      ${field({ name: 'agentName', label: 'Agent name', max: 100, value: form.agentName, placeholder: 'My Support Agent' })}
      ${field({ name: 'contactEmail', label: 'Email for the report', type: 'email', required: true, max: 200, value: form.contactEmail, bad: bad('contactEmail') })}
      ${field({ name: 'currentModel', label: 'The model your agent uses now', required: true, max: 100, value: form.currentModel, bad: bad('currentModel'), placeholder: 'GPT-5.5, Claude Opus 5.5, …' })}
      <div class="cc-pair">
        ${field({ name: 'priceIn', label: 'Its price: input', max: 20, value: form.priceIn, bad: bad('priceIn'), inputmode: 'decimal', placeholder: '5', help: 'Dollars per million input tokens' })}
        ${field({ name: 'priceOut', label: 'Its price: output', max: 20, value: form.priceOut, inputmode: 'decimal', placeholder: '25', help: 'Dollars per million output tokens. Leave both blank if you are not sure.' })}
      </div>
      ${field({ name: 'monthlyVolume', label: 'Roughly how many questions a month?', max: 20, value: form.monthlyVolume, bad: bad('monthlyVolume'), inputmode: 'numeric', placeholder: '50000', help: 'For the monthly projection. Optional.' })}
      <label class="${bad('questions') ? 'field-bad' : ''}" for="cc-file"><span>Your questions file</span>
        <input type="file" id="cc-file" accept=".csv,.txt,.jsonl,.json,text/csv,text/plain">
        <small class="muted">A CSV with a <code>question</code> column (and <code>reference</code> if you know the right answer), or a text file with one question per line. Up to ${Number(limits.maxQuestions)} questions, under 200 KB. 50 to 100 is best.</small></label>
      ${field({ name: 'questions', label: 'Or paste them here', textarea: true, rows: 6, value: form.questions, bad: bad('questions'), placeholder: 'One question per line' })}
      <p class="muted small" id="cc-count" role="status" aria-live="polite"></p>
      <label class="check"><input type="checkbox" name="draftSample" value="yes"${form.draftSample ? ' checked' : ''}> I don't have enough questions ready. Draft a sample from my agent's description (the report says it's a sample).</label>
      ${field({ name: 'whatItDoes', label: "What does your agent do?", textarea: true, max: 2000, value: form.whatItDoes, bad: bad('whatItDoes'), placeholder: 'A couple of sentences. Needed only if we draft sample questions.' })}
      ${field({ name: 'systemPrompt', label: 'Your system prompt (optional)', textarea: true, rows: 4, max: 20000, value: form.systemPrompt, help: 'Sent to both models, so the test matches how your agent really runs. Kept private and deleted with your questions.' })}
      ${requestId ? `<p class="notice">Your Full Polly Test details are saved. This order covers both, ${usd(price.bundle)}.</p>` : from?.tested ? '' : `<p class="muted small">Want a Full Polly Test too? <a href="${esc(bundleHref(from))}">Start with your agent's details</a>: ${usd(price.bundle)} for both.</p>`}
      ${agentRef ? `<label class="check"><input type="checkbox" name="shareOk" value="yes"${form.shareOk ? ' checked' : ''}> When it's done, you may show the summary card on ${esc(from?.name ?? 'my agent')}'s page (no questions or answers). You can change this later.</label>` : ''}
      <button type="submit">Continue to payment</button>
      <p class="muted small">Your questions are only seen by the person running your Cost Check, never shown on the site, and deleted 30 days after your order. ${esc(HONEST)}</p>
    </form>
    <script src="/cost-check.js" defer></script>`,
    { description: `Order a Cost Check for ${usd(price.single)}: send up to ${Number(limits.maxQuestions)} of your agent's real questions and see if a cheaper model can answer them as well.` });
}

export function myCostChecksBlock(rows = [], statuses = STATUSES) {
  if (!rows.length) return '';
  return `<section class="card section"><h2>Your Cost Checks</h2>
    <ul class="plain-list">${rows.map((r) => `<li><a href="/cost-check/${encodeURIComponent(r.id)}">${esc(r.agent_name || 'Cost Check')}</a>
      <span class="muted small">${esc(dateLabel(r.created_at))} · ${esc(statuses[r.status] ?? r.status)}</span></li>`).join('')}</ul></section>`;
}

// The card itself: the verdict, then the saving, the quality and the speed together, never one without the others.
function summaryBody(s, { quote = false } = {}) {
  return `<p class="cc-verdict">${quote ? `Verdict: “${esc(s.verdict)}”` : esc(s.verdict)}</p>
    <div class="facts">
      <span><b>${esc(s.savedPct)}${/%$/.test(s.savedPct) ? '' : '%'}</b> cheaper on ${esc(s.questions)} of the builder's own questions (${esc(s.costCheap)} against ${esc(s.costTheirs)})</span>
      <span>Judge marked ok: <b>${esc(s.okCheap)}</b> cheap first, against <b>${esc(s.okTheirs)}</b> on their own model</span>
      <span>Slower: median <b>${esc(s.speedCheap)}</b> against ${esc(s.speedTheirs)}</span>
    </div>
    ${s.monthly ? `<p class="small">${esc(s.monthly)} <span class="muted">(a projection)</span></p>` : ''}`;
}

export function costCheckedCard(row) {
  const s = row.summary ?? {};
  return `<section class="card section cc-card" id="cost-check">
    <p class="eyebrow">Cost Checked · ${esc(dateLabel(row.delivered_at || row.created_at))}</p>
    <h2>Could a cheap model do this agent's job?</h2>
    ${summaryBody(s, { quote: true })}
    <p class="muted small">Shared by the builder. A Cost Check runs the builder's own questions on their model and cheap first; a separate judge model compares the answers, which is a second opinion, not proof. The questions are never shown. ${esc(NO_GRADE.replace('your grade, your Squawk Score or your place', 'the grade, the Squawk Score or the place'))} <a href="/cost-check">What's a Cost Check?</a></p>
  </section>`;
}

export function orderStatusPage({ row, from, pay, price, statuses, limits, saved, guest = false, creditBox = '' }) {
  const amount = row.bundle ? price.bundle : price.single;
  const waiting = row.status === 'new';
  const payBlock = waiting
    ? `<section class="card section"><h2>Pay $${Number(amount)}</h2>
        ${pay ? `<p>Pay by card through Stripe. Your order number goes with the payment, so we can match them up.</p>
          <p><a class="btn" href="${esc(pay)}" rel="noopener">Pay $${Number(amount)} by card</a></p>
          <p class="muted small">${pay.startsWith('/') ? 'Stripe asks only for your card. Once it\'s paid, this page says so straight away and your order joins the queue.' : 'Already paid? We\'ll mark it here once we see it, usually within a few hours.'}</p>`
          : '<p>We\'ll email you a payment link within a day. Nothing to do until then.</p>'}${creditBox}</section>`
    : '';
  const s = row.summary;
  const share = row.agent_ref
    ? `<section class="card section"><h2>Show it on ${esc(from?.name ?? 'your agent')}'s page?</h2>
        <p>The card shows the verdict, the saving, the judge's counts and the speed. It never shows a question or an answer. It appears once your report is sent${s ? '' : ' and the summary is ready'}.</p>
        <form method="post" action="/cost-check/${encodeURIComponent(row.id)}/share" class="stack">
          <label class="check"><input type="checkbox" name="share" value="yes"${row.share_ok ? ' checked' : ''}> Show the Cost Checked card on ${esc(from?.name ?? 'my agent')}'s page</label>
          <button type="submit" class="ghost">Save</button></form>
        ${saved === 'share' ? `<p class="notice">${row.share_ok ? 'Saved: the card will show on your agent\'s page.' : 'Saved: the card is not shown.'}</p>` : ''}</section>`
    : '';
  return layout('Your Cost Check', `
    <section class="page-head">
      <p class="eyebrow">Cost Check · ordered ${esc(dateLabel(row.created_at))} · only you can see this</p>
      <h1>${esc(row.agent_name || 'Your Cost Check')}</h1>
      <p class="lead"><span class="pill"><b>${esc(statuses[row.status] ?? row.status)}</b></span></p>
      <div class="facts">
        <span><b>${Number(row.question_count)}</b> questions${row.draft_sample ? ' (plus a sample we draft)' : ''}</span>
        <span>Your model: <b>${esc(row.current_model)}</b></span>
        ${row.monthly_volume ? `<span><b>${Number(row.monthly_volume).toLocaleString('en-GB')}</b> a month</span>` : ''}
        ${row.bundle ? '<span>With a Full Polly Test</span>' : ''}
      </div>
    </section>
    ${saved === 'payfailed' ? '<p class="error">The card payment page didn\'t open. Please try again in a minute, or reply to your order email and we\'ll send a payment link.</p>' : ''}
    ${guest ? `<p class="notice">We emailed the private link to this page to ${esc(row.contact_email)}. Keep that email: it opens your order on any device. <a href="/signin?next=${esc(encodeURIComponent(`/cost-check/${row.id}`))}">Sign in</a> to keep it on your account too.</p>` : ''}
    ${payBlock}
    ${row.status === 'delivered' && s ? `<section class="card section"><h2>Summary</h2>${summaryBody(s)}<p class="muted small">The full report, with every question and answer, was emailed to ${esc(row.contact_email)}.</p></section>` : ''}
    ${share}
    <section class="card section"><h2>Your questions</h2>
      <p>${row.wiped_at ? `Deleted on ${esc(dateLabel(row.wiped_at))}.` : `Kept privately for the run and deleted ${Number(limits.keepDays)} days after your order. Want them gone sooner? Reply to the report email.`}</p></section>`);
}

export function adminCostChecksPage({ rows, statuses, links, emailOn, price }) {
  const list = rows.map((r) => `<tr>
      <td><a href="/admin/cost-checks/${encodeURIComponent(r.id)}">${esc(r.agent_name || '(no name)')}</a><br><span class="small muted">${esc(r.current_model)}</span></td>
      <td>${esc(r.member_name || (r.member_id ? 'member' : 'visitor'))}<br><span class="small muted">${esc(r.contact_email)}</span></td>
      <td class="num">${Number(r.question_count)}${r.draft_sample ? '<br><span class="small">+ draft</span>' : ''}</td>
      <td>${esc(statuses[r.status] ?? r.status)}${r.bundle ? '<br><span class="small">with Polly Test</span>' : ''}</td>
      <td class="small">${r.share_ok ? 'Card OK' : 'Private'}${r.has_summary ? ' · summary' : ''}${r.wiped_at ? '<br>questions deleted' : ''}</td>
      <td class="small">${esc(dateLabel(r.created_at))}<br><span class="mono">${esc(r.id)}</span></td></tr>`).join('');
  return layout('Cost Checks: admin', `<section class="card">
    <div class="card-head"><h1>Cost Checks</h1><nav class="tabs inline-tabs"><a href="/admin">Admin</a><a href="/cost-check">Public page</a></nav></div>
    <p class="muted small">Paid orders (${usd(price.single)}, or ${usd(price.bundle)} with a Polly Test). Mark an order paid when the Stripe payment shows up (its client reference is the order number),
      run the pilot (docs/cost-check.md: always --dry-run first, quote higher if the estimate is over the Cost Check price, hard cap $15), email report.html, then mark it sent and fill in the summary card.
      Questions are deleted 30 days after the order. Nothing here touches grades or rankings.</p>
    ${links.single ? '' : '<p class="error">COST_CHECK_LINK is not set in Vercel, so builders are told you will email them a payment link.</p>'}
    ${links.bundle ? '' : '<p class="muted small">COST_CHECK_BUNDLE_LINK is not set: bundle orders are told you will email them a payment link.</p>'}
    ${emailOn ? '' : '<p class="muted small">Email is not set up (ADMIN_EMAIL and a sender), so new orders only show here.</p>'}
    <div class="table-scroll"><table>
      <thead><tr><th>Agent</th><th>Who</th><th class="num">Questions</th><th>Status</th><th>Card</th><th>Ordered</th></tr></thead>
      <tbody>${list || '<tr><td colspan="6" class="muted">No orders yet.</td></tr>'}</tbody></table></div>
  </section>`);
}

const SUMMARY_LABELS = {
  verdict: ['One-line verdict', 'Cheap is enough for 9 in 10 of your questions'],
  questions: ['Questions run', '100'],
  savedPct: ['Saved (%)', '62'],
  costTheirs: ['Cost on their model', '$4.10 per 100 questions'],
  costCheap: ['Cost cheap first', '$1.55 per 100 questions'],
  okTheirs: ['Judge ok, their model', '97 of 100'],
  okCheap: ['Judge ok, cheap first', '94 of 100'],
  speedTheirs: ['Median time, their model', '2.1 s'],
  speedCheap: ['Median time, cheap first', '3.4 s'],
  monthly: ['Monthly line (optional)', 'At 50,000 questions a month, about $775 against $2,050'],
};

export function adminCostCheckPage({ row, from, statuses, limits, pay, notice, error }) {
  const s = row.summary ?? {};
  const saved = { status: 'Saved.', summary: 'Summary card saved.', wiped: 'Questions and system prompt deleted.' }[notice];
  const pilotName = `cost-check-${row.id}`;
  const theirPrice = row.price_in !== null && row.price_out !== null ? ` --their-model "${row.current_model.replace(/"/g, '')}" --their-price ${Number(row.price_in)},${Number(row.price_out)}` : '';
  const ext = (/\.([a-z]+)$/i.exec(row.file_name)?.[1] ?? 'txt').toLowerCase();
  const cmd = `npm run pilot -- ${pilotName}.${ext} --dry-run`;
  const run = `npm run pilot -- ${pilotName}.${ext} --customer "${(row.agent_name || 'Builder').replace(/"/g, '')}"${row.monthly_volume ? ` --monthly ${Number(row.monthly_volume)}` : ''}${theirPrice}${row.system_prompt ? ` --system ${pilotName}-prompt.txt` : ''} --max-usd 15`;
  return layout(`Cost Check: ${row.agent_name || row.id}`, `<p><a href="/admin/cost-checks">← All Cost Checks</a></p>
    ${saved ? `<p class="notice">${esc(saved)}</p>` : ''}
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <section class="card section">
      <p class="eyebrow">Order ${esc(row.id)} · ${esc(dateLabel(row.created_at))}</p>
      <h1>${esc(row.agent_name || '(no name)')}</h1>
      <ul class="plain-list">
        <li>Agent page: ${from ? `<a href="${esc(from.path)}">${esc(from.name)}</a>` : 'none given'}</li>
        <li>Report to: <b>${esc(row.contact_email)}</b></li>
        <li>Their model: <b>${esc(row.current_model)}</b>${row.price_in !== null || row.price_out !== null ? ` at $${esc(row.price_in ?? '?')} in / $${esc(row.price_out ?? '?')} out per million tokens` : ', price not given'}</li>
        <li>Monthly volume: ${row.monthly_volume ? Number(row.monthly_volume).toLocaleString('en-GB') : 'not given'}</li>
        <li>Questions: <b>${Number(row.question_count)}</b>${row.draft_sample ? ' · <b>wants a drafted sample</b>, label it as a sample in the report' : ''}</li>
        ${row.what_it_does ? `<li>What it does: ${esc(row.what_it_does)}</li>` : ''}
        <li>Paying: $${row.bundle ? '25 (Cost Check + Polly Test: request the Polly Test too)' : '19'}${pay ? ` · <a href="${esc(pay)}" rel="noopener">their payment link</a>` : ''}</li>
        <li>Card on the agent page: ${row.share_ok ? '<b>builder said yes</b>' : 'builder has not agreed'}</li>
      </ul>
      ${row.wiped_at ? `<p class="muted">Questions and system prompt deleted ${esc(dateLabel(row.wiped_at))}.</p>`
        : `<p class="row">${row.questions ? `<a class="btn" href="/admin/cost-checks/${encodeURIComponent(row.id)}/questions">Download the questions (${esc(row.file_name || 'file')})</a>` : '<span class="muted">No questions file: draft a sample.</span>'}
          ${row.system_prompt ? `<a class="btn ghost" href="/admin/cost-checks/${encodeURIComponent(row.id)}/system-prompt">Download the system prompt</a>` : ''}</p>
          <p class="muted small">Deleted automatically ${Number(limits.keepDays)} days after the order.</p>`}
      <h2>Run it (in the cheap-first folder)</h2>
      <p class="small">Save the download as <code>${esc(pilotName)}.${esc(ext)}</code>${row.system_prompt ? ` and the prompt as <code>${esc(pilotName)}-prompt.txt</code>` : ''}, then check the cost first:</p>
      <pre class="answer">${esc(cmd)}</pre>
      <p class="small">If the estimate is ${usd(COST_CHECK_PRICE_USD)} or less, run it. Over that, quote the builder a higher price first.</p>
      <pre class="answer">${esc(run)}</pre>
      <p class="small muted">Email them <code>pilots/${esc(pilotName)}/report.html</code>, then delete that folder. Full steps: docs/cost-check.md.</p>
    </section>
    <section class="card section"><h2>Status</h2>
      <form method="post" action="/admin/cost-checks/${encodeURIComponent(row.id)}/status" class="stack">
        <label>Status <select name="status">${Object.entries(statuses).map(([k, v]) => `<option value="${k}"${row.status === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Private note <textarea name="note" rows="2" maxlength="2000">${esc(row.admin_note)}</textarea></label>
        <button type="submit">Save</button></form></section>
    <section class="card section"><h2>Summary card</h2>
      <p class="muted small">Copy these from the report. Every part except the monthly line is needed, so the saving always shows with the quality and speed. It appears on the agent's page only when the order is marked "Report sent" and the builder has said yes.</p>
      <form method="post" action="/admin/cost-checks/${encodeURIComponent(row.id)}/summary" class="stack">
        ${Object.entries(SUMMARY_LABELS).map(([k, [label, ph]]) => `<label>${esc(label)}<input name="${k}" value="${esc(s[k] ?? '')}" placeholder="${esc(ph)}"></label>`).join('')}
        <div class="row"><button type="submit">Save the summary</button>${row.summary ? '<button type="submit" name="clear" value="yes" class="ghost">Remove it</button>' : ''}</div></form>
      ${row.summary?.verdict ? `<h3>Preview</h3>${costCheckedCard({ ...row, summary: s })}` : ''}</section>
    ${row.wiped_at ? '' : `<section class="card section"><h2>Delete the questions now</h2>
      <form method="post" action="/admin/cost-checks/${encodeURIComponent(row.id)}/wipe"><button type="submit" class="danger">Delete questions and system prompt</button></form></section>`}`);
}
