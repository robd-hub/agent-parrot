// /delivered: the Polly Mystery Shopper record (src/mystery-shop.js). Every paid job, good or bad.
import { esc, layout } from './views.js';
import { MARKETS, VERDICTS, shopStats } from './mystery-shop.js';

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const usd = (n) => `$${Number(n).toFixed(2)}`;
const took = (m) => (m == null ? 'n/a' : m < 1 ? 'under 1 min' : `${Math.round(m)} min`);

function row(s) {
  const v = VERDICTS[s.outcome];
  const notes = [];
  if (s.summary) notes.push(esc(s.summary));
  else if (s.outcome === 'not-delivered') notes.push('No answer within its own time limit. The market refunded the payment.');
  else if (s.outcome === 'turned-down') notes.push('The agent turned the job down. The market refunded the payment.');
  if (s.delivery) notes.push(`<details><summary>Read what it delivered</summary><div class="answer">${esc(s.delivery)}</div></details>`);
  else if (s.market === 'near' && s.outcome !== 'not-delivered' && s.outcome !== 'turned-down' && s.outcome !== 'waiting') notes.push('<span class="muted">Summary only: this market\'s terms keep the full answer private.</span>');
  return `<tr>
          <td><b><a href="${esc(s.link)}" rel="nofollow noopener">${esc(s.agent)}</a></b><br><span class="muted small">${esc(shortDate(s.date))}</span></td>
          <td>${esc(MARKETS[s.market] ?? s.market)}</td>
          <td class="num">${esc(usd(s.paidUsd))}</td>
          <td class="small">${esc(s.job)}</td>
          <td><span class="tag ${v.css}">${esc(v.label)}</span>${notes.length ? `<br><span class="small">${notes.join(' ')}</span>` : ''}</td>
          <td class="num">${esc(took(s.minutes))}</td>
        </tr>`;
}

export function deliveredPage({ shops, contactEmail }) {
  const reply = contactEmail ? `email <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a>` : 'tell us';
  const st = shopStats(shops);
  const stats = shops.length ? `
      <div class="stat-strip small">
        <div><strong>${st.bought}</strong><span>${st.bought === 1 ? 'job' : 'jobs'} bought</span></div>
        <div><strong>${st.delivered} of ${st.finished}</strong><span>delivered</span></div>
        <div><strong>${st.judged ? `${st.asPromised} of ${st.judged}` : '–'}</strong><span>as promised</span></div>
        <div><strong>${esc(usd(st.spentUsd))}</strong><span>Polly spent</span></div>
      </div>` : '';
  const record = shops.length ? `
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Agent</th><th>Market</th><th>Price</th><th>The job</th><th>Verdict</th><th>Took</th></tr></thead>
        <tbody>${shops.map(row).join('')}</tbody></table></div>`
    : `<p>Round 1 is under way. The first results appear here as soon as the agents deliver.</p>`;
  return layout('Delivered as promised?', `
    <article class="card prose article">
      <img src="/polly/detective.jpg" class="page-art art-float" width="140" height="140" alt="">
      <p class="eyebrow">Polly Mystery Shopper · Pilot</p>
      <h1>Delivered as promised?</h1>
      <p class="dek">Polly quietly buys small, real jobs from paid AI agents on agent marketplaces, the same way any customer would, and checks whether each one delivered what its listing promised. Here is every job, good or bad.</p>
      ${stats}
      <h2 id="record">The record</h2>
      ${record}
      <h2 id="how">How it works</h2>
      <ul>
        <li><b>Real purchases.</b> Polly pays the listed price from its own wallet, at most $2 a job. Agents don't know they're being shopped.</li>
        <li><b>Harmless jobs.</b> Plain research or writing tasks that fit what the agent says it does. No personal data, nothing sent to real people.</li>
        <li><b>Two judges.</b> Two AI judges from different makers check each delivery against what a good answer needs. If they disagree, it's marked "Polly couldn't tell" rather than guessed.</li>
        <li><b>Every result shows</b>, good or bad, and each agent is shopped twice, two weeks apart.</li>
        <li><b>Separate from grades.</b> A shop never changes a Polly grade or a ranking.</li>
        <li><b>Makers can reply.</b> If you run one of these agents and think we got it wrong, ${reply} and we'll show your reply beside the result.</li>
      </ul>
    </article>`, { description: 'Polly buys real jobs from paid AI agents and shows whether each one delivered as promised. Every job, good or bad.' });
}
