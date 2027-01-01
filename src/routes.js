import { blueCheckUpkeep } from './blue-check.js';
import { reviewEntries } from './review-log.js';
import { compareRoutes } from './compare.js';
import { termsPage, refundsPage } from './legal-views.js';
import { ALLOWED, ASSISTANTS, BLOCKED_CRAWLERS, OPEN_TO_ALL, WELCOME_BOTS, keepCrawlersOut, compareNeedsBrowser, longTailNeedsBrowser, robotsDisallowLines } from './crawlers.js';
import { shareCardRoutes } from './share-cards.js';
import express from 'express';
import { cleanUrls, seoRoutes } from './seo.js';
import { lookupRoutes, weeklyLookups } from './lookups.js';
import { hub, hubs } from './mcp-categories.js';
import { mcpHubIndexPage, mcpHubPage } from './mcp-category-views.js';
import { randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readSession, writeSession, renewSession, clearSession, parseCookies, MEMBER_MARK, setMemberMark, safeNext } from './session.js';
import * as linkedin from './linkedin.js';
import * as oauth from './oauth.js';
import * as views from './views.js';
import { batchPeek, batchTotals, strongIds, gonePeeks } from './batch-peeks.js';
import { criteriaRoutes } from './criteria.js';
import { peekNoteRoutes, peekBotRoutes } from './peek-notes.js';
import { deepPeekNoteRoutes } from './deep-peek-notes.js';
import { adminHome, adminNewsPage, adminListingsPage } from './admin-views.js';
import { allAgents, madeItUp, agentById, peckingOrder, rankedCount, stats, CATEGORIES, SYNCED_AT } from './agents.js';
import { PEEK_REPORT } from './peek-report.js';
import { stateOfMcpPage, stateLastmod } from './mcp-data-posts.js';

// The agent most recently graded for the first time, for the home page's "Newest grade" card. Our own agents are left
// out so the card never doubles as an advert for them.
const newestGraded = () => allAgents().filter((a) => !a.ownAgent)
  .map((a) => ({ a, first: Date.parse(a.history?.[0]?.date ?? a.gradedAt) || 0 }))
  .sort((x, y) => y.first - x.first || y.a.score - x.a.score).map((x) => x.a).slice(0, 1);
import { ARTICLES, articleBySlug } from './articles.js';
import { methodologyPage } from './methodology-views.js';
import { gradesUsedPage } from './grades-use-views.js';
import { rulebookPage, ratingActionsPage, ratingActionsJson } from './rulebook-views.js';
import { independencePage } from './independence-views.js';
import { magazinePage } from './magazine.js';
import { publicGradeEdits, cleanGradeEdit, adminGradeEditsPage } from './grade-edits.js';
import { deliveredPage } from './mystery-shop-views.js';
import { loadShops } from './mystery-shop.js';
import { workCheckRulesPage } from './work-check-views.js';
import { trustChainsPage } from './chain-views.js';
import { chainRoutes } from './chain-routes.js';
import { receiptRoutes, receiptsOpen } from './chain-receipts.js';
import { chainMcp } from './chain-mcp.js';
import { roundsFor, gameNumber, ROUNDS_PER_DAY } from './game.js';
import { cachedHeadlines } from './news.js';
import { claudeWriter, runDaily, regenerateStory, today } from './hallucination.js';
import { emailSender } from './email.js';
import { squawkRoutes } from './squawk.js';
import { directoryRoutes } from './directory-routes.js';
import { feedRoutes } from './feed.js';
import { checkRoutes } from './check.js';
import { validationRoutes } from './validations.js';
import { reputationRoutes } from './reputation.js';
import { workCheckRoutes } from './work-checks.js';
import { frontDoor, frontDoorRoutes, frontDoorAdminRoutes } from './front-door.js';
import { workCheckApiRoutes, workRecordSection } from './work-check-api.js';
import { apiKeyRoutes } from './api-keys.js';
import { listedOn } from './directories.js';
import { ownHealth } from './graded-health.js';
import { listedOnBlock, listedPath, mainRow, testedDetailsBlock } from './directory-views.js';
import { publicSecurity } from './security-check.js';
import { reputationFor } from './directory-routes.js';
import { testedDetails, factsFor, makerPath } from './makers.js';
import { reviewRoutes, reviewSection, makerRatings } from './reviews.js';
import { digestRoutes, digestCardModel, isWeek } from './digest.js';
import { reviewsBlock, ratingFact, noticeFor } from './review-views.js';
import { agentReportRoutes, reportSection } from './agent-reports.js';
import { reportNoticeFor } from './agent-report-views.js';
import { claimRoutes, claimInfo, claimsForMember } from './claims.js';
import { findingsRoutes } from './findings.js';
import { claimTag, memberClaimsBlock } from './claim-views.js';
import { readIssue, prepareRetest, testRequestRoutes, myRequestsBlock } from './test-requests.js';
import { jobRoutes, jobIndex } from './jobs.js';
import { liteCheckRoutes, myLiteBlock, peekIsOpen, peekFitsTested } from './lite-checks.js';
import { peekBadgeRoutes, peekedSection } from './peek-badges.js';
import { watchRoutes } from './watch.js';
import { peekFeedRoutes } from './peek-feed.js';
import { gradeBadgeRoutes, gradeBadgeBlock } from './grade-badges.js';
import { costCheckRoutes, costCheckedSection, myCostChecksBlock } from './cost-checks.js';
import { checkout as makeCheckout } from './checkout.js';
import { makeCredits, creditRoutes, creditsOn } from './credits.js';
import { creditsBlock } from './credit-views.js';
import { sendRetestReminders, retestReminderRoutes } from './retest-reminders.js';
import { tellAboutPayingBuilders, payingBuilderRoutes } from './paying-builders.js';
import { sendToGrader } from './test-requests.js';
import { cronGuard } from './cron-auth.js';
import { serverTiming } from './timing.js';
import { allVideos, videosPage } from './videos.js';
import { noticeRoutes } from './notices.js';

// A complete app around the routes, used by tests.
// Content security policy for every page. Inline scripts and styles stay allowed because the pages use small inline
// boot scripts, onclick/onsubmit handlers and style attributes; the rest is locked to this site, plus Google Fonts and
// https images (member photos from Google, GitHub and LinkedIn). Sign-in is a plain link, so form-action can stay 'self'.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

export const ADMIN_MAX_FAILS = 10;

export function createApp(options) {
  return express().disable('x-powered-by').set('trust proxy', 1).use(createRoutes(options));
}

// LinkedIn's profile in the same shape as Google's and GitHub's.
const linkedInProfile = async (opts) => {
  const p = await linkedin.fetchProfile(opts);
  return { id: `linkedin:${p.sub}`, name: p.name, given_name: p.given_name, family_name: p.family_name, email: p.email, email_verified: Boolean(p.email_verified), picture: p.picture };
};

export function createRoutes({
  db, config, lookup,
  fetchProfile = (provider, opts) => (provider === 'linkedin' ? linkedInProfile(opts) : oauth.fetchProfile(provider, opts)),
  getHeadlines = cachedHeadlines(),
  writeStories = claudeWriter({ apiKey: config.anthropicApiKey }),
  sendEmail = emailSender({ brevoKey: config.brevoApiKey, resendKey: config.resendApiKey, from: config.emailFrom, log: config.logEmails }),
  now = () => new Date(),
  fetchFn = fetch,
  briefPick, // tests only: the agents a front-door brief may go to
}) {
  const app = express.Router();
  const secure = config.baseUrl.startsWith('https://');
  const providers = ['linkedin', 'google', 'github'].filter((p) => config[p]?.clientId && config[p]?.clientSecret);
  const signInOptions = () => (config.devFakeLogin ? ['github'] : providers);
  const agentsBrief = allAgents().map((a) => ({ id: a.id, name: a.name, description: a.description }));
  const agentFor = (id) => (id ? agentById(id) : null);

  app.use(serverTiming);
  // The front-door pilot (src/front-door.js) answers on its own host only, with its own pages; nothing of the main site
  // is served there. The card payment and its webhook go through the checkout below.
  let pay = null;
  const briefs = frontDoor({ db, config, fetchFn, sendEmail, now, refund: (pi, why) => pay.refund(pi, why), ...(briefPick ? { pick: briefPick } : {}) });
  const briefPages = frontDoorRoutes({ db, config, service: briefs, checkout: { start: (o) => pay.start(o), cameBack: (...a) => pay.cameBack(...a) }, now });
  app.use((req, res, next) => (String(req.hostname ?? '').toLowerCase() === config.frontDoorHost ? briefPages(req, res, next) : next()));
  // Crawlers that ignore robots.txt are turned away from its disallowed pages before any database work (src/crawlers.js).
  app.use(keepCrawlersOut);
  // Compare pages need a browser that runs JavaScript, so scripts can't walk the pairs (src/crawlers.js).
  app.use(compareNeedsBrowser);
  // So do single listings, makers and searches, or scripts keep the database awake all day.
  app.use(longTailNeedsBrowser);
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  // One address per page, an RSS feed and the IndexNow key file (src/seo.js).
  app.use(cleanUrls);
  // Which agents are down, for the blue check beside a name (at most one small read every few hours).
  app.use(blueCheckUpkeep({ db, now }));
  seoRoutes(app, { config });
  // Share cards (src/share-cards.js). Before the session code on purpose: a card is the same for everyone and sets
  // no cookie, so the CDN can keep it. Agent and article cards read no database. The digest card reads one saved week.
  shareCardRoutes(app, {
    baseUrl: config.baseUrl,
    loadDigest: async (week) => {
      if (!isWeek(week)) return null;
      const row = await db.digest.get(week);
      if (!row?.content) return null;
      return digestCardModel({ ...row.content, week: row.content.week || row.week });
    },
  });
  // Automatic card checkout (src/checkout.js). Stripe's webhook needs the raw body for its signature, so it comes
  // before the body parsers.
  // Prepaid credits (src/credits.js), off until CREDITS_ON. They charge and refund through the checkout below.
  const credits = makeCredits({ db, config, sendEmail, now, pay: () => pay, readRequest: (url) => readIssue(url, { fetchFn, githubToken: config.githubToken }),
    prepareRetest: (o) => prepareRetest({ db, config, fetchFn }, o) });
  pay = makeCheckout({ db, config, fetchFn, sendEmail, credits, onBrief: briefs.paid, sendToGrader: (body) => sendToGrader({ graderUrl: config.graderUrl, fetchFn, secret: config.parrotGraderSecret }, body) });
  app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '200kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!config.stripeWebhookSecret) return res.status(503).json({ error: 'Card checkout is not switched on here.' });
    const out = await pay.webhook(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '', req.get('stripe-signature'));
    res.status(out.status).json(out.body);
  });
  // Batch Peek notes from the grader (src/peek-notes.js): a bigger JSON body, so before the site's own body parsers.
  app.use(peekNoteRoutes({ db, config }));
  // A Cost Check order carries up to 100 of the builder's questions, so that one form may be bigger.
  app.use('/cost-check/order', express.urlencoded({ extended: false, limit: '300kb' }));
  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  // A paid work check carries the question, the documentation and the answer, so it may be bigger.
  app.use('/api/work-check', express.json({ limit: '64kb' }));
  // A chain plan lists up to 20 steps, so the chain API takes a bigger JSON body than the site's forms.
  app.use('/api/chains', express.json({ limit: '32kb' }));
  // The contact finder sends up to 200 contacts at once.
  app.use('/api/notice-contacts', express.json({ limit: '256kb' }));
  // A causes file for the findings reports holds every tested agent.
  app.use('/admin/findings', express.json({ limit: '1mb' }));
  // Deep Peek results are loaded in parts of up to 100 servers.
  app.use('/admin/deep-peeks', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '2kb' }));
  app.use((req, res, next) => {
    req.session = readSession(req, config.sessionSecret);
    renewSession(req, res, config.sessionSecret, secure);
    // Keep the browser-readable member marker in step with the real session.
    const marked = parseCookies(req.headers.cookie)[MEMBER_MARK] === '1';
    if (req.session.uid && !marked) setMemberMark(res, secure);
    if (!req.session.uid && marked) res.clearCookie(MEMBER_MARK, { path: '/' });
    // A member's page has their own header and forms, so it is never kept by the CDN, whatever the route asks for.
    if (req.session.uid) {
      const set = res.set.bind(res);
      res.set = (field, value) => {
        if (typeof field === 'string') return set(field, field.toLowerCase() === 'cache-control' ? 'private, no-store' : value);
        const fields = Object.fromEntries(Object.entries(field).map(([k, v]) => [k, k.toLowerCase() === 'cache-control' ? 'private, no-store' : v]));
        return set(fields);
      };
    }
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    views.pageContext.run({ signedIn: Boolean(req.session.uid), baseUrl: config.baseUrl, graderUrl: config.graderUrl, path: req.path }, next);
  });

  // Forms that change something must come from this site. (The weekly email's one-click unsubscribe sends no origin.)
  app.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    // The MCP address is a read-only API for other agents and websites: it changes nothing and uses no sign-in.
    if (req.path === '/mcp') return next();
    // The chain API is the same: other agents call it, with an API key or none, never with a sign-in.
    if (req.path.startsWith('/api/chains')) return next();
    const origin = req.get('origin');
    // "null" is what a sandboxed frame or a data: page sends. Member cookies are SameSite=Lax, so they stay home
    // anyway, but a browser still sends a remembered admin password (HTTP Basic) with it: admin forms refuse it.
    // Any case: Express matches /ADMIN to the same forms.
    if (origin === 'null' && /^\/admin(\/|$)/i.test(req.path)) return res.status(403).send('Forbidden');
    if (!origin || origin === 'null') return next();
    try {
      if (new URL(origin).host === req.get('host')) return next();
    } catch {}
    res.status(403).send('Forbidden');
  });

  // Growth tracking. A link tagged ?from=x-thread remembers that tag (first visit wins, for 30 days), so the admin
  // page can show which posts bring people in. Only the tag is kept, and only on the member's record once they join.
  const TRACK_DAYS = 30;
  const trackCookie = (res, name, value) => res.cookie(name, value, { httpOnly: true, sameSite: 'lax', secure, maxAge: TRACK_DAYS * 864e5, path: '/' });
  const cleanTag = (v) => (typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/i.test(v) ? v.toLowerCase() : null);
  app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.track = { from: cleanTag(cookies.ap_from), ref: cleanTag(cookies.ap_ref) };
    const tag = cleanTag(req.query.from);
    if (tag && !req.track.from && req.method === 'GET') {
      trackCookie(res, 'ap_from', tag);
      req.track.from = tag;
    }
    next();
  });

  app.get('/i/:code', async (req, res) => {
    const code = cleanTag(req.params.code);
    if (code && (await db.invites.byCode(code))) {
      trackCookie(res, 'ap_ref', code);
      if (!req.track.from) trackCookie(res, 'ap_from', 'invite');
    }
    res.redirect(302, '/');
  });

  const memberOf = async (req) => (req.session.uid && (await db.get(req.session.uid))) || null;
  const signedIn = async (req, res, next) => {
    req.member = await memberOf(req);
    if (!req.member) return res.redirect('/signin');
    next();
  };
  const joined = (req, res, next) => (req.member.consent_at ? next() : res.redirect('/join'));

  // ----- Public pages -----

  const pickCategory = (v) => (CATEGORIES.some((c) => c.id === v) ? v : '');
  // Signed-out visitors all see the same page, so the CDN serves it for an hour without waking the database.
  const cacheIfSignedOut = (req, res, seconds = 3600) =>
    res.set('Cache-Control', req.session.uid ? 'private, no-store' : `public, s-maxage=${seconds}, stale-while-revalidate=86400`);

  app.get('/', async (req, res) => {
    const member = await memberOf(req);
    const inviter = !member && req.track.ref ? await db.invites.byCode(req.track.ref) : null;
    const [gone, memberCount, counts, stories, peekOpen, lookups] = await Promise.all([gonePeeks(db), db.count(), db.listed.counts().catch(() => []), db.stories.latest(), peekIsOpen(db, config).catch(() => false), weeklyLookups(db, now()).catch(() => null)]);
    if (inviter) res.set('Cache-Control', 'private, no-store');
    else cacheIfSignedOut(req, res);
    res.send(views.homePage({
      member, memberCount, stats: { ...stats(), newest: newestGraded() },
      listedCount: counts.reduce((n, c) => n + Number(c.untested || 0), 0), peeked: { peeked: batchTotals.peeked, strong: strongIds(now(), gone).length, called: PEEK_REPORT.sample.tried, reportStrong: PEEK_REPORT.peeks.strong },
      rows: peckingOrder(pickCategory(req.query.category)), category: pickCategory(req.query.category),
      honestyFails: allAgents().filter(madeItUp), makers: agentById('cheap-first'), stories,
      articles: ARTICLES.slice(0, 3), gameNo: gameNumber(today()), providers: signInOptions(), emailLogin: Boolean(sendEmail), inviter, peekOpen, lookups,
      error: req.query.error === 'cancelled' ? 'Sign-in was cancelled. You can try again.' : null,
    }));
  });

  const directory = async (req, res, extra = {}, status = 200) => {
    const category = pickCategory(req.query.category);
    const agents = allAgents().filter((a) => !category || a.category === category);
    const listings = (await db.listings.listed()).filter((l) => !category || l.category === category);
    const makerOf = Object.fromEntries(agents.map((a) => [a.id, factsFor(a.id).maker?.key]));
    const [ratings, byMaker] = await Promise.all([db.reviews.summaries(agents.map((a) => a.id)), makerRatings(db, Object.values(makerOf))]);
    const makerRatingsById = Object.fromEntries(agents.map((a) => [a.id, byMaker[makerOf[a.id]]]));
    if (status === 200 && !extra.notice) cacheIfSignedOut(req, res);
    else res.set('Cache-Control', 'private, no-store');
    res.status(status).send(views.directoryPage({ agents, rows: peckingOrder(category || undefined), view: req.query.view === 'cards' ? 'cards' : 'table', listings, ratings, makerRatings: makerRatingsById, category, signedIn: Boolean(req.session.uid), ...extra }));
  };
  app.get('/agents', (req, res) => directory(req, res, { notice: req.query.thanks ? "Thanks! Polly will take a look at it." : null }));

  app.post('/agents/suggest', signedIn, joined, async (req, res) => {
    const clean = (k, max) => String(req.body[k] ?? '').trim().slice(0, max);
    const l = { name: clean('name', 80), url: clean('url', 300), description: clean('description', 200), category: pickCategory(req.body.category) || 'assistants' };
    if (!l.name || !/^https?:\/\/\S+$/i.test(l.url)) return directory(req, res, { error: 'Please give the agent a name and a link starting with https://' }, 400);
    if ((await db.listings.recentSuggestions(3600)) >= 30) return directory(req, res, { error: 'Lots of suggestions just now. Please try again in an hour.' }, 429);
    await db.listings.suggest(l, req.member.id);
    res.redirect(303, '/agents?thanks=1#suggest');
  });

  app.get('/agents/:id', async (req, res) => {
    const agent = agentById(req.params.id);
    // A link from an Agent Report Card report can arrive before the next grade sync copies a new agent here:
    // send it back to that report instead of a dead end.
    if (!agent && req.query.from === 'arc' && /^[a-z0-9][a-z0-9-]{0,80}$/.test(req.params.id)) {
      return res.redirect(302, `${config.graderUrl}/agents/${req.params.id}/`);
    }
    // A grade we took back: an old link goes to the public record that says why, not to a dead end.
    if (!agent && reviewEntries().some((e) => e.agentId === req.params.id && e.action === 'withdrawn')) return res.redirect(302, '/rating-actions#not-published');
    if (!agent) return res.status(404).send(views.pageNotFound());
    const order = peckingOrder();
    // Everything that doesn't depend on another answer is asked for at the same time, so the page waits for a few
    // database round trips instead of one after another.
    const [rows, member, claim, costCheck, peekOpen, peeked, workRecord] = await Promise.all([db.listed.forTested(agent.id), memberOf(req), claimInfo(db, agent.id), costCheckedSection(db, agent.id), peekIsOpen(db, config), peekedSection(db, agent.id, now()),
      workRecordSection(db, [agent.id, agent.url, agent.endpoint], now())]);
    const listed = listedOnBlock(listedOn(agent, rows));
    const own = mainRow(rows) ? null : await ownHealth(db, agent);
    const d = testedDetails(agent, rows);
    const who = { ref: agent.id, name: agent.name, makerKey: d.makerKey };
    const [reviews, report, maker] = await Promise.all([
      reviewSection(db, { agent: who, member, notice: noticeFor(req.query.review) }),
      reportSection(db, { agent: who, member, notice: reportNoticeFor(req.query.report) }),
      reputationFor(db, d.makerKey, { [agent.id]: rows }),
    ]);
    const makerRating = maker ? (await db.reviews.makerSummaries([d.makerKey], { [d.makerKey]: maker.tested.map((a) => a.id) }))[d.makerKey] : null;
    const details = testedDetailsBlock(d, { gradedAt: agent.gradedAt, rows, own, rep: maker?.rep, report, makerRating, agentId: agent.id, endpoint: agent.adapter === 'mcp' ? agent.endpoint : '', hiddenReply: Boolean(agent.hiddenReply) });
    const security = publicSecurity(mainRow(rows) ?? own, { hiddenReply: Boolean(agent.hiddenReply) });
    // Signed-in members see their own review form, so their copy of the page is never cached for others.
    res.set('Cache-Control', req.session.uid ? 'private, no-store' : 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(views.agentPage({ agent: security ? { ...agent, security } : agent, place: order.find((a) => a.id === agent.id).place, total: rankedCount(order), listed, details,
      rating: ratingFact(reviews.summary), reviews: reviewsBlock(reviews, { tested: true }), claim: claimTag(claim), costCheck, peeked, workRecord, badge: gradeBadgeBlock(agent, { claimed: Boolean(claim.claim) }),
      peek: peekOpen && peekFitsTested(agent, now()) }));
  });

  // The Pecking Order and the tested agents directory are one page now (/agents). Old links keep working.
  app.get('/pecking-order', (req, res) => {
    const category = pickCategory(req.query.category);
    res.redirect(301, `/agents${category ? `?category=${category}` : ''}`);
  });

  app.get('/get-polly-tested', async (req, res) => res.send(views.getTestedPage({ agent: String(req.query.agent ?? '').slice(0, 300), peekOpen: await peekIsOpen(db, config) })));

  app.get('/news', async (req, res) => {
    // The past week of stories, newest day first; the page groups them by day.
    const stories = (await db.stories.recent(7)).filter((s) => !s.hidden);
    if (stories.length) {
      res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return res.send(views.newsPage({ stories, agentFor }));
    }
    const headlines = await Promise.race([getHeadlines().catch(() => []), new Promise((r) => setTimeout(r, 2500, []))]);
    res.send(views.newsPage({ stories, agentFor, headlines }));
  });

  app.get('/news/:id', async (req, res) => {
    const story = /^\d+$/.test(req.params.id) ? await db.stories.get(Number(req.params.id)) : null;
    if (!story || story.hidden) return res.status(404).send(views.errorPage("We couldn't find that story."));
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(views.storyPage({ story, agent: agentFor(story.agent_id) }));
  });

  app.get('/game', async (req, res) => {
    const day = today();
    const member = await memberOf(req);
    const played = member ? await db.game.today(day, member.id) : null;
    res.set('Cache-Control', 'private, no-store');
    res.send(views.gamePage({
      rounds: roundsFor(day), gameNo: gameNumber(day), played, signedIn: Boolean(member?.consent_at),
      streak: member ? await db.game.streak(member.id, day) : 0, stats: await db.game.stats(day),
    }));
  });

  // The game page posts the score when a signed-in member finishes. Only today's game, once.
  app.post('/api/game', async (req, res) => {
    const member = await memberOf(req);
    if (!member?.consent_at) return res.status(401).json({ error: 'Join to keep a streak.' });
    const correct = Number(req.body?.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct > ROUNDS_PER_DAY) return res.status(400).json({ error: 'Bad score' });
    const day = today();
    await db.game.save(day, member.id, correct, ROUNDS_PER_DAY);
    res.json({ streak: await db.game.streak(member.id, day) });
  });

  app.get('/articles', (req, res) => res.send(views.articlesPage({ articles: ARTICLES })));
  app.get('/articles/:slug', (req, res) => {
    const article = articleBySlug(req.params.slug);
    if (!article) {
      const moved = ARTICLES.find((a) => a.oldSlugs?.includes(req.params.slug));
      if (moved) return res.redirect(301, `/articles/${moved.slug}`);
      return res.status(404).send(views.pageNotFound());
    }
    res.send(views.articlePage({ article, more: ARTICLES.filter((x) => x !== article).slice(0, 3), contactEmail: config.contactEmail }));
  });

  // MCP server category hubs (src/mcp-categories.js): static files and the removed-listings list, kept at the edge a day.
  app.get('/mcp-servers', async (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
    res.send(mcpHubIndexPage({ hubs: hubs(now(), await gonePeeks(db)) }));
  });
  app.get('/mcp-servers/:slug', async (req, res) => {
    if (!hub(req.params.slug, now())) return res.status(404).send(views.pageNotFound());
    const all = hubs(now(), await gonePeeks(db));
    const found = all.find((h) => h.slug === req.params.slug);
    if (!found) return res.status(404).send(views.pageNotFound());
    res.set('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
    res.send(mcpHubPage({ hub: found, others: all.filter((h) => h !== found) }));
  });
  // The State of MCP Servers: the newest quarterly edition of the Peek batch report (src/mcp-data-posts.js). No database.
  app.get('/state-of-mcp-servers', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
    res.send(stateOfMcpPage());
  });
  app.get('/methodology', (req, res) => res.send(methodologyPage({ agents: allAgents(), contactEmail: config.contactEmail })));
  // The Parrot Review, the quarterly magazine (src/magazine.js). No database.
  app.get('/review', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(magazinePage({ canEmail: Boolean(sendEmail) }));
  });
  app.get('/independence', (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(independencePage());
  });
  // What the AgentParrotPeek visitor is (src/peek-notes.js).
  app.use(peekBotRoutes({ config }));
  // The rulebook (dated versions of the grading rules, independence rules, appeals) and the public rating actions log.
  app.get('/rulebook', (req, res) => res.send(rulebookPage({ agents: allAgents(), contactEmail: config.contactEmail })));
  app.get('/delivered', (req, res) => res.send(deliveredPage({ shops: loadShops(), contactEmail: config.contactEmail })));
  app.get('/rating-actions', async (req, res) => res.send(ratingActionsPage({ agents: allAgents(), kind: String(req.query.kind ?? ''), edits: await publicGradeEdits(db) })));
  // Agent-readable criteria, rulebook JSON, llms.txt and OpenAPI (src/criteria.js).
  app.use(criteriaRoutes({ config }));
  app.get('/api/rating-actions.json', async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.json(ratingActionsJson({ agents: allAgents(), edits: await publicGradeEdits(db) }));
  });
  app.get('/work-checks', (req, res) => res.send(workCheckRulesPage({ contactEmail: config.contactEmail })));
  // Polly Trust Chains (working name): the public draft spec (src/chains.js has the rule).
  app.get('/trust-chains', async (req, res) => {
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.send(trustChainsPage({ baseUrl: config.baseUrl, live: { check: true, receipts: await receiptsOpen(db), mcp: true } }));
  });
  // Who chooses by a grade (people and other agents) and why builders want one (src/grades-use-views.js).
  app.get('/how-grades-are-used', (req, res) => res.send(gradesUsedPage({ baseUrl: config.baseUrl, testedCount: allAgents().length })));
  app.get('/about', (req, res) => res.send(views.aboutPage({ cheapFirst: agentById('cheap-first') })));
  app.get('/videos', (req, res) => res.send(videosPage()));
  app.get('/privacy', (req, res) => res.send(views.privacyPage({ credits: creditsOn(config), contactEmail: config.contactEmail, postalAddress: config.noticePostalAddress })));
  app.get('/terms', (req, res) => res.send(termsPage({ credits: creditsOn(config), contactEmail: config.contactEmail, postalAddress: config.noticePostalAddress })));
  app.get('/refunds', (req, res) => res.send(refundsPage({ credits: creditsOn(config), contactEmail: config.contactEmail })));

  // ----- Signing in -----

  // Signing in and signing up are the same flow (a new person gets an account); only the words differ.
  // Where to go after signing in: the page that sent you (?next=, or the page you came from on this site),
  // so "Sign in to claim" or "Sign in to review" brings you back to that agent instead of your perch.
  const NEXT_COOKIE = 'ap_next';
  const rememberNext = (res, next) => {
    if (next) res.cookie(NEXT_COOKIE, next, { httpOnly: true, sameSite: 'lax', secure, maxAge: 30 * 60000, path: '/' });
  };
  const cookieNext = (req) => safeNext(parseCookies(req.headers.cookie)[NEXT_COOKIE]);
  const refererPath = (req) => {
    try {
      const u = new URL(req.get('referer') ?? '');
      return u.host === req.get('host') ? `${u.pathname}${u.search}` : null;
    } catch {
      return null;
    }
  };
  const takeNext = (req, res) => {
    const next = cookieNext(req);
    res.clearCookie(NEXT_COOKIE, { path: '/' });
    return next;
  };

  // Addresses people still type. The query (for example ?next=) comes along.
  for (const [from, to] of [['/login', '/signin'], ['/register', '/signup']]) {
    app.get(from, (req, res) => res.redirect(301, to + req.url.slice(from.length)));
  }

  for (const [path, mode] of [['/signin', 'signin'], ['/signup', 'signup']]) {
    app.get(path, async (req, res) => {
      const member = await memberOf(req);
      const next = safeNext(req.query.next) ?? safeNext(refererPath(req));
      if (member) return res.redirect(member.consent_at ? (next ?? '/me') : '/join');
      rememberNext(res, next);
      res.send(views.signInPage({ providers: signInOptions(), emailLogin: Boolean(sendEmail), mode, next }));
    });
  }

  const afterLogin = async (req, res, uid) => {
    writeSession(res, { uid }, config.sessionSecret, secure);
    const member = await db.get(uid);
    // A new member answers the join question first; the page they came from waits in its cookie until then.
    res.redirect(303, member.consent_at ? (takeNext(req, res) ?? '/me') : '/join');
  };

  app.get('/auth/:provider', async (req, res, next) => {
    const { provider } = req.params;
    if (!['linkedin', 'google', 'github'].includes(provider)) return next();
    rememberNext(res, safeNext(req.query.next));
    if (config.devFakeLogin) {
      const uid = await db.recordLogin({ id: 'github:dev', name: 'Test Member', given_name: 'Test', family_name: 'Member', email: 'test@example.com', email_verified: true, github_login: 'test' });
      return afterLogin(req, res, uid);
    }
    const keys = config[provider];
    if (!keys?.clientId) return res.status(500).send(views.errorPage('That sign-in option is not set up yet.'));
    const state = randomBytes(16).toString('hex');
    writeSession(res, { state, provider }, config.sessionSecret, secure, 15 * 60);
    const redirectUri = `${config.baseUrl}/auth/${provider}/callback`;
    res.redirect(provider === 'linkedin' ? linkedin.authorizeUrl({ clientId: keys.clientId, redirectUri, state }) : oauth.authorizeUrl(provider, { clientId: keys.clientId, redirectUri, state }));
  });

  app.get('/auth/:provider/callback', async (req, res, next) => {
    const { provider } = req.params;
    if (!['linkedin', 'google', 'github'].includes(provider)) return next();
    const { code, state, error } = req.query;
    if (error) return res.redirect('/?error=cancelled');
    if (!code || !state || state !== req.session.state || provider !== req.session.provider) {
      return res.status(400).send(views.errorPage('Your sign-in link expired or was invalid. Please try again.'));
    }
    try {
      const keys = config[provider];
      const profile = await fetchProfile(provider, { code, clientId: keys.clientId, clientSecret: keys.clientSecret, redirectUri: `${config.baseUrl}/auth/${provider}/callback` });
      if (!profile?.id) throw new Error(`${provider} did not return an id`);
      await afterLogin(req, res, await db.recordLogin(profile));
    } catch (err) {
      console.error(err);
      res.status(502).send(views.errorPage('We could not finish signing you in. Please try again in a moment.'));
    }
  });

  // Sign in by email. We email a one-time link; only its hash is stored.
  const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
  const emailPage = (req, res, opts = {}, status = 200) => {
    const next = safeNext(req.query.next) ?? cookieNext(req);
    rememberNext(res, next);
    return res.status(status).send(views.emailSignInPage({ ...opts, next }));
  };

  app.get('/auth/email', (req, res) => (sendEmail ? emailPage(req, res) : res.redirect('/signin')));

  app.post('/auth/email', async (req, res) => {
    if (!sendEmail) return res.redirect(303, '/signin');
    const body = req.body || {};
    const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return emailPage(req, res, { email, error: 'Please enter a valid email address.' }, 400);
    // Stop the form being used to flood someone's inbox, or to run up the email bill.
    if ((await db.logins.recentCount(email, 15 * 60)) >= 3 || (await db.logins.recentCount(null, 60 * 60)) >= 200) {
      return emailPage(req, res, { email, error: "We've already sent a few links to that address. Please check your inbox and spam folder, or try again in 15 minutes." }, 429);
    }
    const token = randomBytes(32).toString('base64url');
    await db.logins.create(hashToken(token), email, views.LINK_MINUTES);
    try {
      await sendEmail(views.signInEmail({ to: email, link: `${config.baseUrl}/auth/email/verify?token=${token}` }));
    } catch (err) {
      console.error(err);
      return emailPage(req, res, { email, error: "We couldn't send the email just now. Please try again in a minute." }, 502);
    }
    emailPage(req, res, { email, sent: true });
  });

  // Opening the link shows a button rather than signing in straight away, so email scanners can't use it up.
  app.get('/auth/email/verify', async (req, res) => {
    const token = String(req.query.token ?? '');
    const email = token && (await db.logins.peek(hashToken(token)));
    if (!email) return emailPage(req, res, { expired: true }, 400);
    res.send(views.emailConfirmPage({ email, token }));
  });

  app.post('/auth/email/verify', async (req, res) => {
    const email = await db.logins.use(hashToken(req.body.token ?? ''));
    if (!email) return emailPage(req, res, { expired: true }, 400);
    await afterLogin(req, res, await db.memberForEmail(email));
  });

  app.get('/join', signedIn, (req, res) => res.send(views.joinPage({ member: req.member })));

  app.post('/join', signedIn, async (req, res) => {
    const needsName = req.member.id.startsWith('email:');
    const name = String(req.body.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const role = views.ROLES.some(([v]) => v === req.body.role) ? req.body.role : null;
    let error = null;
    if (needsName && !name) error = 'Please tell us your name.';
    else if (req.body.consent !== 'yes') error = 'Please tick the box to agree, so we can keep you as a member.';
    if (error) return res.status(400).send(views.joinPage({ member: { ...req.member, name: name || req.member.name, role }, error }));
    const inviter = req.track.ref ? await db.invites.byCode(req.track.ref) : null;
    await db.join(req.member.id, {
      name: needsName ? name : '', role, squawk_optin: req.body.squawk === 'yes' && Boolean(req.member.email),
      joined_from: req.track.from, referred_by: inviter?.id,
    });
    res.redirect(303, takeNext(req, res) ?? '/me');
  });

  app.get('/me', signedIn, joined, async (req, res) => {
    const [inviteCode, invited, streak, claims] = await Promise.all([db.invites.codeFor(req.member.id), db.invites.count(req.member.id), db.game.streak(req.member.id, today()), claimsForMember(db, req.member)]);
    res.set('Cache-Control', 'private, no-store');
    const peekOpen = await peekIsOpen(db, config);
    const builder = claims.mine.length ? '' : views.builderStartBlock({ peekOpen });
    res.send(views.mePage({ member: req.member, inviteCode, invited, streak, claims: memberClaimsBlock(claims) + builder + (credits.on ? creditsBlock(await db.credits.account(req.member.id)) : '') + myRequestsBlock(await db.testRequests.mine(req.member.id)) + myLiteBlock(await db.liteChecks.mine(req.member.id)) + myCostChecksBlock(await db.costChecks.mine(req.member.id)) }));
  });

  app.post('/remove', signedIn, async (req, res) => {
    // Unspent credits are the builder's money: they get them back before the account goes (src/credits.js).
    if (await db.credits.busy(req.member.id)) return res.status(409).set('Cache-Control', 'private, no-store').send(views.messagePage({ title: 'You still have credits', text: `Ask for a refund of your unspent credits${config.contactEmail ? ` at ${config.contactEmail}` : ''}, or wait for the test you paid for to finish. Then you can remove your account.` }));
    await db.remove(req.member.id);
    clearSession(res);
    res.send(views.removedPage());
  });

  app.post('/logout', (req, res) => {
    clearSession(res);
    res.redirect(303, '/');
  });

  // ----- Organiser -----

  // Admin: the ADMIN_PASSWORD (HTTP Basic). After ADMIN_MAX_FAILS wrong passwords from one network in a
  // 15-minute window, that network gets 429 until the window ends (counted in admin_fails by a keyed hash of
  // the address, never the address). With ADMIN_MEMBER_EMAIL set, the browser must also be signed in as the
  // member with that email, so a leaked password alone isn't enough.
  const adminSlot = () => { const d = new Date(now()); d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 15) * 15, 0, 0); return d.toISOString(); };
  const adminKey = (req) => createHmac('sha256', String(config.sessionSecret ?? '')).update(`admin:${req.ip ?? ''}`).digest('hex').slice(0, 32);
  const adminOnly = async (req, res, next) => {
    try {
      const [scheme, encoded] = (req.headers.authorization || '').split(' ');
      const password = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':') : '';
      const key = adminKey(req);
      const slot = adminSlot();
      if ((await db.adminFails.count(key, slot)) >= ADMIN_MAX_FAILS) {
        return res.set('Retry-After', '900').status(429).send('Too many wrong admin passwords from this network. Try again in 15 minutes.');
      }
      const hash = (s) => createHash('sha256').update(s).digest();
      const right = Boolean(config.adminPassword && password && timingSafeEqual(hash(password), hash(config.adminPassword)));
      if (!right) {
        if (password) await db.adminFails.add(key, slot);
        return res.set('WWW-Authenticate', 'Basic realm="Agent Parrot admin"').status(401).send('Admin password required.');
      }
      if (config.adminMemberEmail) {
        const member = await memberOf(req);
        if (!member || String(member.email ?? '').toLowerCase() !== String(config.adminMemberEmail).toLowerCase()) {
          return res.status(403).send('Sign in to Agent Parrot with the organiser account first, then open this page again.');
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  app.use(lookupRoutes({ db, adminOnly, now }));
  app.use(deepPeekNoteRoutes({ db, adminOnly, now }));
  app.use(noticeRoutes({ db, config, adminOnly, now, peekedOn: (id) => batchPeek({ source: 'mcp', source_id: id }, now()) }));
  app.use(squawkRoutes({ db, config, adminOnly, sendEmail, now }));
  app.use(directoryRoutes({ db, config, adminOnly, fetchFn, lookup, sendEmail, now }));
  app.use(feedRoutes({ config, db, fetchFn, now }));
  app.use(checkRoutes({ config, db, now, mcpTools: chainMcp({ config, db, now }) }));
  app.use(chainRoutes({ config, db, now }));
  app.use(receiptRoutes({ config, db, adminOnly, now }));
  app.use(validationRoutes({ db, config, adminOnly, fetchFn }));
  app.use(reputationRoutes({ db, config, adminOnly, fetchFn }));
  app.use(workCheckRoutes({ db, config, adminOnly, fetchFn, now }));
  app.use(frontDoorAdminRoutes({ db, config, service: briefs, adminOnly, now }));
  app.use(workCheckApiRoutes({ db, config, adminOnly, fetchFn, sendEmail, now }));
  app.use(apiKeyRoutes({ db, config, adminOnly, fetchFn, lookup, now }));
  app.use(compareRoutes({ db }));
  app.use(reviewRoutes({ db, adminOnly }));
  app.use(agentReportRoutes({ db, adminOnly }));
  app.use(claimRoutes({ db, config, adminOnly, fetchFn, lookup, now }));
  app.use(findingsRoutes({ db, adminOnly }));
  app.use(digestRoutes({ db, config, adminOnly, now }));
  app.use(testRequestRoutes({ db, config, adminOnly, fetchFn, now, checkout: pay, credits }));
  app.use(creditRoutes({ db, config, credits, adminOnly, pay, now }));
  app.use(retestReminderRoutes({ db, config }));
  app.use(payingBuilderRoutes({ db, config, adminOnly }));
  app.use(liteCheckRoutes({ db, config, adminOnly, fetchFn, now }));
  app.use(peekBadgeRoutes({ db, now }));
  app.use(watchRoutes({ db, now }));
  app.use(peekFeedRoutes({ db, config, now }));
  app.use(gradeBadgeRoutes());
  app.use(jobRoutes({ db, config }));
  app.use(costCheckRoutes({ db, config, adminOnly, sendEmail, now, checkout: pay, credits }));
  // Hourly: paid Polly Tests the grader couldn't take yet (src/checkout.js).
  app.get('/api/cron/payments', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    res.set('Cache-Control', 'no-store');
    const out = await pay.retry();
    // One part failing never stops the others.
    const part = (name, job) => job().catch((err) => (console.error(`Payments cron, ${name}:`, err), { error: true }));
    const extra = { credits: await part('credits', credits.hourly), reminders: await part('reminders', () => sendRetestReminders({ db, config, sendEmail, now: now() })),
      builders: await part('paying builders', () => tellAboutPayingBuilders({ db, config, sendEmail })) };
    res.json({ ...out, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)) });
  });

  app.get('/admin', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.send(adminHome({ o: await db.overview(), members: await db.list(), syncedAt: SYNCED_AT }));
  });

  // Vercel Cron calls this every morning (see vercel.json). It does nothing if today's stories already exist,
  // so a stray call can't run up the Claude bill. While paused at /admin/news, it writes nothing.
  app.get('/api/cron/hallucination', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    try {
      // Starts paused, so the organiser can read the first stories before the daily run goes live.
      if ((await db.settings.get('news_paused')) !== 'no') return res.json({ paused: true, created: 0 });
      res.json(await runDaily({ db, getHeadlines, agents: agentsBrief, write: writeStories }));
    } catch (err) {
      console.error('Daily Hallucination failed:', err);
      res.status(500).json({ error: err.message });
    }
  });

  const newsAdmin = async (res, { notice, error, status = 200 } = {}) =>
    res.status(status).send(adminNewsPage({ stories: await db.stories.recent(), notice, error, hasKey: Boolean(writeStories),
      paused: (await db.settings.get('news_paused')) !== 'no', agentFor }));

  app.get('/admin/news', adminOnly, (req, res) => newsAdmin(res));
  app.post('/admin/news/pause', adminOnly, async (req, res) => (await db.settings.set('news_paused', 'yes'), res.redirect(303, '/admin/news')));
  app.post('/admin/news/resume', adminOnly, async (req, res) => (await db.settings.set('news_paused', 'no'), res.redirect(303, '/admin/news')));

  app.post('/admin/news/generate', adminOnly, async (req, res) => {
    try {
      const { created } = await runDaily({ db, getHeadlines, agents: agentsBrief, write: writeStories, force: true });
      await newsAdmin(res, { notice: `Wrote ${created} new ${created === 1 ? 'story' : 'stories'} for today.` });
    } catch (err) {
      console.error(err);
      await newsAdmin(res, { error: err.message, status: 502 });
    }
  });

  app.post('/admin/news/:id/:action', adminOnly, async (req, res) => {
    const id = Number(req.params.id);
    const { action } = req.params;
    if (!Number.isInteger(id) || !['hide', 'show', 'regenerate'].includes(action)) return res.status(404).send('Not found.');
    if (action !== 'regenerate') {
      await db.stories.setHidden(id, action === 'hide');
      return res.redirect(303, `/admin/news#story-${id}`);
    }
    try {
      await regenerateStory({ db, id, agents: agentsBrief, write: writeStories });
      res.redirect(303, `/admin/news#story-${id}`);
    } catch (err) {
      console.error(err);
      await newsAdmin(res, { error: err.message, status: 502 });
    }
  });

  app.get('/admin/grade-edits', adminOnly, (req, res) => res.send(adminGradeEditsPage({ error: String(req.query.error ?? '') })));
  app.post('/admin/grade-edits', adminOnly, async (req, res) => {
    const out = cleanGradeEdit(req.body);
    if (out.error) return res.redirect(303, '/admin/grade-edits?error=' + encodeURIComponent(out.error));
    await db.gradeEdits.add(out.edit);
    res.redirect(303, '/rating-actions#manual-edits');
  });
  app.get('/admin/listings', adminOnly, async (req, res) => res.send(adminListingsPage({ listings: await db.listings.all() })));
  app.post('/admin/listings', adminOnly, async (req, res) => {
    const clean = (k, max) => String(req.body[k] ?? '').trim().slice(0, max);
    const l = { name: clean('name', 80), url: clean('url', 300), description: clean('description', 200), category: pickCategory(req.body.category) || 'assistants' };
    if (!l.name || !/^https?:\/\/\S+$/i.test(l.url)) return res.status(400).send(adminListingsPage({ listings: await db.listings.all(), draft: l, error: 'Please give a name and a link starting with https://' }));
    await db.listings.add(l);
    res.redirect(303, '/admin/listings');
  });
  app.post('/admin/listings/:id/:action', adminOnly, async (req, res) => {
    const id = Number(req.params.id);
    if (Number.isInteger(id) && req.params.action === 'list') await db.listings.setStatus(id, 'listed');
    if (Number.isInteger(id) && req.params.action === 'delete') await db.listings.remove(id);
    res.redirect(303, '/admin/listings');
  });

  // ----- Things search engines and browsers ask for -----
  const publicDir = fileURLToPath(new URL('../public', import.meta.url));
  app.get('/favicon.ico', (req, res) => res.sendFile(`${publicDir}/favicon-48.png`, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } }));

  app.get('/robots.txt', (req, res) => {
    // Three groups, as in src/crawlers.js: welcome bots, every other bot, and those kept off the whole site.
    // Rules are prefixes, so /mcp is written "/mcp$": the /mcp-servers pages are not open to every bot.
    const named = (list) => list.map((ua) => `User-agent: ${ua}`);
    res.type('text/plain').send([...named([...WELCOME_BOTS, ...ASSISTANTS]),
      ...robotsDisallowLines(),
      // The public landing page /claim is in the sitemap. Each listing's own claim form is a separate address, so those stay out.
      'Disallow: /claim?',
      // Polly Check and the grades feed are made for other agents, and well-behaved ones read this file before they call anything.
      ...ALLOWED.map((p) => `Allow: ${p}`),
      '', 'User-agent: *', ...OPEN_TO_ALL.map((p) => `Allow: ${p === '/mcp' ? '/mcp$' : p}`), 'Disallow: /',
      '', ...named(BLOCKED_CRAWLERS), 'Disallow: /',
      '', `Sitemap: ${config.baseUrl}/sitemap.xml`, ''].join('\n'));
  });

  // The sitemap is an index (sitemaps.org), most valuable first (SEO clean-up, 18 Dec 2026):
  // 1. sitemap-pages.xml: the site's own pages, tested agents, makers, jobs, articles, digests and news.
  // 2. sitemap-peeked-strong.xml: MCP servers Peeked Strong in a batch (src/batch-peeks.js), dated by their Peek.
  // 3. sitemap-listed-N.xml: the other untested MCP Registry listings, newest first, SITEMAP_PAGE to a file. The
  //    protocol allows 50,000, but Vercel caps a response at 4.5 MB, and 20,000 links come to about 2.5 MB.
  // ERC-8004 listings are left out: about 200,000 pages, most with the same few names and no description, which
  // used up the crawl on near-copies. Their pages answer `noindex, follow` unless claimed (src/directory-routes.js).
  // A <lastmod> is only given where we know when the content changed (grade date, article date, Peek date, the
  // registry's own update time); the site's own pages carry none rather than a date that moves every day.
  const SITEMAP_PAGE = 20000;
  const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const day = (d) => (d instanceof Date ? d.toISOString() : String(d ?? '')).slice(0, 10);
  const sendXml = (res, body, maxAge) => res.set('Cache-Control', `public, s-maxage=${maxAge}, stale-while-revalidate=86400`).type('application/xml')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`);
  const urlset = (urls) => `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) =>
    `  <url><loc>${xmlEsc(config.baseUrl + u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlEsc(u.lastmod)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>`;
  const mcpUntested = async () => (await db.listed.counts()).find((c) => c.source === 'mcp')?.untested ?? 0;
  // Counted with the Peeked Strong servers still in (they are left out of these files), so the last file can come out
  // a little short. That keeps the count to the cached per-source totals instead of a fresh count of every row.
  const listedFiles = async () => Math.ceil((await mcpUntested()) / SITEMAP_PAGE);

  app.get('/sitemap.xml', async (req, res) => {
    const files = ['/sitemap-pages.xml', '/sitemap-peeked-strong.xml'];
    for (let i = 1; i <= (await listedFiles()); i++) files.push(`/sitemap-listed-${i}.xml`);
    sendXml(res, `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((f) =>
      `  <sitemap><loc>${xmlEsc(config.baseUrl + f)}</loc></sitemap>`).join('\n')}\n</sitemapindex>`, 3600);
  });

  app.get('/sitemap-pages.xml', async (req, res) => {
    const urls = ['/', '/agents', '/hire', '/listed', '/listed/peeked-strong', '/mcp-servers', '/peeked-strong-badge', '/claim', '/news', '/game', '/articles', '/review', '/get-polly-tested', '/lite', '/cost-check', '/methodology', '/independence', '/how-grades-are-used', '/rulebook', '/rating-actions', '/watch', '/delivered', '/work-checks', '/request', '/grades-api', '/check', '/trust-chains', '/peek-bot', '/squawk', '/digest', '/about', '/privacy', '/terms', '/refunds', ...(allVideos().length ? ['/videos'] : [])].map((p) => ({ loc: p }));
    for (const { job } of jobIndex()) urls.push({ loc: `/hire/${job.id}` });
    for (const h of hubs(now(), await gonePeeks(db))) urls.push({ loc: `/mcp-servers/${h.slug}` });
    for (const a of allAgents()) urls.push({ loc: `/agents/${a.id}`, lastmod: a.gradedAt.slice(0, 10) });
    // Maker pages for the makers of tested agents (named in data/agent-facts.json). Listed-only makers are left out: there are tens of thousands.
    for (const path of new Set(allAgents().map((a) => makerPath(factsFor(a.id).maker?.key)).filter(Boolean))) urls.push({ loc: path });
    urls.push({ loc: '/state-of-mcp-servers', lastmod: stateLastmod() });
    for (const x of ARTICLES) urls.push({ loc: `/articles/${x.slug}`, lastmod: x.date });
    for (const w of await db.digest.weeks()) urls.push({ loc: `/digest/${w}`, lastmod: day(w) });
    for (const s of (await db.stories.recent(60)).filter((s) => !s.hidden)) urls.push({ loc: `/news/${Number(s.id)}`, lastmod: s.day });
    sendXml(res, urlset(urls), 3600);
  });

  // Peeked Strong MCP servers that are still listed and untested, each dated by its Peek.
  app.get('/sitemap-peeked-strong.xml', async (req, res) => {
    const rows = await db.listed.untestedMcp(strongIds(now()));
    sendXml(res, urlset(rows.map((r) => ({ loc: listedPath(r), lastmod: batchPeek(r, now()) || (r.changed ? day(r.changed) : '') }))), 21600);
  });

  // The other untested MCP Registry listings (tested ones redirect to their /agents page, which is in sitemap-pages.xml).
  app.get('/sitemap-listed-:n.xml', async (req, res) => {
    const n = /^[1-9]\d{0,3}$/.test(req.params.n) ? Number(req.params.n) : 0;
    if (!n || n > (await listedFiles())) return res.status(404).send(views.pageNotFound());
    const rows = await db.listed.forSitemap(SITEMAP_PAGE, (n - 1) * SITEMAP_PAGE, strongIds(now()));
    // Kept at the edge for 6 hours: the list only changes with the daily directory sync.
    sendXml(res, urlset(rows.map((r) => ({ loc: listedPath(r), lastmod: r.changed ? day(r.changed) : '' }))), 21600);
  });

  app.use((req, res) => res.status(404).send(views.pageNotFound()));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error(err);
    res.status(status).send(views.errorPage(status >= 500 ? 'Something went wrong on our side. Please try again in a minute.' : "That request couldn't be processed."));
  });

  return app;
}
