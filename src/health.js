// Checks whether listed agents answer, how fast, and what tools they offer. Runs twice a day (see vercel.json),
// tested and claimed agents first, then oldest-checked first. One short, polite visit per agent:
//   MCP agents: the standard MCP hello (initialize), then tools/list, then the session is closed.
//   A2A agents: their public agent card (/.well-known/agent-card.json), which lists their skills.
// Only public internet addresses are visited: anything that points at a private or local network is refused. One
// redirect is followed, only to the same host and only after that address passes the same check.
// A timeout, a lost connection or a 5xx is tried once more before the agent is marked Down (a single blip isn't an
// outage). A 429 is never retried: it is an answer. Bodies are capped, and nothing an agent sends back is ever run.
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { clip, safeJson } from './clip.js';
import { batchPeek, strongIds } from './batch-peeks.js';
import { scanTools, toRead, reviewKey } from './security-check.js';

const TIMEOUT_MS = 10000;
const RETRY_WAIT_MS = 2000;
const MAX_BODY = 256 * 1024;
// Server owners see this and the MCP client name in their logs; /peek-bot (src/peek-notes.js) explains both.
export const HEALTH_USER_AGENT = 'AgentParrot/1.0 (independent rating for AI agents; health check; +https://agentparrot.app/peek-bot)';
export const HEALTH_CLIENT_NAME = 'AgentParrot';

// Private, local and reserved address ranges. A listed agent pointing at one of these is never visited.
export function isPrivateAddress(ip) {
  if (isIP(ip) === 6) {
    const a = ip.toLowerCase();
    if (a === '::' || a === '::1') return true;
    if (a.startsWith('::ffff:')) return isPrivateAddress(a.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(a) || a.startsWith('64:ff9b:') || a.startsWith('2001:db8');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

export async function publicUrl(raw, lookup = dnsLookup) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { error: 'Not a valid address' };
  }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return { error: 'Not a web address' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) return { error: 'Points at a private network' };
  let addrs;
  try {
    addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  } catch {
    return { error: 'Its web address does not exist' };
  }
  if (!addrs.length || addrs.some((x) => isPrivateAddress(x.address))) return { error: 'Points at a private network' };
  return { url: u };
}

// Where a redirect leads, when it is safe to follow: the same host (or http moving up to https on it), and still a public
// address. A 303 turns a POST into a page view, so it is only followed for a GET.
async function sameHostRedirect(res, from, method, lookup) {
  const location = [301, 302, 307, 308, ...(method === 'GET' ? [303] : [])].includes(res.status) && header(res, 'location');
  if (!location) return null;
  const old = new URL(from);
  let to;
  try {
    to = new URL(location, old);
  } catch {
    return null;
  }
  const secured = old.protocol === 'http:' && to.protocol === 'https:' && !old.port && !to.port && to.hostname === old.hostname;
  if ((to.origin !== old.origin && !secured) || to.href === old.href) return null;
  const safe = await publicUrl(to.href, lookup);
  return safe.error ? null : safe.url.href;
}

// fetch with a time limit, a capped body and at most one redirect, on the same host.
async function visit(fetchFn, url, { lookup = dnsLookup, ...init } = {}, followed = false) {
  const res = await fetchFn(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': HEALTH_USER_AGENT, ...init.headers } });
  const next = followed ? null : await sameHostRedirect(res, url, init.method ?? 'GET', lookup);
  if (next) {
    res.body?.cancel?.().catch(() => {});
    return visit(fetchFn, next, { lookup, ...init }, true);
  }
  let text = '';
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let size = 0;
    // An event stream can stay open: stop once there's a complete message or the cap is hit.
    while (size < MAX_BODY) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      text += dec.decode(value, { stream: true });
      if (init.untilMessage && /\n\n/.test(text) && /"id"\s*:/.test(text)) break;
    }
    reader.cancel().catch(() => {});
  } else if (res.text) text = (await res.text()).slice(0, MAX_BODY);
  return { status: res.status, headers: res.headers, text };
}

// A JSON-RPC answer, sent either as plain JSON or as a server-sent event.
export function rpcResult(text, id) {
  const tryParse = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  const msgs = [tryParse(text), ...text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => tryParse(l.slice(5).trim()))]
    .flat().filter((m) => m && typeof m === 'object');
  return msgs.find((m) => m.id === id) ?? null;
}

const header = (res, name) => (typeof res.headers?.get === 'function' ? res.headers.get(name) : null);
// A 429 ("too many requests") is the agent answering and asking us to slow down, so it counts as up, not an outage.
const verdict = (status) => (status === 401 || status === 403 ? 'Answered, but needs a key'
  : status === 402 ? 'Answered, and asks for payment'
  : status === 429 ? 'Answered, but busy (asked us to slow down)' : null);

// The price an x402 agent asks for, read from its "402 Payment Required" answer. We never pay: we only read the
// offer. Version 1 puts it in the body; version 2 in a base64 PAYMENT-REQUIRED header. Amounts are in the token's
// smallest unit, so they're only turned into dollars for tokens we know (USDC has 6 decimals).
const USDC = new Set(['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x036cbd53842c5426634e7929541ec2318f3dcf7e', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d']);
const NETWORKS = { base: 'Base', 'base-sepolia': 'Base Sepolia (test)', ethereum: 'Ethereum', polygon: 'Polygon', solana: 'Solana', avalanche: 'Avalanche',
  'eip155:8453': 'Base', 'eip155:84532': 'Base Sepolia (test)', 'eip155:1': 'Ethereum', 'eip155:137': 'Polygon', 'eip155:43114': 'Avalanche' };
export function x402Price(res) {
  let offer = null;
  try {
    offer = JSON.parse(res.text);
  } catch { /* not JSON */ }
  if (!Array.isArray(offer?.accepts)) {
    const h = header(res, 'payment-required');
    try {
      offer = h ? JSON.parse(Buffer.from(h, 'base64').toString('utf8')) : offer;
    } catch { /* not base64 JSON */ }
  }
  const a = Array.isArray(offer?.accepts) ? offer.accepts[0] : null;
  const raw = String(a?.maxAmountRequired ?? a?.amount ?? '');
  if (!a || !/^[0-9]{1,30}$/.test(raw)) return null;
  const asset = String(a.asset ?? '').toLowerCase();
  const network = String(a.network ?? '');
  const where = NETWORKS[network] ?? (clip(network, 30) || null);
  const usdc = USDC.has(asset) || /^(usd ?coin|usdc)$/i.test(a.extra?.name ?? '');
  const dollars = usdc ? Number(raw) / 1e6 : null;
  const money = dollars === null ? '' : dollars < 0.01 ? String(Number(dollars.toFixed(6))) : dollars.toFixed(2);
  return {
    amount: raw, usd: dollars, network: where, scheme: clip(a.scheme, 20) || null,
    display: usdc ? `$${money} USDC per call${where ? ` on ${where}` : ''}`
      : `${raw} units of token ${clip(asset, 12)}${where ? ` on ${where}` : ''} per call (token not recognised, so no dollar figure)`,
  };
}

export async function checkMcp(endpoint, { fetchFn = fetch, lookup = dnsLookup } = {}) {
  const started = Date.now();
  const post = (body, session) => visit(fetchFn, endpoint, {
    lookup, method: 'POST', untilMessage: true,
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(session ? { 'mcp-session-id': session } : {}) },
    body: JSON.stringify(body),
  });
  const hello = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: HEALTH_CLIENT_NAME, version: '1.0' } } });
  const latency = Date.now() - started;
  const locked = verdict(hello.status);
  if (locked) return { up: true, latency, note: locked, price: hello.status === 402 ? x402Price(hello) : null };
  if (hello.status === 405 || hello.status === 404) {
    // Older MCP servers talk over a long-lived event stream instead; seeing it open is enough to know it's there.
    const sse = await visit(fetchFn, endpoint, { lookup, headers: { accept: 'text/event-stream' }, untilMessage: true }).catch(() => null);
    if (sse && sse.status === 200 && /event-stream/.test(header(sse, 'content-type') ?? '')) return { up: true, latency, note: 'Answers over the older MCP event stream; tools not read' };
    return { up: false, latency, note: `Answered ${hello.status}: no MCP server at this address` };
  }
  if (hello.status >= 300) return { up: false, latency, note: `Answered ${hello.status}`, ...(hello.status >= 500 ? { again: true } : {}) };
  const init = rpcResult(hello.text, 1);
  if (!init?.result) return { up: false, latency, note: init?.error ? `MCP error: ${clip(init.error.message, 80)}` : 'Answered, but not as an MCP server' };
  const session = header(hello, 'mcp-session-id');
  const server = { name: clip(init.result.serverInfo?.name, 80) || null, version: clip(init.result.serverInfo?.version, 30) || null, protocol: clip(init.result.protocolVersion, 20) || null };
  let tools = null;
  let security = null;
  {
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, session).catch(() => null);
    const list = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, session).catch(() => null);
    const r = list && rpcResult(list.text, 2);
    if (Array.isArray(r?.result?.tools)) {
      // Read in full here, because only a short piece of each description is kept.
      security = scanTools(r.result.tools, init.result.instructions);
      tools = r.result.tools.slice(0, 40).map((t) => ({
        name: clip(t?.name, 60), description: clip(t?.description, 140) || null,
        // The tool's own safety notes (MCP annotations), when it gives them. Used for the security flags.
        ...(typeof t?.annotations?.readOnlyHint === 'boolean' ? { readOnly: t.annotations.readOnlyHint } : {}),
        ...(typeof t?.annotations?.destructiveHint === 'boolean' ? { destructive: t.annotations.destructiveHint } : {}),
      })).filter((t) => t.name);
      if (r.result.nextCursor) tools.more = true;
    }
  }
  if (session) visit(fetchFn, endpoint, { lookup, method: 'DELETE', headers: { 'mcp-session-id': session } }).catch(() => {});
  return { up: true, latency, note: tools ? null : 'Answered, but did not list its tools', server, tools, security, toolsMore: Boolean(tools?.more) };
}

export async function checkA2a(endpoint, { fetchFn = fetch, lookup = dnsLookup, x402 = false } = {}) {
  const started = Date.now();
  let unsure = false; // a card we couldn't fetch may still be there
  const readCard = async (url) => {
    const res = await visit(fetchFn, url, { lookup, headers: { accept: 'application/json' } }).catch(() => null);
    if (!res || res.status >= 500) unsure = true;
    if (res?.status !== 200) return null;
    let card = null;
    try {
      card = JSON.parse(res.text);
    } catch { /* not JSON */ }
    if (card && typeof card === 'object' && card.name) {
      const skills = (Array.isArray(card.skills) ? card.skills : []).slice(0, 40).map((s) => ({ name: clip(s?.name || s?.id, 60), description: clip(s?.description, 140) || null })).filter((s) => s.name);
      const latency = Date.now() - started;
      // An agent that says it takes x402 payments usually names its price when asked without paying.
      const ask = x402 ? await visit(fetchFn, endpoint, { lookup, headers: { accept: 'application/json' } }).catch(() => null) : null;
      return { up: true, latency, note: null, server: { name: clip(card.name, 80), version: clip(card.version, 30) || null, protocol: clip(card.protocolVersion, 20) || null }, tools: skills, security: scanTools(card.skills, card.description),
        price: ask?.status === 402 ? x402Price(ask) : null };
    }
    return null;
  };
  const { origin, pathname } = new URL(endpoint);
  for (const path of ['/.well-known/agent-card.json', '/.well-known/agent.json']) {
    const found = await readCard(origin + path);
    if (found) return found;
  }
  const res = await visit(fetchFn, endpoint, { lookup, headers: { accept: 'application/json' } });
  const latency = Date.now() - started;
  // "Not found" and no agent card means there is no agent at this address. An agent that lives under a path of its own
  // may keep its card there, so that is looked at before it is marked Down.
  if (res.status === 404 || res.status === 410) {
    const path = pathname.replace(/\/+$/, '');
    const found = path ? await readCard(`${origin}${path}/.well-known/agent-card.json`) : null;
    return found ?? { up: false, latency, note: `Answered ${res.status}: no agent at this address`, ...(unsure ? { again: true } : {}) };
  }
  return res.status < 500
    ? { up: true, latency, note: verdict(res.status) || 'Answered, but has no public agent card', price: res.status === 402 ? x402Price(res) : null }
    : { up: false, latency, note: `Answered ${res.status}`, again: true };
}

// Checks one listed agent. Never throws: a failure is a result too. `mayRetry` lets a run that is out of time skip the
// second try; the result then says `unsure`, so it isn't saved as an outage nobody confirmed.
export async function checkAgent(row, { fetchFn = fetch, lookup = dnsLookup, retryMs = RETRY_WAIT_MS, mayRetry = () => true } = {}) {
  const endpoint = row.endpoint;
  if (!endpoint) return { up: false, latency: null, note: 'No address to check' };
  const safe = await publicUrl(endpoint, lookup);
  if (safe.error) return { up: false, latency: null, note: safe.error };
  const a2a = row.source === 'erc8004' && !row.details?.mcp && row.details?.a2a;
  const once = async () => {
    try {
      return await (a2a ? checkA2a : checkMcp)(safe.url.href, { fetchFn, lookup, x402: Boolean(row.x402) });
    } catch (err) {
      const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return { up: false, latency: null, note: timeout ? `No answer within ${TIMEOUT_MS / 1000} seconds` : 'Could not connect', again: true };
    }
  };
  let { again, ...result } = await once();
  // An agent that was already Down has had its second try; it is only looked at once a day after that.
  if (!again || row.was_up === false || row.was_up === 0) return result;
  if (!mayRetry()) return { ...result, unsure: true };
  await new Promise((done) => setTimeout(done, retryMs));
  ({ again, ...result } = await once());
  return result;
}

// Risky findings nobody has read yet, for the log: they aren't shown until then (REVIEWED in src/security-check.js).
export function logToRead(id, found) {
  const waiting = toRead(id, found);
  if (waiting.length) console.log(`Security check, to read: ${safeJson({ id, found: waiting.map((f) => ({ key: reviewKey(id, f), ...f })) })}`);
}

// One health run: checks the agents that were checked longest ago (never-checked first), several at a time,
// until the time budget runs out. Returns how many were checked, how many answered, and which went down or came back.
export async function checkHealth({ db, fetchFn = fetch, lookup = dnsLookup, budgetMs = 200000, concurrency = 40, batch = 400, retryMs = RETRY_WAIT_MS }) {
  const started = Date.now();
  let checked = 0;
  let up = 0;
  let flagged = 0;
  let read = 0; // by the security check
  const changes = []; // agents that went down or came back since their last check, for the owners' emails
  const events = []; // the same changes for watched agents, for the public watch log
  while (Date.now() - started < budgetMs) {
    const due = await db.listed.dueForCheck(batch, strongIds());
    if (!due.length) break;
    const results = [];
    let i = 0;
    const worker = async () => {
      while (i < due.length && Date.now() - started < budgetMs) {
        const row = due[i++];
        const result = await checkAgent(row, { fetchFn, lookup, retryMs, mayRetry: () => Date.now() - started < budgetMs });
        // Out of time for its second try: it stays first in line for the next run.
        if (!result.unsure) results.push({ source: row.source, source_id: row.source_id, ...result });
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, due.length) }, worker));
    await db.listed.saveHealth(results);
    for (const r of results) {
      const row = due.find((d) => d.source === r.source && d.source_id === r.source_id);
      if (row && row.was_up != null && Boolean(row.was_up) !== Boolean(r.up)) {
        changes.push({ ref: row.tested_id || `${row.source}:${row.source_id}`, name: row.name, up: Boolean(r.up), note: r.note ?? null });
        // Polly's watch log (src/watch.js) keeps the agents people rely on: Polly Tested, claimed, or Peeked Strong.
        if (row.tested_id || row.claimed || batchPeek(row)) {
          events.push({ ref: row.tested_id || `${row.source}:${row.source_id}`, source: row.source, source_id: row.source_id, name: row.name,
            kind: r.up ? 'back' : 'down', note: r.up ? null : (r.note ?? null) });
        }
      }
    }
    if (events.length && db.watch) await db.watch.record(events.splice(0));
    for (const r of results) {
      if (r.security?.tools) read++;
      if (!r.security?.found.length) continue;
      flagged++;
      logToRead(r.source_id, r.security.found);
    }
    checked += results.length;
    up += results.filter((r) => r.up).length;
    if (due.length < batch) break;
  }
  // How many servers the findings come out of, so a share can be worked out.
  if (read) console.log(`Security check: ${safeJson({ checked, read, flagged })}`);
  return { checked, up, changes, ...(flagged ? { flagged } : {}) };
}
