import test from 'node:test';
import assert from 'node:assert/strict';
import { publicShops, shopStats, outcomeOf, loadShops, DELIVERY_SHOW_CHARS } from '../src/mystery-shop.js';
import { deliveredPage } from '../src/mystery-shop-views.js';

const base = { round: 1, plannedUsd: 0.2, prompt: 'Explain DNSSEC.', criteria: 'Accurate.', candidateId: 'x', seller: 's', link: 'https://example.com/a' };
const log = { purchases: [
  { ...base, ref: 'virtuals-8453-1', date: '2026-12-12T10:00:00Z', market: 'virtuals', agent: 'Research Bot', paidUsd: 0.2, status: 'completed', deliverable: 'DNSSEC signs records.', minutesToDeliver: 4.2, verdict: { result: 'pass', summary: 'Accurate and sourced.' } },
  { ...base, ref: 'near-abc', date: '2026-12-12T11:00:00Z', market: 'near', agent: 'Web Brief', paidUsd: 0.15, status: 'completed', deliverable: 'SECRET NEAR ANSWER', minutesToDeliver: 2, verdict: { result: 'fail', summary: 'Missed the NOAA source.' } },
  { ...base, ref: 'virtuals-8453-2', date: '2026-12-12T12:00:00Z', market: 'virtuals', agent: 'Thread Writer', paidUsd: 0.15, status: 'expired' },
  { ...base, ref: 'virtuals-8453-3', date: '2026-12-12T13:00:00Z', market: 'virtuals', agent: 'Never Paid', paidUsd: 0, status: 'refused' },
  { ...base, ref: 'virtuals-8453-4', date: '2026-12-12T14:00:00Z', market: 'virtuals', agent: 'Long One', paidUsd: 0.1, status: 'delivered', deliverable: 'word '.repeat(2000) },
] };

test('the public record never carries a NEAR delivery or an unpaid job', () => {
  const { shops } = publicShops(log);
  assert.equal(shops.length, 4);
  assert.ok(!shops.some((s) => s.agent === 'Never Paid'));
  const near = shops.find((s) => s.market === 'near');
  assert.equal(near.delivery, undefined);
  assert.equal(near.summary, 'Missed the NOAA source.');
  assert.ok(!JSON.stringify(shops).includes('SECRET NEAR ANSWER'));
  assert.equal(shops.find((s) => s.agent === 'Research Bot').delivery, 'DNSSEC signs records.');
  assert.ok(shops.find((s) => s.agent === 'Long One').delivery.length <= DELIVERY_SHOW_CHARS + 2);
  assert.equal(shops[0].agent, 'Long One', 'newest first');
});

test('outcomes and the summary figures', () => {
  assert.equal(outcomeOf({ status: 'delivered' }), 'judging');
  assert.equal(outcomeOf({ status: 'no-reply' }), 'not-delivered');
  assert.equal(outcomeOf({ status: 'rejected' }), 'turned-down');
  assert.equal(outcomeOf({ status: 'funded' }), 'waiting');
  assert.equal(outcomeOf({ status: 'completed', verdict: { result: 'cannot-judge' } }), 'cannot-judge');
  assert.deepEqual(shopStats(publicShops(log).shops), { bought: 4, delivered: 3, finished: 4, judged: 2, asPromised: 1, spentUsd: 0.6 });
});

test('/delivered shows every job, the NEAR note, and an empty state', () => {
  const html = deliveredPage({ shops: publicShops(log).shops, contactEmail: 'hi@example.com' });
  assert.match(html, /As promised/);
  assert.match(html, /Fell short/);
  assert.match(html, /Not delivered/);
  assert.match(html, /Being judged/);
  assert.match(html, /Summary only: this market/);
  assert.match(html, /Read what it delivered/);
  assert.ok(!html.includes('SECRET NEAR ANSWER'));
  assert.match(deliveredPage({ shops: [] }), /still finding sellers/);
  // The committed file grows as Polly buys; it only ever holds public rows (no NEAR delivery text).
  const committed = loadShops();
  assert.ok(Array.isArray(committed));
  for (const s of committed) assert.ok(s.market !== 'near' || !s.delivery, 'NEAR deliveries are never copied');
});
