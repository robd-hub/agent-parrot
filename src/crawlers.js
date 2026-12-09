// Crawlers and the pages they are asked to leave alone.
// robots.txt lists DISALLOWED. Most crawlers obey it, but some don't: in Dec 2026 Meta's crawler
// (meta-externalagent) still fetched about 28,000 /compare pairs a day, every one a database read, a week after
// /compare was disallowed. So a known crawler asking for a disallowed page gets a short 403 before any database
// work. Everything else (agent pages, /listed, the sitemap) stays open, so the site is still findable by AI agents.
// Agents acting for a person (Claude-User, ChatGPT-User and the like) don't match and are never turned away.

export const DISALLOWED = ['/admin', '/auth', '/api', '/join', '/me', '/signin', '/signup', '/logout', '/remove', '/lite/',
  '/api-keys', '/compare', '/trust-chains/check', '/r/'];
// Allowed although under a disallowed prefix: Polly Check and the grades feed are made for other agents and directories
// (a directory's sync job often calls itself a bot). Keyless grade calls read no database.
export const ALLOWED = ['/api/check', '/api/grades', '/api/grades.json'];

// Crawlers that index or train, by user agent. "-user" agents (a person's own assistant) are left out on purpose.
const CRAWLER = /(bot\b|bot\/|crawler|spider|externalagent|webindexer|bytespider|petalbot|ccbot)/i;
const PERSONAL = /-user\b/i;

export const isCrawler = (ua = '') => CRAWLER.test(ua) && !PERSONAL.test(ua);

export function isDisallowed(path) {
  if (ALLOWED.some((p) => path === p || path.startsWith(`${p}/`))) return false;
  return DISALLOWED.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));
}

// Express middleware: turn crawlers away from disallowed pages without touching the database.
export function keepCrawlersOut(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (!isDisallowed(req.path) || !isCrawler(req.get('user-agent'))) return next();
  // The CDN keeps this answer for a day per address, so a repeat costs no function run at all.
  res.status(403).set({ 'Cache-Control': 'public, s-maxage=86400', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'User-Agent' })
    .type('text/plain').send('This page is disallowed for crawlers in /robots.txt.\n');
}
