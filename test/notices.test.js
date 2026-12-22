import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { cleanContact, domainOf, skippedDomain, noticeText, stopUrl, toCsv } from '../src/notices.js';

const SECRET = 'p'.repeat(32);
const baseConfig = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {}, peekBatchSecret: SECRET };
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const ID = 'ai.amigurumi/patterns'; // Peeked Strong on 2026-12-11 in data/batch-peeks.json

async function start(extra = {}) {
  const db = await connect();
  let clock = new Date('2026-12-12T12:00:00Z').getTime();
  const app = createApp({ db, config: { ...baseConfig, ...extra }, fetchFn: async () => new Response('', { status: 404 }), now: () => new Date(clock), getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { method = 'GET', json, form, headers = {} } = {}) => fetch(base + path, {
    method, redirect: 'manual', headers: { ...headers, ...(json ? { 'Content-Type': 'application/json' } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined,
  });
  return { db, call, advance: (days) => { clock += days * 864e5; }, close: () => server.close() };
}

test('contacts: only company role addresses on the server\'s own domain, no .de/.at', () => {
  assert.equal(domainOf('ai.amigurumi/patterns'), 'amigurumi.ai');
  assert.equal(cleanContact({ name: ID, email: 'Hello@amigurumi.ai' }).email, 'hello@amigurumi.ai');
  assert.equal(cleanContact({ name: ID, email: 'jane@amigurumi.ai' }), null, 'a person\'s address is dropped');
  assert.equal(cleanContact({ name: ID, email: 'hello@gmail.com' }), null, 'another domain is dropped');
  assert.equal(cleanContact({ name: ID, email: 'nope', x: 'amigurumi_ai' }).xHandle, 'amigurumi_ai');
  for (const bad of ['en', 'es', 'join', 'api', 'products', 'i']) assert.equal(cleanContact({ name: ID, x: bad }), null, `x.com/${bad} is not an account`);
  assert.equal(skippedDomain('acme.de'), true);
  assert.equal(skippedDomain('acme.com'), false);
});

test('message has the claim link, the opt-out link and the postal address; CSV quotes safely', () => {
  const stop = stopUrl('https://agentparrot.app', 's', 'amigurumi.ai');
  const m = noticeText({ name: 'Patterns', sourceId: ID, peekedOn: '2026-12-11', baseUrl: 'https://agentparrot.app', stop, postal: 'PO Box 1' });
  assert.match(m.body, /claim\?ref=mcp%3Aai\.amigurumi%2Fpatterns&from=notice/);
  assert.ok(m.body.includes(stop) && m.body.includes('PO Box 1') && m.body.includes('not a full grade'));
  assert.match(m.subject, /^Patterns passed Polly's check$/);
  assert.match(m.body, /one of [\d,]+ of the [\d,]+ servers/);
  assert.doesNotMatch(m.body, /\$\d/, 'no price in the first email');
  assert.match(noticeText({ name: 'P', sourceId: ID, peekedOn: 'x', baseUrl: 'https://a', stop, postal: 'Box', totals: null }).body, /marked Peeked Strong\. /);
  assert.equal(toCsv([{ email: 'a@b.c', source_id: 'x', domain: 'b.c', subject: 'Say "hi"', body: 'one,two' }]).split('\n')[1], '"a@b.c","x","b.c","Say ""hi""","one,two"');
});

test('contact finder needs the secret; queue drafts, approve needs a postal address, export marks sent once', async () => {
  const off = await start({ peekBatchSecret: undefined });
  assert.equal((await off.call('/api/notice-contacts', { method: 'POST', json: { contacts: [] } })).status, 503);
  off.close();

  const s = await start();
  try {
    assert.equal((await s.call('/api/notice-contacts', { method: 'POST', json: { contacts: [] }, headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const saved = await (await s.call('/api/notice-contacts', { method: 'POST', json: { contacts: [{ name: ID, email: 'hello@amigurumi.ai', foundOn: 'https://amigurumi.ai/contact' }, { name: ID, email: 'bob@x.com' }] }, headers: { Authorization: `Bearer ${SECRET}` } })).json();
    assert.deepEqual(saved, { saved: 1, skipped: 1, checked: 0 });
    assert.equal((await s.call('/api/notice-contacts/checked')).status, 401);
    const marked = await (await s.call('/api/notice-contacts', { method: 'POST', json: { contacts: [], checked: ['ai.nothing/here', 'bad id', 5] }, headers: { Authorization: `Bearer ${SECRET}` } })).json();
    assert.equal(marked.checked, 1, 'only registry names are kept');
    const checked = await (await s.call('/api/notice-contacts/checked', { headers: { Authorization: `Bearer ${SECRET}` } })).json();
    assert.deepEqual(checked.ids.sort(), [ID, 'ai.nothing/here'].sort(), 'servers with a contact count as checked too');

    await s.db.notices.saveContacts([cleanContact({ name: ID, email: 'hello@amigurumi.ai', x: 'amigurumi_ai', foundOn: 'https://amigurumi.ai/' })]);
    assert.equal((await s.call('/admin/notices/x.csv')).status, 401);
    const xcsv = await (await s.call('/admin/notices/x.csv', { headers: admin })).text();
    assert.match(xcsv, /^x_handle,server,name,has_email,listing\n"@amigurumi_ai","ai\.amigurumi\/patterns",.*"yes",".*\/listed\/mcp\/ai\.amigurumi\/patterns"/);
    assert.equal((await s.call('/admin/notices')).status, 401);
    const page = await (await s.call('/admin/notices', { headers: admin })).text();
    assert.match(page, /Nothing is sent from here/);
    assert.match(page, /hello@amigurumi\.ai/);
    assert.match(page, /No postal address set/);

    const blocked = await s.call('/admin/notices', { method: 'POST', form: { approve: ID }, headers: admin });
    assert.equal(blocked.headers.get('location'), '/admin/notices?done=postal');
    assert.equal((await s.db.notices.forSources([ID])).length, 0);
  } finally { s.close(); }
});

test('approve, export once, opt-out is signed and saved', async () => {
  const s = await start({ noticePostalAddress: 'PO Box 1, Somewhere' });
  try {
    await s.db.notices.saveContacts([cleanContact({ name: ID, email: 'hello@amigurumi.ai' })]);
    await s.call('/admin/notices', { method: 'POST', form: { approve: ID }, headers: admin });
    const csv = await (await s.call('/admin/notices/export', { method: 'POST', form: { kind: 'first' }, headers: admin })).text();
    assert.match(csv, /hello@amigurumi\.ai/);
    assert.match(csv, /PO Box 1, Somewhere/);
    assert.doesNotMatch(await (await s.call('/admin/notices/export', { method: 'POST', form: { kind: 'first' }, headers: admin })).text(), /amigurumi/, 'never exported twice');
    assert.doesNotMatch(await (await s.call('/admin/notices', { headers: admin })).text(), /name="approve" value="ai\.amigurumi/, 'no second first message');

    const rows = await s.db.notices.forSources([ID]);
    assert.equal(rows[0].status, 'sent');

    // Opt-out: bad signature refused, good one saves the domain.
    assert.equal((await s.call('/notices/stop?d=amigurumi.ai&t=bad')).status, 400);
    const url = new URL(stopUrl('http://localhost', 's', 'amigurumi.ai'));
    assert.equal((await s.call(url.pathname + url.search)).status, 200);
    const done = await s.call('/notices/stop', { method: 'POST', form: { d: 'amigurumi.ai', t: url.searchParams.get('t'), level: 'nopeek' } });
    assert.equal(done.status, 303);
    assert.deepEqual((await s.db.notices.suppressed()).map((r) => [r.key, r.level]), [['amigurumi.ai', 'nopeek']]);
    const admin2 = await (await s.call('/admin/notices', { headers: admin })).text();
    assert.match(admin2, /stop Peeking too/);
  } finally { s.close(); }
});
