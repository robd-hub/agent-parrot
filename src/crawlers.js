// Crawlers and the pages they are asked to leave alone.
// robots.txt lists DISALLOWED. Most crawlers obey it, but some don't: in Dec 2026 Meta's crawler
// (meta-externalagent) still fetched about 28,000 /compare pairs a day, every one a database read, a week after
// /compare was disallowed. So a known crawler asking for a disallowed page gets a short 403 before any database
// work. Everything else (agent pages, /listed, the sitemap) stays open to search crawlers, so AI agents can find the site.
// Agents acting for a person (Claude-User, ChatGPT-User and the like) don't match and are never turned away.

export const DISALLOWED = ['/admin', '/auth', '/api', '/join', '/me', '/signin', '/signup', '/logout', '/remove', '/lite/',
  '/api-keys', '/compare', '/trust-chains/check', '/r/'];
// robots.txt rules are prefixes, so a plain "Disallow: /me" would also block /methodology (Search Console showed
// /methodology "Blocked by robots.txt" on 15 Dec 2026). These entries are written as the page itself and what is
// under it: "/me$", "/me?" and "/me/".
export const ROBOTS_EXACT = ['/me'];
export const robotsDisallowLines = () => DISALLOWED.flatMap((p) => (ROBOTS_EXACT.includes(p)
  ? [`Disallow: ${p}$`, `Disallow: ${p}?`, `Disallow: ${p}/`]
  : [`Disallow: ${p}`]));
// Allowed although under a disallowed prefix: Polly Check and the grades feed are made for other agents and directories
// (a directory's sync job often calls itself a bot). Keyless grade calls read no database.
export const ALLOWED = ['/api/check', '/api/grades', '/api/grades.json', '/api/v2/grades', '/api/v2/grades.json', '/api/rating-actions.json',
  '/api/v2/criteria.json', '/api/rulebook.json', '/api/openapi.json', '/api/v2/choose', '/api/watch.json', '/api/v2/peeks', '/api/v2/peeks.json'];

// Crawlers that index or train, by user agent. "-user" agents (a person's own assistant) are left out on purpose.
const CRAWLER = /(bot\b|bot\/|crawler|spider|externalagent|webindexer|bytespider|petalbot|ccbot)/i;
const PERSONAL = /-user\b/i;

// Crawlers that collect pages to train AI models are kept off the whole site (Rob, 23 Dec 2026). In the week before,
// Meta's and OpenAI's made more than half of all requests. The same companies use other names for search and for a
// person's assistant (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, meta-webindexer): those stay welcome,
// so people and agents can still find the site. Bots that do both jobs (Applebot, Amazonbot) are left alone too.
export const TRAINING_CRAWLERS = ['GPTBot', 'ClaudeBot', 'meta-externalagent', 'CCBot', 'Bytespider', 'MistralAI-Training'];
const TRAINING = new RegExp(`(${TRAINING_CRAWLERS.join('|')})\\b`, 'i');
export const isTrainingCrawler = (ua = '') => TRAINING.test(ua) && !PERSONAL.test(ua);

export const isCrawler = (ua = '') => CRAWLER.test(ua) && !PERSONAL.test(ua);

export function isDisallowed(path) {
  if (ALLOWED.some((p) => path === p || path.startsWith(`${p}/`))) return false;
  return DISALLOWED.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));
}

// Express middleware: turn crawlers away without touching the database: training crawlers from every page but
// robots.txt (which tells them so), the others from disallowed pages.
export function keepCrawlersOut(req, res, next) {
  const ua = req.get('user-agent');
  if (isTrainingCrawler(ua) && req.path !== '/robots.txt') {
    // Never saved by the CDN: the same address is open to everyone else, who must not be handed this answer.
    return res.status(403).set({ 'Cache-Control': 'private, no-store' }).type('text/plain')
      .send('AI training crawlers are not allowed on this site. See /robots.txt.\n');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (!isDisallowed(req.path) || !isCrawler(ua)) return next();
  // The CDN keeps this answer for a day per address, so a repeat costs no function run at all.
  res.status(403).set({ 'Cache-Control': 'public, s-maxage=86400', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'User-Agent' })
    .type('text/plain').send('This page is disallowed for crawlers in /robots.txt.\n');
}

// Compare pages for scripts that don't say they are crawlers. On 10 Dec 2026 a client with an ordinary browser name
// fetched about 177,000 /compare pairs in one day and used up the database's whole monthly quota, which took every
// page of the site down. People open /compare in a browser that runs JavaScript, so a compare page that would read the
// database (any a, b or q) needs the small ap_js cookie that every page of the site sets with one line of script.
// Without it the visitor gets a tiny page, read from no database, whose script sets the cookie and loads the real one.
// A person's own assistant (Claude-User and the like) still gets straight through.
export const JS_MARK = 'ap_js';
export const SET_JS_MARK = `document.cookie='${JS_MARK}=1;path=/;max-age=31536000;samesite=lax';`;
const hasJsMark = (cookie = '') => new RegExp(`(?:^|;\\s*)${JS_MARK}=1(?:;|$)`).test(cookie);

export function compareNeedsBrowser(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path !== '/compare' && req.path !== '/compare/') return next();
  const q = req.query ?? {};
  if (!q.a && !q.b && !q.q) return next();
  if (hasJsMark(req.headers.cookie) || PERSONAL.test(req.get('user-agent') ?? '')) return next();
  res.status(200).set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }).type('html')
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Comparing agents · Agent Parrot</title>
<script>${SET_JS_MARK}location.replace(location.href);</script></head>
<body style="font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem">
<p>Loading the comparison…</p>
<noscript><p>Comparing agents needs JavaScript switched on. You can still see each agent on its own page from
<a href="/agents">the Pecking Order</a>.</p></noscript></body></html>`);
}
