// Search engine housekeeping (SEO plan of 15 Dec 2026, https://claude.ai/artifact/KRqUTm214Me1mEF8Y61hXE):
// - one address per page: a trailing slash or a capital letter in the first part of the path redirects (308) to the
//   clean address, so /AGENTS and /agents/ are not indexed as copies of /agents;
// - an RSS feed of articles and new grades at /feed.xml, linked from every page's head;
// - IndexNow: after the daily directory sync, tell Bing (and the other IndexNow engines) which pages changed.
import { createHmac } from 'node:crypto';
import { ARTICLES } from './articles.js';
import { allAgents } from './agents.js';
import { listedPath } from './directory-views.js';

// ----- One address per page -----

// Only the first part of the path is lowercased: every route starts with a lowercase word, but what follows can be a
// case-sensitive id (MCP Registry names such as io.github.SomeOne/server, GitHub logins).
export function cleanUrls(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const path = req.path;
  let clean = path.length > 1 ? path.replace(/\/+$/, '') || '/' : path;
  const m = clean.match(/^\/([^/]+)(.*)$/);
  if (m && /[A-Z]/.test(m[1])) clean = `/${m[1].toLowerCase()}${m[2]}`;
  if (clean === path) return next();
  const query = req.originalUrl.slice(req.originalUrl.indexOf('?') >= 0 ? req.originalUrl.indexOf('?') : req.originalUrl.length);
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  res.redirect(308, clean + query);
}

// ----- RSS -----

const xmlEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rfc822 = (iso) => new Date(iso).toUTCString();

// Articles and the latest Polly grade of each tested agent, newest first.
export function feedItems() {
  const articles = ARTICLES.map((x) => ({ title: x.title, path: `/articles/${x.slug}`, date: `${x.date}T00:00:00Z`, description: x.dek ?? '', category: 'Article' }));
  const grades = allAgents().filter((a) => a.gradedAt && a.grade).map((a) => ({
    title: `${a.name}: Polly Tested ${a.grade} (Squawk Score ${a.score})`,
    path: `/agents/${a.id}`,
    // The grade's date is part of the id, so a retest shows up as a new item.
    guid: `/agents/${a.id}#graded-${a.gradedAt.slice(0, 10)}`,
    date: a.gradedAt,
    description: a.description ?? '',
    category: 'Grade',
  }));
  return [...articles, ...grades].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 50);
}

export function rssFeed(baseUrl) {
  const items = feedItems();
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Agent Parrot</title>
  <link>${xmlEsc(baseUrl)}/</link>
  <atom:link href="${xmlEsc(baseUrl)}/feed.xml" rel="self" type="application/rss+xml"/>
  <description>New Polly grades for AI agents and MCP servers, and articles built on real test results.</description>
  <language>en</language>
  ${items.length ? `<lastBuildDate>${rfc822(items[0].date)}</lastBuildDate>` : ''}
${items.map((i) => `  <item>
    <title>${xmlEsc(i.title)}</title>
    <link>${xmlEsc(baseUrl + i.path)}</link>
    <guid isPermaLink="${i.guid ? 'false' : 'true'}">${xmlEsc(baseUrl + (i.guid ?? i.path))}</guid>
    <pubDate>${rfc822(i.date)}</pubDate>
    <category>${i.category}</category>
    <description>${xmlEsc(i.description)}</description>
  </item>`).join('\n')}
</channel>
</rss>
`;
}

// ----- IndexNow (https://www.indexnow.org) -----

// The key is public by design (it is served at /<key>.txt). INDEXNOW_KEY sets it; otherwise it is derived from
// SESSION_SECRET so it stays the same across deploys without another setting.
export const indexNowKey = (config) => config.indexNowKey || (config.sessionSecret ? createHmac('sha256', config.sessionSecret).update('indexnow').digest('hex').slice(0, 32) : null);

// Only the live site pings: a local run or a test (http://localhost) never does.
export const indexNowOn = (config) => Boolean(indexNowKey(config)) && /^https:\/\//.test(config.baseUrl ?? '') && config.indexNow !== false;

export const INDEXNOW_MAX = 10000; // the protocol's limit for one request

// Pages that changed since `since`: tested agents graded, articles published, listed agents updated.
export async function changedUrls({ db, baseUrl, since }) {
  const day = since.toISOString().slice(0, 10);
  const paths = [];
  for (const a of allAgents()) if (a.gradedAt && a.gradedAt >= since.toISOString()) paths.push(`/agents/${a.id}`);
  for (const x of ARTICLES) if (x.date >= day) paths.push(`/articles/${x.slug}`);
  if (paths.length) paths.push('/agents', '/articles');
  const listed = await db.listed.changedSince(since, INDEXNOW_MAX - paths.length).catch(() => []);
  for (const r of listed) paths.push(listedPath(r));
  return [...new Set(paths)].slice(0, INDEXNOW_MAX).map((p) => baseUrl + p);
}

export async function submitIndexNow({ config, urls, fetchFn = fetch }) {
  if (!indexNowOn(config) || !urls.length) return { sent: 0 };
  const host = new URL(config.baseUrl).host;
  const key = indexNowKey(config);
  const res = await fetchFn('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key, keyLocation: `${config.baseUrl}/${key}.txt`, urlList: urls.slice(0, INDEXNOW_MAX) }),
    signal: AbortSignal.timeout(10000),
  });
  return { sent: urls.length, status: res.status };
}

export function seoRoutes(app, { config }) {
  app.get('/feed.xml', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400').type('application/rss+xml').send(rssFeed(config.baseUrl));
  });
  const key = indexNowKey(config);
  if (key) app.get(`/${key}.txt`, (req, res) => res.set('Cache-Control', 'public, s-maxage=86400').type('text/plain').send(key));
}
