import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allVideos, videosFor, pageVideos } from '../src/videos.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {} };

const sample = [
  { id: 'ready', title: 'Ready', places: ['/lite'], file: '/video/r.mp4', poster: '/video/r.jpg', width: 1280, height: 720, seconds: 16.5, transcript: 'Hello <b>' },
  { id: 'waiting', title: 'Waiting', places: ['/lite', '/'], file: null, width: 1280, height: 720 },
];

test('a video only shows once its file is set', () => {
  assert.deepEqual(allVideos(sample).map((v) => v.id), ['ready']);
  assert.deepEqual(videosFor('/', sample), []);
  assert.deepEqual(videosFor('/lite', sample).map((v) => v.id), ['ready']);
});

test('every finished video has its files, a poster and stays small', () => {
  for (const v of allVideos()) {
    for (const f of [v.file, v.poster]) {
      assert.ok(f?.startsWith('/video/'), `${v.id}: ${f}`);
      assert.ok(existsSync(new URL(`../public${f}`, import.meta.url)), `${v.id}: ${f} missing`);
    }
    assert.ok(statSync(new URL(`../public${v.file}`, import.meta.url)).size < 6e6, `${v.id} is over 6 MB`);
    assert.ok(v.title && v.seconds && v.places?.length, v.id);
  }
});

test('videos never autoplay and load nothing but the poster until pressed', () => {
  const html = pageVideos('/lite');
  if (!html) return;
  assert.match(html, /preload="none"/);
  assert.doesNotMatch(html, /autoplay/);
  assert.match(html, /poster="\/video\//);
});

test('pages show their finished videos, and /videos lists them', async (t) => {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], sendEmail: async () => {} }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (p) => (await fetch(base + p)).text();
  const page = await get('/videos');
  for (const v of allVideos()) {
    assert.ok(page.includes(v.file), `/videos lacks ${v.id}`);
    for (const p of v.places) assert.ok((await get(p)).includes(`id="video-${v.id}"`), `${p} lacks ${v.id}`);
  }
  if (allVideos().length) {
    assert.match(page, /"@type":"VideoObject"/);
    assert.match(await get('/sitemap-pages.xml'), /\/videos</);
  }
});

test('the YouTube channel is linked from the footer, /videos and the site JSON-LD', async (t) => {
  const db = await connect();
  const server = createApp({ db, config, getHeadlines: async () => [], sendEmail: async () => {} }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (p) => (await fetch(base + p)).text();
  const channel = 'https://www.youtube.com/@agentparrotwebsite';
  const home = await get('/');
  assert.ok(home.includes(`<a href="${channel}" rel="noopener">YouTube</a>`), 'footer link');
  assert.ok(home.includes(`"sameAs":["${channel}"]`), 'Organization sameAs');
  assert.ok((await get('/videos')).includes(`href="${channel}"`), '/videos link');
});

test('on /lite the form comes first and the video sits under it', async () => {
  const { litePage } = await import('../src/lite-check-views.js');
  const html = litePage({ open: true, member: null, limits: { perAgentDays: 30, perMemberMonth: 3 } });
  if (!html.includes('class="video-slot"')) return;
  assert.ok(html.indexOf('action="/lite"') < html.indexOf('class="video-slot"'), 'the form is above the video');
});
