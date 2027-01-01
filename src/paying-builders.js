// How many live builders have paid, and one email to Rob when the count reaches five (Rob, 1 Jan 2027: "can you also
// remind me about this when 5 live builders have paid", about switching credits on). Needs no switch of its own and
// works while credits are off.
//
// A live builder is a member who holds a claimed listing now and has at least one real payment that wasn't refunded: a
// Full Polly Test, a retest or a Cost Check, by card, USDC or credits. Each person counts once. An order placed without
// signing in counts when its email is the member's confirmed email. Rob's own accounts and our own agents don't count.
import express from 'express';
import { agentById } from './agents.js';
import { layout, esc, dateLabel } from './views.js';

export const PAYING_TARGET = 5;
const NOTICE = `paying-builders:${PAYING_TARGET}`;

export async function payingBuilders({ db, config }) {
  const ours = new Set([config.adminEmail, config.contactEmail, config.adminMemberEmail].filter(Boolean).map((e) => String(e).toLowerCase()));
  return (await db.payingBuilders()).filter((b) => !ours.has(String(b.email ?? '').toLowerCase()) && b.github_login !== 'robd-hub' && b.refs.some((r) => !agentById(r)?.ownAgent));
}

// Hourly, until the one email has gone.
export async function tellAboutPayingBuilders({ db, config, sendEmail }) {
  const to = config.contactEmail || config.adminEmail;
  if (!sendEmail || !to || (await db.once.has(NOTICE))) return null;
  const list = await payingBuilders({ db, config });
  if (list.length < PAYING_TARGET || !(await db.once.claim(NOTICE))) return null;
  try {
    await sendEmail({ to, subject: `${list.length} live builders have paid: time to switch credits on?`, text: [
      `${list.length} builders with a claimed listing have now paid for a test, a retest or a Cost Check.`,
      'You asked to be reminded about the prepaid credit system at this point.', '',
      `Who they are: ${config.baseUrl}/admin/builders`, 'How to switch credits on: docs/credits.md in the agent-parrot repo.'].join('\n') });
    return { told: list.length };
  } catch (err) {
    await db.once.forget(NOTICE);
    console.error('Paying builders email failed:', err);
    return null;
  }
}

export function payingBuilderRoutes({ db, config, adminOnly }) {
  const app = express.Router();
  app.get('/admin/builders', adminOnly, async (req, res) => {
    const list = await payingBuilders({ db, config });
    const told = await db.once.has(NOTICE);
    res.set('Cache-Control', 'private, no-store');
    res.send(layout('Paying builders', `<section class="card"><div class="card-head"><h1>Paying builders</h1><a href="/admin">Back to admin</a></div>
      <p><b>${list.length}</b> of ${PAYING_TARGET} live builders have paid. ${told ? 'The reminder about credits has been emailed.' : `An email goes to you once when it reaches ${PAYING_TARGET}.`}</p>
      <p class="muted">A live builder holds a claimed listing and has paid for a test, a retest or a Cost Check that wasn't refunded.</p>
      <div class="table-scroll"><table><thead><tr><th>Builder</th><th>Claimed</th><th class="num">Paid orders</th><th>First paid</th></tr></thead><tbody>${list.map((b) => `<tr>
        <td>${esc(b.name)}<br><span class="muted small">${esc(b.email ?? '')}</span></td><td>${b.refs.map((r) => `<a href="/claim?ref=${esc(encodeURIComponent(r))}">${esc(r)}</a>`).join('<br>')}</td>
        <td class="num">${Number(b.orders)}</td><td>${esc(dateLabel(b.first_paid))}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No paying builders so far.</td></tr>'}</tbody></table></div></section>`, { wide: true }));
  });
  return app;
}
