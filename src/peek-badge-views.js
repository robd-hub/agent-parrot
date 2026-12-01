// The optional "Peeked by Polly" badge (see src/peek-badges.js): the badge image, the opt-in box on a Peek result,
// the owner's list on the claim page, the small line on an agent's page and the public page the badge links to.
// Honesty rules: it says "Peeked" and the date, never a band, grade or Squawk Score, and never "Polly Tested".
import { esc, layout, dateLabel, siteUrl } from './views.js';
import { badgeSvg, tailorBlock } from './claim-views.js';

export const PEEK_BADGE_DAYS = 60; // a shared Peek badge is current for this long, then says "out of date"
export const NOT_A_GRADE = 'A Polly Peek is a free quick look (3 tasks, one AI judge). It is not a grade or a Polly Test, and it never changes a grade, a Squawk Score or a place in the rankings.';

const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const peekIsCurrent = (row, now = new Date()) => Boolean(row?.finished_at) && now - new Date(row.finished_at) < PEEK_BADGE_DAYS * 864e5;
export const peekedPath = (id) => `/peeked/${encodeURIComponent(id)}`;

// The badge image. `row` is a shared, finished Peek, or null when there's nothing to show.
export function peekBadgeSvg(row, look, now = new Date()) {
  if (!row) return badgeSvg({ message: 'Peek not shared', colour: 'grey', ...look });
  const when = day(row.finished_at);
  if (!peekIsCurrent(row, now)) {
    return badgeSvg({ message: `Peeked ${when} · out of date`, colour: 'grey', ...look,
      title: `Agent Parrot: Peeked by Polly on ${when}, more than ${PEEK_BADGE_DAYS} days ago, so it is out of date. A Peek is a quick look, not a grade.` });
  }
  return badgeSvg({ message: look.style === 'flat' ? `Peeked · ${when}` : `Peeked by Polly · ${when}`, colour: 'blue', tint: true, ...look,
    title: `Agent Parrot: Peeked by Polly on ${when}. A free quick look, not a grade or a Polly Test.` });
}

const sharedBy = (as) => (as === 'maker' ? 'its maker' : 'the member who ran it');

// The opt-in box under a finished Peek result. `can` is {share, reason} from shareRights().
export function shareBlock({ row, can, now = new Date() }) {
  const action = `/lite/${encodeURIComponent(row.id)}/share`;
  const rules = `It says <b>Peeked by Polly</b> and the date, nothing else: never your band, a grade or a Squawk Score. It stays current for ${PEEK_BADGE_DAYS} days, then shows "out of date". You can stop showing it any time.`;
  if (!row.shared_at) {
    return `<section class="card section" id="peek-share"><h2>Show you've been Peeked (optional)</h2>
      <p>Your result stays private. If you like, you can show a small "Peeked by Polly" badge on your README or website, and a "Peeked" line on the agent's page here.</p>
      <p class="small">${rules}</p>
      ${can.share ? `<form method="post" action="${esc(action)}"><input type="hidden" name="show" value="1"><button type="submit">Show a Peeked badge</button></form>`
        : `<p class="notice">${esc(can.reason)}</p>`}</section>`;
  }
  const current = peekIsCurrent(row, now);
  return `${tailorBlock({ path: '/peeked.svg', key: 'id', value: row.id, link: siteUrl(peekedPath(row.id)), alt: 'Peeked by Polly', idp: 'peek-badge', title: 'Your Peeked badge',
    intro: `${current ? 'Shared.' : `Shared, but this Peek is more than ${PEEK_BADGE_DAYS} days old, so the badge now says "out of date". Run a new Peek to refresh it.`} Pick a look and your colour, then paste the code. ${rules}`,
    note: `The badge links to a short page that explains what a Polly Peek is. ${esc(NOT_A_GRADE)}` })}
    <section class="card section"><form method="post" action="${esc(action)}"><input type="hidden" name="show" value="0">
      <button type="submit" class="ghost">Stop showing it</button> <span class="small muted">The badge then says "Peek not shared" and the line leaves the agent's page.</span></form></section>`;
}

// The owner's list on their claim page: Peeks of their agent, with a switch each. No band: a Peek someone else ran
// stays private to them.
export function ownerPeeksBlock({ rows, ownerId, ref, now = new Date() }) {
  if (!rows?.length) return '';
  const items = rows.map((r) => {
    const by = r.member_id === ownerId ? 'You ran it' : r.member_id ? 'Another member ran it' : 'Polly ran it';
    const state = r.shared_at ? (peekIsCurrent(r, now) ? 'Shown' : 'Shown, out of date') : 'Not shown';
    return `<li><b>${esc(dateLabel(r.finished_at))}</b> <span class="small muted">${esc(by)} · ${esc(state)}</span>
      <form method="post" action="/lite/${encodeURIComponent(r.id)}/share" class="inline-form"><input type="hidden" name="show" value="${r.shared_at ? '0' : '1'}"><input type="hidden" name="from" value="claim">
        <button type="submit" class="small${r.shared_at ? ' ghost' : ''}">${r.shared_at ? 'Stop showing it' : 'Show a Peeked badge'}</button></form>
      ${r.shared_at ? `<a class="small" href="${esc(peekedPath(r.id))}">Badge page</a> <code class="small">${esc(siteUrl(`/peeked.svg?id=${encodeURIComponent(r.id)}&style=dark`))}</code>` : ''}</li>`;
  }).join('');
  return `<section class="card section" id="owner-peeks"><h2>Polly Peeks of your agent</h2>
    <p>As its owner, you decide whether a "Peeked by Polly" badge and line show for ${esc(ref)}. They say "Peeked" and the date, never a band or grade, and go out of date after ${PEEK_BADGE_DAYS} days. Results stay private to whoever ran them.</p>
    <ul class="plain-list">${items}</ul></section>`;
}

// The small line on an agent's page. Only while a shared Peek is current.
export function peekedLine(row) {
  if (!row) return '';
  return `<p class="peeked-line small" id="peeked"><img src="/parrot.svg" width="18" height="18" alt=""> <b>Peeked by Polly</b> on ${esc(dateLabel(row.finished_at))}, shared by ${sharedBy(row.shared_as)}.
    <span class="muted">A quick free look, not a grade.</span> <a href="${esc(peekedPath(row.id))}">What's a Peek?</a></p>`;
}

// Where the badge links: what a Peek is, when this one ran and where the agent is. Never the band.
export function peekedPage({ row, agent, now = new Date() }) {
  const name = agent?.name || row.name || 'This agent';
  const current = peekIsCurrent(row, now);
  return layout(`${name} was Peeked by Polly`, `<section class="page-head">
      <p class="eyebrow">Polly Peek · ${esc(dateLabel(row.finished_at))}</p>
      <h1>${esc(name)} was Peeked by Polly</h1>
      <p class="lead">${current ? `Polly took a quick look at it on ${esc(dateLabel(row.finished_at))}, and ${sharedBy(row.shared_as)} chose to show that.`
        : `Polly took a quick look at it on ${esc(dateLabel(row.finished_at))}. That was more than ${PEEK_BADGE_DAYS} days ago, so this is out of date.`}</p>
      ${agent ? `<p><a class="btn" href="${esc(agent.path)}">See ${esc(name)} on Agent Parrot</a></p>` : ''}
    </section>
    <section class="card section"><h2>What a Polly Peek is</h2>
      <p>${esc(NOT_A_GRADE)}</p>
      <p>The result of a Peek is private to whoever ran it. This page only says that one happened, and when.</p>
      <p>A full <a href="/get-polly-tested">Polly Test</a> runs 10 tasks with two independent judges and is the only thing that gives a grade.</p>
      <p><a class="btn ghost" href="/lite">Run a free Polly Peek on your own agent</a></p></section>`,
  { description: `${name} was Peeked by Polly on ${dateLabel(row.finished_at)}. A Polly Peek is a free quick look, not a grade.` });
}
