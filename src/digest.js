// The weekly top-movers digest: who climbed, who dropped, who was tested for the first time, which listed agents went
// quiet, and what members reviewed, for one week (Monday to Sunday, UTC). Built from what the site already holds:
// grades and their history from data/agents.json (copied from Agent Report Card, never re-scored), health checks
// from the directory copy, and member reviews. Nothing is guessed.
//
// A cron builds last week's digest every Monday and keeps it, so /digest has an archive that doesn't shift later. The
// one exception: a test whose judges finished after that is added, with a line saying so (withLateResults).
// It never posts anywhere: the organiser copies the ready-made LinkedIn text from /admin/digest and posts it by hand.
import express from 'express';
import { allAgents, byStanding } from './agents.js';
import { resolveAgent } from './reviews.js';
import { listedPath, listedRef } from './directory-views.js';
import { digestPage, digestArchivePage, adminDigestPage } from './digest-views.js';
import { pageNotFound } from './views.js';
import { cronGuard } from './cron-auth.js';

const DAY = 864e5;
export const TOP = 5; // how many of each list the page shows
const POST_TOP = 3; // and the LinkedIn post, which has to stay short
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

// ----- Weeks -----

// The Monday (UTC) a date's week starts on, as "2026-11-16".
export function weekOf(date) {
  const d = new Date(date);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  return new Date(start).toISOString().slice(0, 10);
}
export const addWeeks = (week, n) => new Date(Date.parse(`${week}T00:00:00Z`) + n * 7 * DAY).toISOString().slice(0, 10);
// The last week that has fully ended.
export const lastFullWeek = (now = new Date()) => addWeeks(weekOf(now), -1);
export const isWeek = (s) => WEEK_RE.test(s ?? '') && weekOf(`${s}T00:00:00Z`) === s;
const bounds = (week) => [Date.parse(`${week}T00:00:00Z`), Date.parse(`${addWeeks(week, 1)}T00:00:00Z`)];

// ----- Grades -----

// Every grade change in the week, from each agent's test history. Provisional runs are left out: only settled results count.
// Returns { gains, drops, steady, fresh, top }, each agent with its score before and after.
export function gradeMoves(agents, week) {
  const [start, end] = bounds(week);
  const gains = [], drops = [], steady = [], fresh = [];
  const standings = [];
  for (const a of agents) {
    const runs = (a.history ?? []).filter((h) => !h.provisional && Number.isFinite(h.score) && Date.parse(h.date) < end)
      .sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
    if (!runs.length) continue;
    const last = runs.at(-1);
    standings.push({ id: a.id, name: a.name, own: Boolean(a.ownAgent), score: last.score, grade: last.grade, date: last.date, adapter: a.adapter, rulebook: last.rulebook });
    const inWeek = runs.filter((h) => Date.parse(h.date) >= start);
    if (!inWeek.length) continue;
    const before = runs.filter((h) => Date.parse(h.date) < start).at(-1);
    const base = { id: a.id, name: a.name, own: Boolean(a.ownAgent), score: last.score, grade: last.grade, runs: inWeek.length, date: last.date };
    if (!before) fresh.push(base);
    else {
      const m = { ...base, from: before.score, fromGrade: before.grade, change: last.score - before.score };
      (m.change > 0 ? gains : m.change < 0 ? drops : steady).push(m);
    }
  }
  gains.sort((x, y) => y.change - x.change || y.score - x.score);
  drops.sort((x, y) => x.change - y.change || x.score - y.score);
  fresh.sort((x, y) => y.score - x.score);
  standings.sort(byStanding);
  return { gains, drops, steady, fresh, top: standings.filter((s) => !s.own).slice(0, 3).map(({ adapter, rulebook, ...s }) => s) };
}

// The grade part of a digest: the first few of each list, and how many there were.
function gradeParts(m) {
  return {
    gains: m.gains.slice(0, TOP), drops: m.drops.slice(0, TOP), steady: m.steady.slice(0, TOP), fresh: m.fresh.slice(0, TOP),
    counts: { gains: m.gains.length, drops: m.drops.length, steady: m.steady.length, fresh: m.fresh.length, retested: m.gains.length + m.drops.length + m.steady.length },
    top: m.top,
  };
}

// ----- Building a week -----

// Everything for one week's digest. `live` means health checks are read now, so only the week that just ended (or the
// one under way) gets them; weeks filled in afterwards only have what has dates on it (grades, reviews, new listings).
export async function buildDigest({ db, week, agents = allAgents(), live = true, previous = null }) {
  const [start, end] = bounds(week);
  const from = new Date(start).toISOString(), to = new Date(end).toISOString();
  const grades = gradeMoves(agents, week);

  // Reviews written in the week that are still visible, grouped by agent.
  const reviewRows = await db.digest.reviewsBetween(from, to);
  const reviewed = [];
  for (const r of reviewRows.slice(0, TOP)) {
    const agent = await resolveAgent(db, r.agent_ref);
    if (agent) reviewed.push({ ref: agent.ref, name: agent.name, path: agent.path, count: r.count, avg: r.avg });
  }
  const reviews = { total: reviewRows.reduce((n, r) => n + r.count, 0), agents: reviewRows.length, top: reviewed };

  const newListed = await db.digest.listedBetween(from, to);

  let health = null;
  if (live) {
    // "Went quiet": answered at least once before, didn't answer the latest check. Compared with last week's digest
    // to say which are new this week and which came back.
    const down = await db.digest.down();
    const downRefs = down.map(listedRef);
    const before = previous?.health ? new Set(previous.health.downRefs ?? []) : null;
    const newlyDown = before ? down.filter((r) => !before.has(listedRef(r))) : down;
    const backUp = before?.size ? await db.digest.upNow([...before]) : [];
    const counts = await db.listed.healthCounts();
    const item = (r) => ({ ref: listedRef(r), name: r.name, path: r.tested_id ? `/agents/${encodeURIComponent(r.tested_id)}` : listedPath(r),
      tested: Boolean(r.tested_id), uptime: r.checks ? Math.round((100 * r.up_checks) / r.checks) : null });
    health = { checked: counts.checked, up: counts.up, down: down.length, comparedWithLastWeek: Boolean(before),
      newlyDown: newlyDown.slice(0, TOP).map(item), newlyDownCount: newlyDown.length,
      backUp: backUp.slice(0, TOP).map(item), backUpCount: backUp.length, downRefs: downRefs.slice(0, 5000) };
  }

  return {
    week, from, to, live, builtAt: new Date().toISOString(),
    ...gradeParts(grades), reviews, newListed, health,
  };
}

// Results that settled after a week's digest was kept. A test is dated when it ran, but it only counts once its judges
// have finished, which can be days later: COMPASS ran on 18 Dec 2026, the week was kept on 21 Dec and its grade settled
// on 22 Dec, so without this no digest would ever name it. Returns the digest with that week's grades worked out again
// and a note of what was added, or null when nothing is late. Health, reviews and listings stay as they were kept.
export function withLateResults(d, agents, now = new Date()) {
  const m = gradeMoves(agents, d.week);
  const all = [...m.gains, ...m.drops, ...m.steady, ...m.fresh];
  const kept = new Map([...d.gains, ...d.drops, ...(d.steady ?? []), ...d.fresh].map((a) => [a.id, a.date]));
  // The kept lists stop at TOP, so an agent missing from them is only new if the week's total has grown too.
  const grew = all.length > d.counts.fresh + d.counts.retested;
  const late = all.filter((a) => (kept.has(a.id) ? kept.get(a.id) !== a.date : grew));
  if (!late.length) return null;
  const names = [...new Set([...(d.late?.names ?? []), ...late.map((a) => a.name)])].slice(0, TOP);
  return { ...d, ...gradeParts(m), late: { at: now.toISOString(), names } };
}

// Checks the last two kept weeks for late results. Runs in the daily directories cron, when the database is awake
// anyway, and before each Monday's digest. Two small reads, and a write only when something was late.
export async function addLateResults({ db, now = new Date(), agents = allAgents() }) {
  const updated = [];
  for (const week of [lastFullWeek(now), addWeeks(lastFullWeek(now), -1)]) {
    const row = await db.digest.get(week);
    const d = row && withLateResults(row.content, agents, now);
    if (!d) continue;
    await db.digest.save(week, d);
    updated.push(week);
  }
  return updated;
}

// Tests since the latest digest, for the top of /digest, so a new grade isn't invisible until Monday. Grade data only.
export function sinceDigest(latestWeek, agents = allAgents(), now = new Date()) {
  const week = latestWeek ? addWeeks(latestWeek, 1) : weekOf(now);
  const m = gradeMoves(agents, week);
  return { week, due: addWeeks(week, 1), ...gradeParts(m) };
}

// True when nothing at all happened, so an empty week filled in afterwards isn't kept.
export const quietWeek = (d) => !d.counts.fresh && !d.counts.retested && !d.reviews.total && !d.newListed
  && !(d.health && (d.health.newlyDownCount || d.health.backUpCount));

// Builds and keeps last week's digest, unless it's already kept (or `force`), and fills in any earlier weeks since the
// first test that have none. Returns what it did.
export async function runWeekly({ db, now = new Date(), agents = allAgents(), force = false }) {
  const week = lastFullWeek(now);
  const updated = await addLateResults({ db, now, agents });
  const existing = await db.digest.get(week);
  let built = null;
  if (!existing || force) {
    const previous = await db.digest.get(addWeeks(week, -1));
    built = await buildDigest({ db, week, agents, live: true, previous: previous?.content });
    await db.digest.save(week, built);
  }
  const filled = [];
  const first = agents.flatMap((a) => (a.history ?? []).map((h) => Date.parse(h.date))).filter(Number.isFinite).reduce((m, t) => Math.min(m, t), Infinity);
  if (Number.isFinite(first)) {
    const kept = new Set(await db.digest.weeks());
    for (let w = weekOf(first); w < week; w = addWeeks(w, 1)) {
      if (kept.has(w)) continue;
      const d = await buildDigest({ db, week: w, agents, live: false });
      if (quietWeek(d)) continue;
      await db.digest.save(w, d);
      filled.push(w);
    }
  }
  return { week, built: Boolean(built), filled, updated };
}

// ----- Words -----

export const weekLabel = (week) => new Date(`${week}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const own = (a) => (a.own ? ' (our own agent, for the record)' : '');
export const moveText = (m) => `${m.name}: ${m.from} → ${m.score} (${m.change > 0 ? '+' : ''}${m.change})${m.fromGrade !== m.grade ? `, ${m.fromGrade} to ${m.grade}` : `, still ${article(m.grade)} ${m.grade}`}${own(m)}`;
const article = (g) => (['A', 'F'].includes(g) ? 'an' : 'a');

// The headline for the week, in Polly's voice. Facts only: it names the biggest mover if there is one.
export function headline(d) {
  const g = d.gains[0], dr = d.drops[0];
  if (g && (!dr || g.change >= -dr.change)) return `${g.name} climbs ${plural(g.change, 'point')}`;
  if (dr) return `${dr.name} drops ${plural(-dr.change, 'point')}`;
  if (d.counts.fresh) return `${plural(d.counts.fresh, 'new agent')} on the perch`;
  if (d.counts.steady) return 'Retests, and nobody budged';
  return 'A quiet week on the perch';
}

// Whole numbers stay whole, matching the card (src/share-cards.js shownScore).
const cardScore = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
};
const asList = (v) => (Array.isArray(v) ? v : []);

// What the digest share card draws. The title is the page's own headline. At most three of the Pecking Order,
// then climbs. A week with only one or two climbs also shows the biggest drops, so the column still fills.
// No score changes at all: first tests, or a single quiet line. Returns null when there is no week yet.
export function digestCardModel(d) {
  if (!d?.week) return null;
  const safe = { ...d, gains: asList(d.gains), drops: asList(d.drops), counts: { fresh: 0, steady: 0, ...(d.counts ?? {}) } };
  const standing = (a) => ({ name: String(a?.name ?? '').trim(), grade: String(a?.grade ?? ''), score: Number(a?.score), own: Boolean(a?.own) });
  const top = asList(d.top).map(standing).filter((a) => a.name).slice(0, 3);
  const gains = asList(d.gains).filter((m) => m?.name && Number(m.change) > 0).sort((a, b) => b.change - a.change || Number(b.score) - Number(a.score));
  const drops = asList(d.drops).filter((m) => m?.name && Number(m.change) < 0).sort((a, b) => a.change - b.change || Number(b.score) - Number(a.score));
  const fresh = asList(d.fresh).map(standing).filter((a) => a.name).sort((a, b) => b.score - a.score);
  const move = (m, dir) => ({
    name: String(m.name).trim(), grade: String(m.grade ?? ''), fromGrade: String(m.fromGrade ?? ''),
    score: Number(m.score), from: Number(m.from), change: Number(m.change), own: Boolean(m.own), dir,
  });
  let moveLabel = 'This week';
  let moves = [];
  if (gains.length) {
    const climbs = gains.slice(0, 3).map((m) => move(m, 'up'));
    if (climbs.length < 3 && drops.length) {
      moveLabel = 'Movers';
      moves = climbs.concat(drops.slice(0, 3 - climbs.length).map((m) => move(m, 'down')));
    } else {
      moveLabel = 'Climbs';
      moves = climbs;
    }
  } else if (drops.length) {
    moveLabel = 'Drops';
    moves = drops.slice(0, 3).map((m) => move(m, 'down'));
  } else if (fresh.length) {
    moveLabel = 'First tests';
    moves = fresh.slice(0, 3).map((a) => ({ ...a, dir: 'new' }));
  }
  const moveStyle = moves[0]?.dir === 'new' ? 'standing' : moves.length ? 'change' : 'quiet';
  const moveNote = moves.length ? '' : (Number(d.counts?.steady) > 0 ? 'Retests held the same score.' : 'Nobody climbed or dropped.');
  const label = weekLabel(safe.week);
  const title = headline(safe);
  const topLine = top.map((a) => `${a.name}${a.own ? ' (our own agent)' : ''} ${a.grade} ${cardScore(a.score)}`.replace(/\s+/g, ' ').trim()).join(', ');
  return {
    week: d.week, weekLabel: label, title,
    alt: `Top movers, week of ${label}: ${title}.${topLine ? ` Pecking Order: ${topLine}.` : ''}`,
    top, topLabel: top.length >= 3 ? 'Top 3' : 'Pecking Order', topNote: top.length ? '' : 'No standings this week.',
    moves, moveLabel, moveNote, moveStyle,
  };
}

// The ready-to-post LinkedIn text. Plain words, short lines, every number from the digest. The organiser posts it by hand.
export function linkedinText(d, { url }) {
  const lines = [`🦜 Agent Parrot top movers: week of ${weekLabel(d.week)}`, '', `${headline(d)}.`, ''];
  const block = (title, items, more) => {
    if (!items.length) return;
    lines.push(title, ...items.map((t) => `• ${t}`));
    if (more > 0) lines.push(`…and ${more} more.`);
    lines.push('');
  };
  block('📈 Climbed', d.gains.slice(0, POST_TOP).map(moveText), d.counts.gains - POST_TOP);
  block('📉 Dropped a feather', d.drops.slice(0, POST_TOP).map(moveText), d.counts.drops - POST_TOP);
  block('🆕 First Polly Test', d.fresh.slice(0, POST_TOP).map((a) => `${a.name}: ${a.grade}, ${a.score}${own(a)}`), d.counts.fresh - POST_TOP);
  if (!d.gains.length && !d.drops.length && d.counts.steady) lines.push(`🔁 ${plural(d.counts.steady, 'agent')} retested, same score as before.`, '');
  if (!d.counts.retested && !d.counts.fresh) lines.push('No new test results this week. Polly is sharpening the red pen.', '');
  const h = d.health;
  if (h?.newlyDownCount) {
    lines.push(`📡 Went quiet: ${plural(h.newlyDownCount, 'listed agent')} that used to answer didn't at the latest health check${h.newlyDownCount <= POST_TOP ? ` (${h.newlyDown.map((a) => a.name).join(', ')})` : ''}.`);
    lines.push('');
  }
  if (h?.backUpCount) lines.push(`✅ Back up: ${plural(h.backUpCount, 'agent')} answering again.`, '');
  if (d.reviews.total) {
    const t = d.reviews.top[0];
    lines.push(`⭐ ${plural(d.reviews.total, 'new member review')}${t ? `. Most reviewed: ${t.name} (${t.avg.toFixed(1)} stars from ${plural(t.count, 'review')})` : ''}.`, '');
  }
  if (d.newListed) lines.push(`🗂️ ${plural(d.newListed, 'new agent')} turned up in the public directories we follow.`, '');
  if (d.top.length) lines.push(`🏆 Top of the Pecking Order: ${d.top.map((a) => `${a.name} (${a.score})`).join(', ')}.`, '');
  lines.push('Every grade comes from real tasks marked by two independent judges. No vibes, just test results.');
  lines.push(`Full digest: ${url}`);
  lines.push('', '#AIagents #AgentParrot');
  return lines.join('\n');
}

// ----- Routes -----

export function digestRoutes({ db, config, adminOnly, now = () => new Date() }) {
  const app = express.Router();
  const urlFor = (week) => `${config.baseUrl.replace(/\/$/, '')}/digest/${week}`;

  app.get('/digest', async (req, res) => {
    const list = await db.digest.list();
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.send(digestArchivePage({ latest: list[0] ? await db.digest.get(list[0].week) : null, list, since: sinceDigest(list[0]?.week, allAgents(), now()) }));
  });

  app.get('/digest/:week', async (req, res) => {
    const week = req.params.week;
    const row = isWeek(week) ? await db.digest.get(week) : null;
    if (!row) return res.status(404).send(pageNotFound());
    const weeks = await db.digest.weeks();
    const i = weeks.indexOf(week); // newest first
    res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.send(digestPage({ d: row.content, newer: weeks[i - 1] ?? null, older: weeks[i + 1] ?? null }));
  });

  const admin = async (res, { notice, preview } = {}) => {
    const list = await db.digest.list();
    const rows = await Promise.all(list.slice(0, 12).map((r) => db.digest.get(r.week)));
    res.set('Cache-Control', 'private, no-store');
    res.send(adminDigestPage({ digests: rows.map((r) => ({ ...r, post: linkedinText(r.content, { url: urlFor(r.week) }) })), notice,
      preview: preview && { d: preview, post: linkedinText(preview, { url: urlFor(preview.week) }) }, nextRun: addWeeks(weekOf(now()), 1) }));
  };
  app.get('/admin/digest', adminOnly, (req, res) => admin(res));
  // Rebuilds last week's digest with today's health checks, and fills in any missing earlier weeks.
  app.post('/admin/digest/build', adminOnly, async (req, res) => {
    const r = await runWeekly({ db, now: now(), force: true });
    await admin(res, { notice: `Built the digest for the week of ${weekLabel(r.week)}.${r.filled.length ? ` Also filled in ${plural(r.filled.length, 'earlier week')}.` : ''}` });
  });
  // The week so far, shown here only and not kept.
  app.post('/admin/digest/preview', adminOnly, async (req, res) => {
    const week = weekOf(now());
    const previous = await db.digest.get(addWeeks(week, -1));
    await admin(res, { preview: await buildDigest({ db, week, live: true, previous: previous?.content }) });
  });

  // Vercel Cron calls this every Monday morning (see vercel.json). Does nothing if last week's digest is already kept.
  app.get('/api/cron/digest', async (req, res) => {
    if (!cronGuard(config, req, res)) return;
    try {
      res.json(await runWeekly({ db, now: now() }));
    } catch (err) {
      console.error('Weekly digest failed:', err);
      res.status(500).json({ error: err.message });
    }
  });

  return app;
}
