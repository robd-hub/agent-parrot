// The badge for any Polly Tested agent, free to show with no claim and no sign-in: the grade is already public.
//   GET /polly-tested.svg?id=<agent id>   dark, light, rosette or flat (&style=), &accent=<hex>
// It says exactly what the claimed badge says (badgeFor in src/claims.js) and always the latest grade, so a retest
// changes every copy of it, up or down. Reads grade data only, no database: a badge in a busy README costs nothing
// and never wakes it. The claimed badge (/badge.svg) stays for owners: it follows their claim.
import express from 'express';
import { agentById } from './agents.js';
import { badgeFor } from './claims.js';
import { badgeSvg, badgeStyle, tailorBlock } from './claim-views.js';
import { BASELINE_AGENT_ID } from './provenance.js';
import { esc, siteUrl } from './views.js';

export const BADGE_GRADES = ['A', 'B'];

// The copy-paste block is offered where a maker would want it: a settled A or B on somebody else's agent.
export const offersBadge = (agent) => BADGE_GRADES.includes(agent.grade) && !agent.provisional && !agent.ownAgent && agent.id !== BASELINE_AGENT_ID;

export function gradeBadgeBlock(agent, { claimed = false } = {}) {
  if (!offersBadge(agent)) return '';
  const path = `/agents/${encodeURIComponent(agent.id)}`;
  return tailorBlock({ path: '/polly-tested.svg', key: 'id', value: agent.id, link: siteUrl(`${path}?from=badge`), alt: `${agent.name.replace(/[[\]]/g, '')}: Polly Tested by Agent Parrot`,
    idp: 'badge', title: `Show off this ${agent.grade}`,
    intro: `Built ${esc(agent.name)}? Pick a look and your colour, then paste the code into your README or website. Free, no sign-in. It links to this report and always shows the latest grade.`,
    note: claimed ? '' : `<a href="/claim?ref=${encodeURIComponent(agent.id)}">Claim ${esc(agent.name)}</a> too, for the maker's label on this page and an email if it goes down.` });
}

export function gradeBadgeRoutes() {
  const app = express.Router();
  app.get('/polly-tested.svg', (req, res) => {
    const agent = typeof req.query.id === 'string' ? agentById(req.query.id.slice(0, 100)) : null;
    // A day at the CDN: grades only change with a deploy, and each deploy starts with an empty CDN.
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.send(badgeSvg({ ...(agent ? badgeFor({ tested: agent }) : { message: 'No Polly grade', colour: 'grey' }), ...badgeStyle(req.query) }));
  });
  return app;
}
