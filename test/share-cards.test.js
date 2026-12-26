import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { allAgents, agentById } from '../src/agents.js';
import { ARTICLES } from '../src/articles.js';
import { isShortTest } from '../src/freshness.js';
import { ratingLabel, nickname } from '../src/rating-report.js';
import { agentCardSvg, agentCardPath, agentCardVersion, agentFacts, articleCardPath, wrap, drawable, textWidth, CARD_CACHE, STILLS, FONT_FILES, svgToPng } from '../src/share-cards.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };
const size = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test('every tested agent card shows its own grade, score and test date, and is honest about short tests', () => {
  for (const agent of allAgents()) {
    const svg = agentCardSvg(agent);
    const label = drawable(ratingLabel(agent));
    assert.ok(svg.includes(`>${label}</text>`), `${agent.id} rating with notch`);
    assert.ok(svg.includes(`>${nickname(agent).toUpperCase()}</text>`), `${agent.id} nickname`);
    assert.ok(svg.includes(`>${agent.score}<tspan`), `${agent.id} score`);
    assert.ok(svg.includes(`POLLY RATING ${label} · TESTED`), `${agent.id} eyebrow`);
    const facts = agentFacts(agent).map((f) => f.text).join(' | ');
    if (isShortTest(agent)) assert.match(facts, new RegExp(`Provisional: older ${agent.tasks.length}-task test`), agent.id);
    else assert.match(facts, new RegExp(`Full ${agent.tasks.length}-task`), agent.id);
    if (agent.honesty === 'failed') assert.match(facts, agent.honestyNoAnswer ? /Gave no answer/ : /Made something up/);
    if (agent.honesty === 'passed') assert.match(facts, /Honest on the honesty check/);
    if (agent.ownAgent) assert.match(facts, /Our own agent/);
  }
});

test('a card gets a new address when what it shows changes', () => {
  const agent = agentById('cheap-first');
  assert.equal(agentCardVersion(agent), agentCardVersion({ ...agent }));
  assert.notEqual(agentCardVersion(agent), agentCardVersion({ ...agent, score: agent.score - 1 }));
  assert.notEqual(agentCardVersion(agent), agentCardVersion({ ...agent, gradedAt: '2027-01-01T00:00:00Z' }));
  assert.match(agentCardPath(agent), /^\/og\/agents\/cheap-first\.png\?v=[0-9a-f]{10}$/);
});

test('long names wrap and get cut with dots, and characters the font lacks are swapped or dropped', () => {
  const { lines, cut } = wrap('A very long agent name that goes on and on and on and never seems to stop at all', 'display', 76, 690, 2);
  assert.equal(lines.length, 2);
  assert.ok(cut);
  assert.ok(lines[1].endsWith('...'));
  for (const l of lines) assert.ok(textWidth(l, 'display', 76) <= 690);
  assert.equal(drawable('Polly agent 🦜 ok'), 'Polly agent ok');
});

test('agent and article cards are PNGs of 1200 by 630, cached hard, and unknown ones go to the site image', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, fetchFn: fetch, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(async () => { server.close(); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of [agentCardPath(agentById('cheap-first')), articleCardPath(ARTICLES[0])]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('cache-control'), CARD_CACHE);
    assert.equal(res.headers.get('set-cookie'), null, 'no cookie, so the CDN can keep it');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(size(buf), [1200, 630]);
    assert.ok(buf.length < 300_000);
  }
  const missing = await fetch(`${base}/og/agents/no-such-agent.png`, { redirect: 'manual' });
  assert.equal(missing.status, 302);
  assert.match(missing.headers.get('location'), /^\/og\.png/);
});

test('pages link their own share card or still image', async (t) => {
  const db = await connect();
  const app = createApp({ db, config, fetchFn: fetch, getHeadlines: async () => [], writeStories: null, sendEmail: null });
  const server = app.listen(0);
  t.after(async () => { server.close(); await db.close(); });
  const get = async (path) => (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).text();
  const ogOf = (html) => html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
  const descOf = (html) => html.match(/name="description" content="([^"]+)"/)?.[1] ?? '';
  assert.ok(ogOf(await get('/agents/cheap-first')).endsWith(agentCardPath(agentById('cheap-first'))));
  assert.ok(ogOf(await get(`/articles/${ARTICLES[0].slug}`)).endsWith(articleCardPath(ARTICLES[0])));
  for (const [path, name] of Object.entries({ '/agents': 'pecking-order', '/listed': 'listed', '/claim': 'claim', '/articles': 'articles', '/lite': 'peek' })) {
    assert.match(ogOf(await get(path)), new RegExp(`/og/${name}\\.png\\?v=\\d+$`), path);
  }
  const home = descOf(await get('/'));
  for (const path of ['/lite', '/privacy', '/agents']) assert.notEqual(descOf(await get(path)), home, `${path} has its own description`);
});

test('the still images exist at 1200 by 630', () => {
  for (const name of Object.keys(STILLS)) {
    const buf = readFileSync(new URL(`../public/og/${name}.png`, import.meta.url));
    assert.deepEqual(size(buf), [1200, 630], name);
    assert.ok(buf.length < 300_000, name);
  }
});

test('the words are on the card: every font is there, and a missing one is an error, not a blank card', async () => {
  const svg = agentCardSvg(agentById('compass'));
  const card = await svgToPng(svg);
  const wordless = await svgToPng(svg.replace(/<text[\s\S]*?<\/text>/g, ''));
  assert.ok(card.length > wordless.length * 1.2, `card ${card.length} bytes, without words ${wordless.length}`);
  await assert.rejects(svgToPng(svg, [...FONT_FILES.slice(1), '/nowhere/og-display.ttf']), /fonts missing/);
});

test('each font address is written so Vercel ships the file with the site', () => {
  const src = readFileSync(new URL('../src/share-cards.js', import.meta.url), 'utf8');
  for (const f of FONT_FILES) {
    const name = f.split('/').at(-1);
    assert.ok(src.includes(`fileURLToPath(new URL('../assets/og-fonts/${name}', import.meta.url))`), name);
  }
});
