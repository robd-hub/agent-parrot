import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARTICLES, articleBySlug } from '../src/articles.js';
import { QUARTERLY_ARTICLES } from '../src/quarterly-articles.js';

const peeks = JSON.parse(readFileSync(new URL('../data/batch-peeks.json', import.meta.url), 'utf8'));

test('quarterly issue pieces are articles, with corrections on and the pinned story still first', () => {
  assert.equal(QUARTERLY_ARTICLES.length, 2);
  for (const a of QUARTERLY_ARTICLES) {
    assert.ok(articleBySlug(a.slug), a.slug);
    assert.equal(a.corrections, true);
  }
  assert.equal(ARTICLES[0].pinned, true);
});

test('every outside link is https and opens safely; no channels Rob does not use', () => {
  for (const a of QUARTERLY_ARTICLES) {
    for (const [, href] of a.body.matchAll(/href="([^"]+)"/g)) {
      assert.ok(href.startsWith('/') || href.startsWith('https://'), href);
    }
    for (const tag of a.body.match(/<a href="https:[^>]+>/g) ?? []) assert.match(tag, /rel="noopener noreferrer"/);
    assert.doesNotMatch(a.body, /linkedin|hacker news/i);
    assert.doesNotMatch(a.body, /sponsor/i);
  }
});

test('our own Peek figures come from the data files', () => {
  const state = articleBySlug('state-of-ai-agents-winter-2026');
  const n = (x) => Number(x).toLocaleString('en-GB');
  assert.ok(state.body.includes(`${n(peeks.peeked)} servers got a Polly Peek and ${n(peeks.strong)} came back Strong`));
  assert.ok(state.body.includes('/state-of-mcp-servers'));
});

test('the two pieces link to each other and the who\'s who discloses our own agent', () => {
  const [state, who] = QUARTERLY_ARTICLES;
  assert.ok(state.body.includes(`/articles/${who.slug}`));
  assert.ok(who.body.includes(`/articles/${state.slug}`));
  assert.match(who.body, /Cheap First[^<]*always marked as ours/);
});

test('x402 totals are the TRM Labs figures, the same as the launch story', () => {
  const state = articleBySlug('state-of-ai-agents-winter-2026');
  assert.match(state.body, /TRM Labs counts about 199 million payments on x402[^<]*\$52\.7 million/);
  assert.ok(ARTICLES[0].body.includes('199 million settlements worth $52.7 million'));
  for (const a of ARTICLES) assert.doesNotMatch(a.body, /196 million|\$42 million/, a.slug);
});
