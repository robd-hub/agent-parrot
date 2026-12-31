import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const PAGES = { '/game': 'game', '/hire': 'hire', '/methodology': 'methodology', '/squawk': 'squawk', '/get-polly-tested': 'get-polly-tested', '/review': 'review' };

test('each page share image is 1200 by 630 and small enough for link previews', () => {
  for (const name of new Set(Object.values(PAGES))) {
    const buf = readFileSync(new URL(`../public/og/${name}.png`, import.meta.url));
    assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1200, 630], `${name}.png size`);
    assert.ok(buf.length < 300_000, `${name}.png is under 300 KB`);
  }
});

test('main pages share their own image; other pages keep the site image', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, fetchFn: fetch, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(async () => { server.close(); await db.close(); });
  const get = async (path) => (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).text();
  const ogOf = (html) => html.match(/property="og:image" content="([^"]+)"/)?.[1];
  for (const [path, name] of Object.entries(PAGES)) {
    assert.match(ogOf(await get(path)) ?? '', new RegExp(`/og/${name}\\.png\\?v=\\d+$`), `${path} shares ${name}.png`);
  }
  assert.match(ogOf(await get('/about')) ?? '', /\/og\.png\?v=\d+$/);
});
