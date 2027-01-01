// "Your grade is due a retest" emails (1 Jan 2027). Off until RETEST_REMINDERS_ON=1, and separate from credits: the link
// goes to the ordinary retest page. Sent once per grade, two weeks before it turns 90 days old, only to the member who
// claimed the agent here and has a confirmed email. A builder with automatic retests on gets the same email with the
// date it will run, whatever this switch says. Every email has a stop link. Never changes a grade.
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { allAgents, agentById } from './agents.js';
import { creditsOn, gradesDue, retestDate, money, NOTICE_DAY } from './credits.js';
import { DUE_DAYS } from './freshness.js';
import { REGRADE_PRICE_USD, usd } from './prices.js';
import { layout, esc, dateLabel, messagePage, pageNotFound } from './views.js';

export const REMINDERS_PER_RUN = 40; // keeps one run inside the email plan

const stopToken = (secret, memberId, ref) => createHmac('sha256', String(secret)).update(`retest-reminders|${memberId}|${ref}`).digest('base64url').slice(0, 32);
const validToken = (secret, memberId, ref, token) => {
  const a = Buffer.from(stopToken(secret, memberId, ref));
  const b = Buffer.from(String(token ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};
export const reminderStopUrl = (config, memberId, ref) =>
  `${config.baseUrl}/claim/reminders/stop?ref=${encodeURIComponent(ref)}&m=${encodeURIComponent(memberId)}&t=${stopToken(config.sessionSecret, memberId, ref)}`;

export function reminderEmail({ to, firstName, agent, now, auto = null, retestUrl, stopUrl }) {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  const due = retestDate(agent.gradedAt, DUE_DAYS);
  const lines = auto
    ? [`${agent.name}'s automatic retest runs on ${dateLabel(retestDate(agent.gradedAt).toISOString())}. It costs ${usd(REGRADE_PRICE_USD)} from your credits. Your balance is ${money(auto.balance)}.`]
    : [`Polly graded ${agent.name} ${agent.grade} on ${dateLabel(agent.gradedAt)}. ${due > now ? `On ${dateLabel(due.toISOString())} that grade turns ${DUE_DAYS} days old and shows as due a retest.` : 'That grade now shows as due a retest.'}`,
      `A retest costs ${usd(REGRADE_PRICE_USD)}. The new grade replaces the old one, higher or lower.`];
  const link = auto ? 'Your credits' : `Retest ${agent.name}`;
  return { to, subject: auto ? `${agent.name}'s retest is coming up` : `${agent.name}'s grade is ${due > now ? 'nearly ' : ''}due a retest`,
    text: [hi, '', ...lines, '', `${link}: ${retestUrl}`, '', 'Polly at Agent Parrot', '', `You get this because you claimed ${agent.name} on Agent Parrot.`, `Stop these emails: ${stopUrl}`].join('\n'),
    html: `<p>${esc(hi)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p><a href="${esc(retestUrl)}">${esc(link)}</a></p><p>Polly at Agent Parrot</p>
      <p style="color:#5b6b63;font-size:13px">You get this because you claimed ${esc(agent.name)} on Agent Parrot. <a href="${esc(stopUrl)}" style="color:#5b6b63">Stop these emails</a></p>`,
    headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

export async function sendRetestReminders({ db, config, sendEmail, now = new Date(), agents = allAgents(), max = REMINDERS_PER_RUN }) {
  const all = Boolean(config.retestRemindersOn);
  const credits = creditsOn(config);
  if (!sendEmail || (!all && !credits)) return null;
  const due = gradesDue(NOTICE_DAY, now, agents);
  let sent = 0;
  for (const o of await db.claims.forReminders(due.map((a) => a.id))) {
    if (sent >= max) break;
    const agent = due.find((a) => a.id === o.agent_ref);
    const auto = credits && o.auto_retest;
    if (!o.retest_emails || (!auto && !all)) continue;
    if (auto && retestDate(agent.gradedAt) <= now) continue; // it is starting now, and that sends its own email
    if (await db.credits.underWay(agent.id, agent.gradedAt)) continue; // already paid for a retest
    const key = `retest-due:${o.member_id}:${agent.id}:${agent.gradedAt}`;
    if (!(await db.once.claim(key))) continue;
    try {
      const acc = auto ? await db.credits.account(o.member_id) : null;
      await sendEmail(reminderEmail({ to: o.email, firstName: o.first_name, agent, now, auto: auto ? { balance: acc?.balance_cents ?? 0 } : null,
        retestUrl: auto ? `${config.baseUrl}/me/credits` : `${config.baseUrl}/request?ref=${encodeURIComponent(agent.id)}&from=retest-email`, stopUrl: reminderStopUrl(config, o.member_id, agent.id) }));
      sent += 1;
    } catch (err) {
      await db.once.forget(key); // the next run tries again
      console.error(`Retest reminder for ${agent.id} failed:`, err);
    }
  }
  return { sent };
}

export function retestReminderRoutes({ db, config }) {
  const app = express.Router();
  const link = (req) => {
    const { ref, m, t } = req.query;
    return typeof ref === 'string' && typeof m === 'string' && validToken(config.sessionSecret, m, ref, t) ? { ref, m } : null;
  };
  app.get('/claim/reminders/stop', (req, res) => {
    const s = link(req);
    res.set('Cache-Control', 'private, no-store');
    if (!s) return res.status(400).send(messagePage({ title: 'That link did not work', text: 'The link looks incomplete. Use the one at the bottom of the email.' }));
    const agent = agentById(s.ref);
    if (!agent) return res.status(404).send(pageNotFound());
    // One button, so a mail app's link preview can't switch the emails off.
    res.send(layout('Stop retest reminders', `<section class="card narrow"><h1>Stop retest reminders for ${esc(agent.name)}?</h1>
      <form method="post" action="${esc(req.originalUrl)}"><button type="submit">Yes, stop these emails</button></form></section>`, { noindex: true }));
  });
  app.post('/claim/reminders/stop', async (req, res) => {
    const s = link(req);
    if (!s) return res.status(400).send('Bad link');
    await db.claims.setRetestEmails(s.ref, s.m, false);
    res.send(messagePage({ title: 'Reminders stopped', text: "We won't email you about retests of this agent." }));
  });
  return app;
}
