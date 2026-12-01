// The optional "Peeked by Polly" badge: after a Polly Peek, the member who ran it (or, once the agent is claimed, only
// its verified owner) can choose to show a small public badge and a "Peeked" line on the agent's page here.
//
// Honesty rules (Rob, 1 Dec 2026):
// - Off unless someone with the right switches it on. Either can switch it off again any time.
// - It says "Peeked by Polly" and the date. Never the band, a grade or a Squawk Score, and never "Polly Tested".
// - After PEEK_BADGE_DAYS the badge says "out of date" and the line leaves the agent's page.
// - The Peek's result stays private to whoever ran it, and nothing here touches grades, rankings, the digest or reputation.
//
// Routes: POST /lite/<id>/share (show=1|0), GET /peeked.svg?id=<id>[&style=dark|light&accent=<hex>], GET /peeked/<id>.
import express from 'express';
import { claimable } from './claims.js';
import { badgeStyle } from './claim-views.js';
import { pageNotFound } from './views.js';
import { PEEK_BADGE_DAYS, peekBadgeSvg, peekedPage, peekedLine, shareBlock } from './peek-badge-views.js';

const validId = (id) => /^[\w-]{6,40}$/.test(String(id ?? ''));
const shareable = (row) => row?.status === 'done' && Boolean(row.band) && row.band !== 'couldnt-check';

// Who may do what with one Peek's badge. A claimed agent's owner decides for it; otherwise the member who ran it does.
export async function shareRights(db, row, member) {
  const agent = row.agent_ref ? await claimable(db, row.agent_ref).catch(() => null) : null;
  const claim = agent ? await db.claims.get(agent.ref) : null;
  const owner = Boolean(member && claim && claim.member_id === member.id);
  const runner = Boolean(member && row.member_id && row.member_id === member.id);
  let reason = null;
  if (!shareable(row)) reason = "Only a finished Peek that gave a result can be shown.";
  else if (claim && !owner) reason = 'This agent is claimed by its maker, so only they can show a Peeked badge for it.';
  else if (!claim && !runner) reason = 'Only the member who ran this Peek can show it.';
  return { share: !reason, unshare: owner || runner, as: owner ? 'maker' : 'member', ref: agent?.ref ?? null, agent, reason };
}

// The opt-in box for a Peek's result page ('' for anyone who can't do anything with it).
export async function shareSection(db, row, member, now = new Date()) {
  if (!shareable(row)) return '';
  const can = await shareRights(db, row, member);
  if (!can.share && !can.unshare) return '';
  return shareBlock({ row, can, now });
}

// The "Peeked by Polly" line for an agent's page, or ''.
export async function peekedSection(db, ref, now = new Date()) {
  if (!ref) return '';
  const row = await db.liteChecks.sharedFor(ref, new Date(now - PEEK_BADGE_DAYS * 864e5).toISOString()).catch(() => null);
  return peekedLine(row);
}

export function peekBadgeRoutes({ db, now = () => new Date() }) {
  const app = express.Router();
  const member = async (req) => (req.session.uid && (await db.get(req.session.uid))) || null;
  const sharedRow = async (id) => {
    const row = validId(id) ? await db.liteChecks.get(id) : null;
    return row?.shared_at && row.status === 'done' ? row : null;
  };

  app.post('/lite/:id/share', async (req, res) => {
    const m = await member(req);
    if (!m) return res.redirect(303, '/signin');
    const row = validId(req.params.id) ? await db.liteChecks.get(req.params.id) : null;
    if (!row) return res.status(404).send(pageNotFound());
    const can = await shareRights(db, row, m);
    const show = req.body.show === '1';
    if (show ? !can.share : !can.unshare) return res.status(403).send(pageNotFound());
    if (show) await db.liteChecks.share(row.id, { ref: can.ref, as: can.as, at: now().toISOString() });
    else await db.liteChecks.unshare(row.id);
    res.set('Cache-Control', 'no-store');
    // The owner works from their claim page; whoever ran it, from the result page (which only they can open).
    res.redirect(303, req.body.from === 'claim' && can.ref ? `/claim?ref=${encodeURIComponent(can.ref)}#owner-peeks` : `/lite/${encodeURIComponent(row.id)}#peek-share`);
  });

  app.get('/peeked.svg', async (req, res) => {
    const row = await sharedRow(req.query.id);
    // Short cache, so switching it off shows within minutes.
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=600, s-maxage=600');
    res.status(row ? 200 : 404).send(peekBadgeSvg(row, badgeStyle(req.query), now()));
  });

  app.get('/peeked/:id', async (req, res) => {
    const row = await sharedRow(req.params.id);
    if (!row) return res.status(404).send(pageNotFound());
    const agent = row.shared_ref ? await claimable(db, row.shared_ref).catch(() => null) : null;
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=600');
    res.send(peekedPage({ row, agent, now: now() }));
  });

  return app;
}
