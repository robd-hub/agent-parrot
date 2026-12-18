import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { buildDigest, digestCardModel, headline } from '../src/digest.js';
import { digestCardSvg, digestCardPath, digestCardVersion, emptyDigestCard, CARD_CACHE } from '../src/share-cards.js';

const config = { baseUrl: 'https://agentparrot.example', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

const run = (date, score, grade) => ({ date: `${date}T09:00:00.000Z`, score, grade, provisional: false });
const AGENTS = [
  { id: 'climber', name: 'Climber', history: [run('2026-11-05', 80, 'B'), run('2026-11-18', 93, 'A')] },
  { id: 'faller', name: 'Faller', history: [run('2026-11-04', 75, 'C'), run('2026-11-17', 61, 'D')] },
  { id: 'steady', name: 'Steady', history: [run('2026-11-04', 88, 'B'), run('2026-11-20', 88, 'B')] },
  { id: 'newbie', name: 'Newbie', ownAgent: true, history: [run('2026-11-16', 98, 'A')] },
  { id: 'old', name: 'Old Timer With A Very Long Name Indeed', history: [run('2026-11-04', 70, 'C')] },
];

const meta = (html, name) => html.match(new RegExp(`${name}="([^"]+)"`))?.[1] ?? '';
const fonts = (svg) => [...svg.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)].map((m) => Number(m[1]));

test('the digest card names the week, the top 3 and the moves, and stays readable', async (t) => {
  const db = await connect();
  t.after(() => db.close());
  const d = await buildDigest({ db, week: '2026-11-16', agents: AGENTS, live: false });
  const model = digestCardModel(d);
  assert.equal(model.title, headline(d));
  assert.equal(model.title, 'Faller drops 14 points');
  assert.equal(model.weekLabel, '16 November 2026');
  assert.equal(model.topLabel, 'Top 3');
  assert.deepEqual(model.top.map((a) => a.name), ['Newbie', 'Climber', 'Steady']);
  assert.equal(model.top[0].own, true);
  assert.equal(model.moveLabel, 'Movers');
  assert.deepEqual(model.moves.map((m) => [m.name, m.dir, m.change]), [['Climber', 'up', 13], ['Faller', 'down', -14]]);
  const svg = digestCardSvg(model, { baseUrl: config.baseUrl });
  assert.match(svg, /WEEK OF 16 NOVEMBER 2026/);
  assert.match(svg, /Faller drops 14 points/);
  assert.match(svg, />Newbie</);
  assert.match(svg, /Our own agent/);
  assert.match(svg, /\+13/);
  assert.match(svg, /-14/);
  assert.match(svg, /80 to 93/);
  assert.match(svg, /75 to 61/);
  assert.match(svg, /Read the digest/);
  assert.match(svg, /agentparrot\.example/);
  assert.doesNotMatch(svg, /NaN|undefined/);
  for (const size of fonts(svg)) assert.ok(size >= 20, `font ${size} stays legible on a small preview`);
  assert.match(digestCardPath(model), /^\/og\/digest\/2026-11-16\.png\?v=[0-9a-f]{10}$/);
  assert.equal(digestCardVersion(model), digestCardVersion(digestCardModel(d)));
  const changed = digestCardModel({ ...d, top: d.top.map((a, i) => (i ? a : { ...a, score: a.score - 1 })) });
  assert.notEqual(digestCardVersion(model), digestCardVersion(changed));
});

test('a week with fewer or no movers still draws a balanced card', async (t) => {
  const db = await connect();
  t.after(() => db.close());
  const one = digestCardModel({
    week: '2026-12-07', gains: [{ name: 'Climber', change: 4, from: 90, score: 94, grade: 'A', fromGrade: 'A' }],
    drops: [], fresh: [], top: [{ name: 'Climber', grade: 'A', score: 94 }], counts: { gains: 1, steady: 0, fresh: 0 },
  });
  assert.equal(one.moveLabel, 'Climbs');
  assert.equal(one.moves.length, 1);
  assert.equal(one.topLabel, 'Pecking Order');
  const oneSvg = digestCardSvg(one);
  assert.match(oneSvg, /CLIMBS/);
  assert.match(oneSvg, /\+4/);
  assert.doesNotMatch(oneSvg, /Nobody climbed/);

  const quiet = digestCardModel({
    week: '2026-11-09', gains: [], drops: [], fresh: [], top: [{ name: 'Steady', grade: 'B', score: 88 }],
    counts: { gains: 0, drops: 0, steady: 2, fresh: 0 },
  });
  assert.equal(quiet.moveStyle, 'quiet');
  assert.equal(quiet.moveLabel, 'This week');
  const quietSvg = digestCardSvg(quiet);
  assert.match(quietSvg, /THIS WEEK/);
  assert.match(quietSvg, /Retests held the same score/);
  assert.match(quietSvg, />Steady</);
  assert.doesNotMatch(quietSvg, /CLIMBS|DROPS/);

  const none = digestCardModel({ week: '2026-10-26', gains: [], drops: [], fresh: [], top: [], counts: {} });
  assert.equal(none.moveStyle, 'quiet');
  const noneSvg = digestCardSvg(none);
  assert.match(noneSvg, /Nobody climbed or dropped/);
  assert.match(noneSvg, /No standings this week/);
  assert.doesNotMatch(noneSvg, /NaN|undefined/);

  const fresh = digestCardModel({
    week: '2026-11-02', gains: [], drops: [], fresh: [{ name: 'Newbie', grade: 'A', score: 98, own: true }],
    top: [{ name: 'Newbie', grade: 'A', score: 98, own: true }], counts: { fresh: 1, steady: 0 },
  });
  assert.equal(fresh.moveLabel, 'First tests');
  assert.match(digestCardSvg(fresh), /FIRST TESTS/);
  assert.match(digestCardSvg(fresh), /Our own agent/);

  const dropsOnly = digestCardModel({
    week: '2026-12-14', gains: [], drops: [{ name: 'Faller', change: -3, from: 80, score: 77, grade: 'C', fromGrade: 'B' }],
    top: [{ name: 'A'.repeat(80), grade: 'A', score: 99 }, { name: 'Climber', grade: 'A', score: 93 }, { name: 'Steady', grade: 'B', score: 88 }],
    counts: { fresh: 0, steady: 0 },
  });
  assert.equal(dropsOnly.moveLabel, 'Drops');
  const dropSvg = digestCardSvg(dropsOnly);
  assert.match(dropSvg, /-3/);
  assert.match(dropSvg, /80 to 77/);
  assert.match(dropSvg, /B to C/);
  assert.match(dropSvg, /\.\.\./);
  assert.ok(!dropSvg.includes('A'.repeat(40)));
  for (const size of fonts(dropSvg)) assert.ok(size >= 20);
});

test('/digest and each week point at their own card, and the picture is a 1200 by 630 PNG', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, fetchFn: async () => { throw new Error('no network in tests'); }, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(async () => { server.close(); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, redirect) => fetch(base + path, { redirect });

  const emptyCard = emptyDigestCard();
  const before = await (await get('/digest')).text();
  assert.equal(meta(before, 'property="og:image" content'), `https://agentparrot.example${emptyCard.path}`);
  assert.equal(meta(before, 'name="twitter:image" content'), `https://agentparrot.example${emptyCard.path}`);
  assert.equal(meta(before, 'property="og:image:width" content'), '1200');
  assert.equal(meta(before, 'property="og:image:height" content'), '630');
  assert.match(meta(before, 'property="og:image:alt" content'), /top movers/i);
  assert.equal(meta(before, 'name="twitter:image:alt" content'), meta(before, 'property="og:image:alt" content'));
  assert.doesNotMatch(before, /\/og\.png/);

  const emptyPng = await get(emptyCard.path);
  assert.equal(emptyPng.status, 200);
  assert.equal(emptyPng.headers.get('content-type'), 'image/png');
  assert.equal(emptyPng.headers.get('cache-control'), CARD_CACHE);
  assert.equal(emptyPng.headers.get('set-cookie'), null);
  const emptyBuf = Buffer.from(await emptyPng.arrayBuffer());
  assert.deepEqual([emptyBuf.readUInt32BE(16), emptyBuf.readUInt32BE(20)], [1200, 630]);
  assert.ok(emptyBuf.length < 300_000);

  const week = await buildDigest({ db, week: '2026-11-16', agents: AGENTS, live: false });
  const older = await buildDigest({ db, week: '2026-11-02', agents: AGENTS, live: false });
  await db.digest.save(week.week, week);
  await db.digest.save(older.week, older);
  const latestPath = digestCardPath(digestCardModel(week));
  const olderPath = digestCardPath(digestCardModel(older));
  assert.notEqual(latestPath, olderPath);

  const archive = await (await get('/digest')).text();
  assert.equal(meta(archive, 'property="og:image" content'), `https://agentparrot.example${latestPath}`);
  assert.equal(meta(archive, 'name="twitter:image" content'), `https://agentparrot.example${latestPath}`);
  assert.match(meta(archive, 'property="og:image:alt" content'), /16 November 2026/);
  assert.match(meta(archive, 'property="og:image:alt" content'), /Newbie \(our own agent\)/);

  const page = await (await get('/digest/2026-11-02')).text();
  assert.equal(meta(page, 'property="og:image" content'), `https://agentparrot.example${olderPath}`);
  assert.equal(meta(page, 'name="twitter:image" content'), `https://agentparrot.example${olderPath}`);

  const png = await get(latestPath);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.equal(png.headers.get('cache-control'), CARD_CACHE);
  assert.equal(png.headers.get('set-cookie'), null);
  const buf = Buffer.from(await png.arrayBuffer());
  assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1200, 630]);
  assert.ok(buf.length < 300_000);

  const missing = await get('/og/digest/2026-11-17.png', 'manual');
  assert.equal(missing.status, 302);
  assert.match(missing.headers.get('location'), /^\/og\.png/);
  const unknown = await get('/og/digest/nope.png', 'manual');
  assert.equal(unknown.status, 302);
});
