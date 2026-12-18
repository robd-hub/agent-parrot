// The Peeked Strong feed and badge, so directories and builders can show a Polly Peek result off this site.
//   GET /api/v2/peeks.json                 every MCP Registry server with a current Peeked Strong mark
//   GET /api/v2/peeks/lookup?mcp=<name>    one server: { peeked: true, ... } or { peeked: false }
//   GET /peeked-strong.svg?mcp=<name>      the badge for a README or website (dark/light/rosette/flat, &accent=<hex>)
// Same honesty rules as src/batch-peeks.js: a Peek is a quick check, not a grade, it carries no letter or score, and
// it goes out of date after BATCH_PEEK_DAYS. The feed lists current Strong marks. The badge also names a current
// Mixed, Weak or Couldn't check result (already on that server's page) and says "Not Peeked yet" only when there is
// no Peek on record. Anyone can show it. Free, no key, open CORS, no database reads (static file).
import express from 'express';
import { batchPeek, batchResult, strongIds, batchTotals, BATCH_PEEK_DAYS } from './batch-peeks.js';
import { badgeSvg, badgeStyle } from './claim-views.js';
import { listedPath } from './directory-views.js';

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

// The badge picture: current Strong, a current other band, out of date, or never Peeked.
export function peekedStrongSvg(mcp, look, now = new Date()) {
  const row = { source: 'mcp', source_id: mcp };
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

export function peekFeedRoutes({ config, now = () => new Date() }) {
  const app = express.Router();
  const urls = { baseUrl: config.baseUrl };
  const open = (res, seconds = 3600) => res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': `public, s-maxage=${seconds}, stale-while-revalidate=86400` });
  const about = () => ({ what: PEEK_WHAT, credit: PEEK_CREDIT, expiresAfterDays: BATCH_PEEK_DAYS, method: `${config.baseUrl}/methodology#batch-peeks`,
    grades: `${config.baseUrl}/api/v2/grades.json`, terms: 'Free to show with the credit line and a link to the listing. Please drop a mark once it passes expiresOn.' });

  app.get('/api/v2/peeks.json', (req, res) => {
    const t = now();
    const servers = strongIds(t).sort().map((id) => peekRecord(id, urls, t));
    open(res);
    res.json({ version: PEEKS_VERSION, source: 'Agent Parrot (Polly Peek)', about: about(), totals: { peeked: batchTotals.peeked, strong: batchTotals.strong },
      count: servers.length, servers });
  });

  app.get('/api/v2/peeks/lookup', (req, res) => {
    const mcp = typeof req.query.mcp === 'string' ? req.query.mcp.slice(0, 300) : '';
    open(res, 600);
    if (!mcp) return res.status(400).json({ error: 'Give mcp=<Official MCP Registry name>.' });
    const rec = peekRecord(mcp, urls, now());
    res.json(rec ? { version: PEEKS_VERSION, peeked: true, ...rec, what: PEEK_WHAT }
      : { version: PEEKS_VERSION, peeked: false, mcp, note: 'No current Peeked Strong mark. That says nothing either way.', peek: `${config.baseUrl}/lite` });
  });

  app.get('/peeked-strong.svg', (req, res) => {
    const mcp = typeof req.query.mcp === 'string' ? req.query.mcp.slice(0, 300) : '';
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.send(peekedStrongSvg(mcp, badgeStyle(req.query), now()));
  });

  return app;
}
