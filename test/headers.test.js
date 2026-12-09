// No X-Powered-By header, and HSTS covers subdomains (9 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/routes.js';
import { connect } from '../src/db.js';

test('no X-Powered-By header, and HSTS covers subdomains (no preload)', async (t) => {
  const db = await connect();
  const app = createApp({ db, config: { baseUrl: 'http://localhost', sessionSecret: 's', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} } });
  const server = app.listen(0);
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/robots.txt`);
  assert.equal(res.headers.get('x-powered-by'), null);
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.disable\('x-powered-by'\)/);
  const hsts = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers
    .flatMap((h) => h.headers).find((h) => h.key === 'Strict-Transport-Security');
  assert.equal(hsts.value, 'max-age=63072000; includeSubDomains');
});
