// The tap-to-open "?" badge, and dead links and agent addresses on listed pages (9 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noGradeBadge } from '../src/views.js';
import { listedAgentPage, deadLinkReason } from '../src/directory-views.js';

test('the "?" for an ungraded agent opens on tap (no tooltip needed) and explains itself', () => {
  const b = noGradeBadge();
  assert.match(b, /^<details class="no-grade"><summary class="grade grade-none"/);
  assert.match(b, /No grade yet: Polly hasn't tested this one/);
  assert.match(noGradeBadge({ size: 'xl' }), /class="grade grade-none xl"/);
});

test('listed pages: dead links show as text with the reason; the agent address is text to copy', () => {
  const base = { source: 'mcp', source_id: 'com.a2awire/a2awire', name: 'A2AWire', maker_key: 'web:a2awire.com', maker_name: 'a2awire.com', url: 'https://a2awire.com',
    endpoint: 'https://a2awire.com/mcp/http', details: { repo: 'https://github.com/ee324/a2awire' }, checked_at: '2026-11-22T00:00:00Z', up: true, health: {} };
  const html = listedAgentPage({ r: base, rep: null });
  assert.doesNotMatch(html, /href="https:\/\/github\.com\/ee324\/a2awire"/);
  assert.match(html, /<span class="dead-link">Code <span class="muted small">\(not found on GitHub when we last looked\)/);
  assert.match(html, /Agent address: <code class="address">https:\/\/a2awire\.com\/mcp\/http<\/code>/);
  assert.doesNotMatch(html, /href="https:\/\/a2awire\.com\/mcp\/http"/);
  assert.match(html, /href="https:\/\/a2awire\.com" target="_blank" rel="noopener nofollow">Visit the agent/);
  // Found by our own checks: a repo GitHub doesn't know, or an address that answered 410 or 404.
  const r = { ...base, details: { repo: 'https://github.com/x/y' }, activity: { found: false }, url: 'https://gone.example/mcp', endpoint: 'https://gone.example/mcp', up: false, health: { note: 'Answered 410' } };
  assert.equal(deadLinkReason(r, 'https://github.com/x/y'), 'not found on GitHub at our last check');
  assert.equal(deadLinkReason(r, 'https://gone.example/mcp'), 'gone at our last check');
  assert.doesNotMatch(listedAgentPage({ r, rep: null }), /Visit the agent/);
  // A key wall or a wrong method is not dead.
  assert.equal(deadLinkReason({ ...r, health: { note: 'Answered 401' } }, 'https://gone.example/mcp'), null);
  assert.equal(deadLinkReason({ ...r, up: true }, 'https://gone.example/mcp'), null);
});
