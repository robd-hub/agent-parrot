// Which bots may read which pages (Rob, 24 Dec 2026: "Block all the bots", because they made nearly all the traffic we pay for).
//   Welcome bots (WELCOME_BOTS: search engines, AI search, link previews) read every page but the DISALLOWED ones.
//   Anything acting for a person (Claude-User, ChatGPT-User and the like) and browsers are never turned away.
//   Every other bot gets only the addresses made for agents (OPEN_TO_ALL: MCP, the grades API, sitemaps, badges).
//   BLOCKED_CRAWLERS (AI training crawlers and Meta's) get nothing but robots.txt.
// robots.txt says the same, but some crawlers ignore it (Meta's did, Dec 2026), so keepCrawlersOut answers 403 before
// any database work. A bot that calls itself an ordinary browser can't be told from a person here.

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

// Open to every bot except BLOCKED_CRAWLERS: what other agents, MCP directories and uptime checks come for.
// A trailing "/" means everything under it.
export const OPEN_TO_ALL = ['/robots.txt', '/sitemap', '/llms.txt', '/.well-known/', '/mcp', '/feed.xml', '/key',
  '/badge.svg', '/peeked.svg', '/peeked-strong.svg', '/polly-tested.svg', ...ALLOWED];

// Bots by user agent. "-user" agents (a person's own assistant) are left out on purpose, and so are Cubot phones.
const CRAWLER = /((?<!\bcu)bot\b|bot\/|crawler|spider|externalagent|webindexer|bytespider|petalbot|ccbot)/i;
const PERSONAL = /-user\b/i;
export const isCrawler = (ua = '') => CRAWLER.test(ua) && !PERSONAL.test(ua);
// Bots that don't use the word still give a contact address, which browsers never do: "Tool/1.0 (+https://...)".
const CONTACT = /https?:\/\/|\bmailto:/i;
const isBot = (ua = '') => (CRAWLER.test(ua) || CONTACT.test(ua)) && !PERSONAL.test(ua);

// Search engines, the search side of AI assistants (so people and agents can still find the site), and link previews
// (one read when a person shares a link). Stripebot checks the shop pages of businesses that take cards.
export const WELCOME_BOTS = ['Googlebot', 'Google-InspectionTool', 'Storebot-Google', 'AdsBot-Google', 'bingbot', 'DuckDuckBot', 'DuckAssistBot',
  'Applebot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'ExaSearchBot', 'ShapBot', 'Amzn-SearchBot',
  'facebookexternalhit', 'Twitterbot', 'Slackbot', 'Slackbot-LinkExpanding', 'Discordbot', 'TelegramBot', 'LinkedInBot', 'redditbot', 'Bluesky', 'WhatsApp', 'Stripebot'];
// People's assistants, named only so that robots.txt can welcome them; the 403 never applies to any "-User" agent.
export const ASSISTANTS = ['ChatGPT-User', 'Claude-User', 'Perplexity-User', 'MistralAI-User', 'Amzn-User'];
const names = (list) => new RegExp(`\\b(${list.join('|')})\\b`, 'i');
const WELCOME = names(WELCOME_BOTS);

// Kept off the whole site, agent addresses too: AI training crawlers, and all of Meta's but its link previews.
export const BLOCKED_CRAWLERS = ['GPTBot', 'ClaudeBot', 'CCBot', 'Bytespider', 'MistralAI-Training', 'Reflectionbot', 'ElevenlabsCrawler',
  'meta-externalagent', 'meta-webindexer', 'meta-externalads', 'meta-externalfetcher'];
const BLOCKED = names(BLOCKED_CRAWLERS);
export const isBlockedCrawler = (ua = '') => BLOCKED.test(ua) && !PERSONAL.test(ua);

const under = (path, p) => (p.endsWith('/') ? path.startsWith(p) : path === p || path.startsWith(`${p}/`));
const isOpenToAll = (path) => /^\/sitemap[\w-]*\.xml$/.test(path) || OPEN_TO_ALL.some((p) => under(path, p));

export function isDisallowed(path) {
  if (ALLOWED.some((p) => under(path, p))) return false;
  return DISALLOWED.some((p) => under(path, p));
}

// Express middleware: turn bots away without touching the database.
export function keepCrawlersOut(req, res, next) {
  const ua = req.get('user-agent') ?? '';
  const read = req.method === 'GET' || req.method === 'HEAD';
  // Never saved by the CDN: the same address is open to everyone else, who must not be handed this answer.
  const keepOut = () => res.status(403).set({ 'Cache-Control': 'private, no-store' }).type('text/plain')
    .send('This crawler is not allowed on this page. See /robots.txt for what is open to it.\n');
  if (isBlockedCrawler(ua)) return req.path === '/robots.txt' ? next() : keepOut();
  if (!read || !isBot(ua) || isOpenToAll(req.path)) return next();
  if (isDisallowed(req.path)) {
    // The CDN keeps this answer for a day per address, so a repeat costs no function run at all.
    return res.status(403).set({ 'Cache-Control': 'public, s-maxage=86400', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'User-Agent' })
      .type('text/plain').send('This page is disallowed for crawlers in /robots.txt.\n');
  }
  return WELCOME.test(ua) ? next() : keepOut();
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

const isRead = (req) => req.method === 'GET' || req.method === 'HEAD';

// A tiny page, read from no database, whose script sets the cookie and loads the real page at the same address.
function sendStandIn(res, { title, waiting, without }) {
  res.status(200).set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }).type('html')
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Agent Parrot</title>
<script>${SET_JS_MARK}if(document.cookie.includes('${JS_MARK}=1'))location.reload();</script></head>
<body style="font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem">
<p>${waiting}</p>
<p>If nothing happens, switch on JavaScript and cookies for this site. ${without}</p></body></html>`);
}

export function compareNeedsBrowser(req, res, next) {
  if (!isRead(req)) return next();
  if (req.path !== '/compare' && req.path !== '/compare/') return next();
  const q = req.query ?? {};
  if (!q.a && !q.b && !q.q) return next();
  if (hasJsMark(req.headers.cookie) || PERSONAL.test(req.get('user-agent') ?? '')) return next();
  sendStandIn(res, { title: 'Comparing agents', waiting: 'Loading the comparison…',
    without: 'You can still see each agent on its own page from <a href="/agents">the Pecking Order</a>.' });
}

// The same for pages there are tens of thousands of: one listing, one maker, a search, or a form opened for one
// agent (/request?ref=, /claim?ref=, /lite, /cost-check). On 24 Dec 2026
// scripts posing as browsers read about 3,000 listings a day, nearly every one a new address, so the CDN had no copy and
// the database never got the 5 quiet minutes it needs to sleep (we pay for the hours it is awake). Only a visitor that
// calls itself a browser is asked: welcome bots, assistants and honest tools ("python-httpx/0.28") go straight through.
const isLongTail = (req) => /^\/(listed|makers)\/[^/]+\/./.test(req.path)
  || (/^\/(listed(\/[^/]*)?|claim|request|lite|cost-check(\/order)?|get-polly-tested)\/?$/.test(req.path) && Object.keys(req.query ?? {}).length > 0);

export function longTailNeedsBrowser(req, res, next) {
  const ua = req.get('user-agent') ?? '';
  if (!isRead(req) || !isLongTail(req) || hasJsMark(req.headers.cookie)) return next();
  if (!/^Mozilla\//i.test(ua) || PERSONAL.test(ua) || WELCOME.test(ua)) return next();
  sendStandIn(res, { title: 'Loading', waiting: 'Loading the page…', without: 'The <a href="/agents">Pecking Order</a> works without them.' });
}
