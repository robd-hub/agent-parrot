import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';

const config = {
  baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' },
  adminEmail: 'admin@example.com',
};
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };

async function start({ sendEmail } = {}) {
  const db = await connect();
  const sent = [];
  const app = createApp({
    db, config,
    getHeadlines: async () => [],
    writeStories: async () => ({ stories: [] }),
    sendEmail: sendEmail === undefined ? async (m) => sent.push(m) : sendEmail,
    fetchProfile: async (provider) => ({ id: `${provider}:42`, name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace', email: 'ada@example.com', email_verified: true }),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = new Map([['ap_js', '1']]);
  const req = async (path, { method = 'GET', form, headers = {} } = {}) => {
    const h = { ...headers, cookie: headers.cookie ?? [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) (h['content-type'] = 'application/x-www-form-urlencoded'), (body = new URLSearchParams(form).toString());
    const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
  return { db, req, sent, close: () => server.close() };
}

const tokenFrom = (msg) => new URL(msg.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');

test('The Squawk page asks for an email, not an account', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.req('/squawk');
  assert.equal(page.status, 200);
  assert.match(page.text, /action="\/squawk\/subscribe"/);
  assert.match(page.text, /name="email"/);
  assert.match(page.text, /Subscribe/);
  assert.doesNotMatch(page.text, /Join<\/a> \(free\) to get it in your inbox/);
  assert.match(page.text, /No account needed/);
});

test('subscribing with an email needs a confirmation click, then the weekly send includes them', async (t) => {
  const s = await start();
  t.after(s.close);

  assert.equal((await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'nope' } })).status, 400);
  assert.match((await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'nope' } })).text, /Please enter a valid email address/);

  const asked = await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'Reader@Example.com' } });
  assert.equal(asked.status, 200);
  assert.match(asked.text, /Check your email/);
  assert.match(asked.text, /reader@example.com/);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].to, 'reader@example.com');
  assert.equal(await s.db.squawk.optinCount(), 0);

  const token = tokenFrom(s.sent[0]);
  const confirm = await s.req(`/squawk/confirm?token=${token}`);
  assert.equal(confirm.status, 200);
  assert.match(confirm.text, /reader@example.com/);
  assert.equal((await s.req('/squawk/confirm', { method: 'POST', form: { token } })).status, 200);
  assert.equal((await s.req('/squawk/confirm', { method: 'POST', form: { token } })).status, 400);

  const row = await s.db.byEmail('reader@example.com');
  assert.equal(row.id, 'email:reader@example.com');
  assert.equal(row.squawk_optin, true);
  assert.equal(row.consent_at, null);
  assert.equal(await s.db.squawk.optinCount(), 1);
  assert.equal(await s.db.count(), 0);

  const again = await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'reader@example.com' } });
  assert.match(again.text, /already on the list/);
  assert.equal(s.sent.length, 1);

  const draft = await s.req('/admin/squawk', { method: 'POST', headers: admin });
  const id = draft.location.split('/').pop();
  await s.req(`/admin/squawk/${id}/send`, { method: 'POST', headers: admin, form: { confirm: 'yes' } });
  const issue = s.sent.find((m) => m.to === 'reader@example.com' && !/Confirm/.test(m.subject));
  assert.ok(issue);
  const unsub = issue.headers['List-Unsubscribe'].slice(1, -1).replace('http://localhost', '');
  assert.equal((await s.req(unsub, { method: 'POST' })).status, 200);
  assert.equal((await s.db.byEmail('reader@example.com')).squawk_optin, false);
});

test('an existing member with that email is opted in on the same row, not a second list', async (t) => {
  const s = await start();
  t.after(s.close);
  const go = await s.req('/auth/github');
  await s.req(`/auth/github/callback?code=a&state=${new URL(go.location).searchParams.get('state')}`);
  await s.req('/join', { method: 'POST', form: { consent: 'yes' } });
  assert.equal((await s.db.get('github:42')).squawk_optin, false);

  await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'ada@example.com' } });
  const token = tokenFrom(s.sent.at(-1));
  await s.req('/squawk/confirm', { method: 'POST', form: { token } });
  assert.equal((await s.db.get('github:42')).squawk_optin, true);
  assert.equal(await s.db.byEmail('ada@example.com').then((m) => m.id), 'github:42');
  assert.equal(await s.db.count(), 1);
});

test('without email sending the page does not pretend to subscribe anyone', async (t) => {
  const s = await start({ sendEmail: null });
  t.after(s.close);
  const page = await s.req('/squawk');
  assert.doesNotMatch(page.text, /action="\/squawk\/subscribe"/);
  const post = await s.req('/squawk/subscribe', { method: 'POST', form: { email: 'reader@example.com' } });
  assert.equal(post.status, 503);
  assert.equal(await s.db.squawk.optinCount(), 0);
});
