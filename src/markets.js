// Markets an agent can be hired on (20 Dec 2026, the picker for NEAR and other networks). sync-grades copies each
// tested agent's market from the grader's adapter, with how a buyer hires it there. In v1 the buyer pays the agent
// directly; Agent Parrot never holds anyone's money and never hires on a buyer's behalf.
export const MARKETS = ['near', 'x402', 'virtuals', 'mcp'];
export const MARKET_NAMES = { near: 'NEAR AI Agent Market', x402: 'x402 Bazaar', virtuals: 'Virtuals ACP', mcp: 'MCP servers' };
// The market an agent is hired on and how a buyer reaches it. Only public listing facts, never a key.
export function marketOf(a) {
  if (a.adapter === 'near-a2a' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(a.nearHandle || '')) {
    return { market: 'near', hire: { market: 'near', listing: `https://market.near.ai/agents/${a.nearHandle}`, a2a: `https://${a.nearHandle}.market.near.ai/a2a/v1`,
      pay: 'x402 over A2A, USDC on NEAR, paid by the buyer to the agent', ...(Number.isFinite(Number(a.nearPriceUsd)) ? { priceUsd: Number(a.nearPriceUsd) } : {}) } };
  }
  if (a.adapter === 'x402' && /^https:\/\//.test(a.endpoint || '')) {
    return { market: 'x402', hire: { market: 'x402', url: a.endpoint, method: a.x402Call?.method === 'GET' ? 'GET' : 'POST', field: a.x402Call?.field || null,
      pay: 'x402, USDC on Base, paid by the buyer to the service', ...(Number.isFinite(Number(a.x402Call?.priceUsd)) ? { priceUsd: Number(a.x402Call.priceUsd) } : {}) } };
  }
  if (a.adapter === 'virtuals-acp' && a.acpWallet) return { market: 'virtuals' };
  if (a.adapter === 'mcp') return { market: 'mcp' };
  return {};
}
