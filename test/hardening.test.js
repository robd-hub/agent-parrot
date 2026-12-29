import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { parseCookies } from '../src/session.js';
import { readCursor } from '../src/directory-views.js';

const config = {
  baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: {},
};

async function start() {
  const db = await connect();
  const fetchFn = async () => new Response('nope', { status: 404 });
  const app = createApp({ db, config, fetchFn, getHeadlines: async () => [], writeStories: null, sendEmail: async () => {} });
  const server = app.listen(0);
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

test('a badly encoded cookie is kept as it is, not a crash', () => {
  assert.deepEqual(parseCookies('a=%E0%A4%A; b=ok%20yes; c=100%'), { a: '%E0%A4%A', b: 'ok yes', c: '100%' });
  assert.deepEqual(parseCookies(''), {});
  assert.deepEqual(parseCookies('noequals;d=1'), { d: '1' });
});

test('pages still load when another cookie on the domain has a stray %', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const path of ['/', '/about', '/agents']) {
    const res = await fetch(s.base + path, { headers: { cookie: '_ga=GA1.%E0; ap_session=%' } });
    assert.equal(res.status, 200, path);
  }
});

test('admin forms refuse a POST from a sandboxed frame (Origin: null), even with the password', async (t) => {
  const s = await start();
  t.after(s.close);
  const auth = `Basic ${Buffer.from('admin:pw').toString('base64')}`;
  for (const path of ['/admin/lite', '/ADMIN/lite', '/Admin/Lite']) {
    const res = await fetch(s.base + path, { method: 'POST', redirect: 'manual', headers: { origin: 'null', authorization: auth, 'content-type': 'application/x-www-form-urlencoded' }, body: 'open=1' });
    assert.equal(res.status, 403, path);
  }
  const away = await fetch(`${s.base}/admin/lite`, { method: 'POST', redirect: 'manual', headers: { origin: 'https://evil.example', authorization: auth }, body: '' });
  assert.equal(away.status, 403);
});

test('a listing cursor with an impossible date is ignored instead of reaching the database', () => {
  const c = (k) => Buffer.from(JSON.stringify([k, 'weather', 'mcp', 'io.github.x/y'])).toString('base64url');
  for (const ok of ['2026-12-01 10:00:00.123+00', '2026-12-01T10:00:00Z', '2026-12-01 10:00:00+05:30', 'infinity', '-infinity']) {
    assert.ok(readCursor(c(ok)), ok);
  }
  for (const bad of ['2026-13-45 99:99', '2026-02-31 10:00', '2026-12-01 25:00:00', '2026-00-10 10:00']) {
    assert.equal(readCursor(c(bad)), null, bad);
  }
});

test('/listed with a broken cursor answers a page, not a 500', async (t) => {
  const s = await start();
  t.after(s.close);
  const bad = Buffer.from(JSON.stringify(['2026-02-31 10:00', 'a', 'mcp', 'b'])).toString('base64url');
  const res = await fetch(`${s.base}/listed?after=${bad}`, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605' } });
  assert.notEqual(res.status, 500);
});
