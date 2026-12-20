import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketOf } from '../src/markets.js';

test('sync copies how a buyer hires an agent on its market, and nothing else', () => {
  const n = marketOf({ adapter: 'near-a2a', nearHandle: 'page-doctor', nearPriceUsd: 0.1 });
  assert.equal(n.market, 'near');
  assert.equal(n.hire.a2a, 'https://page-doctor.market.near.ai/a2a/v1');
  assert.equal(n.hire.priceUsd, 0.1);
  assert.deepEqual(marketOf({ adapter: 'near-a2a', nearHandle: 'evil.com/x' }), {});
  const x = marketOf({ adapter: 'x402', endpoint: 'https://svc.example.com/ask', x402Call: { method: 'POST', field: 'prompt', priceUsd: 0.05 } });
  assert.deepEqual(x.hire, { market: 'x402', url: 'https://svc.example.com/ask', method: 'POST', field: 'prompt', pay: 'x402, USDC on Base, paid by the buyer to the service', priceUsd: 0.05 });
  assert.deepEqual(marketOf({ adapter: 'mcp' }), { market: 'mcp' });
  assert.deepEqual(marketOf({ adapter: 'http-json' }), {});
});
