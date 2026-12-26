// The Peeked Strong feed and badge, so directories and builders can show a Polly Peek result off this site.
//   GET /api/v2/peeks.json                 every MCP Registry server with a current Peeked Strong mark
//   GET /api/v2/peeks/lookup?mcp=<name>    one server: { peeked: true, ... } or { peeked: false }
//   GET /peeked-strong.svg?mcp=<name>      the badge for a README or website (dark/light/rosette/flat, &accent=<hex>)
//   GET /peeked-strong-badge[?mcp=<name>]  self-serve page: find your server, see the badge, copy the code
// Same honesty rules as src/batch-peeks.js: a Peek is a quick check, not a grade, it carries no letter or score, and
// it goes out of date after BATCH_PEEK_DAYS. The feed lists current Strong marks. The badge also names a current
// Mixed, Weak or Couldn't check result (already on that server's page) and says "Not Peeked yet" only when there is
// no Peek on record. A server that has left the registry is out of the feed, and its badge says "No longer listed".
// Anyone can show it. Free, no key, open CORS, a static file plus one small read of the removed listings.
import express from 'express';
import { batchPeek, batchResult, strongIds, gonePeeks, batchTotals, BATCH_PEEK_DAYS } from './batch-peeks.js';
import { badgeSvg, badgeStyle } from './claim-views.js';
import { listedPath } from './directory-views.js';
import { tailorBlock } from './claim-views.js';
import { esc, layout, siteUrl } from './views.js';

export const PEEKS_VERSION = 1;
export const PEEK_CREDIT = 'Peeked Strong by Polly, Agent Parrot';
export const PEEK_WHAT = 'A Polly Peek is a free quick check: three real calls to the server, one AI judge. Strong means it answered them well. It is not a grade: no letter, no score, no ranking. This feed lists current Strong marks. The badge also names a current Mixed, Weak or Couldn\'t check result, and says Not Peeked yet only when there is no Peek on record.';

const day = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const plusDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const enc = (s) => encodeURIComponent(s);

// One server as the feed shows it, or null if it has no current Peeked Strong mark.
export function peekRecord(mcp, { baseUrl }, now = new Date()) {
  const date = batchPeek({ source: 'mcp', source_id: mcp }, now);
  if (!date) return null;
  const listing = `${baseUrl}${listedPath({ source: 'mcp', source_id: mcp })}`;
  const badge = `${baseUrl}/peeked-strong.svg?mcp=${enc(mcp)}`;
  return {
    mcp, result: 'strong', peekedOn: date, expiresOn: plusDays(date, BATCH_PEEK_DAYS), grade: null,
    listing, badge, readme: `[![${PEEK_CREDIT}](${badge})](${listing})`, credit: PEEK_CREDIT,
  };
}

const OTHER_BAND = { mixed: 'Mixed', weak: 'Weak', 'couldnt-check': "Couldn't check" };

// The badge picture: current Strong, a current other band, out of date, no longer listed, or never Peeked.
export function peekedStrongSvg(mcp, look, now = new Date(), gone = false) {
  const row = { source: 'mcp', source_id: mcp };
  if (gone) {
    return badgeSvg({ message: 'No longer listed', colour: 'grey', ...look,
      title: 'Agent Parrot: this server has left the Official MCP Registry, so its Polly Peek no longer applies.' });
  }
  const date = batchPeek(row, now);
  if (date) {
    return badgeSvg({ message: look.style === 'flat' ? `Peeked Strong · ${day(date)}` : `Peeked Strong by Polly · ${day(date)}`, colour: 'blue', tint: true, ...look,
      title: `Agent Parrot: Peeked Strong by Polly on ${day(date)}. A free quick check of three calls, not a grade.` });
  }
  const result = batchResult(row, now);
  if (result && result.band !== 'strong') {
    const label = OTHER_BAND[result.band];
    return badgeSvg({
      message: label ? `Peeked · ${label}` : 'Peeked', colour: 'grey', ...look,
      title: `Agent Parrot: Polly Peeked this server on ${day(result.date)}${label ? ` (${label})` : ''}. A free quick check of three calls, not a grade.`,
    });
  }
  // Peeked once, and that result is past BATCH_PEEK_DAYS: say so, rather than pretend it never happened.
  const old = batchPeek(row, new Date(0)) || batchResult(row, new Date(0));
  return badgeSvg({ message: old ? 'Peek out of date' : 'Not Peeked yet', colour: 'grey', ...look,
    title: old ? `Agent Parrot: the Polly Peek is more than ${BATCH_PEEK_DAYS} days old, so it is out of date.` : 'Agent Parrot: no Polly Peek on record.' });
}

// What a maker might paste into the badge finder: a registry name, "mcp:<name>" or the address of its listing page.
export function cleanMcpName(raw) {
  let s = String(raw ?? '').trim().slice(0, 300);
  const m = s.match(/\/listed\/mcp\/([^?#]+)/);
  if (m) { try { s = decodeURIComponent(m[1]); } catch { s = m[1]; } }
  return s.replace(/^mcp:/i, '').replace(/\/+$/, '').trim();
}

// Up to `max` current Peeked Strong names containing the text (case-insensitive). Strong names only: other bands are never named.
export function findStrong(text, now = new Date(), max = 10, gone = new Set()) {
  const q = String(text ?? '').trim().toLowerCase();
  if (q.length < 3) return [];
  return strongIds(now, gone).filter((id) => id.toLowerCase().includes(q)).sort().slice(0, max);
}

// /peeked-strong-badge: any maker with a Peeked Strong server finds it here and copies the badge. No sign-in, no claim.
export function badgeFinderPage({ asked = '', now = new Date(), gone = new Set() }) {
  const mcp = cleanMcpName(asked);
  const left = gone.has(mcp);
  const date = mcp && !left ? batchPeek({ source: 'mcp', source_id: mcp }, now) : null;
  const wasStrong = mcp && !date && !left ? Boolean(batchPeek({ source: 'mcp', source_id: mcp }, new Date(0))) : false;
  const matches = mcp && !date ? findStrong(mcp, now, 10, gone) : [];
  const listing = (id) => listedPath({ source: 'mcp', source_id: id });
  const finder = (id) => `/peeked-strong-badge?mcp=${encodeURIComponent(id)}`;
  let result = '';
  if (date) {
    result = tailorBlock({ path: '/peeked-strong.svg', key: 'mcp', value: mcp, link: siteUrl(`${listing(mcp)}?from=badge`),
      alt: PEEK_CREDIT, idp: 'peeked-strong-badge', title: `Your badge for ${mcp}`,
      intro: `Peeked Strong on ${esc(day(date))}. Pick a look and your colour, then paste the code into your README or website. The badge shows the Peek date and turns grey on its own after ${BATCH_PEEK_DAYS} days, so you never need to take it down by hand.`,
      note: `It links to <a href="${esc(listing(mcp))}">your listing</a>. <a href="/claim?ref=${encodeURIComponent(`mcp:${mcp}`)}">Claim it</a> to see what Polly called and what came back.` });
  } else if (mcp) {
    result = `<section class="card section" id="result"><h2>${esc(mcp)}</h2>
      <p>${left ? 'This server has left the Official MCP Registry, so its badge now says "No longer listed".' : wasStrong ? `Its Peeked Strong mark is more than ${BATCH_PEEK_DAYS} days old, so the badge now shows "Peek out of date".` : 'No current Peeked Strong mark for this name.'}
        ${left ? 'Put it back in the registry and it returns here after our next daily update.' : `<a href="/lite">Run a free Polly Peek</a> to check it now, or <a href="/get-polly-tested">get a full grade</a>.`}</p>
      ${matches.length ? `<p>Did you mean one of these?</p><ul class="plain-list">${matches.map((id) => `<li><a href="${esc(finder(id))}">${esc(id)}</a></li>`).join('')}</ul>` : ''}
    </section>`;
  }
  const strong = strongIds(now, gone).length;
  return layout('Peeked Strong badge for your README', `
    <section class="page-head">
      <p class="eyebrow">For MCP server builders</p>
      <h1>Show your Peeked Strong badge</h1>
      <p class="lead">${strong ? `${strong.toLocaleString('en-GB')} MCP servers` : 'Many MCP servers'} came back Strong on a Polly Peek: three real calls, answered well.
        If yours is one, put the live badge on your README. Free, no sign-in, nothing to install.</p>
      <p><img src="/peeked-strong.svg?mcp=${encodeURIComponent(mcp || 'example')}&amp;style=flat" alt="Example: Peeked Strong by Polly" height="20"></p>
    </section>
    <section class="card section">
      <h2>Find your server</h2>
      <form method="get" action="/peeked-strong-badge" class="listed-search" role="search">
        <label for="badge-mcp">Your Official MCP Registry name, or part of it</label>
        <input id="badge-mcp" name="mcp" value="${esc(asked ? String(asked).slice(0, 300) : '')}" placeholder="io.github.you/your-server" autocomplete="off">
        <button type="submit">Get my badge</button>
      </form>
      <p class="small muted">You can also paste your listing address. Not sure if you were Peeked? <a href="/listed/peeked-strong">Browse every Peeked Strong server</a>.</p>
    </section>
    ${result}
    <section class="card section">
      <h2>Prefer to build it yourself?</h2>
      <pre class="answer"><code>[![${esc(PEEK_CREDIT)}](${esc(siteUrl('/peeked-strong.svg'))}?mcp=&lt;your registry name&gt;)](${esc(siteUrl('/listed/mcp/'))}&lt;your registry name&gt;)</code></pre>
      <p>Add <code>&amp;style=dark</code>, <code>light</code> or <code>rosette</code> for a card, and <code>&amp;accent=&lt;hex&gt;</code> for your colour. Every Strong server, with a ready-made README line, is in <a href="/api/v2/peeks.json">the free Peeks feed</a> (<a href="/grades-api#peeks">how to use it</a>). <a href="/methodology#batch-peeks">What a Peek checks</a>.</p>
    </section>`, {
    description: 'Free live README badge for MCP servers that came back Peeked Strong on a Polly Peek. Find your server, pick a look and copy the code.',
    noindex: Boolean(asked),
  });
}

export function peekFeedRoutes({ db, config, now = () => new Date() }) {
  const app = express.Router();
  const urls = { baseUrl: config.baseUrl };
  const open = (res, seconds = 3600) => res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': `public, s-maxage=${seconds}, stale-while-revalidate=86400` });
  const about = () => ({ what: PEEK_WHAT, credit: PEEK_CREDIT, expiresAfterDays: BATCH_PEEK_DAYS, method: `${config.baseUrl}/methodology#batch-peeks`,
    grades: `${config.baseUrl}/api/v2/grades.json`, terms: 'Free to show with the credit line and a link to the listing. Please drop a mark once it passes expiresOn.' });

  app.get('/api/v2/peeks.json', async (req, res) => {
    const t = now();
    const servers = strongIds(t, await gonePeeks(db)).sort().map((id) => peekRecord(id, urls, t));
    open(res);
    res.json({ version: PEEKS_VERSION, source: 'Agent Parrot (Polly Peek)', about: about(),
      // Every batch Peek ever run, so `strong` here can be higher than `count`, which is the current marks.
      totals: { peeked: batchTotals.peeked, strong: batchTotals.strong },
      count: servers.length, servers });
  });

  app.get('/api/v2/peeks/lookup', async (req, res) => {
    const mcp = typeof req.query.mcp === 'string' ? req.query.mcp.slice(0, 300) : '';
    open(res, 600);
    if (!mcp) return res.status(400).json({ error: 'Give mcp=<Official MCP Registry name>.' });
    const rec = peekRecord(mcp, urls, now());
    if (rec && (await gonePeeks(db)).has(mcp)) {
      return res.json({ version: PEEKS_VERSION, peeked: false, mcp, listed: false, note: 'This server has left the Official MCP Registry, so its Peek no longer applies.' });
    }
    res.json(rec ? { version: PEEKS_VERSION, peeked: true, ...rec, what: PEEK_WHAT }
      : { version: PEEKS_VERSION, peeked: false, mcp, note: 'No current Peeked Strong mark. That says nothing either way.', peek: `${config.baseUrl}/lite` });
  });

  app.get('/peeked-strong-badge', async (req, res) => {
    const asked = typeof req.query.mcp === 'string' ? req.query.mcp.slice(0, 300) : '';
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    if (asked) res.set('X-Robots-Tag', 'noindex, follow');
    res.send(badgeFinderPage({ asked, now: now(), gone: await gonePeeks(db) }));
  });

  app.get('/peeked-strong.svg', async (req, res) => {
    const mcp = typeof req.query.mcp === 'string' ? req.query.mcp.slice(0, 300) : '';
    // Only a name with a current Peek needs the removed-listings check, so made-up names never wake the database.
    const gone = Boolean(batchResult({ source: 'mcp', source_id: mcp }, now())) && (await gonePeeks(db)).has(mcp);
    // Six hours at the edge: the answer changes at most once a day.
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600, s-maxage=21600');
    res.send(peekedStrongSvg(mcp, badgeStyle(req.query), now(), gone));
  });

  return app;
}
