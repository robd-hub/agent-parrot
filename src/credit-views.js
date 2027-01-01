// Pages and emails for prepaid credits: /me/credits, the "pay from your balance" box on order pages, /admin/credits.
// See src/credits.js.
import { layout, esc, dateLabel, gradeBadge } from './views.js';
import { REGRADE_PRICE_USD, GRADE_PRICE_USD, usd } from './prices.js';

const money = (c) => `${c < 0 ? '-' : ''}${usd(Math.abs(c) / 100)}`;
const signed = (c) => (c > 0 ? `+${money(c)}` : money(c));

const SAVED = {
  paid: ['notice', 'Thanks. Your payment shows below as soon as Stripe confirms it, usually straight away.'],
  settings: ['notice', 'Saved.'],
  cardgone: ['notice', 'Your card is removed and automatic top-ups are off.'],
  refundasked: ['notice', 'We have your refund request. Unspent credits go back to the card you paid with.'],
  autoon: ['notice', 'Automatic retests are on for that agent.'],
  autooff: ['notice', 'Automatic retests are off for that agent.'],
  short: ['notice', 'Add credits first, then carry on with your order.'],
  nothing: ['error', 'There are no unspent credits to refund.'],
  notyours: ['error', 'Automatic retests are for agents you have claimed and Polly has graded.'],
  badsettings: ['error', 'Use whole dollars for the top-up and the limit.'],
  payfailed: ['error', "The card payment page didn't open. Please try again in a minute."],
};

// What the builder agrees to when they switch automatic top-ups on. Stored with the date (Stripe asks us to keep it).
export const consentText = ({ topup, limit }) => `Agent Parrot may charge my saved card ${money(topup)} when an automatic retest is due and my balance is under ${usd(REGRADE_PRICE_USD)}, up to ${money(limit)} a month. I can switch this off here at any time.`;

const entryLabel = (e) => ({ hold: e.state === 'spent' ? e.label : e.state === 'returned' ? `${e.label} (given back)` : `${e.label} (set aside)`, return: `Given back: ${e.label}` }[e.kind] ?? e.label);

export function creditsPage({ account, month, entries, listings, saved = '', carryOn = null, choices, min, max, maxLimit }) {
  const note = saved === 'badamount' ? ['error', `Choose a whole amount from ${usd(min)} to ${usd(max)}.`] : SAVED[saved];
  const hasCard = Boolean(account.payment_method);
  return layout('Your credits', `
    <section class="page-head"><p class="eyebrow"><a href="/me">Your perch</a></p>
      <h1>Your credits</h1>
      <p class="lead">Add money once, then pay for tests and retests from your balance.</p></section>
    ${note ? `<p class="${note[0]}" role="status">${esc(note[1])}</p>` : ''}
    ${account.topup_failed_at ? '<p class="error" role="alert">Your last automatic top-up didn\'t go through. Add credits below to carry on.</p>' : ''}
    ${carryOn && account.balance_cents >= GRADE_PRICE_USD * 100 ? `<p class="notice">You have ${money(account.balance_cents)}. <a class="btn" href="${esc(carryOn)}">Carry on with your order</a></p>` : ''}
    <div class="stat-strip cr-stats">
      <div><strong>${money(account.balance_cents)}</strong><span>Balance</span></div>
      <div><strong>${money(month.spent)}</strong><span>Spent this month, limit ${money(account.limit_cents)}</span></div>
    </div>
    <div class="cr-grid">
      <form method="post" action="/me/credits/add" class="card section stack">
        <h2>Add credits</h2>
        <div class="cr-amounts">${choices.map((c, i) => `<label><input type="radio" name="amount" value="${c}"${i === 1 ? ' checked' : ''}><span>${usd(c)}</span></label>`).join('')}
          <label><input type="radio" name="amount" value="other"><span>Other</span></label></div>
        <label class="cr-other">Other amount, ${usd(min)} to ${usd(max)} <input name="other" inputmode="numeric" maxlength="4" placeholder="$"></label>
        ${hasCard ? '' : '<label class="check"><input type="checkbox" name="save" value="yes"> <span>Save this card for automatic top-ups</span></label>'}
        ${carryOn ? `<input type="hidden" name="for" value="${esc(carryOn)}">` : ''}
        <p><button type="submit">Pay by card</button></p>
        <p class="muted small">Stripe takes the payment. Credits never expire, and unspent credits are refundable within 12 months.</p>
      </form>
      <form method="post" action="/me/credits/settings" class="card section stack">
        <h2>Automatic top-up</h2>
        ${hasCard ? `<p>${esc(account.card_label ?? 'Saved card')}</p>
          <label>Top up by ($) <input name="topup" inputmode="numeric" maxlength="4" value="${Number(account.topup_cents) / 100}" class="cr-short"></label>` : `<p class="muted">Save a card when you add credits to switch this on.</p>`}
        <label>Monthly limit ($) <input name="limit" inputmode="numeric" maxlength="4" value="${Number(account.limit_cents) / 100}" class="cr-short"></label>
        ${hasCard ? `<label class="check"><input type="checkbox" name="auto" value="yes"${account.auto_topup ? ' checked' : ''}> <span>Agent Parrot may charge my saved card this amount when an automatic retest is due and my balance is under ${usd(REGRADE_PRICE_USD)}, up to my monthly limit. I can switch this off here at any time.</span></label>` : ''}
        <label class="check"><input type="checkbox" name="alerts" value="yes"${account.alerts ? ' checked' : ''}> <span>Email me when my balance is under ${usd(REGRADE_PRICE_USD)}</span></label>
        <p><button type="submit">Save</button></p>
        <p class="muted small">Automatic retests and top-ups stop at the limit, up to ${usd(maxLimit)}.</p>
      </form>
    </div>
    <section class="card section"><h2>Your agents</h2>
      ${listings.length ? `<div class="table-scroll"><table><thead><tr><th>Agent</th><th>Grade</th><th>Test</th><th>Automatic retest</th></tr></thead><tbody>${listings.map((l) => `<tr>
        <td><a href="${esc(l.path)}">${esc(l.name)}</a></td>
        <td>${l.grade ? `${gradeBadge(l.grade)} <span class="muted small">${esc(l.age.ago)}</span>` : '<span class="muted">Ready for a first test</span>'}</td>
        <td><a class="btn ghost small" href="/request?ref=${esc(encodeURIComponent(l.ref))}">${l.grade ? `Retest now ${usd(REGRADE_PRICE_USD)}` : `Test it ${usd(GRADE_PRICE_USD)}`}</a></td>
        <td>${l.canAuto ? `<form method="post" action="/me/credits/auto-retest" class="inline"><input type="hidden" name="ref" value="${esc(l.ref)}"><input type="hidden" name="on" value="${l.auto ? 'no' : 'yes'}">
          ${l.auto ? `<b>On</b>, ${l.overdue ? 'due now' : esc(dateLabel(l.next))} ` : ''}<button type="submit" class="ghost small">${l.auto ? 'Turn off' : `Turn on${l.overdue ? ` (starts now, ${usd(REGRADE_PRICE_USD)})` : ''}`}</button></form>` : ''}</td></tr>`).join('')}</tbody></table></div>
        <p class="muted small">An automatic retest runs 83 days after the last grade, a week before it is due. The new grade replaces the old one, higher or lower.</p>`
    : '<p><a href="/claim">Claim your listing</a> and it shows here with its next retest date.</p>'}</section>
    <section class="card section"><h2>History</h2>
      ${entries.length ? `<div class="table-scroll"><table><thead><tr><th>Date</th><th>What</th><th class="num">Amount</th></tr></thead><tbody>${entries.map((e) => `<tr><td>${esc(dateLabel(e.created_at))}</td><td>${e.for_kind === 'test' ? `<a href="/request/${encodeURIComponent(e.for_id)}">${esc(entryLabel(e))}</a>` : esc(entryLabel(e))}</td><td class="num">${signed(e.cents)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Your top-ups and tests show here.</p>'}
      <div class="row">${account.balance_cents > 0 ? (account.refund_asked_at ? '<span class="muted">Refund asked for</span>' : '<form method="post" action="/me/credits/refund" class="inline"><button type="submit" class="ghost small">Refund my unspent credits</button></form>') : ''}
        ${hasCard ? '<form method="post" action="/me/credits/card/remove" class="inline"><button type="submit" class="ghost small">Remove my card</button></form>' : ''}</div>
    </section>`, { noindex: true });
}

// One more way to pay on an order page.
export function payFromBalance({ balance, amount, action, back }) {
  return `<div class="rq-pay-option">
        <h3>From your credits</h3>
        <p class="muted small">Your balance is <b>${money(balance)}</b>.</p>
        ${balance >= amount ? `<form method="post" action="${esc(action)}" class="rq-pay-action"><button type="submit">Pay ${money(amount)} from credits</button></form>`
    : `<p class="rq-pay-action"><a class="btn ghost" href="/me/credits?for=${esc(encodeURIComponent(back))}">Add credits</a></p>`}
      </div>`;
}

export const creditsBlock = (account) => `<section class="card section"><h2>Your credits</h2>
    <p>Balance: <b>${money(account?.balance_cents ?? 0)}</b></p><p><a class="btn ghost" href="/me/credits">${account?.balance_cents ? 'Open your credits' : 'Add credits'}</a></p></section>`;

export function creditEmail({ to, firstName, subject, lines, page, link, url = page }) {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  return { to, subject, text: [hi, '', ...lines, '', `${link}: ${url}`, '', 'Polly at Agent Parrot'].join('\n'),
    html: `<p>${esc(hi)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p><a href="${esc(url)}">${esc(link)}</a></p><p>Polly at Agent Parrot</p>` };
}

export function adminCreditsPage({ on, accounts, entries, held, notice, error }) {
  const total = accounts.reduce((n, a) => n + a.balance_cents, 0);
  const wrong = accounts.filter((a) => a.balance_cents !== a.ledger_cents);
  const aside = held.reduce((n, e) => n - e.cents, 0);
  return layout('Credits', `<section class="card"><div class="card-head"><h1>Credits</h1><a href="/admin">Back to admin</a></div>
    <p>Switch: <b>${on ? 'On' : 'Off'}</b> · Balances: <b>${money(total)}</b> · Set aside: <b>${money(aside)}</b> · Ledger check: <b>${wrong.length ? `${wrong.length} wrong` : 'all match'}</b></p>
    ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <h2>Builders</h2>
    <div class="table-scroll"><table><thead><tr><th>Builder</th><th class="num">Balance</th><th>Card</th><th>Automatic top-up</th><th>Refund</th></tr></thead><tbody>${accounts.map((a) => `<tr>
      <td>${esc(a.name)}<br><span class="muted small">${esc(a.email ?? '')}</span></td>
      <td class="num">${money(a.balance_cents)}${a.balance_cents !== a.ledger_cents ? `<br><span class="tag tag-fail">Ledger says ${money(a.ledger_cents)}</span>` : ''}</td>
      <td>${esc(a.card_label ?? 'None')}</td><td>${a.auto_topup ? `${money(a.topup_cents)}, limit ${money(a.limit_cents)}` : 'Off'}${a.topup_failed_at ? '<br><span class="tag tag-fail">Last charge failed</span>' : ''}</td>
      <td>${a.refund_asked_at ? `<span class="tag tag-mid">Asked ${esc(dateLabel(a.refund_asked_at))}</span>` : ''}${a.balance_cents > 0 ? `<form method="post" action="/admin/credits/refund" class="inline" onsubmit="return confirm('Refund this to the card?')"><input type="hidden" name="member" value="${esc(a.member_id)}"><input name="amount" value="${(a.balance_cents / 100).toFixed(2)}" class="cr-short" aria-label="Dollars to refund"><button type="submit" class="ghost small">Refund to card</button></form>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No accounts.</td></tr>'}</tbody></table></div>
    <h2>Set aside now</h2>
    <p class="muted">Spent when the grade request closes, or the Cost Check is marked delivered. To give a test's money back, close its GitHub request as "not planned" or press the button.</p>
    <div class="table-scroll"><table><thead><tr><th>Since</th><th>Order</th><th class="num">Amount</th><th></th></tr></thead><tbody>${held.map((e) => `<tr><td>${esc(dateLabel(e.created_at))}</td>
      <td>${esc(e.label)}${e.request_url ? ` <a href="${esc(e.request_url)}" rel="noopener">Request</a>` : ''}</td><td class="num">${money(-e.cents)}</td><td>${returnForm(e)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing.</td></tr>'}</tbody></table></div>
    <h2>Latest entries</h2>
    <div class="table-scroll"><table><thead><tr><th>Date</th><th>Builder</th><th>What</th><th class="num">Amount</th><th></th></tr></thead><tbody>${entries.map((e) => `<tr><td>${esc(dateLabel(e.created_at))}</td><td>${esc(e.name ?? 'Left')}</td>
      <td>${esc(entryLabel(e))}</td><td class="num">${signed(e.cents)}</td><td>${e.kind === 'hold' && e.state === 'spent' ? returnForm(e) : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing.</td></tr>'}</tbody></table></div></section>`, { wide: true });
}
const returnForm = (e) => `<form method="post" action="/admin/credits/return" class="inline" onsubmit="return confirm('Give this back to the builder\\'s balance?')"><input type="hidden" name="kind" value="${esc(e.for_kind)}"><input type="hidden" name="forId" value="${esc(e.for_id)}"><button type="submit" class="ghost small">Give back</button></form>`;
