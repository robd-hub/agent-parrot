// Routes for agents pulled in from other directories: the public /listed page, the daily sync and its admin page.
import express from 'express';
import { costCheckedSection, LIMITS as COST_CHECK_LIMITS } from './cost-checks.js';
import { workRecordSection } from './work-check-api.js';
import { peekIsOpen } from './lite-checks.js';
import { peekedSection } from './peek-badges.js';
import { batchResult, noteResult, strongIds, gonePeeks, peekedIds, peekedStrongNote, peekedResultNote } from './batch-peeks.js';
import { deepPeek, deepPeekNote } from './deep-peeks.js';
import { syncDirectories, SOURCES } from './directories.js';
import { listedPage, listedAgentPage, delistedPage, makerPage, adminDirectoriesPage, adminSecurityPage, PER_PAGE, readCursor } from './directory-views.js';

// Plain ?page=N links (from before cursor paging) are read by offset up to here; see /listed below.
const OLD_PAGE_LIMIT = 1000;
import { listedOn } from './directories.js';
import { checkHealth } from './health.js';
import { checkGraded } from './graded-health.js';
import { SECURITY_CHECK_PUBLIC } from './security-check.js';
import { checkActivity } from './activity.js';
import { makerKeyFrom, makerReputation, testedByMaker } from './makers.js';
import { pageNotFound } from './views.js';
import { reviewSection, makerRatings } from './reviews.js';
import { noticeFor } from './review-views.js';
import { reportSection } from './agent-reports.js';
import { reportNoticeFor } from './agent-report-views.js';
import { listedRef } from './directory-views.js';
import { claimInfo, sendClaimAlerts, withOwnerEdits, claimUpkeep } from './claims.js';
import { claimTag } from './claim-views.js';
import { addLateResults } from './digest.js';
import { cronGuard } from './cron-auth.js';
import { indexNowOn, changedUrls, submitIndexNow } from './seo.js';

// A maker's reputation, worked out from what we hold about them (see src/makers.js). `known` holds listings already
// read for a tested agent ({ id: rows }), so they aren't asked for twice.
export async function reputationFor(db, key, known = {}) {
  if (!key) return null;
  const stats = await db.listed.makerStats(key);
  const tested = testedByMaker(key, stats.tested ?? []);
  if (!stats.agents && !tested.length) return null;
  const places = Math.max(0, ...await Promise.all(tested.map(async (a) => listedOn(a, known[a.id] ?? await db.listed.forTested(a.id)).length)));
  return { stats, tested, rep: makerReputation({ key, stats, tested, places }) };
}

export function directoryRoutes({ db, config, adminOnly, fetchFn = fetch, lookup, sendEmail = null, now = () => new Date() }) {
  const app = express.Router();

  // Peeked Strong has its own address, so search engines can index it (it used to be /listed?peeked=1, whose
  // canonical was /listed). The old address moves there for good, keeping the rest of the query.
  const PEEKED_PATH = '/listed/peeked-strong';
  const movedToPeeked = (req) => {
    const qs = new URLSearchParams(Object.entries(req.query).filter(([k, v]) => k !== 'peeked' && typeof v === 'string'));
    return `${PEEKED_PATH}${qs.size ? `?${qs}` : ''}`;
  };
  app.get('/listed', (req, res, next) => {
    const source = String(req.query.source ?? '');
    if (req.query.peeked === '1' && (!source || source === 'mcp')) return res.redirect(301, movedToPeeked(req));
    return showListed(req, res, next, { peekedPage: false });
  });
  app.get(PEEKED_PATH, (req, res, next) => {
    // Peeked Strong is MCP Registry only.
    if (req.query.source && req.query.source !== 'mcp') return res.redirect(301, `/listed?source=${encodeURIComponent(String(req.query.source))}`);
    return showListed(req, res, next, { peekedPage: true });
  });

  async function showListed(req, res, next, { peekedPage }) {
    const query = String(req.query.q ?? '').trim().slice(0, 80);
    const source = SOURCES[req.query.source] ? req.query.source : '';
    const live = req.query.live === '1';
    // Only agents Polly Peeked Strong in a batch (src/batch-peeks.js); MCP Registry only.
    const peeked = peekedPage;
    // Older and Newer links carry a cursor (keyset paging, see db.listed.search), so every page is reachable and
    // costs the same to read. A bare ?page= (older links) still works by offset, but only up to OLD_PAGE_LIMIT,
    // so nobody can make the database walk past tens of thousands of rows; past it the page doesn't exist.
    // Default sort is "Best first": agents Peeked Strong (src/batch-peeks.js) come first, those that answered their
    // last health check ahead of the rest, then everyone else newest first. ?sort=new is plain newest first.
    const sort = req.query.sort === 'new' ? 'new' : 'best';
    const after = readCursor(req.query.after);
    const before = after ? null : readCursor(req.query.before);
    const asked = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const strong = source === 'erc8004' ? [] : strongIds(now(), await gonePeeks(db));
    // The Peeked Strong set is small (about a thousand), so its pages are read by offset and never need a cursor.
    const bestFirst = sort === 'best' && strong.length > 0;
    const cursor = bestFirst && peeked ? null : after || before;
    if (!cursor && asked > OLD_PAGE_LIMIT) return res.status(404).send(pageNotFound());
    const page = cursor ? Math.max(2, asked) : asked;
    // Without a search or the live filter, the total is already in the per-source counts, so it isn't counted again.
    const plain = !query && !live && !peeked;
    const [counts, first] = await Promise.all([db.listed.counts(),
      bestFirst ? db.listed.search({ query, source, live, ids: strong, order: 'best', limit: PER_PAGE, offset: cursor ? 0 : (page - 1) * PER_PAGE }) : null]);
    let found; let matches; let more; let strongTotal = 0;
    if (bestFirst && peeked) ({ rows: found, total: matches, more } = first);
    else if (bestFirst) {
      // The Peeked Strong agents fill the first pages; the page they end on is topped up with the newest of the
      // rest (`fill` of them), and the pages after that read the rest from there.
      strongTotal = first.total ?? 0;
      const strongPages = Math.ceil(strongTotal / PER_PAGE);
      const fill = strongPages * PER_PAGE - strongTotal;
      const onStrong = !cursor && page <= strongPages;
      const rest = await db.listed.search({ query, source, live, exclude: strong, total: !plain, after, before,
        limit: !onStrong ? PER_PAGE : page === strongPages ? fill : 0,
        offset: onStrong ? 0 : (page - strongPages - 1) * PER_PAGE + fill });
      found = onStrong ? [...first.rows, ...rest.rows] : rest.rows;
      more = onStrong && page < strongPages ? true : rest.more;
      matches = rest.total == null ? null : strongTotal + rest.total;
    } else {
      ({ rows: found, total: matches, more } = await db.listed.search({ query, source, live, ids: peeked ? strong : null, limit: PER_PAGE, offset: (page - 1) * PER_PAGE, after, before, total: !plain }));
    }
    // A page with nothing on it (a cursor past the end, or an old page number past the last page) isn't a page.
    if (!found.length && page > 1) return res.status(404).send(pageNotFound());
    // Claimed listings show their owner's description (src/claims.js).
    const edits = await db.claims.editsFor(found.map(listedRef));
    const rows = found.map((r) => withOwnerEdits(r, edits[listedRef(r)]));
    const total = plain ? counts.filter((c) => !source || c.source === source).reduce((n, c) => n + Number(c.untested || 0), 0) : matches;
    const makers = [...new Set(rows.map((r) => r.maker_key).filter(Boolean))];
    const [makerCounts, ratings, reports, makerRatingsByKey] = await Promise.all([
      db.listed.makerCounts(makers),
      db.reviews.summaries(rows.map(listedRef)),
      db.agentReports.summaries(rows.map(listedRef)),
      makerRatings(db, makers),
    ]);
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    // Search results are near-copies of /listed: kept out of search engines, but their links are still followed.
    if (query) res.set('X-Robots-Tag', 'noindex, follow');
    // Reading forwards, `more` means an older page exists; reading back (before), it means a newer one does.
    const hasOlder = cursor && before ? true : more;
    const hasNewer = page > 1;
    res.send(listedPage({ rows, total, query, source, live, peeked, sort, strongTotal: bestFirst && !peeked ? strongTotal : 0, peekedCount: source === 'erc8004' ? 0 : strong.length, now: now(), page, hasNewer, hasOlder, counts, makerCounts, ratings, reports, makerRatings: makerRatingsByKey }));
  }

  // One listed agent. MCP names have a slash in them, so the id can be several path segments.
  app.get('/listed/:source/*rest', async (req, res) => {
    const id = [].concat(req.params.rest).join('/');
    const found = SOURCES[req.params.source] ? await db.listed.get(req.params.source, id) : null;
    // A tested agent has its own page with the grade.
    if (found?.tested_id) return res.redirect(301, `/agents/${encodeURIComponent(found.tested_id)}`);
    if (!found) {
      // Taken out by the directory sync: the watch log, old digests and README badges still link here, so say so.
      const gone = SOURCES[req.params.source] ? await db.listed.gone(req.params.source, id) : null;
      if (!gone) return res.status(404).send(pageNotFound());
      res.set({ 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400', 'X-Robots-Tag': 'noindex, follow' });
      return res.send(delistedPage({ gone }));
    }
    const claimed = await claimInfo(db, listedRef(found));
    // ERC-8004 listings are about 200,000 pages, most with the same few names and no description, so search
    // engines are asked to skip them but still follow their links. A claimed one has an owner behind it and stays in.
    if (found.source === 'erc8004' && !claimed.claim) res.set('X-Robots-Tag', 'noindex, follow');
    const r = withOwnerEdits(found, claimed.claim?.edits);
    const maker = await reputationFor(db, r.maker_key);
    const more = maker ? (await db.listed.namesByMaker(r.maker_key, 11)).filter((m) => m.source_id !== r.source_id || m.source !== r.source).slice(0, 10) : [];
    const member = (req.session.uid && (await db.get(req.session.uid))) || null;
    const agent = { ref: listedRef(r), name: r.name, makerKey: r.maker_key };
    const [reviews, report, makerRating] = await Promise.all([
      reviewSection(db, { agent, member, notice: noticeFor(req.query.review) }),
      reportSection(db, { agent, member, notice: reportNoticeFor(req.query.report) }),
      maker ? db.reviews.makerSummaries([r.maker_key], { [r.maker_key]: maker.tested.map((a) => a.id) }) : {},
    ]);
    // Signed-in members see their own review form, so their copy of the page is never cached for others.
    res.set('Cache-Control', req.session.uid ? 'private, no-store' : 'public, s-maxage=21600, stale-while-revalidate=86400');
    // The batch file first, then the newest Peek from the grader's daily run of new registry servers.
    const peekResult = batchResult(r, now())
      ?? (r.source === 'mcp' ? noteResult(await db.peekNotes.latest(r.source_id).catch(() => null), now()) : null);
    res.send(listedAgentPage({ r, rep: maker?.rep, more, reviews, report, claim: claimTag(claimed), makerRating: makerRating[r.maker_key],
      costCheck: await costCheckedSection(db, listedRef(r)),
      workRecord: await workRecordSection(db, [listedRef(r), r.url, r.endpoint], now()),
      peeked: `${peekedStrongNote(peekResult?.band === 'strong' ? peekResult.date : null, r.source_id)}${deepPeekNote(deepPeek(r, now()), r.source_id)}${peekedResultNote(peekResult, r.source === 'mcp' ? r.source_id : null)}${await peekedSection(db, listedRef(r), now())}`, quickChecked: Boolean(peekResult),
      robots: found.source === 'erc8004' && !claimed.claim ? 'noindex, follow' : '',
      // A Polly Peek needs a public https address to try, so listings without one don't get the button.
      peek: /^https:\/\//i.test(r.endpoint || r.url || '') && (await peekIsOpen(db, config)) }));
  });

  app.get('/makers/:kind/:id', async (req, res) => {
    const key = makerKeyFrom(req.params.kind, req.params.id);
    const maker = key ? await reputationFor(db, key) : null;
    if (!maker) return res.status(404).send(pageNotFound());
    const listed = await db.listed.byMaker(key, 100);
    const named = listed.find((r) => r.maker_name);
    const name = named?.maker_name ?? req.params.id;
    const testedIds = maker.tested.map((a) => a.id);
    const [ratings, combined, recentReviews] = await Promise.all([
      db.reviews.summaries([...testedIds, ...listed.map(listedRef)]),
      db.reviews.makerSummaries([key], { [key]: testedIds }),
      db.reviews.forMaker(key, testedIds, 10),
    ]);
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(makerPage({ key, name, url: named?.maker_url, rep: maker.rep, tested: maker.tested, listed, total: maker.stats.agents,
      ratings, memberRating: combined[key] ?? null, recentReviews }));
  });

  // After a full MCP sync, Peeked servers that left the registry before removals were remembered are noted too.
  const sync = async (opts = {}) => {
    const report = await syncDirectories({ db, config, fetchFn, ...opts });
    if (report.some((r) => r.source === 'mcp' && r.done)) {
      await db.listed.noteGone(peekedIds()).catch((err) => console.error('Noting removed listings failed:', err));
    }
    return report;
  };

  const adminPage = async (res, report, healthReport) => {
    const state = {};
    for (const id of Object.keys(SOURCES)) state[`sync_${id}_at`] = await db.settings.get(`sync_${id}_at`);
    res.set('Cache-Control', 'private, no-store');
    res.send(adminDirectoriesPage({ counts: await db.listed.counts(), state, hasGraphKey: Boolean(config.graphApiKey), hasGithubToken: Boolean(config.githubToken), report, health: await db.listed.healthCounts(), healthReport }));
  };
  app.get('/admin/directories', adminOnly, (req, res) => adminPage(res));
  app.get('/admin/security', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.send(adminSecurityPage({ counts: await db.listed.securityCounts(), rows: await db.listed.securityFindings(), isPublic: SECURITY_CHECK_PUBLIC }));
  });
  app.post('/admin/directories/sync', adminOnly, async (req, res) => adminPage(res, await sync()));

  app.post('/admin/directories/health', adminOnly, async (req, res) => adminPage(res, null, {
    graded: await checkGraded({ db, fetchFn, lookup }),
    ...await checkHealth({ db, fetchFn, lookup, budgetMs: 50000 }),
    activity: await checkActivity({ db, fetchFn, token: config.githubToken, budgetMs: 15000 }),
  }));

  // Vercel Cron calls this twice a day (see vercel.json).
  app.get('/api/cron/health', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    // Health first, then GitHub activity with what's left of the function's 5 minutes.
    // Our graded servers first: linked to their listings, or checked at their own address when they have none.
    const graded = await checkGraded({ db, fetchFn, lookup }).catch((err) => (console.error('Checking graded servers failed:', err), null));
    const { changes, ...health } = await checkHealth({ db, fetchFn, lookup, budgetMs: 180000 });
    // Owners of claimed agents that went down or came back get an email (src/claims.js).
    const alerts = await sendClaimAlerts({ db, config, sendEmail, changes }).catch((err) => (console.error('Down alerts failed:', err), { sent: 0 }));
    res.json({ ...health, graded, changed: changes.length, alerts, activity: await checkActivity({ db, fetchFn, token: config.githubToken, budgetMs: 40000 }) });
  });

  // Vercel Cron calls this every morning (see vercel.json).
  app.get('/api/cron/directories', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    const report = await sync({ budgetMs: 170000 });
    // Claims follow listings matched to tested agents, and lapse 30 days after their proof goes (src/claims.js).
    const claims = await claimUpkeep({ db, config, sendEmail, fetchFn, lookup }).catch((err) => (console.error('Claim upkeep failed:', err), null));
    // Cost Check questions are deleted 30 days after the order (src/cost-checks.js). Pages also do this when opened.
    await db.costChecks.wipeBefore(new Date(Date.now() - COST_CHECK_LIMITS.keepDays * 864e5).toISOString()).catch((err) => console.error('Cost Check wipe failed:', err));
    // Grades that settled after their week's digest was kept are added to it (src/digest.js).
    const digest = await addLateResults({ db, now: now() }).catch((err) => (console.error('Late digest results failed:', err), null));
    for (const r of report) if (r.error) console.error(`Directory sync (${r.source}):`, r.error);
    // Tell Bing and the other IndexNow engines which pages changed in the last day (src/seo.js). Live site only.
    const indexNow = indexNowOn(config)
      ? await changedUrls({ db, baseUrl: config.baseUrl, since: new Date(now().getTime() - 26 * 36e5) })
        .then((urls) => submitIndexNow({ config, urls, fetchFn }))
        .catch((err) => (console.error('IndexNow failed:', err), null))
      : null;
    res.json({ report, claims, digest, indexNow });
  });

  return app;
}
