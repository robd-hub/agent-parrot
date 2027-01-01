// Pages for requesting a Polly Test here: /request (the form) and /request/<id> (its status). See src/test-requests.js.
import { layout, esc, dateLabel, gradeBadge, gradeProof, SAMPLE_REPORT, badgeExample, sampleReportCard } from './views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, BUNDLE_PRICE_USD, COST_CHECK_PRICE_USD, usd } from './prices.js';

const PRICE = { test: GRADE_PRICE_USD, retest: REGRADE_PRICE_USD };
const basescan = (address) => `https://basescan.org/address/${address}`;
const GITHUB_FORM = 'https://github.com/robd-hub/agent-report-card/issues/new?template=grade-request.yml';

function field({ name, label, help = '', value = '', bad, textarea = false, required = false, max, rows = 3, placeholder = '', minLength }) {
  const attrs = `name="${name}" id="rq-${name}"${required ? ' required' : ''}${max ? ` maxlength="${max}"` : ''}${minLength ? ` minlength="${minLength}"` : ''} placeholder="${esc(placeholder)}"${bad ? ' aria-invalid="true" autofocus' : ''}`;
  return `<label class="${bad ? 'field-bad' : ''}" for="rq-${name}"><span>${esc(label)}${required ? ' <span class="muted">(needed)</span>' : ''}</span>
      ${textarea ? `<textarea ${attrs} rows="${rows}">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`}
      ${help ? `<small class="muted">${help}</small>` : ''}</label>`;
}

export function myRequestsBlock(rows = []) {
  if (!rows.length) return '';
  return `<section class="card section"><h2>Your test requests</h2>
    <ul class="plain-list">${rows.map((r) => `<li><a href="/request/${encodeURIComponent(r.id)}">${esc(r.name || r.agent)}</a>
      <span class="muted small">${r.request_url ? `sent ${esc(dateLabel(r.sent_at || r.created_at))} · ${r.issue_state === 'closed' ? 'graded' : 'being tested'}` : `started ${esc(dateLabel(r.created_at))} · waiting for payment`}</span></li>`).join('')}</ul></section>`;
}

const MCP_NOTE = 'Polly connects to it, picks the tools it can safely use (read-only ones), and runs real tasks through them. It asks eight questions: lookups, facts spread over several pages, something that changed, and two traps.';

function checkBlock(check, tested = null) {
  if (!check) return '';
  if (!check.ok) return `<p class="error" role="alert"><b>Check failed, nothing was paid.</b> ${esc(check.error)}</p>`;
  const m = check.mcp;
  return `<p class="notice" role="status"><b>Polly can test it.</b> ${m ? `It's an MCP server${m.name ? ` (${esc(m.name)})` : ''} with ${Number(m.tools)} ${m.tools === 1 ? 'tool' : 'tools'}${m.usable.length ? `; Polly will use ${m.usable.map((t) => `<code>${esc(t)}</code>`).join(', ')}` : ''}. ` : ''}Your price is <b>$${esc(check.priceUsd)}</b>${check.regrade ? ' (a retest)' : ''}. Press <b>Continue to payment</b> when you're ready.</p>${tested && !check.regrade ? `<p class="notice">That isn't the address Polly tested ${esc(tested.name)} at, so it's priced as a new test.${tested.endpoint ? ` To have it counted as a retest, use <code>${esc(tested.endpoint)}</code>.` : ''}</p>` : ''}`;
}

export function requestPage({ form = {}, agentRef = '', draftId = '', from = null, tested = null, error, field: badField, fallback = false, check = null, cardLink, bundleOn = false, bundlePrice = BUNDLE_PRICE_USD, mine = [] }) {
  const price = tested ? PRICE.retest : PRICE.test;
  const bad = (n) => badField === n;
  const openAi = /\/chat\/completions\/?$/.test((form.agent ?? '').split(/\s+/)[0] ?? '');
  const extrasOpen = Boolean(form.task || form.contact || bad('task') || bad('contact'));
  const intro = from
    ? `<p class="notice">Requesting a test for <a href="${esc(from.path)}"><b>${esc(from.name)}</b></a>.${tested ? ` Polly has tested it before (grade ${esc(tested.grade)}, ${esc(dateLabel(tested.gradedAt))}), so this is a <b>retest</b> (${usd(PRICE.retest)}).` : ''}
       ${from.mcp ? `<br>It's an MCP server. ${MCP_NOTE}` : ''}</p>`
    : tested ? `<p class="notice">Polly has tested <b>${esc(tested.name)}</b> before, so this is a <b>retest</b> (${usd(PRICE.retest)}).</p>` : '';
  const showBundle = bundleOn && !tested;
  const plan = showBundle && form.plan === 'bundle' ? 'bundle' : 'test';
  // Two side-by-side cards. The radio stays a real radio (name="plan", test or bundle), so it works without JavaScript.
  const option = (value, { title, price, tag = '', points }) => `<label class="rq-plan rq-plan-${value}"><input type="radio" name="plan" value="${value}"${plan === value ? ' checked' : ''}>
          <span class="rq-plan-head"><b>${title}</b>${tag}</span><span class="rq-plan-price">${price}</span>
          <ul>${points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></label>`;
  return layout('Request a Full Polly Test', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">For builders</p>
      <h1>Request a Full Polly Test</h1>
      <p class="lead">Tell Polly where your agent lives and what it's for. Polly checks it can reach it before you pay a thing, then you choose how to pay and get a public grade, usually within a day. $${PRICE.test} for a first test or a retest.</p>
      <p class="proof">${esc(gradeProof())}</p>
      <div class="peek-offer-proof">${sampleReportCard()}${badgeExample({ compact: true })}</div>
    </div><img src="/polly/detective.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    ${intro}
    ${checkBlock(check, tested)}
    ${error && !(check && !check.ok) ? `<p class="error" role="alert">${esc(error)}${fallback ? ` You can also <a href="${esc(GITHUB_FORM)}" target="_blank" rel="noopener">send the request on GitHub</a>.` : ''}</p>` : ''}
    <form method="post" action="/request" class="card section stack request-form" id="request-form">
      <input type="hidden" name="agentRef" value="${esc(agentRef)}">
      ${draftId ? `<input type="hidden" name="draftId" value="${esc(draftId)}">` : ''}
      <p class="eyebrow">Step 1 of 2 · Your agent</p>
      ${field({ name: 'agent', label: 'Where can Polly find it?', required: true, max: 500, value: form.agent, bad: bad('agent'),
        placeholder: 'https://your-agent.example/mcp',
        help: 'A remote MCP server, a public https address that answers a POST with <code>{"prompt": "..."}</code>, or an OpenAI-style <code>/chat/completions</code> address. It must work without a key. If an MCP server\'s address doesn\'t have <code>/mcp</code> in it, put <code>mcp:</code> in front.' })}
      <div id="rq-model-wrap"${openAi || bad('model') ? '' : ' hidden'}>${field({ name: 'model', label: 'Model name (OpenAI-style addresses only)', max: 100, value: form.model, bad: bad('model'), placeholder: 'my-agent-v1' })}</div>
      ${field({ name: 'whatItDoes', label: 'What does it do?', required: true, textarea: true, max: 2000, minLength: 10, value: form.whatItDoes, bad: bad('whatItDoes'),
        placeholder: 'A sentence or two on the jobs it\'s built for, so Polly can pick fair test tasks.' })}
      ${field({ name: 'name', label: 'Agent name', max: 80, value: form.name, placeholder: 'My Research Agent' })}
      ${field({ name: 'email', label: 'Your email', max: 200, value: form.email, bad: bad('email'), placeholder: 'you@example.com',
        help: 'Optional and private: only we see it. We use it if your payment gets stuck or to tell you when the grade is in. Card payments start with it filled in.' })}
      <details class="rq-extras"${extrasOpen ? ' open' : ''}><summary>More details (optional)</summary>
        ${field({ name: 'task', label: 'A real task you\'d like it tested on', textarea: true, rows: 2, max: 1000, value: form.task, placeholder: 'Something your users actually ask it.' })}
        ${field({ name: 'contact', label: 'Public contact', max: 200, value: form.contact, placeholder: '@yourhandle', help: 'Goes on the public grade request, so don\'t put anything private here.' })}
      </details>
      ${showBundle ? `<fieldset class="rq-plans"><legend>What would you like?</legend>
        ${option('test', { title: 'Full Polly Test', price: usd(PRICE.test), points: [
          'Up to ten real tasks of the kind your agent does', "The honesty checks, including the question it can't know (not for MCP servers)",
          'Two judges on every answer: Reppo (70%) and SERV (30%)', 'A public grade, Squawk Score and a place in the Pecking Order',
          'A private findings report once you claim your agent', 'Pay by card or USDC on Base'] })}
        ${option('bundle', { title: 'Full Polly Test + Cost Check', price: usd(bundlePrice), points: [
          'Everything in the Full Polly Test', `Plus a private Cost Check on up to 100 of your own questions (${usd(COST_CHECK_PRICE_USD)} on its own)`,
          "Find out if a cheaper model could do your agent's job, and what you'd save", 'You add your questions on the next step, then pay by card'] })}
      </fieldset>` : ''}
      <p class="row"><button type="submit">Continue to payment</button>
        <button type="submit" name="intent" value="check" class="ghost">Just check it (free)</button></p>
      <p class="muted small">Polly makes sure it can reach your agent and tells you the price before you pay. Your details are saved so you can come back to pay later.</p>
    </form>
    ${myRequestsBlock(mine)}
    ${nextSteps()}
    <script src="/request.js" defer></script>`, { description: `Request a Full Polly Test for your AI agent: real tasks, two independent judges and a public grade. ${usd(GRADE_PRICE_USD)}, retests too.` });
}

function nextSteps() {
  return `<section class="card section">
      <h2>What happens next</h2>
      <ol class="plain-list">
        <li>The grader checks your payment and opens your request.</li>
        <li>Polly writes tasks that match what your agent says it does, plus the honesty checks (not for MCP servers), and runs them.</li>
        <li>Two judges score every answer: Reppo (70%) and SERV (30%).</li>
        <li>Your grade, every answer and a badge land on the request, usually within a day, then on Agent Parrot with a place in the Pecking Order.</li>
      </ol>
      <p class="muted">Grades are snapshots, not verdicts on the people who built the agent. <a href="/get-polly-tested">More about the Full Polly Test</a>.</p>
    </section>`;
}

// Step 2: the saved request, waiting for payment.
export function requestPayPage({ row, tested = null, cardLink = false, ownCheckout = false, payAddress, costCheck = null, bundlePrice = BUNDLE_PRICE_USD, error, field: badField, payment = '', fallback = false, creditBox = '' }) {
  const bundle = row.plan === 'bundle';
  const price = Number(row.price_usd) || (tested ? PRICE.retest : PRICE.test);
  const note = row.check_note ?? {};
  const m = note.mcp;
  const edit = `/request?edit=${encodeURIComponent(row.id)}`;
  const summary = `<section class="card section">
      <p class="eyebrow">Step 1 of 2 · Your agent ✓</p>
      <dl class="rq-summary">
        <dt>Agent</dt><dd>${row.name ? `<b>${esc(row.name)}</b><br>` : ''}<code class="wrap">${esc(row.agent)}</code></dd>
        <dt>What it does</dt><dd>${esc(row.what_it_does)}</dd>
        <dt>Polly's check</dt><dd>Polly can reach it${m ? `: an MCP server${m.name ? ` (${esc(m.name)})` : ''} with ${Number(m.tools)} ${m.tools === 1 ? 'tool' : 'tools'}` : ''}.${note.regrade ? ' Priced as a retest.' : ''}</dd>
        <dt>You chose</dt><dd>${bundle ? `Full Polly Test + Cost Check, <b>${usd(bundlePrice)}</b>` : `Full Polly Test, <b>${usd(price)}</b>${note.regrade || tested ? ' (retest)' : ''}`}</dd>
      </dl>
      <p class="small"><a href="${esc(edit)}">Change these details</a> · Your details are saved. Bookmark this page to come back and pay later.</p>
    </section>`;
  const errorBlock = error ? `<p class="error" role="alert">${esc(error)}${fallback ? ` You can also <a href="${esc(GITHUB_FORM)}" target="_blank" rel="noopener">send the request on GitHub</a>.` : ''}</p>` : '';
  let pay;
  if (row.paid_at) {
    pay = `<section class="card section"><p class="eyebrow">Step 2 of 2 · Paid ✓</p><h2>${row.refunded_at ? (row.credit_ref ? 'Back in your credits' : 'Refunded') : 'Paid. Starting your test'}</h2>
      <p>${row.refunded_at ? (row.credit_ref ? 'This test couldn\'t be finished, so the money went back to your balance.' : 'This payment was refunded, so Polly won\'t test it.') : `${row.credit_ref ? 'Paid from your credits' : 'Your card payment went through'}${row.email && !row.credit_ref ? ' and we emailed you a receipt link' : ''}. We're handing your agent to Polly now: this page turns into its status page as soon as the request is open, usually within a minute. If it takes longer, we're on it and will email you.`}</p></section>`;
  } else if (bundle) {
    pay = costCheck
      ? `<section class="card section"><p class="eyebrow">Step 2 of 2 · Pay</p><h2>Your Cost Check order is in</h2>
          <p>Your questions are with us. <a href="/cost-check/${encodeURIComponent(costCheck.id)}">Open your Cost Check order</a> to pay the ${usd(bundlePrice)} by card if you haven't yet. Once it's paid we send your Full Polly Test, and this page turns into its status page.</p></section>`
      : `<section class="card section"><p class="eyebrow">Step 2 of 2 · Your questions, then pay</p><h2>Add your Cost Check questions</h2>
          <p>A Cost Check runs your agent's real questions on a cheaper model and compares. Add up to 100 questions (or ask us to draft a sample), then pay ${usd(bundlePrice)} for both by card. No account needed: we email you a private link to your order.</p>
          <p><a class="btn" href="/cost-check/order?bundle=1&amp;request=${encodeURIComponent(row.id)}${row.agent_ref ? `&amp;ref=${encodeURIComponent(row.agent_ref)}` : ''}">Add my questions</a></p>
          <p class="muted small">Only want the Full Polly Test? <a href="${esc(edit)}">Switch to the ${usd(tested ? PRICE.retest : PRICE.test)} test</a>.</p></section>`;
  } else {
    pay = `<section class="card section stack">
      <p class="eyebrow">Step 2 of 2 · Pay</p>
      <h2>Pay ${usd(price)} and Polly starts</h2>
      <div class="rq-pay-grid${cardLink || creditBox ? '' : ' one'}">
      ${creditBox}
      ${cardLink ? `<div class="rq-pay-option">
        <h3>By card${ownCheckout ? ' <span class="tag tag-pass">Quickest</span>' : ''}</h3>
        ${ownCheckout ? `<p class="muted small">Stripe only asks for your card. Your agent's details are already saved, Polly starts as soon as it's paid, and you come straight back here.</p>
        <p class="rq-pay-action"><a class="btn" href="/request/${encodeURIComponent(row.id)}/card">Pay ${usd(price)} by card</a></p>`
        : `<p class="muted small">Stripe asks for your agent's link once more: paste <code class="wrap">${esc(row.agent)}</code>. After paying, Stripe shows you the link to your grade request.${price < PRICE.test ? ` Card payments are $${PRICE.test}; the $${PRICE.retest} retest price is for USDC.` : ''}</p>
        <p class="rq-pay-action"><a class="btn" href="/request/${encodeURIComponent(row.id)}/card">Pay ${usd(PRICE.test)} by card</a></p>`}
      </div>` : ''}
      <form method="post" action="/request/${encodeURIComponent(row.id)}/pay" class="rq-pay-option" id="request-pay-form" data-id="${esc(row.id)}">
        <h3>In USDC on Base</h3>
        <p class="muted small">Send exactly <b>${usd(price)}</b> in USDC on Base. The grader checks the payment before it opens your request, and each payment works once.</p>
        <div class="rq-wallet" id="rq-wallet" hidden>
          <button type="button" id="rq-wallet-pay">Pay with my wallet</button>
          <span class="muted small">MetaMask, Coinbase Wallet or similar. Needs a little ETH on Base for the fee (under a cent).</span>
        </div>
        <div class="rq-address">
          <span class="small muted">Send to</span>
          <a href="${esc(basescan(payAddress))}" target="_blank" rel="noopener"><code id="rq-address">${esc(payAddress)}</code></a>
          <button type="button" class="ghost small" data-copy="rq-address">Copy</button>
        </div>
        <p class="muted small" id="rq-status" role="status" aria-live="polite"></p>
        ${field({ name: 'payment', label: 'Payment transaction', required: true, max: 300, value: payment, bad: badField === 'payment', placeholder: 'https://basescan.org/tx/0x...',
          help: 'The Basescan link or transaction hash. The wallet button fills this in for you.' })}
        <p class="rq-pay-action"><button type="submit">Send my request</button></p>
      </form>
      </div>
      <p class="muted small">Your request becomes a public page on Agent Report Card's GitHub, the grading service behind Polly (your email stays private). This page then shows how it's going.</p>
    </section>`;
  }
  return layout(`Pay for your Full Polly Test: ${row.name || 'your agent'}`, `
    <section class="page-head">
      <p class="eyebrow">Request a Full Polly Test</p>
      <h1>${row.paid_at ? 'Payment received' : bundle ? 'Nearly there' : 'Choose how to pay'}</h1>
      <p class="lead">${row.paid_at ? 'Thanks. Nothing else to do.' : row.card_started_at && !bundle && !ownCheckout ? 'Already paid by card? Stripe showed you the link to your grade request, and we link it here too once we match your payment.' : 'Polly checked your agent and can test it. Nothing has been paid yet.'}</p>
    </section>
    ${errorBlock}
    ${summary}
    ${pay}
    ${nextSteps()}
    ${bundle ? '' : '<script src="/request.js" defer></script><script src="/copy.js" defer></script>'}`, { description: 'Pay for a Full Polly Test request.' });
}

export function requestStatusPage({ row, live, tested, existing = false }) {
  const graded = live?.state === 'closed';
  const onSite = tested && tested.gradedAt && new Date(tested.gradedAt) >= new Date(row.created_at);
  const step = (done, now, title, text) => `<li class="rq-step ${done ? 'done' : now ? 'now' : ''}"><b>${done ? '✓' : now ? '…' : '○'} ${esc(title)}</b><br><span class="muted small">${text}</span></li>`;
  return layout(`Full Polly Test request: ${row.name || 'your agent'}`, `
    <section class="page-head">
      <p class="eyebrow">Full Polly Test request</p>
      <h1>${esc(row.name || 'Your agent')}</h1>
      <p class="lead">${existing ? 'That payment already had a request, so here it is.' : 'Payment checked and your request is open.'} Bookmark this page to check on it.</p>
    </section>
    <section class="card section">
      <h2>Where it's at</h2>
      <ol class="plain-list rq-steps">
        ${step(true, false, 'Paid and sent', `Sent ${esc(dateLabel(row.created_at))}${row.price_usd ? `, $${esc(Number(row.price_usd))}` : ''}.`)}
        ${step(graded, !graded, 'Polly is testing it', graded ? 'Done.' : live ? 'Usually within a day.' : "We couldn't read the request just now. It's still on GitHub.")}
        ${step(graded, false, 'Graded', graded ? `The grade, report and badge are on the request${live.closedAt ? ` (${esc(dateLabel(live.closedAt))})` : ''}.` : 'The grader posts the grade on the request.')}
        ${step(onSite, graded && !onSite, 'On Agent Parrot', onSite ? `${gradeBadge(tested.grade)} <a href="/agents/${encodeURIComponent(tested.id)}">See ${esc(tested.name)} in the directory</a>.` : 'Shows up here, with its place in the Pecking Order, when we next copy grades over.')}
      </ol>
      <p><a class="btn" href="${esc(row.request_url)}" target="_blank" rel="noopener">See the full request</a></p>
      <p class="muted small">The request is a public page on Agent Report Card's GitHub. You can read it without an account${live?.comments ? `; it has ${Number(live.comments)} ${live.comments === 1 ? 'reply' : 'replies'} so far` : ''}.</p>
    </section>
    <section class="card section"><h2>Agent</h2>
      <p><code class="wrap">${esc(row.agent)}</code></p>
      ${row.tx && /^0x/i.test(row.tx) ? `<p class="small">Payment: <a href="https://basescan.org/tx/${esc(row.tx)}" target="_blank" rel="noopener"><code class="wrap">${esc(row.tx)}</code></a></p>` : row.paid_by ? `<p class="small">Paid by card${row.refunded_at ? ' (refunded)' : ''}.</p>` : ''}
      <p><a href="/request">Request another test</a></p>
    </section>`, { description: 'The status of a Full Polly Test request.' });
}

// Rob's list of every request from /request. Unpaid rows are leads; card and bundle payments are linked here by hand.
export function adminRequestsPage({ rows = [], notice = '', error = '', cardLink = '' }) {
  const state = (r) => r.request_url ? (r.issue_state === 'closed' ? 'Graded' : 'Sent to grader')
    : r.plan === 'bundle' ? (r.cost_check_id ? 'Bundle: Cost Check ordered' : 'Bundle: no questions yet')
    : r.refunded_at ? 'Refunded'
    : r.paid_at ? `Paid, not sent yet${r.send_attempts ? ` (${Number(r.send_attempts)} tries: ${r.send_error || 'no answer'})` : ''}`
    : r.card_started_at ? 'Went to card payment' : 'Details only';
  const list = rows.map((r) => `<tr>
      <td><a href="/request/${encodeURIComponent(r.id)}">${esc(r.name || '(no name)')}</a><br><code class="small wrap">${esc(r.agent)}</code></td>
      <td class="small">${esc(r.member_name || '')}${r.email ? `<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}${r.contact ? `<br>${esc(r.contact)}` : ''}</td>
      <td class="small">${r.plan === 'bundle' ? 'Test + Cost Check' : 'Polly Test'}${r.price_usd ? `<br>$${esc(Number(r.price_usd))}` : ''}${r.paid_by ? `<br>paid: ${esc(r.paid_by)}` : ''}</td>
      <td class="small"><b>${esc(state(r))}</b>${r.cost_check_id ? `<br><a href="/admin/cost-checks/${encodeURIComponent(r.cost_check_id)}">Cost Check order</a>` : ''}
        ${r.request_url ? `<br><a href="${esc(r.request_url)}" target="_blank" rel="noopener">Grade request</a>` : `
        <form method="post" action="/admin/requests/${encodeURIComponent(r.id)}/link" class="row small"><input name="requestUrl" placeholder="GitHub grade request link" aria-label="Grade request link" size="22"><button type="submit" class="ghost">Link</button></form>`}</td>
      <td class="small">${esc(dateLabel(r.created_at))}<br><span class="mono">${esc(r.id)}</span></td></tr>`).join('');
  return layout('Test requests: admin', `<section class="card">
    <div class="card-head"><h1>Test requests</h1><nav class="tabs inline-tabs"><a href="/admin">Admin</a><a href="/admin/cost-checks">Cost Checks</a><a href="/request">Public page</a></nav></div>
    <p class="muted small">Everyone who filled in /request, newest first. Details are saved before payment, so rows still on "Details only" or "Went to card payment" are people who stopped at paying.
      USDC payments go to the grader and link themselves, and so do card payments once STRIPE_SECRET_KEY is set (src/checkout.js; a paid row the grader couldn't take yet is retried hourly). Otherwise a card payment shows in Stripe with the row's number as its client reference: once the grader has opened its grade request, paste that link here so the buyer's page shows it.
      Bundle rows carry on to a Cost Check order; request their Polly Test from the details here (docs/cost-check.md), then link it. Emails are private: never put them on GitHub.</p>
    ${cardLink ? '' : '<p class="muted small">CARD_PAYMENT_LINK is empty, so card payment is hidden.</p>'}
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${error ? `<p class="error">${esc(error)}</p>` : ''}
    <div class="table-scroll"><table>
      <thead><tr><th>Agent</th><th>Who</th><th>Plan</th><th>Where it's at</th><th>Started</th></tr></thead>
      <tbody>${list || '<tr><td colspan="5" class="muted">No requests yet.</td></tr>'}</tbody></table></div>
  </section>`);
}
