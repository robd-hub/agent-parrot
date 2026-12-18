import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { readQuestions, checkOrder, formFrom, summaryFrom, payLink, orderKey } from '../src/cost-checks.js';
import { allAgents } from '../src/agents.js';

const baseConfig = {
  baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', adminEmail: 'rob@example.com',
  costCheckLink: 'https://buy.stripe.com/test_cc', linkedin: {}, google: {}, github: { clientId: 'h', clientSecret: 'hs' },
};
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };
const NAMES = { ada: ['Ada', 'Lovelace'], bob: ['Bob', 'Smith'] };
const SECRET_Q = 'What is the VAT on invoice 4471?';
const csv = (n) => `id,question,reference\n${Array.from({ length: n }, (_, i) => `${i + 1},"${i === 0 ? SECRET_Q : `Question ${i + 1}, with a comma`}",yes`).join('\n')}\n`;
const ORDER = { contactEmail: 'ada@example.com', currentModel: 'GPT-5.5', priceIn: '5', priceOut: '25', monthlyVolume: '50000', fileName: 'ada.csv' };
const SUMMARY = {
  verdict: 'Cheap is enough for 9 in 10 of your questions', questions: '20', savedPct: '62', costTheirs: '$4.10 per 100', costCheap: '$1.55 per 100',
  okTheirs: '19 of 20', okCheap: '18 of 20', speedTheirs: '2.1 s', speedCheap: '3.4 s', monthly: '',
};

async function start(configExtra = {}) {
  const db = await connect();
  const mails = [];
  let clock = new Date('2026-12-01T12:00:00Z').getTime();
  const fetchProfile = async (provider, { code }) => ({ id: `github:${code}`, name: NAMES[code].join(' '), given_name: NAMES[code][0], family_name: NAMES[code][1], email: `${code}@example.com`, email_verified: true, github_login: code });
  const sendEmail = async (msg) => mails.push(msg);
  const app = createApp({ db, config: { ...baseConfig, ...configExtra }, fetchProfile, sendEmail, now: () => new Date(clock), getHeadlines: async () => [], writeStories: null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    const jar = new Map();
    const req = async (path, { method = 'GET', form, headers = {} } = {}) => {
      const h = { ...headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
      let body;
      if (form) (h['content-type'] = 'application/x-www-form-urlencoded'), (body = new URLSearchParams(form).toString());
      const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar.set(pair.slice(0, i), pair.slice(i + 1));
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text(), headers: res.headers };
    };
    return { req };
  };
  const member = async (who) => {
    const c = client();
    const go = await c.req('/auth/github');
    await c.req(`/auth/github/callback?code=${who}&state=${new URL(go.location).searchParams.get('state')}`);
    await c.req('/join', { method: 'POST', form: { consent: 'yes', role: 'builder' } });
    return c;
  };
  return { db, mails, client, member, tick: (ms) => (clock += ms), close: () => server.close() };
}

test('questions are read in the same formats as the pilot, and orders are checked', () => {
  assert.equal(readQuestions(csv(3), 'a.csv').questions.length, 3);
  assert.equal(readQuestions(csv(3)).questions[1], 'Question 2, with a comma');
  assert.equal(readQuestions('one\n\ntwo\nthree\n').questions.length, 3);
  assert.deepEqual(readQuestions('first line\nstill first\n---\nsecond').questions, ['first line\nstill first', 'second']);
  assert.equal(readQuestions('{"question":"a"}\n{"question":"b"}', 'q.jsonl').questions.length, 2);
  assert.match(readQuestions('{"question": nope', 'q.jsonl').error, /JSON/);
  assert.match(readQuestions('id,text\n1,hello', 'q.csv').error, /question/);

  assert.ok(checkOrder(formFrom({ ...ORDER, questions: csv(20) })).ok);
  assert.equal(checkOrder(formFrom({ ...ORDER, questions: csv(20), contactEmail: 'nope' })).field, 'contactEmail');
  assert.equal(checkOrder(formFrom({ ...ORDER, questions: csv(20), currentModel: '' })).field, 'currentModel');
  assert.equal(checkOrder(formFrom({ ...ORDER, questions: csv(20), priceIn: 'cheap' })).field, 'priceIn');
  assert.match(checkOrder(formFrom({ ...ORDER, questions: csv(101) })).error, /up to 100/);
  assert.match(checkOrder(formFrom({ ...ORDER, questions: csv(4) })).error, /at least 10/);
  assert.equal(checkOrder(formFrom({ ...ORDER, questions: '' })).field, 'questions');
  // No questions ready: a drafted sample needs a description.
  assert.equal(checkOrder(formFrom({ ...ORDER, questions: '', draftSample: 'yes' })).field, 'whatItDoes');
  assert.ok(checkOrder(formFrom({ ...ORDER, questions: '', draftSample: 'yes', whatItDoes: 'Answers questions about invoices and VAT.' })).ok);

  // The card never shows a saving without the quality and speed, and never says "same quality".
  assert.ok(!summaryFrom(SUMMARY).error);
  assert.ok(summaryFrom({ ...SUMMARY, okCheap: '' }).error);
  assert.ok(summaryFrom({ ...SUMMARY, speedCheap: '' }).error);
  assert.match(summaryFrom({ ...SUMMARY, verdict: 'Same quality, much cheaper' }).error, /same quality/);

  const link = new URL(payLink({ id: 'abc123', contact_email: 'a@b.co', bundle: false }, { costCheckLink: 'https://buy.stripe.com/x' }));
  assert.equal(link.searchParams.get('client_reference_id'), 'abc123');
  assert.equal(link.searchParams.get('prefilled_email'), 'a@b.co');
  assert.equal(payLink({ id: 'abc123', bundle: true }, { costCheckLink: 'https://buy.stripe.com/x' }), null);
});

test('the Cost Check page and the buttons on agent pages', async () => {
  const app = await start();
  try {
    const agent = allAgents()[0];
    const page = (await app.client().req('/cost-check')).text;
    assert.match(page, /\$5\b/);
    assert.match(page, /\$7\.50/);
    assert.match(page, /Sample report/);
    assert.match(page, /never says &quot;same quality&quot;/);
    assert.match((await app.client().req(`/cost-check?ref=${agent.id}`)).text, new RegExp(`For <a href="/agents/${agent.id}">`));
    assert.match((await app.client().req(`/agents/${agent.id}`)).text, new RegExp(`/cost-check\\?ref=${agent.id}`));
    assert.match((await app.client().req('/get-polly-tested')).text, /Cost Check/);
    // The bundle starts on /request (details first), never as a bare tick box on the order form.
    assert.match(page, /href="\/request\?plan=bundle"/);
    assert.doesNotMatch((await app.client().req(`/cost-check?ref=${agent.id}`)).text, /Order both/, 'no bundle for an agent Polly already tested');
    assert.equal((await app.client().req('/cost-check/order?bundle=1')).location, '/request?plan=bundle');
    assert.doesNotMatch((await app.client().req('/cost-check/order')).text, /name="bundle"/);
    // Signed out, the form says no account is needed and can be sent.
    const form = (await app.client().req('/cost-check/order')).text;
    assert.match(form, /No account needed/);
    assert.doesNotMatch(form, /type="submit" disabled/);
  } finally {
    app.close();
  }
});

test('an order stays private, Rob gets the outline, and the card shows only with the builder\'s OK', async () => {
  const app = await start();
  try {
    const agent = allAgents()[0];
    const ada = await member(app, 'ada');
    const bob = await member(app, 'bob');
    // 100 questions is well over the site's usual 10 KB form limit.
    const big = csv(100).replace(/with a comma/g, 'with a comma '.repeat(12));
    assert.ok(big.length > 10_000);
    let r = await ada.req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: big, agentRef: agent.id, shareOk: 'yes', bundle: 'yes' } });
    assert.equal(r.status, 303);
    const orderPath = r.location;
    assert.match(orderPath, /^\/cost-check\/[\w-]+$/);
    const id = orderPath.split('/').pop();
    // A stray bundle tick without saved Polly Test details stays a plain Cost Check.
    assert.equal((await app.db.costChecks.get(id)).bundle, false);

    // Rob's email has the outline and the admin link, never a question. The buyer gets their private link.
    assert.equal(app.mails.length, 2);
    assert.equal(app.mails[0].to, 'rob@example.com');
    assert.equal(app.mails[1].to, 'ada@example.com');
    assert.match(app.mails[1].text, new RegExp(`/cost-check/${id}\\?key=${orderKey('s', id)}`));
    assert.ok(!app.mails[1].text.includes(SECRET_Q));
    assert.match(app.mails[0].text, /Questions: 100/);
    assert.match(app.mails[0].text, new RegExp(`/admin/cost-checks/${id}`));
    assert.ok(!app.mails[0].text.includes(SECRET_Q));

    // Ada sees her order and a pay link that carries the order number. Nobody else can open it.
    const mine = (await ada.req(orderPath)).text;
    assert.match(mine, /Waiting for payment/);
    assert.match(mine, new RegExp(`client_reference_id=${id}`));
    assert.ok(!mine.includes(SECRET_Q));
    assert.equal((await bob.req(orderPath)).status, 404);
    assert.equal((await app.client().req(orderPath)).status, 404);
    assert.match((await ada.req('/me')).text, /Your Cost Checks/);

    // Admin: the list, the exact questions file, and the commands to run.
    assert.equal((await app.client().req('/admin/cost-checks')).status, 401);
    assert.match((await app.client().req('/admin/cost-checks', { headers: admin })).text, new RegExp(id));
    const detail = (await app.client().req(`/admin/cost-checks/${id}`, { headers: admin })).text;
    assert.match(detail, /--dry-run/);
    assert.match(detail, /--monthly 50000/);
    assert.match(detail, /--their-price 5,25/);
    const file = await app.client().req(`/admin/cost-checks/${id}/questions`, { headers: admin });
    assert.equal(file.text, big);
    assert.match(file.headers.get('content-disposition'), new RegExp(`cost-check-${id}\\.csv`));
    assert.equal((await bob.req(`/admin/cost-checks/${id}/questions`)).status, 401);

    // A summary without quality or speed is refused.
    r = await app.client().req(`/admin/cost-checks/${id}/summary`, { method: 'POST', form: { ...SUMMARY, okTheirs: '' }, headers: admin });
    assert.equal(r.status, 400);
    await app.client().req(`/admin/cost-checks/${id}/summary`, { method: 'POST', form: SUMMARY, headers: admin });
    // Not on the agent page until the report is sent.
    assert.ok(!(await app.client().req(`/agents/${agent.id}`)).text.includes('Cost Checked'));
    await app.client().req(`/admin/cost-checks/${id}/status`, { method: 'POST', form: { status: 'delivered', note: '' }, headers: admin });
    let agentPage = (await app.client().req(`/agents/${agent.id}`)).text;
    assert.match(agentPage, /Cost Checked/);
    assert.match(agentPage, /Cheap is enough for 9 in 10/);
    assert.match(agentPage, /18 of 20/);
    assert.match(agentPage, /3\.4 s/);
    assert.ok(!agentPage.includes(SECRET_Q));
    // The grade and score don't move.
    assert.match(agentPage, new RegExp(`<b>${agent.score}</b><span class="rr-of"> / 100</span>`));

    // Ada changes her mind: the card goes.
    await ada.req(`${orderPath}/share`, { method: 'POST', form: {} });
    agentPage = (await app.client().req(`/agents/${agent.id}`)).text;
    assert.ok(!agentPage.includes('Cost Checked'));
    // Bob can't switch it on for her.
    assert.equal((await bob.req(`${orderPath}/share`, { method: 'POST', form: { share: 'yes' } })).status, 404);

    // 30 days on, the questions are gone but the order and summary stay.
    app.tick(31 * 864e5);
    await app.client().req('/admin/cost-checks', { headers: admin });
    assert.equal((await app.client().req(`/admin/cost-checks/${id}/questions`, { headers: admin })).status, 404);
    assert.match((await ada.req(orderPath)).text, /Deleted on/);
    const row = await app.db.costChecks.get(id);
    assert.equal(row.questions, null);
    assert.equal(row.summary.verdict, SUMMARY.verdict);
  } finally {
    app.close();
  }
});

test('order limits: too many questions, and three orders a day', async () => {
  const app = await start({ costCheckLink: undefined });
  try {
    const ada = await member(app, 'ada');
    let r = await ada.req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(120) } });
    assert.equal(r.status, 400);
    assert.match(r.text, /120 questions/);
    for (let i = 0; i < 3; i++) assert.equal((await ada.req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(12) } })).status, 303);
    r = await ada.req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(12) } });
    assert.equal(r.status, 429);
    // Without a Stripe link, the order says Rob will email one.
    const [first] = await app.db.costChecks.mine((await app.db.list())[0].id);
    assert.match((await ada.req(`/cost-check/${first.id}`)).text, /email you a payment link/);
  } finally {
    app.close();
  }
});

test('a visitor can order without signing in; only their browser or emailed link opens it', async () => {
  const app = await start();
  try {
    const agent = allAgents()[0];
    const guest = app.client();
    let r = await guest.req('/cost-check/order', { method: 'POST', form: { ...ORDER, contactEmail: 'cy@example.com', questions: csv(20), agentRef: agent.id, shareOk: 'yes' } });
    assert.equal(r.status, 303);
    const orderPath = r.location;
    const id = orderPath.split('/').pop();
    const row = await app.db.costChecks.get(id);
    assert.equal(row.member_id, null);
    assert.ok(row.visitor_hash && !row.visitor_hash.includes('127.0.0.1'));
    assert.match(app.mails[0].text, /A visitor \(not signed in\)/);
    assert.equal(app.mails[1].to, 'cy@example.com');
    const link = app.mails[1].text.match(/http:\/\/localhost(\/cost-check\/\S+)/)[1];

    // The browser that ordered sees it, with the pay button carrying the order number.
    const page = (await guest.req(orderPath)).text;
    assert.match(page, /Waiting for payment/);
    assert.match(page, new RegExp(`client_reference_id=${id}`));
    assert.match(page, /We emailed the private link/);
    // Anyone else, or a wrong key, gets nothing.
    assert.equal((await app.client().req(orderPath)).status, 404);
    assert.equal((await app.client().req(`${orderPath}?key=nope`)).status, 404);
    assert.equal((await (await app.member('bob')).req(orderPath)).status, 404);
    assert.equal((await app.client().req(`${orderPath}/share`, { method: 'POST', form: { share: 'yes' } })).status, 404);
    // The emailed link works on another device: the key goes into a cookie and out of the address bar.
    const phone = app.client();
    r = await phone.req(link);
    assert.equal(r.status, 303);
    assert.equal(r.location, orderPath);
    assert.match((await phone.req(orderPath)).text, /Waiting for payment/);
    assert.equal((await phone.req(`${orderPath}/share`, { method: 'POST', form: {} })).status, 303);
    assert.equal((await app.db.costChecks.get(id)).share_ok, false);

    // Signing in and opening it moves it to the account, so it shows on /me.
    const ada = await app.member('ada');
    await ada.req(link);
    assert.match((await ada.req(orderPath)).text, /Waiting for payment/);
    assert.equal((await app.db.costChecks.get(id)).member_id, (await app.db.list())[0].id);
    assert.match((await ada.req('/me')).text, /Your Cost Checks/);
    // The emailed link still works signed out after that.
    assert.equal((await app.client().req(link)).status, 303);

    // Three a day from one network address.
    for (let i = 0; i < 2; i++) assert.equal((await app.client().req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(12) } })).status, 303);
    r = await app.client().req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(12) } });
    assert.equal(r.status, 429);
    app.tick(25 * 3600e3);
    assert.equal((await app.client().req('/cost-check/order', { method: 'POST', form: { ...ORDER, questions: csv(12) } })).status, 303);
  } finally {
    app.close();
  }
});

async function member(app, who) {
  return app.member(who);
}
