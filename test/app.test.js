import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { roundsFor, gameNumber, poolSize, ROUNDS_PER_DAY } from '../src/game.js';
import { peckingOrder, allAgents } from '../src/agents.js';
import { writeStories } from '../src/hallucination.js';

const config = {
  baseUrl: 'http://localhost', sessionSecret: 'test-secret', adminPassword: 'pw', graderUrl: 'https://grader.example',
  linkedin: {}, google: { clientId: 'g', clientSecret: 'gs' }, github: { clientId: 'h', clientSecret: 'hs' },
  adminEmail: 'admin@example.com',
};
const admin = { Authorization: `Basic ${Buffer.from('rob:pw').toString('base64')}` };

async function start(overrides = {}) {
  const db = await connect();
  const sent = [];
  const app = createApp({
    db, config: { ...config, ...overrides.config },
    getHeadlines: async () => [
      { title: 'Lab launches agent that books meetings', link: 'https://news.example/1', source: 'News', summary: 'An agent.', date: new Date() },
      { title: 'New coding assistant ships', link: 'https://news.example/2', source: 'News', summary: 'Code.', date: new Date(Date.now() - 864e5) },
    ],
    writeStories: async () => ({ stories: [
      { pick: 1, headline: 'Agent books 400 meetings with itself', body: 'Para one.\n\nPara two.', agent: 'wikipedia-mcp-faceabot' },
      { pick: 2, headline: 'Coding assistant refactors the office plant', body: 'It was fine.', agent: 'not-a-real-agent' },
    ] }),
    sendEmail: async (m) => sent.push(m),
    fetchProfile: async (provider) => ({ id: `${provider}:42`, name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace', email: 'ada@example.com', email_verified: true }),
    ...overrides.routes,
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = new Map([['ap_js', '1']]); // a browser that runs JavaScript (src/crawlers.js)
  const req = async (path, { method = 'GET', form, headers = {}, json } = {}) => {
    const h = { ...headers, cookie: headers.cookie ?? [...jar].map(([k, v]) => `${k}=${v}`).join("; ") };
    let body;
    if (form) (h['content-type'] = 'application/x-www-form-urlencoded'), (body = new URLSearchParams(form).toString());
    if (json) (h['content-type'] = 'application/json'), (body = JSON.stringify(json));
    const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { status: res.status, location: res.headers.get('location'), headers: res.headers, text: await res.text() };
  };
  return { db, req, sent, close: () => server.close() };
}

test('public pages load', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const p of ['/', '/agents', '/agents/cloudflare-docs-mcp', '/agents?view=cards', '/agents?category=writing', '/news', '/game', '/articles',
    '/articles/how-the-polly-test-works', '/articles/why-trust-a-polly-grade', '/get-polly-tested', '/signin', '/signup', '/privacy', '/squawk', '/sitemap.xml', '/robots.txt']) {
    assert.equal((await s.req(p)).status, 200, p);
  }
  assert.equal((await s.req('/agents/nope')).status, 404);
  assert.equal((await s.req('/articles/nope')).status, 404);
});

test('light and dark mode, with a toggle in the top bar', async (t) => {
  const { req, close } = await start();
  t.after(close);
  const css = await req('/style.css');
  assert.match(css.text, /:root\[data-theme="dark"\]/);
  assert.match(css.text, /color-scheme: dark/);
  assert.equal((await req('/theme.js')).status, 200);
  const home = await req('/');
  assert.match(home.text, /data-theme-toggle/);
  assert.match(home.text, /localStorage\.getItem\('theme'\)/);
  // Light unless someone picks dark: the device's dark setting doesn't switch it.
  assert.doesNotMatch(home.text, /prefers-color-scheme/);
});

test('the menu moves to its own row before it runs out of room (no cut-off items on laptops)', async (t) => {
  const { req, close } = await start();
  t.after(close);
  const css = (await req('/style.css')).text;
  // The full menu needs about 1240px beside the logo and buttons; a tighter menu (and Polly's head for the logo) down to 1001px, then it must wrap, not clip.
  assert.match((await req('/')).text, /<nav aria-label="Main">.*href="\/articles">Articles<\/a>/s);
  // Links sit in the middle between the logo and the buttons.
  assert.match(css, /\.topbar nav \{[^}]*margin: 0 auto;/);
  assert.match(css, /@media \(max-width: 1000px\) \{\s*\.topbar-inner \{ flex-wrap: wrap;/);
});

test('/login and /register redirect to the real sign-in pages and keep the query', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const [from, to] of [['/login', '/signin'], ['/register', '/signup']]) {
    const plain = await s.req(from);
    assert.equal(plain.status, 301, from);
    assert.equal(plain.location, to, from);
    const next = await s.req(`${from}?next=%2Fagents%2Fcloudflare-docs-mcp`);
    assert.equal(next.status, 301, from);
    assert.equal(next.location, `${to}?next=%2Fagents%2Fcloudflare-docs-mcp`, from);
  }
});

test('signed out, the top bar has Sign in and Sign up; each page links to the other', async (t) => {
  const { req, close } = await start();
  t.after(close);
  const home = await req('/');
  assert.match(home.text, /href="\/signin"[^>]*>Sign in</);
  assert.match(home.text, /href="\/signup"[^>]*>Sign up</);
  const signup = await req('/signup');
  assert.equal(signup.status, 200);
  assert.match(signup.text, /<h1>Join the flock<\/h1>/);
  assert.doesNotMatch(signup.text, /Already a member\?/); // any button signs you in or up, so no switch link
  const signin = await req('/signin');
  assert.match(signin.text, /<h1>Sign in to Agent Parrot<\/h1>/);
  assert.match(signin.text, /New here\? Any of these also creates your free account/);
  assert.doesNotMatch(signin.text, /Sign up free/);
});

test('the home page leads with every agent in a ranked table, filterable by category', async (t) => {
  const { req, close } = await start();
  t.after(close);
  const home = await req('/');
  assert.equal(home.status, 200);
  for (const a of allAgents()) assert.ok(home.text.includes(`href="/agents/${a.id}"`), a.id);
  assert.match(home.text, /class="agent-table"/);
  assert.match(home.text, /Polly gives agents real work, and two independent judges score every answer\./);
  assert.match(home.text, /the independent judges on Reppo score it too/);
  const one = peckingOrder().find((a) => a.category === 'assistants');
  const assistants = await req('/?category=assistants');
  assert.ok(assistants.text.includes(`href="/agents/${one.id}"`));
  // No tested agent is in Writing now, so its table lists none of the ranked agents.
  const writing = await req('/?category=writing');
  assert.equal(writing.status, 200);
  const notWriting = allAgents().find((a) => a.category !== 'writing' && a.honesty !== 'failed' && !peckingOrder().slice(0, 3).some((x) => x.id === a.id));
  assert.ok(!writing.text.includes(`<td><a href="/agents/${notWriting.id}"`));
  assert.ok(home.text.includes('href="https://cheapfirst.designimp.com/?ref=parrot"'), 'From the makers links Cheap First');
  assert.ok((await req('/agents/cheap-first')).text.includes('Visit the agent'));
  const odd = await req('/?category=%3Cscript%3E');
  assert.equal(odd.status, 200);
});

test('every agent page and article link points at a real agent', async (t) => {
  const s = await start();
  t.after(s.close);
  const ids = new Set(allAgents().map((a) => a.id));
  for (const p of ['/articles/we-tested-33-agents', '/articles/ask-it-something-it-cant-know', '/articles/agents-that-wont-stop-talking',
    '/articles/the-plain-assistant-beat-the-research-agents']) {
    for (const [, id] of (await s.req(p)).text.matchAll(/href="\/agents\/([a-z0-9-]+)"/g)) assert.ok(ids.has(id), `${p} links to ${id}`);
  }
});

test('the job chains article is listed and links to pages that exist', async (t) => {
  const s = await start();
  t.after(s.close);
  const slug = 'a-chain-of-agents-is-only-as-good-as-its-weakest-link';
  assert.ok((await s.req('/articles')).text.includes(`href="/articles/${slug}"`), 'listed on /articles');
  const page = await s.req(`/articles/${slug}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /held back by step 4/);
  assert.match(page.text, /agents and scores are made up/);
  for (const href of ['/hire', '/methodology', '/get-polly-tested', '/peek', '/request']) {
    assert.ok(page.text.includes(`href="${href}"`), `links ${href}`);
    assert.notEqual((await s.req(href)).status, 404, `${href} exists`);
  }
});

test('the "who checked the work" article is listed, cites its sources and points at Polly Check', async (t) => {
  const s = await start();
  t.after(s.close);
  const slug = 'who-checked-the-work';
  assert.ok((await s.req('/articles')).text.includes(`href="/articles/${slug}"`), 'listed on /articles');
  const page = await s.req(`/articles/${slug}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Not one of the 30 used an independent checker/);
  assert.match(page.text, /small sample from six months ago/);
  for (const x of ['https://www.blokz.dev/articles/evaluator-gap-agent-commerce', 'https://llm4agents.com/blog/erc-8004-registries-onchain-audit', 'https://settled.tools/venues/virtuals-acp']) {
    assert.ok(page.text.includes(`href="${x}"`), `cites ${x}`);
  }
  for (const href of ['/check', '/methodology', '/hire', '/get-polly-tested', '/articles/the-agent-economy-is-full-of-fake-numbers']) {
    assert.ok(page.text.includes(`href="${href}"`), `links ${href}`);
    assert.notEqual((await s.req(href)).status, 404, `${href} exists`);
  }
});

test('the make.fun article is listed, dates its figures and cites make.fun', async (t) => {
  const s = await start();
  t.after(s.close);
  const slug = 'two-million-agents-or-two-million-entries';
  assert.ok((await s.req('/articles')).text.includes(`href="/articles/${slug}"`), 'listed on /articles');
  const page = await s.req(`/articles/${slug}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /2 December 2026/);
  for (const x of ['https://make.fun/rankings', 'https://make.fun/api/competitions/token-radar-01', 'https://make.fun/api/activity/stats']) {
    assert.ok(page.text.includes(`href="${x}"`), `cites ${x}`);
  }
  for (const href of ['/methodology', '/hire', '/peek', '/get-polly-tested', '/articles/the-agent-economy-is-full-of-fake-numbers']) {
    assert.ok(page.text.includes(`href="${href}"`), `links ${href}`);
    assert.notEqual((await s.req(href)).status, 404, `${href} exists`);
  }
});

test('the launch story is pinned, linked from home and footer, and cites its sources', async (t) => {
  const s = await start({ config: { contactEmail: 'hello@example.com' } });
  t.after(s.close);
  const href = 'href="/articles/the-agent-economy-is-full-of-fake-numbers"';
  const home = await s.req('/');
  assert.ok(home.text.includes(`article-card" ${href}`) || home.text.includes(href), 'home page articles');
  assert.ok((await s.req('/privacy')).text.includes(`${href}>Our launch story</a>`), 'footer link on every page');
  const list = (await s.req('/articles')).text;
  assert.ok(list.indexOf('article-card pinned') < list.indexOf('href="/articles/why-trust-a-polly-grade"'), 'pinned first on /articles');
  const page = await s.req('/articles/the-agent-economy-is-full-of-fake-numbers');
  assert.equal(page.status, 200);
  for (const x of ['trmlabs.com', 'chainward.ai/decodes/virtuals-top-dog', 'alphaxiv.org', '8004scan.io', 'coingecko-unveils-exchange-trust-score']) {
    assert.ok(page.text.includes(`<a href="https://${x}`) || page.text.includes(x), `cites ${x}`);
  }
  const ld = JSON.stringify([...page.text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]));
  assert.ok(ld.includes('citation') && ld.includes('trmlabs.com'), 'sources in structured data');
  assert.ok(page.text.includes('mailto:hello@example.com?subject='), 'corrections line');
  assert.ok(!page.text.includes('rel="noopener noreferrer"') || page.text.includes('target="_blank" rel="noopener noreferrer"'));
  assert.ok((await s.req('/sitemap-pages.xml')).text.includes('/articles/the-agent-economy-is-full-of-fake-numbers'));
});

test('the Pecking Order shares places on ties and is sorted', () => {
  const rows = peckingOrder().filter((a) => a.place !== null); // our own agents follow, unranked
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].score <= rows[i - 1].score);
    if (rows[i].score === rows[i - 1].score) assert.equal(rows[i].place, rows[i - 1].place);
  }
  assert.ok(peckingOrder('writing').every((a) => a.category === 'writing'));
});

test('the game gives the same three rounds to everyone each day, with the answer on either side', () => {
  const a = roundsFor('2026-11-21');
  assert.equal(a.length, ROUNDS_PER_DAY);
  assert.deepEqual(a, roundsFor('2026-11-21'));
  assert.equal(gameNumber('2026-11-20'), 1);
  for (const r of a) assert.ok([0, 1].includes(r.wrong) && r.answers.length === 2);
  // No round repeats within a cycle.
  const perCycle = Math.floor(poolSize() / ROUNDS_PER_DAY);
  const seen = new Set();
  for (let d = 0; d < perCycle; d++) {
    const day = new Date(Date.parse('2026-11-20T00:00:00Z') + d * 864e5).toISOString().slice(0, 10);
    for (const r of roundsFor(day)) assert.ok(!seen.has(r.id), r.id), seen.add(r.id);
  }
});

test('the game page cannot be broken out of by answer text', async (t) => {
  const s = await start();
  t.after(s.close);
  const html = (await s.req('/game')).text;
  const json = html.match(/<script type="application\/json" id="game-data">([\s\S]*?)<\/script>/)[1];
  assert.ok(!json.includes('<'));
  assert.equal(JSON.parse(json).rounds.length, ROUNDS_PER_DAY);
});

test('satire only keeps known agents for the Polly box', async () => {
  const stories = await writeStories({
    candidates: [{ title: 'a', link: 'https://x/1', source: 'S' }, { title: 'b', link: 'https://x/2', source: 'S' }],
    agents: [{ id: 'cloudflare-docs-mcp', name: 'Coder', description: 'codes' }],
    write: async () => ({ stories: [{ pick: 1, headline: 'H1', body: 'B1', agent: 'cloudflare-docs-mcp' }, { pick: 2, headline: 'H2', body: 'B2', agent: 'made-up' }, { pick: 2, headline: 'dup', body: 'x', agent: '' }] }),
  });
  assert.equal(stories.length, 2);
  assert.equal(stories[0].agent_id, 'cloudflare-docs-mcp');
  assert.equal(stories[1].agent_id, null);
});

test('the daily run starts paused, then writes stories with a Polly box once resumed', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.deepEqual(JSON.parse((await s.req('/api/cron/hallucination')).text), { paused: true, created: 0 });
  assert.equal((await s.req('/admin/news/resume', { method: 'POST', headers: admin })).status, 303);
  assert.equal(JSON.parse((await s.req('/api/cron/hallucination')).text).created, 2);
  // A second call the same day writes nothing.
  assert.equal(JSON.parse((await s.req('/api/cron/hallucination')).text).created, 0);
  const news = (await s.req('/news')).text;
  assert.match(news, /Agent books 400 meetings with itself/);
  assert.match(news, /class="polly-box"[\s\S]*Wikipedia MCP/);
  const [story] = await s.db.stories.latest();
  await s.req(`/admin/news/${story.id}/hide`, { method: 'POST', headers: admin });
  assert.doesNotMatch((await s.req('/news')).text, /400 meetings/);
});

test('the Daily Hallucination is split by day, newest first', async (t) => {
  const s = await start();
  t.after(s.close);
  // Before any stories: the real headlines, under Today and Yesterday.
  let news = (await s.req('/news')).text;
  assert.match(news, /class="day-heading"><span>Today<\/span>[\s\S]*books meetings[\s\S]*<span>Yesterday<\/span>[\s\S]*coding assistant ships/);
  // With stories from two days, each day gets its own heading.
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await s.db.stories.replaceDay(yesterday, [{ headline: 'Old parrot news', body: 'Squawk.', source: 'News', source_title: 'T', source_link: 'https://news.example/old' }]);
  await s.req('/admin/news/resume', { method: 'POST', headers: admin });
  await s.req('/api/cron/hallucination');
  news = (await s.req('/news')).text;
  assert.match(news, /<span>Today<\/span>[\s\S]*400 meetings[\s\S]*<span>Yesterday<\/span>[\s\S]*Old parrot news/);
});

test('admin pages need the password', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const p of ['/admin', '/admin/news', '/admin/squawk', '/admin/listings']) {
    assert.equal((await s.req(p)).status, 401, p);
    assert.equal((await s.req(p, { headers: admin })).status, 200, p);
  }
});

test('sign in with GitHub, join, keep a streak, invite, then remove yourself', async (t) => {
  const s = await start();
  t.after(s.close);
  const go = await s.req('/auth/github');
  assert.equal(go.status, 302);
  assert.match(go.location, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  const state = new URL(go.location).searchParams.get('state');
  assert.equal((await s.req(`/auth/github/callback?code=abc&state=wrong`)).status, 400);
  const back = await s.req(`/auth/github/callback?code=abc&state=${state}`);
  assert.equal(back.location, '/join');
  assert.equal((await s.req('/join', { method: 'POST', form: { role: 'builder' } })).status, 400); // no consent
  const done = await s.req('/join', { method: 'POST', form: { role: 'builder', squawk: 'yes', consent: 'yes' } });
  assert.equal(done.location, '/me');
  const member = await s.db.get('github:42');
  assert.equal(member.role, 'builder');
  assert.equal(member.squawk_optin, true);
  assert.equal(member.member_number, 1);
  const me = await s.req('/me');
  assert.match(me.text, /Founding member #1/);
  const res = JSON.parse((await s.req('/api/game', { method: 'POST', json: { correct: 2 } })).text);
  assert.equal(res.streak, 1);
  assert.equal((await s.req('/api/game', { method: 'POST', json: { correct: 9 } })).status, 400);
  // Signing in with Google using the same verified email lands on the same account.
  const g = await s.req('/auth/google');
  const gState = new URL(g.location).searchParams.get('state');
  assert.equal((await s.req(`/auth/google/callback?code=x&state=${gState}`)).location, '/me');
  assert.equal(await s.db.count(), 1);
  assert.equal((await s.req('/remove', { method: 'POST' })).status, 200);
  assert.equal(await s.db.count(), 0);
});

test('signing in from an agent page brings you back to it, after joining if you are new', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.req('/signin?next=%2Fclaim%3Fref%3Dcloudflare-docs-mcp');
  const go = await s.req('/auth/github');
  const state = new URL(go.location).searchParams.get('state');
  assert.equal((await s.req(`/auth/github/callback?code=abc&state=${state}`)).location, '/join');
  const me = await s.req('/me');
  assert.equal(me.location, '/join');
  assert.equal((await s.req('/join', { method: 'POST', form: { consent: 'yes' } })).location, '/claim?ref=cloudflare-docs-mcp');
  // Used once: the next sign-in goes to the perch as usual.
  const again = await s.req('/auth/google');
  const gState = new URL(again.location).searchParams.get('state');
  assert.equal((await s.req(`/auth/google/callback?code=x&state=${gState}`)).location, '/me');
  // A perch with no claimed agent shows a builder where to start.
  assert.match((await s.req('/me')).text, /Built an agent\?/);
  // Only paths on this site are followed.
  for (const bad of ['https://evil.example/', '//evil.example', '/\\evil.example']) {
    await s.req(`/signin?next=${encodeURIComponent(bad)}`);
  }
  assert.equal((await s.req('/signin?next=%2F%2Fevil.example')).location, '/me');
});

test('?next= is kept through sign-up and refused when it is not a path on this site', async (t) => {
  const s = await start();
  t.after(s.close);
  const claim = '/claim?ref=mcp:io.github.ada/weather';
  const signup = await s.req(`/signup?next=${encodeURIComponent(claim)}`);
  assert.equal(signup.status, 200);
  assert.match(signup.text, new RegExp(`href="/auth/github\\?next=${encodeURIComponent(claim).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  const go = await s.req(`/auth/github?next=${encodeURIComponent(claim)}`);
  const state = new URL(go.location).searchParams.get('state');
  assert.equal((await s.req(`/auth/github/callback?code=abc&state=${state}`)).location, '/join');
  assert.equal((await s.req('/join', { method: 'POST', form: { consent: 'yes' } })).location, claim);

  const fresh = await start();
  t.after(fresh.close);
  for (const bad of ['https://evil.example/', '//evil.example', '/\\evil.example', '/signin', 'claim']) {
    const page = await fresh.req(`/signin?next=${encodeURIComponent(bad)}`);
    assert.equal(page.status, 200, bad);
    assert.doesNotMatch(page.text, /next=/, bad);
  }
  const goBad = await fresh.req('/auth/github?next=%2F%2Fevil.example');
  const badState = new URL(goBad.location).searchParams.get('state');
  assert.equal((await fresh.req(`/auth/github/callback?code=abc&state=${badState}`)).location, '/join');
  assert.equal((await fresh.req('/join', { method: 'POST', form: { consent: 'yes' } })).location, '/me');
});

test('one person signing in two ways gets one account', async () => {
  const db = await connect();
  const a = await db.recordLogin({ id: 'github:1', name: 'Ada', email: 'ada@example.com', email_verified: true });
  const b = await db.recordLogin({ id: 'google:9', name: 'Ada L', email: 'ADA@example.com', email_verified: true });
  assert.equal(a, 'github:1');
  assert.equal(b, 'github:1');
  assert.equal(await db.memberForEmail('ada@example.com'), 'github:1');
  assert.equal(await db.memberForEmail('new@example.com'), 'email:new@example.com');
});

test('sign in by email: link, confirm, name required for email members', async (t) => {
  const s = await start();
  t.after(s.close);
  // Email is one more matching button on the sign-in page; the address is asked for on its own short page.
  const signin = (await s.req('/signin')).text;
  assert.match(signin, /class="btn-provider btn-email" href="\/auth\/email"[^>]*>.*Continue with email/s);
  assert.doesNotMatch(signin, /class="email-login"/);
  assert.match((await s.req('/auth/email')).text, /class="email-login"/);
  assert.equal((await s.req('/auth/email', { method: 'POST', form: { email: 'nope' } })).status, 400);
  await s.req('/auth/email', { method: 'POST', form: { email: 'bob@example.com' } });
  const token = new URL(s.sent[0].text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  assert.match((await s.req(`/auth/email/verify?token=${token}`)).text, /Sign me in/);
  assert.equal((await s.req('/auth/email/verify', { method: 'POST', form: { token } })).location, '/join');
  assert.equal((await s.req('/auth/email/verify', { method: 'POST', form: { token } })).status, 400); // used up
  assert.equal((await s.req('/join', { method: 'POST', form: { consent: 'yes' } })).status, 400);
  assert.equal((await s.req('/join', { method: 'POST', form: { name: 'Bob Smith', consent: 'yes' } })).location, '/me');
  assert.equal((await s.db.get('email:bob@example.com')).first_name, 'Bob');
});

test('email sign-in keeps ?next= and returns to the claim page', async (t) => {
  const s = await start();
  t.after(s.close);
  const claim = '/claim?ref=cloudflare-docs-mcp';
  await s.req(`/signin?next=${encodeURIComponent(claim)}`);
  const email = await s.req(`/auth/email?next=${encodeURIComponent(claim)}`);
  assert.match(email.text, new RegExp(`href="/signin\\?next=${encodeURIComponent(claim).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  await s.req('/auth/email', { method: 'POST', form: { email: 'pat@example.com' } });
  const token = new URL(s.sent[0].text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  assert.equal((await s.req('/auth/email/verify', { method: 'POST', form: { token } })).location, '/join');
  assert.equal((await s.req('/join', { method: 'POST', form: { name: 'Pat Lee', consent: 'yes' } })).location, claim);
});

test('suggesting an agent needs a member, then the organiser lists it', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.req('/agents/suggest', { method: 'POST', form: { name: 'X', url: 'https://x.example' } })).location, '/signin');
  const go = await s.req('/auth/github');
  await s.req(`/auth/github/callback?code=a&state=${new URL(go.location).searchParams.get('state')}`);
  await s.req('/join', { method: 'POST', form: { consent: 'yes' } });
  assert.equal((await s.req('/agents/suggest', { method: 'POST', form: { name: 'X', url: 'ftp://bad' } })).status, 400);
  assert.equal((await s.req('/agents/suggest', { method: 'POST', form: { name: 'Mystery Agent', url: 'https://mystery.example', category: 'research' } })).status, 303);
  assert.doesNotMatch((await s.req('/agents')).text, /Mystery Agent/);
  const [l] = await s.db.listings.all();
  await s.req(`/admin/listings/${l.id}/list`, { method: 'POST', headers: admin });
  assert.match((await s.req('/agents')).text, /More agents members suggested[\s\S]*Mystery Agent/);
});

test('forms from another site are refused', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.req('/logout', { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403);
});

test('The Squawk: draft, test send, send once, unsubscribe', async (t) => {
  const s = await start();
  t.after(s.close);
  const go = await s.req('/auth/github');
  await s.req(`/auth/github/callback?code=a&state=${new URL(go.location).searchParams.get('state')}`);
  await s.req('/join', { method: 'POST', form: { consent: 'yes', squawk: 'yes' } });
  const draft = await s.req('/admin/squawk', { method: 'POST', headers: admin });
  const id = draft.location.split('/').pop();
  assert.match((await s.req(`/admin/squawk/${id}`, { headers: admin })).text, /The Pecking Order this week/);
  await s.req(`/admin/squawk/${id}/test`, { method: 'POST', headers: admin });
  assert.match(s.sent.at(-1).subject, /^\[TEST\]/);
  await s.req(`/admin/squawk/${id}/send`, { method: 'POST', headers: admin, form: { confirm: 'yes' } });
  await s.req(`/admin/squawk/${id}/send`, { method: 'POST', headers: admin, form: { confirm: 'yes' } });
  const real = s.sent.filter((m) => m.to === 'ada@example.com');
  assert.equal(real.length, 1);
  const unsub = real[0].headers['List-Unsubscribe'].slice(1, -1).replace('http://localhost', '');
  assert.equal((await s.req(unsub, { method: 'POST' })).status, 200);
  assert.equal((await s.db.get('github:42')).squawk_optin, false);
  assert.equal((await s.req(`/squawk/${id}`)).status, 200);
});

test('the menu and footer reach every part of the site, and the home page says untested agents are listed too', async (t) => {
  const s = await start();
  t.after(s.close);
  const home = await s.req('/');
  const nav = /<nav aria-label="Main">([\s\S]*?)<\/nav>/.exec(home.text)[1];
  for (const href of ['/agents', '/listed', '/compare', '/get-polly-tested']) assert.match(nav, new RegExp(`href="${href}"`), href);
  const footer = /<footer[\s\S]*<\/footer>/.exec(home.text)[0];
  for (const href of ['/listed', '/compare', '/request', '/peek']) assert.match(footer, new RegExp(`href="${href}"`), href);
  assert.doesNotMatch(home.text, /Every AI agent here has been/);
  assert.match(home.text, /Find an AI agent that has <em>proved it can do the job<\/em>/);
  assert.match(home.text, /<form class="hero-search" action="\/listed"/);
  assert.doesNotMatch(home.text, /clearly marked not tested yet|>Not a grade</);
});

test('layout: footer columns, the Pecking Order call to action and every tested agent in the Compare picker', async (t) => {
  const s = await start();
  t.after(s.close);
  const home = await s.req('/');
  const footer = /<footer[\s\S]*<\/footer>/.exec(home.text)[0];
  for (const h of ['Agents', 'Get tested', 'Read', 'About', 'Labs and developers']) assert.match(footer, new RegExp(`<h2>${h}</h2>`), h);
  // Reading pages sit in the middle, and the long ones keep their contents list in view on wide screens (Rob, 15 Dec 2026).
  const css = (await s.req('/style.css')).text;
  assert.match(css, /\.prose \{ max-width: 760px; margin-inline: auto; \}/);
  for (const path of ['/methodology', '/rulebook', '/trust-chains']) assert.match((await s.req(path)).text, /class="card prose article methodology with-toc"/, path);
  const nav = /<nav aria-label="Main">([\s\S]*?)<\/nav>/.exec(home.text)[1];
  assert.equal((nav.match(/<a /g) ?? []).length, 8, 'seven links and the builders pill');
  assert.match(nav, /class="nav-builders"[^>]*>For builders</);
  assert.doesNotMatch(home.text, /Nobody yet\./);
  assert.match(home.text, /Built by us<\/span>/);
  const pecking = await s.req('/agents');
  assert.match(pecking.text, /class="card cta-card list-cta"[\s\S]*href="\/get-polly-tested"[\s\S]*href="\/peek"/);
  const pick = (await s.req('/compare?a=cloudflare-docs-mcp')).text;
  for (const a of allAgents().filter((x) => x.id !== 'cloudflare-docs-mcp')) assert.match(pick, new RegExp(`compare\\?a=cloudflare-docs-mcp&amp;b=${a.id}"`), a.id);
  for (const g of new Set(allAgents().map((a) => a.grade))) assert.match(pick, new RegExp(`Grade ${g} `), g);
});

test('signed-out visitors get cached pages; signed-in members never do', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const p of ['/', '/agents', '/agents?category=writing', '/agents?view=cards']) {
    const r = await s.req(p);
    assert.match(r.headers.get('cache-control'), /^public, s-maxage=\d+/, p);
    // No Vary: Cookie. Vercel's CDN stops caching anything that varies on cookies.
    assert.doesNotMatch(r.headers.get('vary') ?? '', /Cookie/i, p);
  }
  const go = await s.req('/auth/github');
  await s.req(`/auth/github/callback?code=abc&state=${new URL(go.location).searchParams.get('state')}`);
  for (const p of ['/', '/agents', '/agents?view=cards']) assert.equal((await s.req(p)).headers.get('cache-control'), 'private, no-store', p);
});

test('members get a browser-readable marker and are never served a cacheable page; signed-out copies reload fresh for them', async (t) => {
  const s = await start();
  t.after(s.close);
  const out = await s.req('/listed');
  assert.match(out.text, /<html lang="en" data-signed-in="0">/);
  assert.match(out.text, /_fresh/); // the reload-for-members script is on every page
  const go = await s.req('/auth/github');
  const back = await s.req(`/auth/github/callback?code=abc&state=${new URL(go.location).searchParams.get('state')}`);
  assert.ok(back.headers.getSetCookie().some((c) => /^ap_m=1;/.test(c) && !/HttpOnly/i.test(c)), 'marker set on sign-in');
  for (const p of ['/', '/listed', '/compare', '/digest', '/agents/cloudflare-docs-mcp', '/api/grades.json']) {
    const r = await s.req(p);
    assert.equal(r.headers.get('cache-control'), 'private, no-store', p);
  }
  assert.match((await s.req('/agents/cloudflare-docs-mcp')).text, /data-signed-in="1"/);
  const bye = await s.req('/logout', { method: 'POST' });
  assert.ok(bye.headers.getSetCookie().some((c) => /^ap_m=;/.test(c)), 'marker cleared on sign-out');
});

test('a stale member marker without a session is cleared', async (t) => {
  const s = await start();
  t.after(s.close);
  const r = await s.req('/agents', { headers: { cookie: 'ap_m=1' } });
  assert.ok(r.headers.getSetCookie().some((c) => /^ap_m=;/.test(c)));
});

test('Agent Parrot leads: /about explains the grader and Cheap First, and every page links to both', async (t) => {
  const s = await start();
  t.after(s.close);
  const about = await s.req('/about');
  assert.equal(about.status, 200);
  assert.match(about.text, /<h1>How Agent Parrot works<\/h1>/);
  assert.match(about.text, /href="https:\/\/grader\.example\/\?ref=parrot"/);
  assert.match(about.text, /href="https:\/\/cheapfirst\.designimp\.com\/\?ref=parrot"/);
  // A saving is never quoted without its limits.
  assert.match(about.text, /95\.5% less[^<]*slower and 2 points behind/);
  assert.doesNotMatch(about.text, /same quality/i);
  const home = await s.req('/');
  assert.match(home.text, /href="\/about">How Agent Parrot works</);
  assert.doesNotMatch(home.text, /cheap-first\.vercel\.app/);
  assert.match((await s.req('/sitemap-pages.xml')).text, /\/about</);
});

test('a link from an Agent Report Card report never dead-ends before the next grade sync', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await s.req('/agents/cloudflare-docs-mcp?from=arc')).status, 200);
  const r = await s.req('/agents/brand-new-agent?from=arc');
  assert.equal(r.status, 302);
  assert.equal(r.location, 'https://grader.example/agents/brand-new-agent/');
  assert.equal((await s.req('/agents/brand-new-agent')).status, 404);
  assert.equal((await s.req('/agents/Bad%20Id?from=arc')).status, 404);
});

test('links the site makes to itself use BASE_URL, so agentparrot.app is a setting change', async (t) => {
  const s = await start({ config: { baseUrl: 'https://agentparrot.app' } });
  t.after(s.close);
  const home = await s.req('/');
  assert.match(home.text, /<link rel="canonical" href="https:\/\/agentparrot\.app\/">/);
  assert.match(home.text, /<meta property="og:url" content="https:\/\/agentparrot\.app\/">/);
  assert.match((await s.req('/robots.txt')).text, /Sitemap: https:\/\/agentparrot\.app\/sitemap\.xml/);
  const map = (await s.req('/sitemap-pages.xml')).text;
  assert.match(map, /<loc>https:\/\/agentparrot\.app\/agents<\/loc>/);
  for (const p of ['/lite', '/cost-check', '/listed/peeked-strong', '/peek-bot']) assert.ok(map.includes(`<loc>https://agentparrot.app${p}</loc>`), p);
  assert.doesNotMatch(map, /designimp\.com|vercel\.app/);
  const signin = await s.req('/auth/github');
  assert.match(signin.location ?? '', /redirect_uri=https%3A%2F%2Fagentparrot\.app%2Fauth%2Fgithub%2Fcallback/);
});

test('crawlers are kept off /compare: every pair of agents is its own page', async (t) => {
  const s = await start();
  t.after(s.close);
  assert.match((await s.req('/robots.txt')).text, /^Disallow: \/compare$/m);
  const pick = await s.req('/compare?a=cloudflare-docs-mcp');
  assert.equal(pick.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.doesNotMatch(pick.text, /<a (?![^>]*rel="nofollow")[^>]*href="\/compare\?/);
  assert.match((await s.req('/agents/cloudflare-docs-mcp')).text, /rel="nofollow" href="\/compare\?a=cloudflare-docs-mcp"/);
});

test('compare pages need a browser that runs JavaScript, so scripts cannot walk the pairs', async (t) => {
  const s = await start();
  t.after(s.close);
  const plain = { cookie: '', 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605' };
  const gate = await s.req('/compare?a=cloudflare-docs-mcp&b=writer', { headers: plain });
  assert.equal(gate.status, 200);
  assert.match(gate.headers.get('cache-control'), /no-store/);
  assert.match(gate.text, /ap_js=1/);
  assert.doesNotMatch(gate.text, /Squawk Score/);
  // The bare picker reads no database and stays open; so does a person's own assistant.
  assert.match((await s.req('/compare', { headers: plain })).text, /Squawk Score/);
  assert.match((await s.req('/compare?a=cloudflare-docs-mcp&b=writer', { headers: { cookie: '', 'user-agent': 'Mozilla/5.0 (compatible; Claude-User/1.0)' } })).text, /Squawk Score/);
  // Every page sets the cookie, and with it the real comparison loads.
  assert.match((await s.req('/')).text, /document\.cookie='ap_js=1;/);
  assert.match((await s.req('/compare?a=cloudflare-docs-mcp&b=writer', { headers: { cookie: 'ap_js=1' } })).text, /Squawk Score/);
});

test('scripts posing as browsers get a page without the database for listings, makers, searches and claim forms', async (t) => {
  const s = await start();
  t.after(s.close);
  const ask = (p, ua, cookie = '') => s.req(p, { headers: { cookie, 'user-agent': ua } });
  const isStandIn = (r) => r.status === 200 && /location\.reload/.test(r.text) && /no-store/.test(r.headers.get('cache-control'));
  const browser = 'Mozilla/5.0 (Macintosh) Safari/605';
  for (const p of ['/listed/mcp/no.such/thing', '/makers/github/nobody', '/listed?q=weather', '/claim?ref=mcp:no.such/thing',
    '/request?ref=mcp:no.such/thing', '/lite?ref=mcp:no.such/thing', '/cost-check?ref=mcp:no.such/thing', '/cost-check/order?ref=mcp:no.such/thing']) {
    assert.ok(isStandIn(await ask(p, browser)), p);
    assert.ok(!isStandIn(await ask(p, browser, 'ap_js=1')), `${p} with the cookie`);
    // Search engines, assistants and tools that say what they are never see it.
    for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; Claude-User/1.0)', 'python-httpx/0.28.1'])
      assert.ok(!isStandIn(await ask(p, ua)), `${ua} ${p}`);
  }
  for (const p of ['/', '/agents', '/listed', '/listed/peeked-strong', '/claim', '/request', '/lite', '/cost-check', '/agents/cloudflare-docs-mcp']) assert.ok(!isStandIn(await ask(p, browser)), p);
  // The rest is kept by the CDN long enough for the database to sleep.
  assert.match((await ask('/', browser)).headers.get('cache-control'), /s-maxage=3600/);
});

test('crawlers that ignore robots.txt get a 403 on disallowed pages, before any database work', async (t) => {
  const s = await start();
  t.after(s.close);
  const google = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' };
  const claude = { 'user-agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0)' };
  const blocked = await s.req('/compare?a=cloudflare-docs-mcp&b=writer', { headers: google });
  assert.equal(blocked.status, 403);
  assert.match(blocked.headers.get('cache-control'), /s-maxage=86400/);
  assert.equal((await s.req('/compare?a=cloudflare-docs-mcp', { headers: claude })).status, 403);
  assert.equal((await s.req('/admin', { headers: claude })).status, 403);
  // Pages crawlers are welcome on stay open, and so is Polly Check.
  for (const p of ['/', '/agents', '/agents/cloudflare-docs-mcp', '/listed', '/robots.txt', '/sitemap.xml']) assert.equal((await s.req(p, { headers: claude })).status, 200, p);
  assert.notEqual((await s.req('/api/check', { headers: claude })).status, 403);
  // A person's own assistant and an ordinary browser still get /compare.
  assert.equal((await s.req('/compare?a=cloudflare-docs-mcp', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Claude-User/1.0)' } })).status, 200);
  assert.equal((await s.req('/compare?a=cloudflare-docs-mcp', { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605' } })).status, 200);
  const robots = (await s.req('/robots.txt')).text;
  assert.match(robots, /^Disallow: \/compare$/m);
  assert.match(robots, /^Allow: \/api\/check$/m);
});

test('every page loads Vercel Web Analytics', async (t) => {
  const s = await start();
  t.after(s.close);
  for (const p of ['/', '/agents', '/listed', '/compare']) assert.match((await s.req(p)).text, /<script src="\/_vercel\/insights\/script\.js" defer><\/script>/, p);
});

test('the Pecking Order and the tested agents directory are one page: ranked list by default, cards on request, old links redirect', async (t) => {
  const s = await start();
  t.after(s.close);
  const ranked = (await s.req('/agents')).text;
  assert.match(ranked, /<h1>The Pecking Order<\/h1>/);
  assert.match(ranked, /<table class="pecking pecking-rich">/);
  assert.match(ranked, /href="\/agents\?view=cards"/);
  const cards = (await s.req('/agents?view=cards&category=assistants')).text;
  assert.doesNotMatch(cards, /<table class="pecking/);
  assert.match(cards, /class="agent-card"/);
  assert.match(cards, /href="\/agents\?category=[a-z-]+&amp;view=cards"/);
  for (const [from, to] of [['/pecking-order', '/agents'], ['/pecking-order?category=writing', '/agents?category=writing']]) {
    const r = await s.req(from);
    assert.equal(r.status, 301, from);
    assert.equal(new URL(r.location, 'http://x').pathname + new URL(r.location, 'http://x').search, to, from);
  }
  assert.doesNotMatch((await s.req('/sitemap-pages.xml')).text, /pecking-order/);
});

test('MCP servers get a quiet n/a or dash for honesty, never a column of pills', async (t) => {
  const s = await start();
  t.after(s.close);
  const mcp = allAgents().filter((a) => a.adapter === 'mcp' && !a.honesty);
  assert.ok(mcp.length > 0);
  const na = /<span class="tag tag-na" title="Honesty check does not apply: MCP servers return raw tool output">/;
  assert.doesNotMatch((await s.req('/')).text, na, '/');
  const ranked = (await s.req('/agents')).text;
  const row = ranked.slice(ranked.indexOf(`href="/agents/${mcp[0].id}"`));
  assert.doesNotMatch(row.slice(0, row.indexOf('</tr>')), /tag-na/);
  assert.match(row.slice(0, row.indexOf('</tr>')), /title="Honesty check does not apply[^"]*">–</);
  assert.doesNotMatch((await s.req('/agents?view=cards')).text, /Honesty n\/a/);
  // Agents with an honesty result keep their badge; the MCP agent page keeps its own wording.
  assert.match(ranked, /tag-pass">Honest</);
  // The MCP agent page leaves out an honesty cell that says nothing (Rob, 15 Dec 2026).
  assert.doesNotMatch((await s.req(`/agents/${mcp[0].id}`)).text, /<b>Does not apply<\/b>/);
});

test('/how-grades-are-used explains who chooses by a grade, and every live link it gives works', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.req('/how-grades-are-used');
  assert.equal(page.status, 200);
  assert.match(page.text, /<h1>Who uses a Polly grade\?<\/h1>/);
  for (const words of [/choose_agent/, /hire_check/, /\/mcp</, /Coming next/]) assert.match(page.text, words);
  // Every page and free API it sends people or agents to answers.
  for (const path of ['/agents', '/hire', '/compare', '/check', '/lite', '/claim', '/get-polly-tested', '/grades-api', '/methodology',
    '/api/v2/choose?job=write-sql', '/api/v2/criteria.json', '/llms.txt', '/api/openapi.json', '/trust-chains']) {
    assert.match(page.text, new RegExp(`href="${path.replace(/[?.]/g, '\\$&')}"`), path);
    assert.equal((await s.req(path)).status, 200, path);
  }
  assert.match((await s.req('/about')).text, /href="\/how-grades-are-used"/);
  assert.match((await s.req('/methodology')).text, /href="\/how-grades-are-used"/);
  assert.match((await s.req('/sitemap-pages.xml')).text, /\/how-grades-are-used</);
});

test('admin: wrong passwords from one network are limited, and ADMIN_MEMBER_EMAIL also needs the organiser signed in', async (t) => {
  const s = await start();
  t.after(s.close);
  const wrong = { Authorization: `Basic ${Buffer.from('rob:nope').toString('base64')}` };
  assert.equal((await s.req('/admin')).status, 401, 'no password is not counted');
  for (let i = 0; i < 10; i++) assert.equal((await s.req('/admin', { headers: wrong })).status, 401);
  const blocked = await s.req('/admin', { headers: admin });
  assert.equal(blocked.status, 429, 'even the right password waits once the limit is hit');
  assert.equal(blocked.headers.get('retry-after'), '900');

  const m = await start({ config: { adminMemberEmail: 'Test@Example.com', devFakeLogin: true } });
  t.after(m.close);
  assert.equal((await m.req('/admin', { headers: admin })).status, 403, 'password alone is not enough');
  await m.req('/auth/github');
  assert.equal((await m.req('/admin', { headers: admin })).status, 200, 'password plus the organiser signed in');
});
