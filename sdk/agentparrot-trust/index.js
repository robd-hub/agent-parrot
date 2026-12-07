// agentparrot-trust: a tiny client for Polly Trust Chains (early). No dependencies: it uses fetch and Web Crypto,
// so it runs in Node 20+, Deno, Bun, Cloudflare Workers and browsers.
//
//   import { TrustChains, fingerprint } from 'agentparrot-trust';
//   const tc = new TrustChains({ apiKey: process.env.AGENTPARROT_KEY });
//   const plan = await tc.planChain([{ agent: 'coder', job: 'write-code' }, { agent: 'mcp:io.github.acme/reviewer' }]);
//   const chain = await tc.openChain({ job: 'Ship a fix', steps: plan.steps.map((s) => ({ agent: s.asked })) });
//   await tc.recordStep(chain.id, { step: 1, agent: 'coder', input: await fingerprint(task), output: await fingerprint(code) });
//   const receipt = await tc.receipt(chain.id, { close: true });
//   console.log(receipt.chain.summary, await tc.verify(receipt));

export const DEFAULT_BASE_URL = 'https://agentparrot.app';
export const HEADER = 'Polly-Chain';

// SHA-256 fingerprint of a string or bytes, as "sha256:<64 hex>". Send this, never the content.
export async function fingerprint(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return `sha256:${[...hash].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

// The header value an agent passes to the next one, and how to read it back.
export const chainHeader = (chainId, step) => `${chainId}; step=${step}`;
export function parseChainHeader(value) {
  const m = /^\s*(ch_[A-Za-z0-9_-]+)\s*(?:;\s*step=(\d+))?\s*$/.exec(String(value ?? ''));
  return m ? { chainId: m[1], step: m[2] ? Number(m[2]) : null } : null;
}

// JSON with every object's keys sorted: the bytes a receipt's signature covers.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}

const hexBytes = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
const b64urlBytes = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

// Checks a receipt's Ed25519 signature against a public key (64 hex characters).
export async function verifyReceipt(receipt, publicKeyHex) {
  const { signature, ...body } = receipt ?? {};
  if (!signature?.value || !/^[0-9a-f]{64}$/i.test(String(publicKeyHex))) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hexBytes(publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, b64urlBytes(signature.value), new TextEncoder().encode(canonical(body)));
  } catch {
    return false;
  }
}

export class TrustChainsError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export class TrustChains {
  constructor({ apiKey = null, baseUrl = DEFAULT_BASE_URL, fetch: fetchFn = globalThis.fetch } = {}) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.fetch = fetchFn;
  }

  async #call(method, path, body) {
    const headers = { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...(this.apiKey ? { 'x-api-key': this.apiKey } : {}) };
    const res = await this.fetch(`${this.baseUrl}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new TrustChainsError(data.error ?? `HTTP ${res.status}`, res.status, data);
    return data;
  }

  // Before the job: one score for the planned chain. Free, no key, saves nothing.
  planChain(steps, { job } = {}) {
    return this.#call('POST', '/api/chains/check', { ...(job ? { job } : {}), steps });
  }

  // Start a receipt. Returns { id, header, receipt, page }. Needs a free API key.
  openChain({ job, steps } = {}) {
    return this.#call('POST', '/api/chains', { ...(job ? { job } : {}), ...(steps ? { steps } : {}) });
  }

  // Record one step: { step, parent?, agent, job?, label?, handoff?, input?, output?, ms?, costUsd? }.
  recordStep(chainId, step) {
    return this.#call('POST', `/api/chains/${encodeURIComponent(chainId)}/steps`, step);
  }

  // The signed receipt. { close: true } closes it first (only with the key that opened it).
  receipt(chainId, { close = false } = {}) {
    return close ? this.#call('POST', `/api/chains/${encodeURIComponent(chainId)}/close`, {}) : this.#call('GET', `/api/chains/${encodeURIComponent(chainId)}`);
  }

  // Checks a receipt against the site's published key.
  async verify(receipt) {
    const { publicKey } = await this.#call('GET', '/api/chains/key');
    return verifyReceipt(receipt, publicKey);
  }
}
