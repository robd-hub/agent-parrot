import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';

// An empty POST used to throw when a handler read req.body.* and req.body was missing.
const config = {
  baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example',
  liteSecret: 'x'.repeat(32), linkedin: {}, google: {}, github: {},
};

async function start() {
  const db = await connect();
  await db.settings.set('lite_open', '1');
  let graderCalls = 0;
  const fetchFn = async () => {
    graderCalls += 1;
    return new Response('nope', { status: 404 });
  };
  const app = createApp({
    db, config, fetchFn, getHeadlines: async () => [], writeStories: null, sendEmail: async () => {},
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, { json = false } = {}) => fetch(base + path, {
    method: 'POST', redirect: 'manual',
    headers: json ? { 'content-type': 'application/json' } : {},
    body: json ? 'null' : undefined,
  });
  return { post, graderCalls: () => graderCalls, close: () => server.close() };
}

test('an empty POST body is a validation error, not a 500', async (t) => {
  const s = await start();
  t.after(s.close);
  const request = await s.post('/request');
  assert.equal(request.status, 400);
  assert.match(await request.text(), /Tell us where to find your agent/);

  const quote = await s.post('/request/quote');
  assert.equal(quote.status, 400);
  const quoted = await quote.json();
  assert.equal(quoted.status, 'invalid');
  assert.equal(quoted.field, 'agent');

  const lite = await s.post('/lite');
  assert.equal(lite.status, 400);
  assert.match(await lite.text(), /Tell Polly where to find the agent/);

  const email = await s.post('/auth/email');
  assert.equal(email.status, 400);
  assert.match(await email.text(), /Please enter a valid email address/);

  const squawk = await s.post('/squawk/subscribe');
  assert.equal(squawk.status, 400);
  assert.match(await squawk.text(), /Please enter a valid email address/);

  assert.equal(s.graderCalls(), 0, 'a blank form is not sent to the grader');

  // JSON null is a body the parser accepts, and it used to crash the same way.
  for (const path of ['/request', '/request/quote', '/lite', '/auth/email', '/squawk/subscribe']) {
    const res = await s.post(path, { json: true });
    assert.equal(res.status, 400, path);
    await res.text();
  }
  assert.equal(s.graderCalls(), 0);
});
