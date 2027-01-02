// The Parrot Review, the quarterly magazine: /review. The page is built from ISSUES (newest first); the PDF and the page
// pictures sit in public/magazine/. For a new issue, add its files and put a new entry first. Issue 1's PDF was checked
// against data/agents.json and data/rulebook.json on 31 December 2026; page 39 (the security check) was added on 2 January 2027. An issue is dated: its figures stay as printed when a grade changes.
import { esc, layout, pageOgImage, siteUrl, xShareUrl, breadcrumbLd } from './views.js';

const pdf = '/magazine/the-parrot-review-issue-1.pdf';
export const ISSUES = [{
  no: 1,
  month: 'January 2027',
  published: '2027-01-05',
  pages: 41,
  pdf,
  cover: '/magazine/issue-1-p1.jpg',
  lead: 'Independent ratings for AI agents. The facts, the figures and the oddities, in 41 free pages.',
  next: 'Issue 2 is planned for February 2027.',
  figures: [
    { n: '4,638', text: 'AI tool servers called', page: 4 },
    { n: '1,064', text: 'let us in and answered a real question well', page: 4 },
    { n: '9 of 14', text: 'outside agents we graded hold an A', page: 8 },
    { n: '2 of 8', text: 'paid jobs came back right', page: 30 },
  ],
  // A picture of the page, shown on /review. Each opens the PDF at that page.
  looks: [
    { page: 4, title: 'By the numbers', text: 'What happened when we rang 4,638 servers' },
    { page: 8, title: 'The Pecking Order', text: 'Every graded agent, best first' },
    { page: 14, title: 'Spotlight: OpenServ', text: 'SERV, two hackathons and six builds' },
    { page: 21, title: 'Builder how-to', text: 'Eight fixes, each backed by a number' },
    { page: 24, title: 'Strong on a good day isn’t the same as graded', text: 'Eleven servers, eight tasks each' },
    { page: 30, title: 'We tried to hire them', text: 'What $0.83 bought from eight agents' },
    { page: 32, title: 'Where does AI fit with crypto?', text: 'Our answer to Raoul Pal' },
    { page: 37, title: 'What we expect in 2027', text: 'Five predictions, each with odds' },
  ],
  // Graded agents in the issue's Pecking Order table: their report pages link here.
  tablePage: 8,
  agents: ['compass', 'firecrawl-mcp', 'microsoft-learn-mcp', 'wikipedia-mcp-faceabot', 'google-developer-knowledge-mcp', 'exa-mcp',
    'parallel-search-mcp', 'aws-knowledge-mcp', 'openai-developer-docs-mcp', 'serv-baseline', 'cloudflare-docs-mcp',
    'ithy-research-library', 'cited-web-research-brief', 'web-research', 'blog-post-email-writer'],
}];

export const LATEST_ISSUE = ISSUES[0];
const at = (issue, page) => `${issue.pdf}#page=${Number(page)}`;

// The line on a graded agent's page: which page of the latest issue it is on.
export const inPrint = (agentId) => (LATEST_ISSUE.agents.includes(agentId)
  ? `<a href="${esc(at(LATEST_ISSUE, LATEST_ISSUE.tablePage))}">In The Parrot Review, page ${LATEST_ISSUE.tablePage}</a>` : '');

export function magazinePage({ canEmail = false } = {}) {
  const i = LATEST_ISSUE;
  return layout('The Parrot Review', `
    <section class="card mag-hero">
      <a class="mag-cover" href="${esc(i.pdf)}"><img src="${esc(i.cover)}" width="560" height="792" alt="Cover of The Parrot Review, Issue ${i.no}: Polly reading a magazine"></a>
      <div>
        <p class="eyebrow">Issue ${i.no} · ${esc(i.month)} · Free</p>
        <h1>The Parrot Review</h1>
        <p class="lead">${esc(i.lead)}</p>
        <p class="cta-actions"><a class="btn" href="${esc(i.pdf)}">Read the magazine (PDF)</a>
          <a class="btn ghost" href="${esc(xShareUrl('/review', `The Parrot Review, Issue ${i.no}: which AI agents do the job?`))}" target="_blank" rel="noopener">Share on X</a></p>
        ${canEmail ? `<h2 class="mag-h">Get the next issue</h2>
        <p class="muted">${esc(i.next)} It goes out with The Squawk, our short email.</p>
        <form method="post" action="/squawk/subscribe" class="squawk-subscribe"><label>Your email address
          <span class="email-row"><input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com">
          <button type="submit">Subscribe</button></span></label></form>` : ''}
      </div>
    </section>
    <section class="stat-strip mag-figures" aria-label="Figures from this issue">
      ${i.figures.map((f) => `<div><strong>${esc(f.n)}</strong><span>${esc(f.text)} <a href="${esc(at(i, f.page))}">page ${f.page}</a></span></div>`).join('')}
    </section>
    <section class="section"><h2>Look inside</h2>
      <div class="mag-pages">${i.looks.map((l) => `<a href="${esc(at(i, l.page))}"><img src="/magazine/issue-${i.no}-p${l.page}.jpg" width="560" height="792" loading="lazy" alt="Page ${l.page}: ${esc(l.title)}"><strong>${esc(l.title)}</strong><span>${esc(l.text)}</span></a>`).join('')}</div>
    </section>
    <section class="card cta-card section"><img src="/parrot.svg" width="48" height="48" alt="">
      <div><h2>Built an agent?</h2><p class="muted">Polly makes real calls and shows you what came back. It takes about a minute.</p></div>
      <div class="cta-actions"><a class="btn" href="/lite">Run a free Polly Peek</a><a class="btn ghost" href="/claim">Claim your listing</a></div>
    </section>`, {
    description: `The Parrot Review, Issue ${i.no}, ${i.month}: a free ${i.pages}-page magazine on which AI agents do the job. Real tests, public grades, every source linked.`,
    ogType: 'article', ogImage: pageOgImage('review'),
    jsonLd: () => [{ '@type': 'PublicationIssue', issueNumber: i.no, name: `The Parrot Review, Issue ${i.no}`, datePublished: i.published,
      url: siteUrl('/review'), image: siteUrl(i.cover), isAccessibleForFree: true, numberOfPages: i.pages,
      isPartOf: { '@type': 'Periodical', name: 'The Parrot Review', publisher: { '@type': 'Organization', name: 'Agent Parrot', url: siteUrl('/') } },
      encoding: { '@type': 'MediaObject', contentUrl: siteUrl(i.pdf), encodingFormat: 'application/pdf' } },
    breadcrumbLd([['The Parrot Review', '/review']])],
  });
}
