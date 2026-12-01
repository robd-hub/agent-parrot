import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { connect, openDb, SCHEMA_VERSION } from '../src/db.js';
import { createApp } from '../src/routes.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

async function serve(db) {
  const server = createApp({ db, config, getHeadlines: async () => [], writeStories: async () => ({ stories: [] }), sendEmail: async () => {} }).listen(0);
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// The hosted database doesn't re-run the table definitions before every first query any more.
test('lazy schema: a fresh database is set up on the first query that needs it, and the version is kept', async () => {
  const lite = new PGlite();
  const sql = [];
  const db = openDb({ query: (t, p) => (sql.push(t), lite.query(t, p)), exec: (t) => (sql.push('SCHEMA'), lite.exec(t)), close: () => lite.close() }, { lazySchema: true });
  assert.equal(await db.count(), 0); // members didn't exist yet: the query fails, the tables are made, it runs again
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await db.settings.get('schema_version'), SCHEMA_VERSION);
  const runs = sql.filter((t) => t === 'SCHEMA').length;
  assert.ok(runs >= 1 && runs <= 2, `schema ran ${runs} times`);

  // A second start against the same, up-to-date database never runs the definitions.
  const again = [];
  const db2 = openDb({ query: (t, p) => (again.push(t), lite.query(t, p)), exec: (t) => (again.push('SCHEMA'), lite.exec(t)), close: () => {} }, { lazySchema: true });
  assert.equal(await db2.count(), 0);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!again.includes('SCHEMA'));
  await lite.close();
});

test('lazy schema: an out-of-date version is brought up to date in the background', async () => {
  const lite = new PGlite();
  const first = openDb({ query: (t, p) => lite.query(t, p), exec: (t) => lite.exec(t), close: () => {} });
  await first.settings.set('schema_version', 'old');
  let runs = 0;
  const db = openDb({ query: (t, p) => lite.query(t, p), exec: (t) => (runs++, lite.exec(t)), close: () => {} }, { lazySchema: true });
  await db.count();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(runs, 1);
  assert.equal(await db.settings.get('schema_version'), SCHEMA_VERSION);
  await lite.close();
});

test('cached counts: kept for cacheMs, forgotten when a sync saves new listings', async () => {
  const lite = new PGlite();
  const db = openDb({ query: (t, p) => lite.query(t, p), exec: (t) => lite.exec(t), close: () => {} }, { cacheMs: 60_000 });
  const row = (id) => ({ source: 'mcp', source_id: id, name: id, keep: true });
  await db.listed.save([row('a')]);
  assert.equal((await db.listed.counts())[0].untested, 1);
  await lite.query("INSERT INTO listed_agents (source, source_id, name) VALUES ('mcp', 'sneaky', 'x')");
  assert.equal((await db.listed.counts())[0].untested, 1, 'still the kept answer');
  await db.listed.save([row('b')]);
  assert.equal((await db.listed.counts())[0].untested, 3);
  await lite.close();
});

test('pages say where their time went (Server-Timing), and fonts come from this site', async () => {
  const db = await connect();
  const app = await serve(db);
  const res = await fetch(`${app.base}/digest`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('server-timing'), /^total;dur=[\d.]+, db;dur=[\d.]+;desc="\d+ queries"/);
  const html = await res.text();
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/);
  for (const [, file] of html.matchAll(/<link rel="preload" href="\/fonts\/([^"]+)"/g)) assert.ok(existsSync(`public/fonts/${file}`), file);
  const css = readFileSync('public/style.css', 'utf8');
  for (const [, file] of css.matchAll(/url\(\/fonts\/([^)]+)\)/g)) assert.ok(existsSync(`public/fonts/${file}`), file);
  app.close();
  await db.close();
});

test('/listed gives the same total without counting again', async () => {
  const db = await connect();
  await db.listed.save([1, 2, 3].map((n) => ({ source: 'mcp', source_id: `com.example/a${n}`, name: `Agent ${n}`, keep: true })));
  const app = await serve(db);
  const html = await (await fetch(`${app.base}/listed`)).text();
  const searched = await (await fetch(`${app.base}/listed?q=Agent`)).text();
  const total = (h) => h.match(/(\d[\d,]*) agents?/)?.[1];
  assert.equal(total(html), '3');
  assert.equal(total(searched), '3');
  app.close();
  await db.close();
});
