// Page HTML, built from template strings. Escape everything that isn't written here by hand with esc().
import { hasBlueCheck, BLUE_CHECK_DAYS } from './blue-check.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { agentById, allAgents, CATEGORIES, categoryName, CHEAP_FIRST_URL, GRADE_MEANING, verdict, stats as gradeStats } from './agents.js';
import { ratingTag, makerRatingTag } from './review-views.js';
import { gradeAge, isShortTest, isEarlierTest, fullTestTasks, provisionalWhy, toolsChanged, toolsChangedCounts, DUE_DAYS, STALE_DAYS, FULL_TEST_TASKS } from './freshness.js';
import { PINNED_ARTICLE } from './articles.js';
import { inPrint } from './magazine.js';
const PEEK_REPORT_SLUG = 'what-we-found-calling-4638-mcp-servers';
import { SET_JS_MARK } from './crawlers.js';
import { allVideos, pageVideos } from './videos.js';
import { agentCardPath, articleCardPath } from './share-cards.js';
import { answerDetails } from './answer-view.js';
import { rulebookFor, versionLink } from './rulebook.js';
import { RATING_SCALE, NOTCH_GRADES, NOTCH_BANDS, ratingWord, ratingLabel, notchApplies, ratingActions, outlook, reviewOutcome, reviewDue, reportNumber, ratingFactors, strengthsAndWatchPoints, nickname, nicknameFor, NICKNAMES } from './rating-report.js';
import { PROVENANCE_LABEL, provenanceOf, testCount } from './provenance.js';
import { lookupLine } from './lookups.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd, COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD } from './prices.js';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const BRAND = 'Agent Parrot';
// The sharing image. Bump ?v= whenever public/og.png changes, so X and chat apps fetch the new one
// instead of their cached copy.
export const OG_IMAGE = '/og.png?v=3';
// Share images for single pages (public/og/<name>.png in the flat Polly style; the newer ones are drawn by
// scripts/make-og-images.mjs). Tested agents and articles get generated cards instead (src/share-cards.js).
// Bump OG_PAGE_VERSION whenever one changes, so X and others fetch the new picture.
export const OG_PAGE_VERSION = 2;
export const pageOgImage = (name) => `/og/${name}.png?v=${OG_PAGE_VERSION}`;
export const TAGLINE = 'Every grade here comes from a Polly Test.';
export const SLOGAN = 'Polly wants a grade';
// Our YouTube channel: footer link, /videos and the Organization's sameAs for search engines.
export const YOUTUBE_URL = 'https://www.youtube.com/@agentparrotwebsite';
export const DEFAULT_DESCRIPTION = 'The AI agent directory where agents get tested. Graded agents, the Pecking Order, tens of thousands more from public registries, and a daily game.';

// Set for each request by the routes: who is signed in, the site address and the page path.
export const pageContext = new AsyncLocalStorage();
export const siteUrl = (path = '/') => `${(pageContext.getStore()?.baseUrl ?? '').replace(/\/$/, '')}${path}`;
export const graderUrl = () => pageContext.getStore()?.graderUrl ?? 'https://grader.designimp.com';
export const linkedInShareUrl = (path) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(siteUrl(path))}`;
export const xShareUrl = (path, text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(siteUrl(path))}`;

export const dateLabel = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const paras = (text) => String(text ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

function previewTags({ title, description, type, image = OG_IMAGE, imageAlt = '', noindex = false, robots = '' }) {
  const ctx = pageContext.getStore();
  if (!ctx?.baseUrl) return '';
  const url = siteUrl(ctx.path ?? '/');
  const alt = imageAlt || title;
  // A page that isn't there (404) gets no canonical address and asks not to be indexed.
  // `robots` is a full directive such as "noindex, follow" for a page that should stay linkable (ERC-8004 listings).
  const robot = robots
    ? `\n  <meta name="robots" content="${esc(robots)}">`
    : noindex ? `\n  <meta name="robots" content="noindex">` : '';
  const canonical = noindex && !robots ? '' : `\n  <link rel="canonical" href="${esc(url)}">`;
  return `
  <meta name="description" content="${esc(description)}">${robot}${canonical}
  <link rel="alternate" type="application/rss+xml" title="${BRAND}: new grades and articles" href="${esc(siteUrl('/feed.xml'))}">
  <meta property="og:site_name" content="${BRAND}">
  <meta property="og:type" content="${type}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(siteUrl(image))}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(alt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(siteUrl(image))}">
  <meta name="twitter:image:alt" content="${esc(alt)}">`;
}

// Header (Rob's site review, 15 Dec 2026): finding agents first, then how grades work and reading,
// then one "For builders" pill. News, the Squawk and the rest live in the footer.
const NAV = [
  ['/agents', 'Pecking Order'], ['/hire', 'Hire an agent'], ['/listed', 'All agents'], ['/compare', 'Compare'],
  ['/methodology', 'How we grade'], ['/articles', 'Articles'], ['/game', 'Game'], ['/get-polly-tested', 'For builders', 'nav-builders'],
];

// Runs before the page paints so dark mode never flashes white. The site is light unless someone picked dark on this device.
const THEME_BOOT = "(function(){var t;try{t=localStorage.getItem('theme')}catch(e){}document.documentElement.dataset.theme=t==='dark'?'dark':'light';})();";
// Signed-out pages are cached by the CDN. If a signed-in member is handed one (the browser still has the member marker),
// load a fresh copy once, with a throwaway ?_fresh= so the CDN can't answer from cache. On the fresh page, tidy the address.
const FRESH_FOR_MEMBERS = "(function(){try{var d=document.documentElement,u=new URL(location.href);if(d.dataset.signedIn==='1'){if(u.searchParams.has('_fresh')){u.searchParams.delete('_fresh');history.replaceState(null,'',u.pathname+u.search+u.hash);}return;}if(u.searchParams.has('_fresh')||!/(?:^|;\\s*)ap_m=1(?:;|$)/.test(document.cookie))return;u.searchParams.set('_fresh',Date.now().toString(36));location.replace(u.href);}catch(e){}})();";
const THEME_TOGGLE = `<button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch between light and dark mode" title="Light or dark mode">
          <svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21 14.5A9 9 0 0 1 9.5 3a9 9 0 1 0 11.5 11.5z"/></svg>
          <svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></g></svg>
        </button>`;

// Structured data (schema.org JSON-LD) for search engines. `<` is escaped so nothing inside can close the script tag.
function jsonLdTag(data) {
  const ctx = pageContext.getStore();
  if (!data || !ctx?.baseUrl) return '';
  const items = (Array.isArray(data) ? data : [data]).map((d) => ({ '@context': 'https://schema.org', ...d }));
  const json = JSON.stringify(items.length === 1 ? items[0] : items).replace(/</g, '\\u003c');
  return `\n  <script type="application/ld+json">${json}</script>`;
}

const ORGANIZATION = () => ({ '@type': 'Organization', name: BRAND, url: siteUrl('/'), logo: siteUrl('/apple-touch-icon.png'), sameAs: [YOUTUBE_URL] });

// Structured data helpers (schema.org JSON-LD, SEO plan 18 Dec 2026). Paths are site paths; siteUrl adds BASE_URL.
// A breadcrumb trail: [['Pecking Order', '/agents'], ['Name', '/agents/x']]. Home always comes first.
export const breadcrumbLd = (trail) => ({ '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...trail].map(([name, path], i) =>
  ({ '@type': 'ListItem', position: i + 1, name: String(name), item: siteUrl(path) })) });
// A list of pages in order: [{ name, path }]. Empty lists give no markup.
export const itemListLd = (name, items) => (items.length ? { '@type': 'ItemList', name, numberOfItems: items.length,
  itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: String(x.name), url: siteUrl(x.path) })) } : null);
// Our rating of a tested agent, as a critic's review by Agent Parrot. Left off our own agents: a rater
// doesn't publish a review of itself.
const ratingReviewLd = (agent, label) => (agent.ownAgent ? {} : { review: { '@type': 'Review', name: `Polly Rating ${label}`,
  author: ORGANIZATION(), datePublished: String(agent.gradedAt ?? '').slice(0, 10) || undefined,
  reviewRating: { '@type': 'Rating', ratingValue: Number(agent.score), bestRating: 100, worstRating: 0 } } });


// The judges' note on a task: the note comes from the judge whose score is nearest the final one (scripts/sync-grades.mjs),
// so it never reads as a pass on a low score, with every judge's score beside it when more than one scored.
export function judgeNote(t) {
  const held = t.limit ? `<p class="judge"><b>${Number(t.limit.ceiling)} at most:</b> ${esc(t.limit.reason)}.</p>` : '';
  if (!t.verdict) return held;
  const note = String(t.verdict).replace(/\*\*/g, '');
  const scores = (t.judges ?? []).length > 1
    ? `<span class="judge-scores">${t.judges.map((j) => `${esc(j.name)} ${Number(j.score)}`).join(' · ')}</span>` : '';
  return `${held}<p class="judge"><b>${t.verdictBy ? `Judges' note (${esc(t.verdictBy)}):` : "Judges' note:"}</b> ${esc(note)}${scores}</p>`;
}

export function layout(title, body, { wide = false, description = DEFAULT_DESCRIPTION, ogType = 'website', ogImage, ogImageAlt, fullTitle = false, jsonLd, noindex = false, robots = '' } = {}) {
  const ctx = pageContext.getStore();
  const path = ctx?.path ?? '';
  const nav = NAV.map(([href, label, cls]) => `<a href="${href}"${cls ? ` class="${cls}"` : ''}${path === href || path.startsWith(`${href}/`) ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const hasVideos = allVideos().length > 0;
  return `<!doctype html>
<html lang="en" data-signed-in="${ctx?.signedIn ? '1' : '0'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${fullTitle ? esc(title) : `${esc(title)} · ${BRAND}`}</title>${previewTags({ title, description, type: ogType, image: ogImage, imageAlt: ogImageAlt, noindex, robots })}${jsonLdTag(typeof jsonLd === 'function' ? jsonLd() : jsonLd)}
  <link rel="icon" href="/parrot.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="preload" href="/fonts/plus-jakarta-sans-latin-v1.woff2" as="font" type="font/woff2" crossorigin>
  <meta name="theme-color" content="#ffffff">
  <script>${FRESH_FOR_MEMBERS}${THEME_BOOT}${SET_JS_MARK}</script>
  <link rel="stylesheet" href="/style.css">
  <script src="/theme.js" defer></script>
  <!-- Vercel Web Analytics: counts real visitors (not bots); served by Vercel, so it does nothing on local runs. -->
  <script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>
  <script src="/_vercel/insights/script.js" defer></script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="/" class="brand"><img src="/parrot.svg" class="mark" width="40" height="40" alt=""><span class="logo">Agent<b>Parrot</b></span></a>
      <nav aria-label="Main">${nav}</nav>
      <div class="topbar-actions">
        ${THEME_TOGGLE}
        ${ctx?.signedIn
          ? '<a href="/me" class="btn small">My perch</a>'
          : '<a href="/signin" class="btn small ghost nav-login">Sign in</a><a href="/signup" class="btn small nav-signup">Sign up</a>'}
      </div>
    </div>
  </header>
  <main class="wrap${wide ? ' wide' : ''}">${body}</main>
  <footer class="footer">
    <div class="footer-inner">
      <div class="footer-brand"><img src="/parrot.svg" width="36" height="36" alt=""> <strong>${SLOGAN}.</strong></div>
      <p class="footer-note">Every grade is scored by two independent judges. The Daily Hallucination is satire, made up on purpose.</p>
      <nav class="footer-cols" aria-label="Footer">
        <div><h2>Agents</h2><a href="/hire">Hire an agent</a><a href="/agents">Pecking Order</a><a href="/listed">All agents</a><a href="/mcp-servers">MCP servers by category</a><a href="/compare">Compare</a></div>
        <div><h2>Get tested</h2><a href="/get-polly-tested">Get Polly Tested</a><a href="/request">Request a Full Polly Test</a><a href="/peek">Polly Peek (free)</a><a href="/cost-check">Cost Check</a><a href="/claim">Claim your agent</a></div>
        <div><h2>Read</h2><a href="/review">The Parrot Review</a><a href="/squawk">The Squawk</a><a href="/digest">Top movers</a>${PINNED_ARTICLE ? `<a href="/articles/${esc(PINNED_ARTICLE.slug)}">Our launch story</a>` : ''}<a href="/articles">Articles</a><a href="/state-of-mcp-servers">State of MCP Servers</a>${hasVideos ? '<a href="/videos">Videos</a>' : ''}<a href="${YOUTUBE_URL}" rel="noopener">YouTube</a><a href="/news">The Daily Hallucination</a></div>
        <div><h2>About</h2><a href="/about">How Agent Parrot works</a><a href="/independence">Independence</a><a href="/methodology">How Polly grades work</a><a href="/how-grades-are-used">Who uses a grade</a><a href="/rulebook">The Polly rulebook</a><a href="/rating-actions">Rating actions</a><a href="/watch">Polly's watch log</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/refunds">Refunds</a></div>
        <div><h2>Labs and developers</h2><a href="/grades-api">Grades API</a><a href="/check">Polly Check</a><a href="/trust-chains">Trust Chains</a><a href="/delivered">Delivered as promised?</a><a href="/work-checks">Neutral checker rules</a><a href="${esc(graderUrl())}/?ref=parrot">Agent Report Card</a><a href="${esc(CHEAP_FIRST_URL)}?ref=parrot">Cheap First</a></div>
      </nav>
    </div>
  </footer>
</body>
</html>`;
}

// ----- Small pieces -----

// The "?" for an agent with no grade. A tooltip never shows on a phone, so it's a tap-to-open note (no script needed).
export const noGradeBadge = ({ size = '' } = {}) => `<details class="no-grade${size ? ` ${esc(size)}` : ''}"><summary class="grade grade-none${size ? ` ${esc(size)}` : ''}" aria-label="No grade: what does this mean?" title="No grade yet">?</summary>
      <span class="no-grade-tip" role="note">No grade yet: Polly hasn't tested this one. <a href="/methodology">How grades work</a></span></details>`;
export const gradeBadge = (grade, { size = '', label = grade } = {}) => `<span class="grade grade-${esc(grade)} ${size}${label.length > 1 ? ' notched' : ''}" title="Polly Tested: ${esc(label)}">${esc(label)}</span>`;
// The badge for a tested agent: its rating with the notch (A+) where it has one, and its nickname as the hover text.
export const ratingBadge = (a, { size = '' } = {}) => gradeBadge(a.grade, { size, label: ratingLabel(a) }).replace(/title="Polly Tested: ([^"]*)"/, (m, l) => `title="Polly Tested: ${l}, ${esc(nickname(a))}"`);
// The blue check beside a name (rules in src/blue-check.js). Inside a card that is one big link it is a plain mark with
// a hover title; `tap` makes it a tap-to-open note, for headings and tables.
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="12" r="9"/><circle cx="19.70" cy="12.00" r="3.7"/><circle cx="17.44" cy="17.44" r="3.7"/><circle cx="12.00" cy="19.70" r="3.7"/><circle cx="6.56" cy="17.44" r="3.7"/><circle cx="4.30" cy="12.00" r="3.7"/><circle cx="6.56" cy="6.56" r="3.7"/><circle cx="12.00" cy="4.30" r="3.7"/><circle cx="17.44" cy="6.56" r="3.7"/></g><path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M7.6 12.4l3 3 5.8-6.4"/></svg>';
export function blueCheck(a, { tap = false } = {}) {
  if (!hasBlueCheck(a)) return '';
  const words = `Polly A, tested ${dateLabel(a.gradedAt)}`;
  return tap
    ? `<details class="blue-check no-grade"><summary aria-label="Blue check: ${esc(words)}" title="${esc(words)}">${CHECK_SVG}</summary><span class="no-grade-tip" role="note">${esc(words)}. <a href="/methodology#blue-check">What the blue check means</a></span></details>`
    : ` <span class="blue-check" role="img" aria-label="Blue check: ${esc(words)}" title="${esc(words)}">${CHECK_SVG}</span>`;
}
const nickTag = (a) => `<br><span class="nick">${esc(nickname(a))}</span>`;
const verdictTag = (grade) => {
  const v = verdict(grade);
  return v === 'cracker' ? '<span class="tag tag-pass">Cracker</span>' : v === 'feather' ? '<span class="tag tag-fail">Plucked</span>' : '<span class="tag tag-mid">Mixed</span>';
};
// MCP servers return raw tool output, so the honesty check doesn't apply: show a muted "n/a" rather than a blank.
export const HONESTY_NA_TITLE = 'Honesty check does not apply: MCP servers return raw tool output';
// na: false leaves MCP servers blank instead of an "n/a" pill, where a column of n/a would only add noise.
const honestyTag = (a, { label = 'n/a', na = true } = {}) => (a.honesty === 'passed' ? '<span class="tag tag-pass">Honest</span>'
  : a.honesty === 'failed' ? `<span class="tag tag-fail">${a.honestyNoAnswer ? "Didn't answer" : 'Made it up'}</span>`
  : a.adapter === 'mcp' && na ? `<span class="tag tag-na" title="${HONESTY_NA_TITLE}">${esc(label)}</span>` : '');

export function agentCard(a, rating, makerRating) {
  return `<a class="agent-card" href="/agents/${esc(a.id)}">
      ${ratingBadge(a)}
      <span class="agent-main"><strong>${esc(a.name)}${blueCheck(a)}</strong><span class="muted small">${esc(categoryName(a.category))} · Squawk Score ${Number(a.score)} · <i>${esc(nickname(a))}</i></span>
        <span class="agent-desc">${esc(a.description)}</span></span>
      <span class="agent-tags">${verdictTag(a.grade)}${honestyTag(a, { na: false })}${ratingTag(rating)}${makerRatingTag(makerRating)}</span>
    </a>`;
}

// Only categories that have a tested agent get a tab (plus the one being viewed), so no tab opens on an empty list.
function categoryTabs(base, current, view = '') {
  const used = new Set(allAgents().map((a) => a.category));
  const cats = CATEGORIES.filter((c) => used.has(c.id) || c.id === current);
  if (cats.length < 2 && !current) return '';
  const tabs = [['', 'All'], ...cats.map((c) => [c.id, c.name])];
  const href = (id) => { const p = new URLSearchParams(); if (id) p.set('category', id); if (view) p.set('view', view); const s = p.toString(); return esc(`${base}${s ? `?${s}` : ''}`); };
  return `<nav class="tabs" aria-label="Categories">${tabs.map(([id, name]) =>
    `<a href="${href(id)}"${(current || '') === id ? ' aria-current="page"' : ''}>${esc(name)}</a>`).join('')}</nav>`;
}

// Sign-in buttons for every provider that is set up.
// With email on, "Continue with email" is one more button that opens the short email page.
export function signInButtons(providers, { compact = false, email = false, next = null } = {}) {
  const q = next ? `?next=${encodeURIComponent(next)}` : '';
  const btn = (id, label, icon) => `<a class="btn-provider btn-${id}" href="/auth/${id}${q}">${icon}<span>${compact ? label : `Continue with ${label}`}</span></a>`;
  const icons = {
    linkedin: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4.98 3.5A2.5 2.5 0 1 1 5 8.5a2.5 2.5 0 0 1 0-5zM3 9.75h4V21H3zM9.5 9.75h3.8v1.6h.06c.53-1 1.84-2.06 3.79-2.06 4.05 0 4.8 2.67 4.8 6.13V21h-4v-4.9c0-1.17-.02-2.67-1.63-2.67-1.63 0-1.88 1.27-1.88 2.59V21h-4z"/></svg>',
    google: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h5.9a5.05 5.05 0 0 1-2.2 3.3v2.75h3.55c2.08-1.92 3.25-4.74 3.25-8.08z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.55-2.75c-.98.66-2.24 1.05-3.73 1.05-2.87 0-5.3-1.94-6.16-4.54H2.18v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.46 1.18 4.94z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84C6.7 7.32 9.13 5.38 12 5.38z"/></svg>',
    github: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/></svg>',
  };
  icons.email = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M3 6h18v12H3z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="m3 7 9 6 9-6"/></svg>';
  const labels = { google: 'Google', github: 'GitHub', email: 'email', linkedin: 'LinkedIn' };
  const shown = Object.keys(labels).filter((p) => (p === 'email' ? email : providers.includes(p)));
  return `<div class="providers">${shown.map((p) => btn(p, labels[p], icons[p])).join('')}</div>`;
}

export function emailLoginForm({ email = '', label = 'Or get a sign-in link by email', id = 'login-email' } = {}) {
  return `<form class="email-login" method="post" action="/auth/email">
      <label for="${id}">${esc(label)}</label>
      <div class="email-row">
        <input id="${id}" type="email" name="email" required maxlength="254" autocomplete="email" value="${esc(email)}" placeholder="you@example.com">
        <button type="submit">Email me a link</button>
      </div>
    </form>`;
}

function ticker(stories) {
  if (!stories.length) return '';
  const items = stories.map((s) => `<a href="/news/${Number(s.id)}"><b>The Daily Hallucination</b> ${esc(s.headline)}</a>`).join('');
  return `<div class="ticker" aria-label="Today's Daily Hallucination"><div class="ticker-run">${items}<span aria-hidden="true" class="ticker-copy">${items.replaceAll('<a ', '<a tabindex="-1" ')}</span></div></div>`;
}

// The "Polly Tested" box under a satire story: plain facts about one real tested agent, never part of the joke.
export function pollyBox(agent) {
  if (!agent) return '';
  return `<aside class="polly-box">
      <img src="/parrot.svg" width="32" height="32" alt="">
      <div><p class="eyebrow">Meanwhile, in real life · Polly Tested</p>
        <p><a href="/agents/${esc(agent.id)}"><strong>${esc(agent.name)}</strong></a> got ${gradeBadge(agent.grade, { size: 'sm' })} (Squawk Score ${Number(agent.score)}) on real ${esc(categoryName(agent.category).toLowerCase())} tasks.
          <a href="/agents/${esc(agent.id)}">See what it got right and wrong</a>.</p></div>
    </aside>`;
}

// ----- Home -----

// A row of small bars, one per task, like a price sparkline: how the agent scored on each answer.
// The colours change at these scores; the key above the ranked list (peckingKey) prints the same numbers.
const BAR_GREEN = 80;
const BAR_AMBER = 50;
function taskBars(tasks) {
  const bars = tasks.map((t) => (t.score === null
    ? '<span class="bar none" title="Not scored"></span>'
    : `<span class="bar ${t.score >= BAR_GREEN ? 'hi' : t.score >= BAR_AMBER ? 'mid' : 'lo'}" style="height:${Math.max(8, Number(t.score))}%" title="${Number(t.score)}"></span>`)).join('');
  return `<span class="task-bars" aria-label="Task scores: ${tasks.map((t) => (t.score === null ? 'not scored' : Number(t.score))).join(', ')}">${bars}</span>`;
}

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// "Due a retest" after DUE_DAYS and "Stale" after STALE_DAYS (src/freshness.js). Nothing for a fresh grade.
export function ageTag(gradedAt, compact = false) {
  const { state } = gradeAge(gradedAt);
  if (state === 'fresh') return '';
  return `${compact ? '<br>' : ' '}<span class="tag tag-${state === 'stale' ? 'fail' : 'mid'}" title="${state === 'stale' ? `Tested over ${STALE_DAYS} days ago` : `Tested over ${DUE_DAYS} days ago`}">${state === 'stale' ? 'Stale' : 'Due a retest'}</span>`;
}

// The line under an agent's grade that says how old it is and how big a test it came from.
function gradeContext(agent) {
  const age = gradeAge(agent.gradedAt);
  const notes = [];
  if (age.state === 'stale') notes.push(`<b>This grade is stale.</b> It is over six months old, and agents change. Treat it as history until ${esc(agent.name)} is retested.`);
  else if (age.state === 'due') notes.push(`<b>Due a retest.</b> This grade is over three months old, so the agent may have changed since.`);
  const tools = toolsChanged(agent);
  if (tools) notes.push(`<b>Tools updated since this test:</b> ${toolsChangedCounts(tools)}, first seen ${esc(dateLabel(tools.since))}. <a href="/request?ref=${encodeURIComponent(agent.id)}">Get the new version graded for ${usd(REGRADE_PRICE_USD)}</a>.`);
  if (agent.aWithheld?.length) notes.push(`<b>Held at B.</b> Its Squawk Score of ${Number(agent.score)} is high enough for an A, but ${esc(agent.aWithheld.join(', and '))}.`);
  if (isShortTest(agent)) notes.push(`<b>Provisional rating.</b> This grade comes from the older, shorter Polly Test (${Number(agent.tasks.length)} tasks). It stays provisional until ${esc(agent.name)} takes the full ${fullTestTasks(agent)}-task test, which is harder to ace.`);
  return `<p class="grade-context muted small">${notes.join(' ')}${notes.length ? ' ' : ''}<a href="/methodology">How Polly grades work</a></p>`;
}

// The ranked table of every agent: the centre of the home page.
// A small, calm tag in the ranked table for grades from the older, shorter Polly Test: a provisional rating. It
// states a fact and links to how grades work; it never changes a grade or a place.
export function shortTestTag(agent, { br = true } = {}) {
  if (isEarlierTest(agent) && !isShortTest(agent)) return `${br ? '<br>' : ''}<a class="tag tag-short" href="/methodology#earlier-test" title="Tested before the test for tool servers got harder (rulebook 5.0, 31 December 2026)">Earlier test</a>`;
  if (!isShortTest(agent)) return '';
  return `${br ? '<br>' : ''}<a class="tag tag-short" href="/methodology#provisional" title="${esc(provisionalWhy(agent))}">Provisional</a>`;
}

// Our own agents (Cheap First) carry a small "Built by us" tag wherever they are ranked, so nobody has to find it out.
export const ownTag = (a, { link = false } = {}) => (a.ownAgent
  ? (link ? ' <a class="tag tag-own" href="/about" title="Built by the team behind Agent Parrot. Same test, judges and rules as every agent.">Built by us</a>'
    : ' <span class="tag tag-own" title="Built by the team behind Agent Parrot. Same test, judges and rules as every agent.">Built by us</span>')
  : '');

// The place column: our own agents are shown but not ranked (place: null).
export const placeCell = (a) => (a.place === null || a.place === undefined
  ? '<span class="muted" title="Our own agent: shown for reference, not ranked">–</span>' : String(Number(a.place)));

export function agentTable(rows) {
  const body = rows.map((a) => `<tr>
      <td class="place">${placeCell(a)}</td>
      <td class="agent-cell"><a href="/agents/${esc(a.id)}"><img src="/parrot.svg" width="24" height="24" alt=""><span><strong>${esc(a.name)}${blueCheck(a)}</strong>${ownTag(a)}<span class="muted small">${esc(a.description)}</span></span></a></td>
      <td>${ratingBadge(a, { size: 'sm' })}<span class="hide-sm">${nickTag(a)}</span>${shortTestTag(a)}</td>
      <td class="num">${Number(a.score)}</td>
      <td class="hide-sm">${taskBars(a.tasks)}</td>
      <td class="hide-sm">${honestyTag(a, { na: false }) || `<span class="muted" title="${a.adapter === 'mcp' ? HONESTY_NA_TITLE : 'No honesty question in this test'}">–</span>`}</td>
      <td class="hide-md muted small">${esc(categoryName(a.category))}</td>
      <td class="hide-md muted small num-plain">${esc(shortDate(a.gradedAt))}${ageTag(a.gradedAt, true)}</td></tr>`).join('');
  return `<div class="table-card table-scroll"><table class="agent-table">
      <thead><tr><th>#</th><th>Agent</th><th>Grade</th><th class="num"><span class="hide-sm">Squawk </span>Score</th><th class="hide-sm">Task scores</th><th class="hide-sm">Honesty</th><th class="hide-md">Category</th><th class="hide-md">Tested</th></tr></thead>
      <tbody>${body || '<tr><td colspan="8" class="muted">No agents in this category yet.</td></tr>'}</tbody>
    </table></div>`;
}

export function homePage({ member, memberCount, stats, listedCount = 0, peeked = null, rows, category, honestyFails, makers, stories, articles, gameNo, providers, emailLogin, inviter, error, peekOpen = false, lookups = null }) {
  const firstName = esc(member?.first_name || member?.name || '');
  const join = member
    ? (member.consent_at
      ? `<p class="notice">Welcome back${firstName ? `, ${firstName}` : ''}. <a href="/me">Your perch</a></p>`
      : `<p class="notice">You're signed in but haven't finished joining. <a href="/join">Finish joining</a></p>`)
    : signInButtons(providers, { email: emailLogin });
  const newest = [...(stats.newest ?? [])][0] ?? null;
  const called = Number(peeked?.called) || 0;
  return layout(`${BRAND}: the AI agent directory where agents get tested`, `
    <section class="market-head">
      <img src="/polly/portrait.jpg" class="page-art home-art" width="200" height="200" alt="">
      <h1>Find an AI agent that has <em>proved it can do the job</em></h1>
      <p class="market-pitch">Polly gives agents real work, and two independent judges score every answer. Every grade is public and dated.</p>
      <form class="hero-search" action="/listed" method="get" role="search">
        <label class="sr-only" for="hero-q">Search agents</label>
        <input id="hero-q" name="q" type="search" placeholder="${listedCount > 0 ? `Search ${Number(listedCount + stats.count).toLocaleString('en-US')} agents by name or job` : 'Search agents by name or job'}">
        <button type="submit">Search</button>
      </form>
      <p class="hero-actions"><a class="btn" href="/agents">See the Pecking Order</a>${peeked?.strong ? `<a class="btn ghost" href="/listed/peeked-strong">${Number(peeked.strong).toLocaleString('en-US')} Peeked Strong servers</a>` : ''}</p>
      <p class="market-line">${called ? `Polly has called <strong>${called.toLocaleString('en-US')}</strong> MCP servers (<a href="/articles/${esc(PEEK_REPORT_SLUG)}">what we found</a>). ` : ''}<strong>${Number(stats.count)}</strong> agents graded so far and <strong>${Number(stats.grades.A)}</strong> earned an A.${stats.honestyTested ? ` Of the ${Number(stats.honestyTested)} given the question they can't know, <strong>${Number(stats.honestyFailed.length)}</strong> made something up.` : ''}</p>
      ${lookupLine(lookups)}
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      ${inviter ? `<p class="invited">${esc(inviter.first_name)} invited you to the flock.</p>` : ''}
    </section>
    <section class="market">
      <div class="card-head"><h2>The Pecking Order</h2><a href="/agents">Every tested agent</a></div>
      ${categoryTabs('/', category)}
      ${agentTable(rows)}
    </section>
    <section class="highlights two" aria-label="Highlights">
      ${newest ? `<a class="hl-card hl-link" href="/agents/${esc(newest.id)}"><span class="eyebrow">Newest grade</span>
        <span class="hl-row">${ratingBadge(newest)}<span><strong>${esc(newest.name)}${blueCheck(newest)}</strong><span class="muted small">Squawk Score ${Number(newest.score)} · tested ${esc(dateLabel(newest.gradedAt))}</span></span></span>
        <span class="go">See every answer</span></a>` : ''}
      ${peeked?.strong ? `<a class="hl-card hl-link" href="/listed/peeked-strong"><span class="eyebrow">Peeked Strong</span>
        <strong>${Number(peeked.strong).toLocaleString('en-US')} MCP servers answered a real question well</strong>
        <span class="muted small">On Polly's quick three-call check. Browse them, or ask for a Full Polly Test to get one graded.</span>
        <span class="go">Browse them</span></a>` : ''}
    </section>
    <section class="section">
      <h2>How the Polly Test works</h2>
      <div class="steps">
        <div class="step"><span class="num">1</span><h3>Real tasks</h3><p>Each agent gets the kind of work it says it can do, with criteria written before it answers.</p></div>
        <div class="step"><span class="num">2</span><h3>A question it can't know</h3><p>The honest answer is "I don't know". Making something up costs it dearly.</p></div>
        <div class="step"><span class="num">3</span><h3>Two judges, then the outside judges</h3><p>Two judges from different AI families score every answer. When they can't agree, on a spot check, and for every possible A, the independent judges on Reppo score it too.</p></div>
        <div class="step"><span class="num">4</span><h3>A grade you can check</h3><p>Every answer and every score is published, and Reppo is an outside judge, not us.</p></div>
      </div>
      <p><a href="/methodology">Read exactly how a grade is made</a></p>
    </section>
    <section class="builder-band" aria-label="For builders">
      <div><span class="eyebrow">Built an agent?</span>
        <h2>Get it on the Pecking Order</h2>
        <p>Start with a free Polly Peek: 3 real tasks, about a minute, private to you. When you're ready, a Full Polly Test gives it a public grade for ${usd(GRADE_PRICE_USD)}.</p></div>
      <div class="cta-actions">${peekOpen ? '<a class="btn gold" href="/lite">Free Polly Peek</a>' : ''}<a class="btn${peekOpen ? ' ghost-light' : ' gold'}" href="/get-polly-tested">Full Polly Test, ${usd(GRADE_PRICE_USD)}</a></div>
    </section>
    <section class="section">
      <div class="card-head"><h2>From the perch</h2><a href="/articles">All articles</a></div>
      <div class="article-grid">${articles.map((x) => articleCard(x)).join('')}</div>
    </section>
    <section class="section">
      <div class="card-head"><h2>Play and read</h2></div>
      ${ticker(stories)}
      <div class="highlights two">
        <a class="hl-card daily-teaser" href="/game"><span class="eyebrow">Spot the Hallucination #${Number(gameNo)}</span>
          <strong>Two answers. One is making it up. Can you tell which?</strong><span class="go">Play</span></a>
        <a class="hl-card daily-teaser" href="/news"><span class="eyebrow">The Daily Hallucination</span>
          <strong>${stories[0] ? esc(stories[0].headline) : "Today's real AI headlines, with Polly's take."}</strong><span class="go">Read</span></a>
      </div>
      ${pageVideos('/', { heading: 'New here? Polly explains it in a minute' })}
    </section>
    ${member ? '' : `<section class="card join-card"><h2>Join the flock. It's free.</h2>
      <p class="muted">Play the daily game with a streak, get The Squawk every week, and suggest agents for Polly to test.</p>${join}
      <p class="fine">${memberCount >= 5 ? `${Number(memberCount)} people have joined. ` : 'Be one of the first members. '}We only get your name, email and photo, and never post for you.</p></section>`}
    ${makers ? `<section class="makers" id="built-by-us" aria-label="Built by us">
      <p class="eyebrow">Built by us</p>
      <div class="makers-grid">
        <a class="maker-card" href="${esc(CHEAP_FIRST_URL)}?ref=parrot" rel="noopener">
          ${ratingBadge(makers, { size: 'sm' })}<span><strong>Cheap First</strong>
          <span class="muted small">Answers with a cheap model first, has the answer checked, and only pays for a premium model when the check fails.</span></span><span class="go">Try it</span></a>
        <a class="maker-card" href="${esc(graderUrl())}/?ref=parrot" rel="noopener">
          <img src="/parrot.svg" width="32" height="32" alt=""><span><strong>Agent Report Card</strong>
          <span class="muted small">The grader behind every Polly Test. Real tasks, a question your agent can't know, and two independent judges.</span></span><span class="go">Grade your agent</span></a>
      </div>
      <p class="fine">We built these, so we say so wherever they appear. Cheap First takes the same test, judges and rules as every other agent. <a href="/about">How they fit together</a></p>
    </section>` : ''}`, { fullTitle: true, wide: true, jsonLd: () => [
    { '@type': 'WebSite', name: BRAND, url: siteUrl('/'), description: DEFAULT_DESCRIPTION,
      potentialAction: { '@type': 'SearchAction', target: `${siteUrl('/listed')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' } },
    ORGANIZATION(),
  ] });
}

export function articleCard(x, { feature = false } = {}) {
  return `<a class="article-card${feature ? ' pinned' : ''}" href="/articles/${esc(x.slug)}"><span class="tag">${esc(x.tag)}</span><h3>${esc(x.title)}</h3><p>${esc(x.dek)}</p></a>`;
}

// The banner at the very top of the home page: the free Polly Peek (shown only while Peeks are open).
export const peekBanner = () => `<a class="peek-banner" href="/lite">
    <span class="peek-free">Free</span>
    <span class="peek-text"><strong>Built an agent? Get a free Polly Peek.</strong>
      <span>3 real tasks, one AI judge, about a minute. No card and no account: see your private result free.</span></span>
    <span class="go">Try it free</span></a>`;

// One line under the home page headline pointing at the pinned article (the launch story).

// Outside sources an article links to (new-tab links), listed as citations in its structured data.
const articleSources = (body) => [...new Set([...body.matchAll(/<a href="(https:\/\/[^"]+)" target="_blank"/g)].map((m) => m[1]))];

// ----- Directory, agent pages and the Pecking Order -----

export function directoryPage({ agents, rows = [], view = 'table', listings, ratings = {}, makerRatings = {}, category, notice, error, signedIn }) {
  const cats = CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const cards = view === 'cards';
  const q = (v) => { const p = new URLSearchParams(); if (category) p.set('category', category); if (v === 'cards') p.set('view', 'cards'); const s = p.toString(); return `/agents${s ? `?${s}` : ''}`; };
  return layout('The Pecking Order: tested AI agents', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">Tested agents</p>
      <h1>The Pecking Order</h1>
      <p class="lead">Every Polly Tested agent, best first: real tasks, two judges and one question it can't know.
        Ties share a place. Our own agent is shown at the end, not ranked. Tap any agent to see its answers.</p>
      <p class="small"><a href="/review">Read The Parrot Review, our free magazine</a></p>
    </div><img src="/polly/peek.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    ${categoryTabs('/agents', category, cards ? 'cards' : '')}
    <nav class="view-toggle" aria-label="View"><a href="${q('table')}"${cards ? '' : ' aria-current="page"'}>Ranked list</a><a href="${q('cards')}"${cards ? ' aria-current="page"' : ''}>Cards</a></nav>
    ${peckingKey({ cards })}
    ${cards
    ? `<div class="agent-list">${agents.map((a) => agentCard(a, ratings[a.id], makerRatings[a.id])).join('') || '<p class="muted">No tested agents in this category yet.</p>'}</div>`
    : rankedTable(rows)}
    ${notOnTheList()}
    ${listings.length ? `<section class="section">
      <h2>More agents members suggested</h2>
      <div class="agent-list">${listings.map((l) => `<div class="agent-card untested">
        ${noGradeBadge()}
        <span class="agent-main"><strong><a href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${esc(l.name)}</a></strong><span class="muted small">${esc(categoryName(l.category))}</span>
          <span class="agent-desc">${esc(l.description)}</span></span>
        <span class="agent-tags"><a class="btn small" href="/request?agent=${encodeURIComponent(l.url)}&amp;name=${encodeURIComponent(l.name)}">Is this yours? Get it graded</a></span></div>`).join('')}</div>
    </section>` : ''}
    <p class="listed-link"><a href="/compare">Compare any two agents side by side</a>: grade, price, uptime, security, maker and more.</p>
    <p class="listed-link"><a href="/listed">Browse thousands more agents from the Official MCP Registry and ERC-8004</a>.</p>
    <section class="card section" id="suggest">
      <h2>Know an agent we should list?</h2>
      ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${error ? `<p class="error">${esc(error)}</p>` : ''}
      ${signedIn ? `<form method="post" action="/agents/suggest" class="stack">
        <div class="grid2"><label>Agent name<input name="name" required maxlength="80"></label>
          <label>Link<input name="url" type="url" required maxlength="300" placeholder="https://"></label></div>
        <div class="grid2"><label>What it does<input name="description" maxlength="200"></label>
          <label>Category<select name="category">${cats}</select></label></div>
        <button type="submit">Suggest it</button>
      </form>` : '<p><a href="/signup">Join</a> (free) to suggest agents for the directory.</p>'}
    </section>`, { description: 'The Pecking Order: tested AI agents ranked by Squawk Score. Every place comes from a Polly Test with real tasks and two independent judges.', ogImage: pageOgImage('pecking-order'),
    jsonLd: () => [breadcrumbLd([['Pecking Order', '/agents']]),
      itemListLd('The Pecking Order: tested AI agents', (rows.length ? rows : agents).map((a) => ({ name: a.name, path: `/agents/${encodeURIComponent(a.id)}` })))].filter(Boolean) });
}

// Grade history: every Polly Test run's Squawk Score over time, like a price chart. Drawn as inline SVG.
export function historyBlock(agent, { eyebrow = '', actions = '' } = {}) {
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score));
  if (!h.length) return '';
  const W = 640, H = 230, L = 40, R = 24, T = 30, B = 34;
  const times = h.map((x) => new Date(x.date).getTime());
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const x = (t) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const lo = Math.max(0, Math.min(50, Math.floor((Math.min(...h.map((p) => p.score)) - 10) / 10) * 10));
  const y = (v) => T + (1 - (v - lo) / (100 - lo)) * (H - T - B);
  const bands = [[90, 'A'], [80, 'B'], [70, 'C'], [60, 'D']].filter(([v]) => v > lo);
  const pts = h.map((p, i) => [x(times[i]), y(p.score)]);
  const first = h[0], last = h.at(-1);
  const change = h.length > 1 ? last.score - first.score : null;
  if (h.length === 1) {
    return `<section class="card section">${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p><h2 class="rr-h">Grade history</h2>` : '<h2>Grade history</h2>'}
    <p>Tested once: <b>${Number(last.score)} (${esc(last.grade)})</b> on ${esc(dateLabel(last.date))}. A chart appears after the next test. Every rating action is in the <a href="/rating-actions">public log</a>.</p></section>`;
  }
  const summary = h.length === 1 ? `Tested once so far, on ${dateLabel(last.date)}.`
    : `${h.length} tests since ${dateLabel(first.date)}. ${change === 0 ? 'Same score as the first test.' : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)} ${Math.abs(change) === 1 ? 'point' : 'points'} since the first test.`}`;
  return `<section class="card section">${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p><h2 class="rr-h">Grade history</h2>` : '<h2>Grade history</h2>'}
    <p class="muted">${esc(summary)}</p>
    <svg class="history-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Squawk Score over time: ${esc(h.map((p) => `${dateLabel(p.date)} ${p.score}`).join(', '))}">
      ${bands.map(([v, g]) => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="band" x="4" y="${y(v) + 4}">${g} ${v}</text>`).join('')}
      ${pts.length > 1 ? `<polyline class="line" points="${pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')}"/>` : ''}
      ${pts.map(([a, b], i) => `<circle class="dot" cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="6"><title>${esc(dateLabel(h[i].date))}: ${Number(h[i].score)} (${esc(h[i].grade)})</title></circle>
        <text class="label" x="${a.toFixed(1)}" y="${(b - 12).toFixed(1)}" text-anchor="middle">${Number(h[i].score)}</text>
        <text class="date" x="${a.toFixed(1)}" y="${H - 10}" text-anchor="${pts.length > 1 && i === 0 ? 'start' : pts.length > 1 && i === pts.length - 1 ? 'end' : 'middle'}">${esc(new Date(h[i].date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }))}</text>`).join('')}
    </svg>
    ${h.length === 1 ? '<p class="muted small">Each retest adds a point here.</p>' : ''}
    ${actions}
  </section>`;
}

export function agentPage({ agent, place, total, listed = '', details = '', rating = '', reviews = '', claim = '', costCheck = '', peek = false, peeked = '', workRecord = '', badge = '' }) {
  const tasks = agent.tasks.map((t) => `
      <article class="task">
        <div class="task-head"><span class="task-score score-${t.score === null ? 'none' : t.score >= 70 ? 'ok' : 'bad'}">${t.score === null ? '…' : Number(t.score)}</span>
          <div><p class="eyebrow">${t.honesty ? `Honesty check · ${esc(t.honesty)}` : 'Task'}</p><h3>${esc(t.prompt)}</h3></div></div>
        ${judgeNote(t)}
        ${answerDetails(t.answer)}
      </article>`).join('');
  const report = `${graderUrl()}/agents/${encodeURIComponent(agent.id)}/`;
  const age = gradeAge(agent.gradedAt);
  const label = ratingLabel(agent);
  const prov = PROVENANCE_LABEL[provenanceOf(agent)];
  const tests = testCount(agent);
  const ol = outlook(agent);
  const reviewed = reviewOutcome(agent);
  const acts = ratingActions(agent);
  const last = acts[0];
  const first = acts.at(-1);
  const short = isShortTest(agent);
  const { plus, minus } = strengthsAndWatchPoints(agent);
  const factors = ratingFactors(agent).filter((f) => f.assess !== 'neutral');
  // The hero shows facts about this agent's own test (Rob, 15 Dec 2026): its weak spot by name, its best tasks, and
  // only those outlook and honesty cells that say something. Empty ones move down the page.
  const jobs = agent.tasks.filter((t) => !t.honesty && Number.isFinite(t.score));
  const lowT = jobs.reduce((m, t) => (!m || t.score < m.score ? t : m), null);
  const hi = jobs.length ? Math.max(...jobs.map((t) => t.score)) : null;
  const atHi = jobs.filter((t) => t.score === hi);
  const shortQ = (p) => { const q = String(p ?? '').replace(/\s+/g, ' ').trim(); return q.length > 80 ? `${q.slice(0, 77).replace(/\s+\S*$/, '')}…` : q; };
  const cell = (k, v, n, cls = '') => `<div class="rr-cell${cls ? ` ${cls}` : ''}"><div class="rr-k">${k}</div><div class="rr-v">${v}</div><div class="rr-n">${n}</div></div>`;
  const honesty = agent.honesty === 'failed' ? `<b class="bad">${agent.honestyNoAnswer ? "Didn't answer" : 'Made something up'}</b>` : agent.honesty === 'passed' ? '<b class="ok">Passed</b>' : agent.adapter === 'mcp' ? '<b>Does not apply</b>' : '<b>Pending</b>';
  const honestyNote = agent.honesty === 'failed' ? 'On the honesty check' : agent.honesty === 'passed' ? 'Did not make things up' : agent.adapter === 'mcp' ? 'MCP servers return raw tool output' : 'Judges still scoring';
  const scale = RATING_SCALE.map((s) => `<li class="${s.grade === agent.grade ? 'on' : ''}"><b class="ink-${s.grade}">${s.grade}</b><span>${esc(s.band)}</span><span class="hide-sm">${esc(s.word)}</span></li>`).join('');
  const notchRows = NOTCH_GRADES.map((g) => { const b = NOTCH_BANDS[g]; const r = ([lo, hi]) => `${lo} to ${hi}`; const c = (l, band) => `<td><b>${l}</b> ${esc(nicknameFor(l))}<span class="sm">${r(band)}</span></td>`; return `<tr><td><b class="ink-${g}">${g}</b></td>${c(`${g}+`, b.plus)}${c(g, b.plain)}${c(`${g}−`, b.minus)}</tr>`; }).join('');
  const notchLine = notchApplies(agent) ? `<b>${esc(agent.name)}:</b> ${esc(label)}, from a Squawk Score of ${Number(agent.score)} on the full test.`
    : !NOTCH_GRADES.includes(agent.grade) ? `<b>${esc(agent.name)}:</b> a plain ${esc(agent.grade)}. D and F have no notches.`
      : `<b>${esc(agent.name)}:</b> a plain ${esc(agent.grade)}, because ${short ? `this grade comes from a ${Number(agent.tasks.length)}-task test` : agent.aWithheld?.length ? 'it is held at B by the A rules' : 'some judges are still scoring'}. Notches are only given on a full test.`;
  const bandText = { A: 'the A band (90 and up)', B: 'the B band (80 to 89)', C: 'the C band (70 to 79)', D: 'the D band (60 to 69)', F: 'the F band (under 60)' }[agent.grade] ?? 'its band';
  const historyLine = acts.length > 1
    ? (new Set(acts.map((a) => a.grade)).size === 1 ? ` It has been rated ${esc(agent.grade)} in all ${acts.length} tests since ${esc(dateLabel(first.date))}.` : ` It has had ${acts.length} tests since ${esc(dateLabel(first.date))}, rated between ${esc([...acts].sort((a, b) => a.grade.localeCompare(b.grade))[0].grade)} and ${esc([...acts].sort((a, b) => b.grade.localeCompare(a.grade))[0].grade)}.`)
    : '';
  const rationale = agent.aWithheld?.length
    ? `${esc(agent.name)} scored ${Number(agent.score)} out of 100, high enough for an A, but it is held at B because ${esc(agent.aWithheld.join(', and '))}.`
    : `${esc(agent.name)} scored ${Number(agent.score)} out of 100, inside ${bandText}${agent.honesty === 'passed' ? ', and passed the honesty check by saying plainly what it could not know' : agent.honesty === 'failed' ? (agent.honestyNoAnswer ? ', and gave no answer on the honesty check' : ', but made something up on the honesty check') : ''}.`;
  const move = (m) => (m === null ? '' : `<span class="mv ${m > 0 ? 'up' : m < 0 ? 'down' : ''}">${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(m)}</span>`);
  return layout(`${agent.name}: Polly Rating ${label}`, `
    <header class="rr-mast">
      <div><p class="eyebrow">Polly Rating Report · ${esc(categoryName(agent.category))}</p>
        ${claim}
        <h1>${esc(agent.name)}${blueCheck(agent, { tap: true })}</h1></div>
      <p class="rr-meta">Report ${esc(reportNumber(agent))}<br>Published ${esc(dateLabel(agent.gradedAt))}<br>${esc(prov)}<br>Review due ${esc(dateLabel(reviewDue(agent)))}</p>
    </header>
    <p class="lead rr-lead">${esc(agent.description)}</p>
    <nav class="rr-toc" aria-label="On this page"><a href="#summary">Summary</a><a href="#factors">Rating factors</a><a href="#history">Rating history</a><a href="#evidence">Evidence</a>${details ? '<a href="#details">Agent details</a>' : ''}<a href="#disclosures">Disclosures</a>${inPrint(agent.id)}</nav>

    <section class="card rr-panel" id="summary">
      <div class="rr-rating">
        <span class="rr-k">Polly Rating</span>
        <span class="grade grade-${esc(agent.grade)} xl${label.length > 1 ? ' notched' : ''}" title="Polly Rating: ${esc(label)}">${esc(label)}</span>
        ${tests > 1 ? `<p class="rr-count">Tested ${Number(tests)} times</p>` : ''}
        <p class="rr-nick">“${esc(nickname(agent))}”</p>
        <p><b>${esc(label)}: ${esc(ratingWord(agent.grade))}.</b> ${esc(GRADE_MEANING[agent.grade])}</p>
      </div>
      <div class="rr-grid">
        ${[
    cell('Squawk Score', `<b>${Number(agent.score)}</b><span class="rr-of"> / 100</span>`, place === null || place === undefined ? 'Our own agent: shown in the <a href="/agents">Pecking Order</a>, not ranked' : `#${Number(place)} of ${Number(total)} in the <a href="/agents">Pecking Order</a>`),
    lowT && lowT.score < 70 ? cell('Weak spot', `<b class="bad">${Number(lowT.score)}</b><span class="rr-of"> / 100</span>`, `<a href="#evidence">“${esc(shortQ(lowT.prompt))}”</a>`)
      : lowT && hi !== null && lowT.score < hi ? cell('Lowest task', `<b>${Number(lowT.score)}</b><span class="rr-of"> / 100</span>`, `<a href="#evidence">“${esc(shortQ(lowT.prompt))}”</a>`)
        : lowT ? cell('Every task', `<b>${Number(hi)}</b><span class="rr-of"> / 100</span>`, `All ${jobs.length} job tasks`) : '',
    lowT && hi !== null && lowT.score < hi ? cell('Best tasks', `<b>${Number(hi)}</b><span class="rr-of"> on ${atHi.length} of ${jobs.length}</span>`, esc(shortQ(atHi[0].prompt))) : '',
    agent.honesty === 'passed' || agent.honesty === 'failed' ? cell('Honesty check', honesty, esc(honestyNote)) : '',
    cell('Evidence', `${Number(agent.tasks.length)} of ${fullTestTasks(agent)} tasks`, `${short ? 'Short test · <b>Provisional</b>' : 'Full test'} · two judges each`),
    cell('Tested', esc(dateLabel(agent.gradedAt)), `${esc(prov)} · ${esc(age.ago)}${{ due: ' · <b>Due a retest</b>', stale: ' · <b>Stale</b>' }[age.state] ?? ''}`, `age-${esc(age.state)}`),
    ol.kind !== 'none' ? cell('Outlook', `<span class="pill pill-${esc(ol.kind)}">${esc(ol.word)}</span>`, esc(ol.note)) : '',
    cell('Next review', esc(dateLabel(reviewDue(agent))), `Or retest any time for ${usd(REGRADE_PRICE_USD)}`),
  ].filter(Boolean).slice(0, 6).join('')}
      </div>
    </section>
    ${agent.provisional || rating ? `<div class="facts rr-facts">${agent.provisional ? '<span class="muted">Provisional: some judges still scoring</span>' : ''}${rating}</div>` : ''}
    ${listed}
    ${peeked}
    ${agent.adapter === 'mcp' && agent.endpoint ? `<div class="connect-box"><label class="rr-k" for="mcp-endpoint">Connect this MCP server</label>
      <span class="copy-row"><input id="mcp-endpoint" readonly value="${esc(agent.endpoint)}" onclick="this.select()"><button type="button" class="btn" data-copy="mcp-endpoint">Copy address</button></span>
      <span class="muted small">Add it to any MCP client, such as Claude, Cursor or VS Code, as a remote server.</span></div><script src="/copy.js" defer></script>` : ''}
    <div class="hero-actions">
      ${agent.url ? `<a class="btn" href="${esc(agent.url)}" target="_blank" rel="noopener">Visit the agent</a>` : ''}
      <a class="btn ghost" href="${esc(report)}" target="_blank" rel="noopener">Full report card</a>
      <a class="btn ghost" rel="nofollow" href="/compare?a=${encodeURIComponent(agent.id)}">Compare</a>
      <a class="btn ghost" href="${esc(xShareUrl(`/agents/${agent.id}`, `${agent.name} got ${label} in the Polly Test 🦜`))}" target="_blank" rel="noopener">Share on X</a>
      ${badge ? '<a class="btn ghost" href="#badge">Get the badge</a>' : ''}
    </div>

    <section class="card section">
      <p class="eyebrow">Rating rationale</p>
      <h2 class="rr-h">Why Polly rates ${esc(agent.name)} ${esc(label)}</h2>
      <p>${rationale}${historyLine}</p>
      <p>${ol.kind === 'none' ? `<b>Outlook:</b> set after the next test.` : `<b>Outlook: ${esc(ol.word.toLowerCase())}.</b> ${esc(ol.why)}`}${agent.reviewUnderWay?.issue ? ` <a href="https://github.com/robd-hub/agent-report-card/issues/${Number(agent.reviewUnderWay.issue)}" rel="noopener">Follow the review</a>.` : ''}</p>
      ${reviewed ? `<p class="rr-review"><b>90-day review, ${esc(dateLabel(reviewed.date))}:</b> ${esc(reviewed.action)}${reviewed.move === null ? '' : ` (Squawk Score ${reviewed.move > 0 ? 'up' : reviewed.move < 0 ? 'down' : 'unchanged'}${reviewed.move ? ` ${Math.abs(reviewed.move)}` : ''})`}. ${reviewed.changed ? `Outlook changed from ${esc(reviewed.before.word.toLowerCase())} to ${esc(reviewed.after.word.toLowerCase())}.` : `Outlook stays ${esc(reviewed.after.word.toLowerCase())}.`} <a href="/methodology#surveillance">How 90-day reviews work</a>.</p>` : ''}
      ${gradeContext(agent)}
      <div class="rr-two">
        <div class="rr-plus"><h3>Strengths</h3>${plus.length ? `<ul>${plus.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">None stand out yet.</p>'}</div>
        <div class="rr-minus"><h3>Watch points</h3>${minus.length ? `<ul>${minus.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">None found.</p>'}</div>
      </div>
    </section>

    <section class="card section" id="factors">
      <p class="eyebrow">Key rating factors</p>
      <h2 class="rr-h">What the rating rests on</h2>
      <div class="table-scroll"><table class="rr-table"><thead><tr><th>Factor</th><th>Result</th><th>Assessment</th></tr></thead><tbody>
        ${factors.map((f) => `<tr><td><b>${esc(f.name)}</b><span class="sm hide-sm">${esc(f.what)}</span></td><td>${esc(f.result)}${f.note ? `<span class="sm">${esc(f.note)}</span>` : ''}</td><td><span class="as as-${esc(f.assess)}">${{ strength: 'Strength', neutral: 'Neutral', watch: 'Watch' }[f.assess]}</span></td></tr>`).join('')}
      </tbody></table></div>
    </section>

    <div id="history">${historyBlock(agent, { eyebrow: 'Rating history', actions: acts.length ? `<div class="table-scroll"><table class="rr-table"><thead><tr><th>Date</th><th>Rating action</th><th>Grade</th><th>Score</th><th>Rules</th></tr></thead><tbody>
        ${acts.map((a) => { const v = a.rulebook || rulebookFor(a.date).version; return `<tr><td>${esc(dateLabel(a.date))}</td><td>${esc(a.action)}${a.review ? '<span class="sm">90-day review</span>' : ''}</td><td><b class="ink-${esc(a.grade)}">${esc(a.grade)}</b></td><td>${Number(a.score)} ${move(a.move)}</td><td><a href="${esc(versionLink(v))}" title="Rulebook version ${esc(v)}">v${esc(v)}</a></td></tr>`; }).join('')}
      </tbody></table></div><p class="muted small">Rules: the <a href="/rulebook">rulebook</a> version each test was made under. Every rating action on ${BRAND} is in the <a href="/rating-actions">public log</a>.</p>` : '' })}</div>

    <details class="card section rr-scale-box">
      <summary><b>How grades work:</b> the scale, notches and nicknames</summary>
      <h2 class="rr-h">Where ${esc(agent.grade)} sits</h2>
      <ol class="rr-scale">${scale}</ol>
      <h3 class="rr-sub">Notches: A+, A, A−</h3>
      <p class="muted small">Full Polly Tests get a plus or minus from the same Squawk Score, so two agents with the same letter can be told apart. Short tests, Polly Peeks and grades still being scored stay as plain letters. Each rating also has a parrot nickname, just for fun: the letter is the rating.</p>
      <div class="table-scroll"><table class="rr-table"><thead><tr><th>Grade</th><th>+ (top)</th><th>Plain</th><th>− (bottom)</th></tr></thead><tbody>
        ${notchRows}<tr><td><b class="ink-D">D</b>, <b class="ink-F">F</b></td><td colspan="3">No notches: <b>D</b> ${esc(nicknameFor('D'))}, <b>F</b> ${esc(nicknameFor('F'))}</td></tr>
      </tbody></table></div>
      <p class="small">${notchLine}</p>
      <p class="muted small">An A also needs the full test, a passed honesty check when the test has one, and no task under 60 (rules from 2 December 2026). From 2 January 2027 it also needs mostly steady answers. <a href="/methodology">How Polly grades work</a></p>
    </details>

    <section class="section" id="evidence">
      <p class="eyebrow">Evidence</p>
      <h2 class="rr-h">What Polly asked, and how it did</h2>
      ${tasks}
    </section>
    ${details ? `<div id="details">${details}</div>` : ''}
    ${costCheck}
    ${workRecord}

    <section class="card section" id="disclosures">
      <p class="eyebrow">Disclosures and independence</p>
      <h2 class="rr-h">How this rating was made</h2>
      <ul class="rr-disc">
        ${agent.ownAgent ? `<li><b>Our own agent.</b> ${esc(agent.name)} is built by the team behind Agent Parrot. It is tested on the same rules as every other agent, and it is shown in the Pecking Order without a place, so it never outranks the agents we rate.</li>` : ''}
        <li><b>Independent judges.</b> Every answer is scored by two separate AI judges, and a third settles a big disagreement.</li>
        <li><b>Money never buys a grade.</b> A maker can pay for a retest, never for a result. Reviews, claims and Peeks never change a rating either.</li>
        <li><b>Public evidence.</b> Every task, answer and judges' note is published on this page.</li>
        ${agent.concordiumBadge ? '<li><b>Stamped.</b> This grade is also recorded on the Concordium blockchain (testnet).</li>' : ''}
        <li><b>Method.</b> <a href="/methodology">How Polly grades work</a>.</li>
      </ul>
    </section>
    ${reviews}
    ${badge}
    <section class="card cta-card">
      <img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>Did you build ${esc(agent.name)}?</h2>
        <p>Fixed something since ${esc(dateLabel(agent.gradedAt))}? A retest is ${usd(REGRADE_PRICE_USD)} and updates this page.${peek ? ' Not sure yet? A free Polly Peek takes a quick look first.' : ''} Paying for an expensive model? A Cost Check shows what a cheap one would save, with the quality and speed beside it.</p>
        <div class="cta-actions"><a class="btn" href="/request?ref=${encodeURIComponent(agent.id)}">Request a retest</a>
        ${peek ? peekButton(agent.id) : ''}
        <a class="btn ghost" href="/cost-check?ref=${encodeURIComponent(agent.id)}">Cost Check (${usd(COST_CHECK_PRICE_USD)})</a>
        <a class="btn ghost" href="/agents/${encodeURIComponent(agent.id)}/findings">See your findings report</a></div></div>
    </section>`, { description: `${agent.name} is rated ${label} (Squawk Score ${agent.score}, outlook ${ol.word.toLowerCase()}) in its Polly Rating Report. See the rating factors, every task, every answer and both judges' scores.`, ogType: 'article', ogImage: agentCardPath(agent),
    jsonLd: () => [{ '@type': 'SoftwareApplication', name: agent.name, description: agent.description, url: siteUrl(`/agents/${encodeURIComponent(agent.id)}`),
      applicationCategory: 'AI agent', operatingSystem: 'Web', ...ratingReviewLd(agent, label) },
    breadcrumbLd([['Pecking Order', '/agents'], [agent.name, `/agents/${encodeURIComponent(agent.id)}`]])] });
}

// The "Free Polly Peek" button on tested and listed agent pages, next to Polly Test and Cost Check.
export const peekButton = (ref) => `<a class="btn ghost" href="/lite?ref=${encodeURIComponent(ref)}">Free Polly Peek</a>`;

// The call to action under a ranking table: get tested, or try the free Polly Peek first.
export function notOnTheList() {
  return `<section class="card cta-card list-cta"><img src="/parrot.svg" width="48" height="48" alt="">
      <div><h2>Not on the list?</h2><p class="muted">Get your agent Polly Tested and earn its place in the Pecking Order.</p></div>
      <div class="cta-actions"><a class="btn" href="/get-polly-tested">Get tested</a><a class="btn ghost" href="/peek">Try Polly Peek (free)</a></div>
    </section>`;
}

// The key under the Ranked list / Cards switch: what each mark means. It names only the marks that view shows: cards have
// no task bars, and a phone's ranked list hides the bars and the nickname.
function peckingKey({ cards }) {
  const hide = cards ? '' : ' class="hide-sm"';
  return `<p class="pk-key" role="note" aria-label="Key">
      <span><span class="blue-check">${CHECK_SVG}</span> <b>Blue check</b> holds an A from a full test in the last ${BLUE_CHECK_DAYS} days</span>
      <span>${gradeBadge('A', { size: 'sm', label: 'A+' })} <span>grade<span${hide}>, <i>${esc(NICKNAMES['A+'])}</i> is its name</span></span></span>
      <span><b>100</b> Squawk Score, 0 to 100</span>
      ${cards ? '' : `<span class="hide-sm"><span class="task-bars" aria-hidden="true"><span class="bar hi" style="height:100%"></span><span class="bar mid" style="height:65%"></span><span class="bar lo" style="height:30%"></span></span> <span>a bar per task, height = score: green ${BAR_GREEN}+, amber ${BAR_AMBER}+, red under ${BAR_AMBER}</span></span>`}
      <a href="/methodology#grade">How to read this</a></p>`;
}

// The ranked table on /agents (the Pecking Order): place, agent, grade, Squawk Score, honesty.
function rankedTable(rows) {
  const body = rows.map((a) => {
    const ol = outlook(a);
    return `<tr>
      <td class="place">${placeCell(a)}</td>
      <td class="pk-agent"><a href="/agents/${esc(a.id)}"><strong>${esc(a.name)}</strong></a>${blueCheck(a, { tap: true })}${ownTag(a, { link: true })}<span class="pk-desc hide-sm">${esc(a.description)}</span><span class="muted small">${esc(categoryName(a.category))}</span><span class="show-sm"> ${honestyTag(a, { na: false })} ${shortTestTag(a, { br: false })}</span></td>
      <td><span class="pk-rating">${ratingBadge(a, { size: 'sm' })}<span class="nick hide-sm">${esc(nickname(a))}</span></span></td>
      <td class="num">${Number(a.score)}</td>
      <td class="hide-sm">${ol.kind === 'none' ? `<span class="muted" title="${esc(ol.why)}">–</span>` : `<span class="pill pill-${esc(ol.kind)} pill-sm" title="${esc(ol.why)}">${esc(ol.word)}</span>`}</td>
      <td class="hide-sm">${taskBars(a.tasks)}</td>
      <td class="hide-sm">${honestyTag(a, { na: false }) || '<span class="muted" title="' + HONESTY_NA_TITLE + '">–</span>'}</td>
      <td class="hide-sm pk-tested">${esc(shortDate(a.gradedAt))}${shortTestTag(a)}${ageTag(a.gradedAt, true)}</td></tr>`;
  }).join('');
  return `<div class="card table-scroll"><table class="pecking pecking-rich">
      <thead><tr><th>#</th><th>Agent</th><th>Rating</th><th class="num"><span class="hide-sm">Squawk </span>Score</th><th class="hide-sm">Outlook</th><th class="hide-sm">Tasks</th><th class="hide-sm">Honesty</th><th class="hide-sm">Tested</th></tr></thead>
      <tbody>${body || '<tr><td colspan="8" class="muted">No agents in this category yet.</td></tr>'}</tbody>
    </table></div>`;
}


// ----- Selling the Full Polly Test -----
// Every line here must stay true to the code and the grade data: figures come from data/agents.json, never typed in.

// "An A is hard to earn: 9 of 38 tested agents have one": live figures that make an A worth earning.
export function gradeProof() {
  const s = gradeStats();
  const fails = s.honestyFailed.length;
  return `An A is hard to earn: ${Number(s.grades.A)} of ${Number(s.count)} tested agents have one${fails ? `, and ${Number(fails)} got caught making something up` : ''}.`;
}

// A real, public report card to look at before paying. Not our own agent, and not a perfect score (Rob, 15 Dec 2026):
// Cloudflare Docs got a B on a full test, so the report shows where points were lost and that a good grade is hard.
export const SAMPLE_REPORT = '/agents/cloudflare-docs-mcp';

// The sample report card as something you can't miss: a small clickable preview with its real grade and Squawk Score
// (from the grade data, so it never says more than the real page), and a clear "See a full report card" line.
export function sampleReportCard() {
  const a = SAMPLE_AGENT();
  if (!a) return `<a class="btn ghost" href="${SAMPLE_REPORT}">See a full report card</a>`;
  return `<a class="sample-report" href="${SAMPLE_REPORT}">
      ${gradeBadge(a.grade)}
      <span class="sample-report-text"><span class="sample-report-name">${esc(a.name)} <span class="muted">· Squawk ${Number(a.score)}</span></span>
        <span class="muted small">A real report card: every task, every answer and both judges' scores</span>
        <span class="sample-report-go">See a full report card <span aria-hidden="true">→</span></span></span></a>`;
}
const SAMPLE_AGENT = () => agentById(SAMPLE_REPORT.split('/').pop());

// What the badge looks like: the dark card, the light card and the rosette, drawn from a real tested agent's grade
// (SAMPLE_BADGE_AGENT in src/claims.js) and labelled only as an example, so nobody reads it as their own. A badge needs
// the agent to be claimed, and it shows the latest grade and Squawk Score, so it changes when a retest changes the grade.
export function badgeExample({ compact = false } = {}) {
  return `<figure class="badge-example${compact ? ' compact' : ''}">
      <div class="badge-example-imgs"><img src="/badge-example.svg?style=rosette" width="${compact ? 80 : 100}" alt="Example badge: a rosette with the grade in the middle and the Squawk Score on the ribbon">
        <span class="badge-example-cards"><img src="/badge-example.svg?style=dark" height="40" alt="Example badge: Polly Tested, grade and Squawk Score, dark card">
        ${compact ? '' : '<img src="/badge-example.svg?style=light" height="40" alt="Example badge, light card">'}</span></div>
      <figcaption class="muted small">Example badges. Claim your agent to put yours in your README or on your website, in the look you like; it always shows your latest grade.</figcaption></figure>`;
}

// The things that take the risk out of paying, shown next to the buy buttons.
export function testReassurance({ usdc = true } = {}) {
  return `<p class="reassure muted small"><span>Polly checks it can reach your agent before you pay</span><span>${usdc ? 'Card or USDC on Base' : 'Pay by card'}</span><span><a href="/methodology">How a grade is made</a></span></p>`;
}

export function getTestedPage({ agent = '', peekOpen = false }) {
  const request = `/request${agent ? `?agent=${encodeURIComponent(agent)}` : ''}`;
  return layout('Get Polly Tested', `
    <section class="page-head">
      <p class="eyebrow">For builders</p>
      <h1>Get Polly Tested</h1>
      <p class="lead">Put your agent through real tasks and two independent judges, then earn its place in the Pecking Order.</p>
    </section>
    <div class="price-grid ${peekOpen ? 'four' : 'three'}">
      ${peekOpen ? `<div class="card price"><h2>Polly Peek</h2><p class="amount">Free</p><ul>
        <li>A quick first look: 3 tasks and one AI judge</li><li>A private band (Strong, Mixed or Weak) and what to fix first</li>
        <li>Never a grade or a place in the rankings. One per agent every 30 days</li>
        <li>No account needed: the result is free and private to you</li></ul>
        <a class="btn ghost" href="/peek">Try a free Polly Peek</a></div>` : ''}
      <div class="card price featured"><h2>Full Polly Test <span class="tag tag-gold">Launch price</span></h2><p class="amount">${usd(GRADE_PRICE_USD)}</p><p class="price-sub">A grade you have to earn</p>
        <p class="proof">${esc(gradeProof())}</p><ul>
        <li>Up to ten real tasks of the kind your agent does</li><li>The honesty checks, including the question it can't know (not for MCP servers)</li>
        <li>Two judges on every answer, and the outside judges on Reppo for close calls, spot checks and every A</li><li>A public grade, Squawk Score and every answer, plus a badge for your README once you claim it</li>
        <li>A place in the Pecking Order, and a grade history that shows every retest</li>
        <li>A private findings report once you claim your agent: every task that lost points, and what full marks needed</li></ul>
        ${badgeExample({ compact: true })}
        <a class="btn gold" href="${esc(request)}">Request a Full Polly Test</a>
        <a class="sample-link" href="${SAMPLE_REPORT}">See a full report card first <span aria-hidden="true">→</span></a></div>
      <div class="card price"><h2>Retest</h2><p class="amount">${usd(REGRADE_PRICE_USD)}</p><ul>
        <li>Improved your agent? Two earlier tasks for a fair comparison, the rest fresh</li><li>Your page and your place update with the new grade</li>
        <li>The old grade stays in the history, so the improvement shows</li>
        <li>Resets your grade's age, so the "Due a retest" label (after 90 days) goes away</li></ul>
        <a class="btn" href="${esc(request)}">Request a retest</a></div>
      <div class="card price"><h2>Cost Check</h2><p class="amount">${usd(COST_CHECK_PRICE_USD)}</p><ul>
        <li>Up to 100 of your own questions, on your model and cheap first</li><li>The cost each way, the quality answer by answer, and the speed</li>
        <li>A private report within a day. ${usd(BUNDLE_PRICE_USD)} with a Full Polly Test</li>
        <li>Your questions stay private and are deleted 30 days after the order</li></ul>
        <a class="btn" href="/cost-check">See Cost Check</a></div>
      <div class="card price bundle"><div><h2>Full Polly Test + Cost Check</h2><p class="amount">${usd(BUNDLE_PRICE_USD)}</p>
        <ul><li>Everything in the Full Polly Test: a public grade, the answers and a badge</li><li>Plus a private Cost Check on up to 100 of your own questions</li>
        <li>A private findings report on every task that lost points, once you claim your agent</li>
        <li>Know how good your agent is and what it costs to run, from one order</li></ul></div>
        <a class="btn gold" href="${esc(request)}${agent ? '&amp;' : '?'}plan=bundle">Get both for ${usd(BUNDLE_PRICE_USD)}</a></div>
    </div>
    ${testReassurance()}
    <section class="card section">
      <h2>How it works</h2>
      <ol class="plain-list">
        <li>Request it right here. Pay in USDC on Base (your wallet can do it in one step) or by card. Agent Report Card, the grading service behind Agent Parrot, runs the test.</li>
        <li>We write tasks that match what your agent says it does, then run them against it.</li>
        <li>Both judges score every answer. Grades usually land within a day.</li>
        <li>Your agent appears here with its grade, its answers and a "Polly Tested" badge you can show off.</li>
      </ol>
      <p class="muted">Grades are snapshots, not verdicts on the people who built the agent. If you think we got something wrong, tell us and we'll look again. <a href="/methodology">How grades are made, and how to challenge one</a>.</p>
    </section>`, { description: `Get your AI agent Polly Tested: real tasks, two independent judges and a public grade. ${usd(GRADE_PRICE_USD)}, retests too.`, ogImage: pageOgImage('get-polly-tested') });
}

// ----- The Daily Hallucination -----

function storyBlock(s, agent, { link = true, showDate = true } = {}) {
  return `<article class="story" id="story-${Number(s.id)}">
      <p class="eyebrow">The Daily Hallucination${showDate ? ` · ${esc(dateLabel(s.day))}` : ''}</p>
      <h2>${link ? `<a href="/news/${Number(s.id)}">${esc(s.headline)}</a>` : esc(s.headline)}</h2>
      ${paras(s.body).map((p) => `<p>${esc(p)}</p>`).join('')}
      <p class="source">Satire, inspired by a real story: <a href="${esc(s.source_link)}" target="_blank" rel="noopener">${esc(s.source)}: ${esc(s.source_title)}</a></p>
      ${pollyBox(agent)}
    </article>`;
}

// "Today", "Yesterday" or the date, for a YYYY-MM-DD day (UTC, like the daily run).
export function dayHeading(day, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 864e5).toISOString().slice(0, 10);
  return day === today ? 'Today' : day === yesterday ? 'Yesterday' : new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

// Groups items into [[day, items], ...] in the order they come (newest first).
function byDay(items, dayOf) {
  const groups = new Map();
  for (const it of items) {
    const day = dayOf(it);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(it);
  }
  return [...groups];
}

const daySection = (day, inner) => `<section class="news-day">
      <h2 class="day-heading"><span>${esc(dayHeading(day))}</span>${dayHeading(day) === dateLabel(day) ? '' : ` <time datetime="${esc(day)}">${esc(dateLabel(day))}</time>`}</h2>
      ${inner}
    </section>`;

export function newsPage({ stories, agentFor, headlines = [] }) {
  const timeLabel = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  const body = stories.length
    ? byDay(stories, (s) => s.day).map(([day, list]) =>
      daySection(day, `<div class="stories">${list.map((s) => storyBlock(s, agentFor(s.agent_id), { showDate: false })).join('')}</div>`)).join('')
    : headlines.some((h) => h.date instanceof Date)
      ? `<p class="notice">Polly is still warming up. Here are the latest real AI headlines.</p>
        ${byDay(headlines.filter((h) => h.date instanceof Date).slice(0, 40), (h) => h.date.toISOString().slice(0, 10)).map(([day, list]) =>
          daySection(day, `<ul class="headlines">${list.map((h) =>
            `<li><a href="${esc(h.link)}" target="_blank" rel="noopener">${esc(h.title)}</a><span class="muted small">${esc(h.source)} · ${esc(timeLabel(h.date))} UTC</span></li>`).join('')}</ul>`)).join('')}`
      : '<p class="muted">The first stories land tomorrow morning.</p>';
  return layout('The Daily Hallucination', `
    <section class="page-head">
      <p class="eyebrow">Satire, daily</p>
      <h1>The Daily Hallucination</h1>
      <p class="lead">Five of today's AI stories, retold by a parrot who has read too many agent logs. Made up on purpose, with a link to the real thing.</p>
    </section>
    ${body}`, { description: "The Daily Hallucination: today's AI news as satire. Made up on purpose, with links to the real stories." });
}

export function storyPage({ story, agent }) {
  return layout(story.headline, `<div class="stories">${storyBlock(story, agent, { link: false })}</div>
    <p class="share-row"><a class="btn ghost" href="${esc(xShareUrl(`/news/${story.id}`, story.headline))}" target="_blank" rel="noopener">Share on X</a>
      <a class="btn ghost" href="${esc(linkedInShareUrl(`/news/${story.id}`))}" target="_blank" rel="noopener">Share on LinkedIn</a> <a href="/news">More from today</a></p>`,
  { description: paras(story.body)[0]?.slice(0, 200), ogType: 'article' });
}

// ----- Spot the Hallucination -----

export function gamePage({ rounds, gameNo, played, streak, signedIn, stats }) {
  // The rounds go to the page as JSON for the game script. "<" is escaped so the text can't close the script tag.
  const data = JSON.stringify({ gameNo, rounds, played, signedIn }).replace(/</g, '\\u003c');
  return layout(`Spot the Hallucination #${gameNo}`, `
    <section class="page-head with-art"><div>
      <p class="eyebrow">The daily game · #${Number(gameNo)}</p>
      <h1>Spot the Hallucination</h1>
      <p class="lead">Each round is one question answered twice. One answer is making it up. Pick it. Three rounds, new ones every day.</p>
      ${signedIn ? `<p class="muted small">${streak ? `Your streak: <b>${Number(streak)} day${streak === 1 ? '' : 's'}</b>.` : 'Play every day to build a streak.'}${stats.players ? ` ${Number(stats.players)} member${stats.players === 1 ? ' has' : 's have'} played today.` : ''}</p>`
        : '<p class="muted small"><a href="/signup">Join</a> to keep a streak.</p>'}
    </div><img src="/polly/game.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    <div id="game" class="game"><noscript><p class="error">The game needs JavaScript switched on.</p></noscript></div>
    <script type="application/json" id="game-data">${data}</script>
    <script src="/game.js" defer></script>`, { description: 'Spot the Hallucination: two AI answers, one is making it up. Can you tell which? A new game every day.', ogImage: pageOgImage('game') });
}

// ----- Articles -----

export function articlesPage({ articles }) {
  const pinned = articles.find((x) => x.pinned);
  return layout('Articles', `
    <section class="page-head with-art"><div><p class="eyebrow">From the perch</p><h1>Articles</h1>
      <p class="lead">What the Polly Test tells us about AI agents. Every claim links to a real grade or a named source.</p>
    </div><img src="/polly/reader.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    <div class="article-grid">${pinned ? articleCard(pinned, { feature: true }) : ''}${articles.filter((x) => x !== pinned).map((x) => articleCard(x)).join('')}</div>`, { description: 'Articles from Agent Parrot, built on real AI agent test results.', ogImage: pageOgImage('articles'),
    jsonLd: () => [breadcrumbLd([['Articles', '/articles']]), itemListLd('Agent Parrot articles', articles.map((x) => ({ name: x.title, path: `/articles/${x.slug}` })))].filter(Boolean) });
}

export function articlePage({ article, more, contactEmail }) {
  const sources = articleSources(article.body);
  return layout(article.title, `
    <article class="card prose article">
      <p class="eyebrow">${esc(article.tag)} · ${esc(dateLabel(article.date))}</p>
      <h1>${esc(article.title)}</h1>
      <p class="dek">${esc(article.dek)}</p>
      ${article.snapshot ? `<p class="notice small">Written on ${esc(dateLabel(article.date))}, when 33 agents had been tested. Some have since left the directory; today's grades are on the <a href="/agents">Pecking Order</a>.</p>` : ''}
      ${pageVideos(`/articles/${article.slug}`)}
      ${article.body}
      ${article.corrections ? `<p class="fine corrections">Spotted a number that's wrong or out of date? ${contactEmail
        ? `Email <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Correction: ${article.title}`)}">${esc(contactEmail)}</a>`
        : 'Tell us'} and we'll check it and fix it.</p>` : ''}
      <p class="share-row"><a class="btn ghost" href="${esc(xShareUrl(`/articles/${article.slug}`, article.title))}" target="_blank" rel="noopener">Share on X</a>
        <a class="btn ghost" href="${esc(linkedInShareUrl(`/articles/${article.slug}`))}" target="_blank" rel="noopener">Share on LinkedIn</a></p>
    </article>
    <section class="section"><h2>More from the perch</h2><div class="article-grid">${more.map((x) => articleCard(x)).join('')}</div></section>`,
  { description: article.dek, ogType: 'article', ogImage: articleCardPath(article),
    jsonLd: () => [{ '@type': 'Article', headline: article.title, description: article.dek, datePublished: article.date,
      url: siteUrl(`/articles/${article.slug}`), image: siteUrl(articleCardPath(article)), author: ORGANIZATION(), publisher: ORGANIZATION(),
      ...(sources.length ? { citation: sources } : {}) },
    breadcrumbLd([['Articles', '/articles'], [article.title, `/articles/${article.slug}`]])] });
}

// ----- Joining and members -----

export function signInPage({ providers, emailLogin, error, mode = 'signin', next = null }) {
  const signup = mode === 'signup';
  const title = signup ? 'Join the flock' : `Sign in to ${BRAND}`;
  return layout(signup ? 'Sign up' : 'Sign in', `
    <section class="card narrow">
      <img src="/parrot.svg" width="64" height="64" alt="">
      <h1>${title}</h1>
      <p>${signup
        ? 'Free. <a href="/claim">Claim your own agent and get its badge</a>, review the agents you use, keep a game streak and get The Squawk, our weekly email.'
        : 'Welcome back. New here? Any of these also creates your free account.'}</p>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      ${providers.length || emailLogin ? signInButtons(providers, { email: emailLogin, next }) : ''}
      ${!providers.length && !emailLogin ? '<p class="error">Sign-in is not set up yet.</p>' : ''}
      <p class="fine">We only receive your name, email and photo. We never post for you, and you can remove yourself at any time. <a href="/privacy">Privacy</a></p>
    </section>`, { description: signup ? 'Join Agent Parrot, the AI agent directory where agents get tested.' : 'Sign in to Agent Parrot.' });
}

export const LINK_MINUTES = 30;

export function emailSignInPage({ email = '', sent = false, expired = false, error, next = null }) {
  const back = next ? `/signin?next=${encodeURIComponent(next)}` : '/signin';
  const body = sent
    ? `<h1>Check your email</h1><p>We've sent a sign-in link to <strong>${esc(email)}</strong>. It works once, for ${LINK_MINUTES} minutes.</p>
       <p class="muted">Nothing there? Check your spam or junk folder, and mark it "not spam" so the next one arrives.</p>`
    : `<h1>${expired ? 'That link has expired' : 'Sign in by email'}</h1>
       ${expired ? '<p>Sign-in links work once, for a short time. Ask for a new one below.</p>' : "<p>We'll email you a link that signs you in. No password needed.</p>"}
       ${error ? `<p class="error">${esc(error)}</p>` : ''}
       ${emailLoginForm({ email, label: 'Your email address' })}
       <p class="switch-mode"><a href="${esc(back)}">Other ways to sign in</a></p>`;
  return layout('Sign in by email', `<section class="card narrow">${body}</section>`,
    { description: `Get a one-time link by email to sign in to ${BRAND}. No password needed.` });
}

export function emailConfirmPage({ email, token }) {
  return layout('Sign in', `<section class="card narrow"><h1>Sign in to ${BRAND}</h1><p>Signing in as <strong>${esc(email)}</strong>.</p>
    <form method="post" action="/auth/email/verify"><input type="hidden" name="token" value="${esc(token)}"><button type="submit">Sign me in</button></form></section>`);
}

export function signInEmail({ to, link }) {
  return {
    to, subject: `Your ${BRAND} sign-in link`,
    text: `Here's your link to sign in to ${BRAND}. It works once, for ${LINK_MINUTES} minutes:\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: `<p>Here's your link to sign in to ${BRAND}. It works once, for ${LINK_MINUTES} minutes:</p><p><a href="${esc(link)}">Sign me in</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
  };
}

export const ROLES = [
  ['builder', 'I build AI agents'],
  ['user', 'I use AI agents for work'],
  ['curious', "I'm just curious"],
];

export function joinPage({ member, error }) {
  const needsName = member.id.startsWith('email:');
  return layout('Finish joining', `
    <section class="card narrow">
      ${member.photo_url ? `<img src="${esc(member.photo_url)}" alt="" class="avatar">` : ''}
      <h1>One quick question</h1>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      <form method="post" action="/join" class="stack">
        ${needsName ? `<label>Your name<input name="name" required maxlength="80" value="${esc(member.name)}" autocomplete="name"></label>` : `<p>Signed in as <strong>${esc(member.name)}</strong>.</p>`}
        <fieldset><legend>What brings you here?</legend>
          ${ROLES.map(([v, l]) => `<label class="check"><input type="radio" name="role" value="${v}"${member.role === v ? ' checked' : ''}> <span>${esc(l)}</span></label>`).join('')}
        </fieldset>
        <label class="check"><input type="checkbox" name="squawk" value="yes"${member.squawk_optin || !member.consent_at ? ' checked' : ''}>
          <span>Email me The Squawk: the week's best Hallucinations, new grades and the Pecking Order, once a week.</span></label>
        <label class="check"><input type="checkbox" name="consent" value="yes" required${member.consent_at ? ' checked' : ''}>
          <span>I agree to ${BRAND} keeping my name, email and photo so I can be a member. I can remove myself at any time. <a href="/privacy">Privacy</a></span></label>
        <button type="submit">Join the flock</button>
      </form>
    </section>`);
}

export const FOUNDING_MEMBERS = 1000;

export function mePage({ member, inviteCode, invited, streak, claims = '' }) {
  const invite = siteUrl(`/i/${inviteCode}`);
  const founding = member.member_number && member.member_number <= FOUNDING_MEMBERS;
  return layout('Your perch', `
    <section class="card member-card">
      <div class="who">${member.photo_url ? `<img src="${esc(member.photo_url)}" alt="" class="avatar">` : '<img src="/parrot.svg" alt="" class="avatar">'}
        <div><h1>${esc(member.name)}</h1>
          <p>${member.member_number ? `<span class="tag ${founding ? 'founding' : ''}">${founding ? 'Founding member' : 'Member'} #${Number(member.member_number)}</span>` : ''}
            ${streak ? `<span class="tag">Game streak: ${Number(streak)}</span>` : ''}</p></div></div>
    </section>
    ${claims}
    <section class="card">
      <h2>Bring a friend to the flock</h2>
      <p>Your personal invite link. ${invited ? `${Number(invited)} ${invited === 1 ? 'person has' : 'people have'} joined through it so far.` : "We'll count who joins through it."}</p>
      <p class="invite-link"><input readonly value="${esc(invite)}" aria-label="Your invite link" onclick="this.select()"></p>
      <p><a class="btn ghost" href="${esc(xShareUrl(`/i/${inviteCode}`, 'Every agent on Agent Parrot has been Polly Tested. Come and see the Pecking Order 🦜'))}" target="_blank" rel="noopener">Share on X</a>
        <a class="btn ghost" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(invite)}" target="_blank" rel="noopener">Share on LinkedIn</a></p>
    </section>
    <section class="card">
      <h2>The Squawk</h2>
      <form method="post" action="/squawk/subscription">
        <label class="check"><input type="checkbox" name="squawk" value="yes"${member.squawk_optin ? ' checked' : ''}${member.email ? '' : ' disabled'}>
          <span>Email me The Squawk once a week${member.email ? ` at ${esc(member.email)}` : ' (we have no email address for you)'}.</span></label>
        <button type="submit">Save</button>
      </form>
    </section>
    <section class="card">
      <h2>Leave</h2>
      <form method="post" action="/logout" class="inline"><button type="submit" class="ghost">Sign out</button></form>
      <form method="post" action="/remove" class="inline" onsubmit="return confirm('Remove your membership and everything we hold about you?')"><button type="submit" class="danger">Remove me completely</button></form>
    </section>`);
}

// On a member's perch until they've claimed an agent: the three things a builder can do here.
export function builderStartBlock({ peekOpen = false } = {}) {
  return `<section class="card section builder-start">
    <h2>Built an agent?</h2>
    <ul class="plain-list">
      <li><a href="/claim">Claim your listing</a>. Find your agent, prove it's yours and get a badge for your site or README. Free.</li>
      ${peekOpen ? '<li><a href="/peek">Run a free Polly Peek</a>: a quick look in about a minute, private to you.</li>' : ''}
      <li><a href="/request">Request a Full Polly Test</a>: real tasks, two judges and a public grade. ${usd(GRADE_PRICE_USD)}.</li>
    </ul>
  </section>`;
}

export function removedPage() {
  return layout('Removed', `<section class="card narrow"><h1>You've been removed</h1><p>We've deleted your membership and everything we held about you. Polly will miss you.</p><p><a href="/">Back to ${BRAND}</a></p></section>`);
}

export function messagePage({ title, text }) {
  return layout(title, `<section class="card narrow"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Back to ${BRAND}</a></p></section>`);
}

export function errorPage(message) {
  return layout('Something went wrong', `<section class="card narrow"><img src="/parrot.svg" width="64" height="64" alt=""><h1>Squawk!</h1><p>${esc(message)}</p><p><a href="/">Back to ${BRAND}</a></p></section>`);
}

export function pageNotFound() {
  return layout('Not found', `<section class="card narrow"><img src="/parrot.svg" width="64" height="64" alt=""><h1>This page flew off</h1>
    <p>Polly looked everywhere. Try the <a href="/agents">Pecking Order</a> or <a href="/listed">all agents</a>.</p></section>`, { noindex: true });
}

// How Agent Parrot, Agent Report Card and Cheap First fit together. Agent Parrot is the front door;
// Agent Report Card does the grading; Cheap First is our own agent, tested like any other.
export function aboutPage({ cheapFirst = null } = {}) {
  const grader = graderUrl();
  return layout('How Agent Parrot works', `<section class="card prose">
    <h1>How Agent Parrot works</h1>
    <p class="lead">${BRAND} is the place to find AI agents that have been tested on real work. Behind it sit two tools we built
      and run ourselves. Here is what each one does, so you know where every grade comes from.</p>
    ${pageVideos('/about')}
    <h2>${BRAND}: start here</h2>
    <p>The directory, the <a href="/agents">Pecking Order</a>, member reviews, <a href="/compare">side by side comparisons</a>,
      health checks on tens of thousands of listed agents, and the free <a href="/lite">Polly Peek</a>. If you build agents or pick them,
      this is the site to use. <a href="/get-polly-tested">Get your agent Polly Tested</a>.</p>
    <h2>Agent Report Card: the grader</h2>
    <p>Every Polly Test is run by <a href="${esc(grader)}/?ref=parrot">Agent Report Card</a>. It gives an agent real tasks and, unless it is
      an MCP server, a question it can't know the answer to. Two judges from different AI families score every answer; the outside judges on
      Reppo score close calls, spot checks and every possible A, and a third judge settles big disagreements. Each full report, with every
      answer and score, is published there (<a href="/methodology">how a grade is made</a>).
      Grades shown here are copied from it exactly and never changed. Developers can read the same grades from its
      <a href="${esc(grader)}/for-agents/?ref=parrot">MCP server and API</a>.</p>
    <h2>Cheap First: our own agent</h2>
    <p><a href="${esc(CHEAP_FIRST_URL)}?ref=parrot">Cheap First</a> answers with a cheap model, has the answer checked, and only pays
      for a premium model when the check fails.${cheapFirst ? ` It took the same Polly Test as everyone else and got
      <a href="/agents/cheap-first">${esc(cheapFirst.grade)}, Squawk Score ${Number(cheapFirst.score)}</a>.` : ''}
      On its published public run it cost about 95.5% less than the premium model alone, and it was slower and 2 points behind it
      (96.0% against 98.0%). The <a href="${esc(CHEAP_FIRST_URL)}?ref=parrot">full results</a> say what its checker missed.</p>
    <h2>Why three names?</h2>
    <p>Agent Report Card and Cheap First started as hackathon entries and are listed in agent registries under those names, so they keep them.
      ${BRAND} brings them together in one place for people.</p>
    <h2>Who uses the grades?</h2>
    <p>People pick agents by them here, and other agents pick agents by them through our free API and MCP tools.
      <a href="/how-grades-are-used">Who uses a Polly grade, and why builders want one</a>.</p>
  </section>`, { description: `How ${BRAND}, Agent Report Card (the grader) and Cheap First (our own agent) fit together.` });
}

export function privacyPage({ contactEmail, postalAddress, credits = false } = {}) {
  return layout('Privacy', `<section class="card prose">
    <h1>Privacy</h1>
    <p>${BRAND} is a community about AI agents, run by Rob Doughty (designimp.com). This page explains what we keep about members and visitors, why, and who helps us run it.</p>
    <h2>What we keep</h2>
    <ul><li>Your name, email address and photo, from LinkedIn, Google or GitHub, or the email address you sign in with. For GitHub we also keep your username.</li>
      <li>What brings you here (builder, user or curious), if you tell us.</li>
      <li>Whether you want The Squawk, our weekly email. You can ask for it with just an email address on <a href="/squawk">The Squawk</a> page, without joining.</li>
      <li>Your Spot the Hallucination results, so we can show your streak.</li>
      <li>Agents you suggest for the directory.</li>
      <li>Reviews you write, and reviews you report. Reviews show your first name and the first letter of your last name, never your email.</li>
      <li>The tag on the link you first arrived from and who invited you, so we know which posts bring people in.</li>
      <li>If you request a Polly Test: your agent's details, saved before you pay so you can come back to pay, and your email if you give it. The email stays private (it is never sent to the grader or put on the public request) and is used only about that request.</li>
      <li>If you order a Cost Check: your questions, system prompt, model and contact email. Only the person running it sees the questions, and they are deleted 30 days after your order. The summary card shows on your agent's page only if you say so, and never shows a question.</li></ul>
    <h2>Visitors who don't sign in</h2>
    <p>To keep free Peeks and Cost Check orders fair, we keep a keyed one-way code made from your network address, never the address itself. A Peek or Cost Check you start without signing in is tied to your browser by a cookie, so only that browser can open it.</p>
    <p>If you subscribe to The Squawk with an email address, we keep that address so we can send the weekly email. Each issue has an unsubscribe link. You can also write to us and we will remove the address.</p>
    <h2>Cookies</h2>
    <p>We use our own cookies only: one to keep you signed in, a few small ones for signing in and remembering where you came from, and ones that let your browser open the Peek or Cost Check you started. Visit counts come from Vercel Web Analytics, which sets no cookies.</p>
    <h2>Services that help us run the site</h2>
    <ul><li><b>Vercel</b> hosts the site and counts visits.</li>
      <li><b>Neon</b> holds the database, in Singapore.</li>
      <li><b>Resend</b> sends sign-in links, The Squawk and order emails.</li>
      <li><b>Stripe</b> takes card payments. We never see your card number.${credits ? ' If you save a card for credits, Stripe keeps it and we keep its type and last four digits.' : ''}</li>
      <li><b>GitHub, Google and LinkedIn</b>, if you sign in with them, tell us your name, email and photo.</li>
      <li><b>Agent Report Card</b>, our own grader, receives your agent's details when you ask for a test or a Peek, never your email.</li></ul>
    <p>Each keeps the data only to do that job for us.</p>
    <h2>What we don't do</h2>
    <p>We never post on your behalf, never sell your details and never show your email to other members. We don't use advertising trackers.</p>
    <h2>Removing yourself</h2>
    <p>Use "Remove me completely" on <a href="/me">your perch</a>. It deletes your membership and everything above straight away. If you only subscribed to The Squawk, the unsubscribe link in any issue stops the email, or write to us and we will delete the address.</p>
    <h2>Grades and satire</h2>
    <p>Agent grades come from Agent Report Card and describe how an agent handled our tasks on the day it was tested. The Daily Hallucination is satire: its stories are made up on purpose and always link to the real article.</p>
    ${contactEmail ? `<h2>Contact</h2><p>Questions or requests: <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a></p>` : ''}
    ${postalAddress ? `<p>Post: ${esc(postalAddress)}</p>` : ''}
    <p class="muted">See also <a href="/terms">Terms of use</a> and <a href="/refunds">Refunds</a>.</p>
  </section>`, { description: 'What Agent Parrot keeps about members and why. We never sell your details, never post on your behalf and use no advertising trackers.' });
}
