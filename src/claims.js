// Claim your listing: a builder proves they own an agent listed here, and gets a "Claimed by its maker" label, a free
// basic check (does it answer, what tools, how fast) and a badge for their README or website that links back here.
// /claim with no listing (or a ref Polly doesn't know) is the public landing page makers are sent to. A real
// ?ref= still opens that one agent's claim page. Claiming never changes a grade: only the paid Polly Test does
// that, and every claimed page nudges towards it.
//
// How a builder proves it (we never judge who is telling the truth ourselves):
//   GitHub: they signed in with the GitHub account the registry already checked (MCP names io.github.<login>/…),
//     or the one Rob confirmed in data/agent-facts.json.
//   Website file: a code we give them, at https://<host>/.well-known/agent-parrot.txt, on a web address the listing
//     itself names (its endpoint, its website, or the domain the registry checked).
//   Repo file: the same code in agent-parrot.txt at the root of the code repo the listing names.
//   Wallet (ERC-8004): they sign a short message with the wallet that owns the agent on-chain. Free, no transaction.
// One owner per agent. Rob can remove a claim at /admin/claims.
import { hasBlueCheck } from './blue-check.js';
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { lookup as dnsLookup } from 'node:dns/promises';
import { agentById, allAgents } from './agents.js';
import { SOURCES } from './directories.js';
import { testedDetails, factsFor } from './makers.js';
import { listedPath, listedRef, mainRow } from './directory-views.js';
import { ownerPeekNoteBlock } from './peek-notes.js';
import { ownerDeepPeekBlock } from './deep-peek-notes.js';
import { deepPeek } from './deep-peeks.js';
import { parseRef } from './compare.js';
import { publicUrl, checkAgent } from './health.js';
import { pageNotFound } from './views.js';
import { claimPage, claimLandingPage, adminClaimsPage, badgeSvg, badgeStyle, CLAIM_NOTICES, claimAlertEmail, stopAlertsPage, claimLapseEmail } from './claim-views.js';
import { PROVENANCE_LABEL, provenanceOf } from './provenance.js';
import { messagePage } from './views.js';
import { ownerPeeksBlock } from './peek-badge-views.js';

export const CHECK_EVERY_MINUTES = 10; // an owner can run the free check this often
const FETCH_MS = 8000;
const MAX_BODY = 8 * 1024;
// Hosts nobody but the platform can put a file on, so they are no use as proof (the repo file covers code hosts).
const SHARED_HOSTS = new Set(['github.com', 'www.github.com', 'gitlab.com', 'npmjs.com', 'www.npmjs.com', 'pypi.org', 'registry.modelcontextprotocol.io']);

const hostOf = (url) => {
  try {
    const u = new URL(url);
    return ['https:', 'http:'].includes(u.protocol) ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};
export const githubRepo = (url) => {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([\w.-]{1,100}?)(?:\.git)?\/?$/.exec(String(url ?? '').trim());
  return m ? { owner: m[1], repo: m[2], url: `https://github.com/${m[1]}/${m[2]}` } : null;
};
const uniq = (list) => [...new Set(list.filter(Boolean))];

// What proves ownership of one agent: the GitHub logins, web hosts and code repos its listing names.
export function proofTargets({ makerKeys = [], urls = [], repos = [] }) {
  const logins = uniq(makerKeys.map((k) => (/^github:(.+)$/.exec(k ?? '') ?? [])[1]));
  const domains = makerKeys.map((k) => (/^web:(.+)$/.exec(k ?? '') ?? [])[1]);
  return {
    logins,
    wallets: uniq(makerKeys.map((k) => (/^wallet:(0x[0-9a-f]{40})$/.exec(String(k ?? '').toLowerCase()) ?? [])[1])),
    hosts: uniq([...domains, ...urls.map(hostOf)]).filter((h) => !SHARED_HOSTS.has(h)),
    repos: uniq(repos.map((r) => githubRepo(r)?.url)),
  };
}

// The agent a ref points at, with everything a claim needs. A listing that is one of our tested agents is that agent.
export async function claimable(db, refText) {
  const p = parseRef(refText);
  if (!p) return null;
  if (!p.source) {
    const agent = agentById(p.id);
    if (!agent) return null;
    const rows = await db.listed.forTested(agent.id);
    const d = testedDetails(agent, rows);
    const f = factsFor(agent.id);
    return {
      ref: agent.id, name: agent.name, path: `/agents/${encodeURIComponent(agent.id)}`, tested: agent, row: mainRow(rows),
      makerKey: d.makerKey,
      targets: proofTargets({
        makerKeys: [d.makerKey, ...rows.map((r) => r.maker_key)],
        // A marketplace page's address belongs to the marketplace, not the maker.
        urls: [f.website, agent.marketplaceId ? null : agent.url, ...rows.flatMap((r) => [r.endpoint, r.url])],
        repos: [f.repo, ...rows.map((r) => r.details?.repo)],
      }),
    };
  }
  if (!SOURCES[p.source]) return null;
  const r = await db.listed.get(p.source, p.id);
  if (!r) return null;
  if (r.tested_id && agentById(r.tested_id)) return claimable(db, r.tested_id);
  return {
    ref: listedRef(r), name: r.name, path: listedPath(r), tested: null, row: r, makerKey: r.maker_key,
    targets: proofTargets({ makerKeys: [r.maker_key], urls: [r.endpoint, r.url], repos: [r.details?.repo] }),
  };
}

// The code a member puts on their site or repo. The same member always gets the same code for the same agent,
// and nobody can work it out without the site's secret, so there's nothing to store.
export const claimToken = (secret, memberId, ref) =>
  `agent-parrot-verify=${createHmac('sha256', String(secret)).update(`claim|${memberId}|${ref}`).digest('hex').slice(0, 32)}`;

// Reads a small text file from a public address. No redirects, a time limit and a size cap. Never throws.
async function readSmall(url, { fetchFn, lookup }) {
  const safe = await publicUrl(url, lookup);
  if (safe.error) return null;
  try {
    const res = await fetchFn(safe.url.href, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_MS), headers: { 'user-agent': 'AgentParrot/1.0 (claim check)' } });
    if (res.status !== 200) return null;
    if (!res.body?.getReader) return (await res.text()).slice(0, MAX_BODY);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let text = '';
    while (text.length < MAX_BODY) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
    }
    reader.cancel().catch(() => {});
    return text.slice(0, MAX_BODY);
  } catch {
    return null;
  }
}

// Looks for the member's code (or any of several) on each host and repo the listing names. Returns what matched, or null.
export async function findToken(targets, token, { fetchFn = fetch, lookup = dnsLookup } = {}) {
  const tokens = [].concat(token).filter(Boolean);
  const places = [
    ...targets.hosts.map((h) => ({ proof: `https://${h}/.well-known/agent-parrot.txt`, url: `https://${h}/.well-known/agent-parrot.txt`, method: 'file' })),
    ...targets.repos.flatMap((r) => {
      const g = githubRepo(r);
      const raw = `https://raw.githubusercontent.com/${g.owner}/${g.repo}/HEAD`;
      return [{ proof: `${g.url} (agent-parrot.txt)`, url: `${raw}/agent-parrot.txt`, method: 'repo' },
        { proof: `${g.url} (.well-known/agent-parrot.txt)`, url: `${raw}/.well-known/agent-parrot.txt`, method: 'repo' }];
    }),
  ].slice(0, 10);
  for (const p of places) {
    const text = await readSmall(p.url, { fetchFn, lookup });
    if (text && tokens.some((t) => text.includes(t))) return p;
  }
  return null;
}

// Wallet proof. The member signs this message in their wallet (personal_sign). It names the agent, the member and their
// claim code, so a signature can't be reused for another agent or by another member.
export const walletMessage = (ref, memberId, token) =>
  `Agent Parrot: I own this agent and want to claim it.\nAgent: ${ref}\nMember: ${memberId}\n${token}`;

const hexBytes = (hex) => Uint8Array.from(hex.match(/../g).map((b) => Number.parseInt(b, 16)));
const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
// The address that signed `message` with Ethereum's personal_sign, or null if the signature doesn't parse.
export function recoverSigner(message, signature) {
  try {
    const sig = String(signature ?? '').trim().replace(/^0x/i, '');
    if (!/^[0-9a-f]{130}$/i.test(sig)) return null;
    let v = Number.parseInt(sig.slice(128), 16);
    if (v >= 27) v -= 27;
    if (v !== 0 && v !== 1) return null;
    const text = new TextEncoder().encode(message);
    const prefixed = new Uint8Array([...new TextEncoder().encode(`\x19Ethereum Signed Message:\n${text.length}`), ...text]);
    const point = secp256k1.Signature.fromCompact(sig.slice(0, 128)).addRecoveryBit(v).recoverPublicKey(keccak_256(prefixed));
    return `0x${toHex(keccak_256(point.toRawBytes(false).slice(1)).slice(-20))}`;
  } catch {
    return null;
  }
}
export const ownsByWallet = (targets, message, signature) => {
  const signer = recoverSigner(message, signature);
  return signer && targets.wallets?.includes(signer) ? signer : null;
};

export const ownsByGithub = (member, targets) =>
  Boolean(member?.github_login && targets.logins.includes(String(member.github_login).toLowerCase()));

// The free basic check's latest result for an agent: from its directory listing's health check.
export const checkResult = (row) => (row?.checked_at
  ? { up: Boolean(row.up), latency: row.latency_ms, tools: row.health?.tools?.length ?? 0, toolsMore: Boolean(row.health?.toolsMore), note: row.health?.note, at: row.checked_at }
  : null);

// Claim upkeep, once a day after the directory sync:
//   1. A claimed listing that has since been matched to a tested agent moves to the tested agent's own id.
//   2. Each claim's proof is looked for again once a week: the GitHub login still matches, or the code is still in the
//      file. If it's gone the owner gets one email; if it's still gone 30 days later the claim lapses (with a second
//      email) and anyone who can prove they own the agent can claim it. A failed fetch counts as missing, but one bad
//      day never removes a claim: it takes 30 days without the proof.
export const LAPSE_DAYS = 30;
export const RECHECK_DAYS = 7;
const DAY = 864e5;

// Where a file or repo claim's code was found, from the proof we saved. Null if we can't tell (then every place is tried).
function proofPlace(claim) {
  if (claim.method === 'file' && /^https:\/\/[^\s]+\/\.well-known\/agent-parrot\.txt$/.test(claim.proof)) return claim.proof;
  const m = /^(https:\/\/github\.com\/[^\s]+) \(([\w./-]+)\)$/.exec(claim.proof ?? '');
  const g = m && githubRepo(m[1]);
  return claim.method === 'repo' && g ? `https://raw.githubusercontent.com/${g.owner}/${g.repo}/HEAD/${m[2]}` : null;
}

export async function proofStillThere(claim, agent, { secret, fetchFn = fetch, lookup = dnsLookup }) {
  if (claim.method === 'github') return ownsByGithub({ github_login: claim.github_login }, agent.targets);
  // A wallet claim holds while the agent is still owned by the wallet that signed (it changes hands on-chain otherwise).
  if (claim.method === 'wallet') return agent.targets.wallets.includes((/0x[0-9a-f]{40}/.exec(claim.proof ?? '') ?? [])[0]);
  const tokens = [claim.agent_ref, claim.original_ref].filter(Boolean).map((ref) => claimToken(secret, claim.member_id, ref));
  const place = proofPlace(claim);
  if (!place) return Boolean(await findToken(agent.targets, tokens, { fetchFn, lookup }));
  const text = await readSmall(place, { fetchFn, lookup });
  return Boolean(text && tokens.some((t) => text.includes(t)));
}

export async function claimUpkeep({ db, config, sendEmail = null, fetchFn = fetch, lookup = dnsLookup, budgetMs = 30000, limit = 40, everyDays = RECHECK_DAYS, now = () => new Date() }) {
  const started = Date.now();
  const moved = (await db.claims.moveToTested()).length;
  await db.reviews.hideOwners();
  const report = { moved, checked: 0, missing: 0, lapsed: 0 };
  for (const c of await db.claims.dueForRecheck(limit, everyDays)) {
    if (Date.now() - started > budgetMs) break;
    const agent = await claimable(db, c.agent_ref);
    report.checked++;
    if (!agent || (await proofStillThere(c, agent, { secret: config.sessionSecret, fetchFn, lookup }))) {
      await db.claims.proofSeen(c.agent_ref);
      continue;
    }
    report.missing++;
    const name = agent.name;
    const tell = async (stage) => {
      if (!sendEmail || !c.email || !c.email_verified) return;
      await sendEmail(claimLapseEmail({ to: c.email, firstName: c.first_name || null, agentName: name, stage, method: c.method,
        claimUrl: `${config.baseUrl}/claim?ref=${encodeURIComponent(agent.ref)}`, lapseDays: LAPSE_DAYS })).catch((err) => console.error(`Claim email for ${c.agent_ref} failed:`, err));
    };
    if (!c.proof_missing_since) {
      await db.claims.proofMissing(c.agent_ref);
      await tell('missing');
    } else if (now() - new Date(c.proof_missing_since) >= LAPSE_DAYS * DAY) {
      await db.claims.remove(c.agent_ref);
      report.lapsed++;
      await tell('lapsed');
    } else {
      await db.claims.proofMissing(c.agent_ref);
    }
  }
  return report;
}

// Owner edits: the builder who claimed a listed agent can replace its description, website and logo. Plain text and
// https addresses only, and the page says the words came from the maker. Tested agents keep the confirmed facts in
// data/agent-facts.json, so they have no edit form. Rob can clear edits at /admin/claims.
export const EDIT_LIMITS = { description: 300, url: 300 };
const httpsUrl = (raw) => {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  try {
    const u = new URL(t);
    return u.protocol === 'https:' && t.length <= EDIT_LIMITS.url && !/\s/.test(t) ? u.href : null;
  } catch {
    return null;
  }
};
// Returns { edits } (null when every field is empty) or { error } naming the field that's wrong.
export function cleanEdits(body = {}) {
  const description = String(body.description ?? '').replace(/\s+/g, ' ').trim();
  if (description.length > EDIT_LIMITS.description) return { error: 'description' };
  const website = httpsUrl(body.website);
  if (website === null) return { error: 'website' };
  const logo = httpsUrl(body.logo);
  if (logo === null) return { error: 'logo' };
  const edits = Object.fromEntries(Object.entries({ description, website, logo }).filter(([, v]) => v));
  return { edits: Object.keys(edits).length ? edits : null };
}
// A listing as its page shows it, with the owner's edits on top of what the directory says.
export function withOwnerEdits(row, edits) {
  if (!row || !edits) return row;
  return { ...row, description: edits.description || row.description, url: edits.website || row.url, owner_logo: edits.logo || null, owner_edited: true };
}

// The label on agent pages: claimed, or an invitation to claim.
export async function claimInfo(db, ref) {
  return { ref, claim: (await db.claims.get(ref)) ?? null };
}

// How many matches the landing page shows. The directory search (/listed) is the full list.
const LANDING_TESTED = 8;
const LANDING_LISTED = 12;

// Search the tested agents and the directory copy, for the "find your listing" box on /claim.
// The directory search is the same one /listed uses (name or description, untested listings only).
export async function listingsForClaim(db, query) {
  const q = query.toLowerCase();
  const tested = allAgents()
    .filter((a) => a.name.toLowerCase().includes(q) || String(a.description ?? '').toLowerCase().includes(q))
    .slice(0, LANDING_TESTED)
    .map((a) => ({
      ref: a.id, name: a.name, grade: a.grade, path: `/agents/${encodeURIComponent(a.id)}`, description: a.description,
      note: `Polly Tested · Squawk Score ${Number(a.score)}`,
    }));
  const { rows, total } = await db.listed.search({ query, limit: LANDING_LISTED });
  const listed = rows.map((r) => ({
    ref: listedRef(r), name: r.name, grade: null, path: listedPath(r), description: r.description,
    note: `${SOURCES[r.source]?.name ?? 'Listed'}${r.maker_name ? ` · by ${r.maker_name}` : ''}`,
  }));
  return { hits: [...tested, ...listed], listedTotal: total, moreListed: total > rows.length };
}

// "Your agent is down" emails. The health run reports which agents went down or came back since their last check;
// each owner who has alerts on and a confirmed email hears about it, at most once a day per agent. These go to people
// who claimed the agent here, never to addresses found anywhere else. `max` keeps a bad night inside the email plan.
export const ALERTS_PER_RUN = 40;
export const alertStopToken = (secret, memberId, ref) =>
  createHmac('sha256', String(secret)).update(`claim-alerts|${memberId}|${ref}`).digest('base64url').slice(0, 32);
const validStop = (secret, memberId, ref, token = '') => {
  const a = Buffer.from(alertStopToken(secret, memberId, ref));
  const b = Buffer.from(String(token));
  return a.length === b.length && timingSafeEqual(a, b);
};
const stopUrl = (config, memberId, ref) =>
  `${config.baseUrl}/claim/alerts/stop?ref=${encodeURIComponent(ref)}&m=${encodeURIComponent(memberId)}&t=${alertStopToken(config.sessionSecret, memberId, ref)}`;

export async function sendClaimAlerts({ db, config, sendEmail, changes = [], max = ALERTS_PER_RUN }) {
  if (!sendEmail || !changes.length) return { sent: 0 };
  const byRef = new Map(changes.map((c) => [c.ref, c]));
  const owners = await db.claims.forAlerts([...byRef.keys()]);
  let sent = 0;
  for (const o of owners.slice(0, max)) {
    const c = byRef.get(o.agent_ref);
    const name = agentById(c.ref)?.name ?? c.name ?? c.ref;
    try {
      await sendEmail(claimAlertEmail({
        to: o.email, firstName: o.first_name || null, agentName: name, up: c.up, note: c.note,
        claimUrl: `${config.baseUrl}/claim?ref=${encodeURIComponent(c.ref)}`, stopUrl: stopUrl(config, o.member_id, c.ref),
      }));
      await db.claims.markAlerted(c.ref);
      sent++;
    } catch (err) {
      console.error(`Down alert for ${c.ref} failed:`, err);
    }
  }
  return { sent, skipped: Math.max(0, owners.length - max) };
}

export function claimRoutes({ db, config, adminOnly, fetchFn = fetch, lookup = dnsLookup, now = () => new Date() }) {
  const app = express.Router();
  const back = (res, ref, code) => res.redirect(303, `/claim?ref=${encodeURIComponent(ref)}&claim=${code}`);
  const memberOf = async (req) => (req.session.uid && (await db.get(req.session.uid))) || null;
  const member = async (req, res, next) => {
    req.member = await memberOf(req);
    if (!req.member) {
      const ref = String(req.body?.ref ?? '').trim();
      const dest = ref ? `/claim?ref=${encodeURIComponent(ref)}` : '/claim';
      return res.redirect(303, `/signin?next=${encodeURIComponent(dest)}`);
    }
    if (!req.member.consent_at) return res.redirect(303, '/join');
    next();
  };

  app.get('/claim', async (req, res) => {
    // No listing, or one Polly doesn't know: the public page (search, what claiming gives you, listings that look like yours).
    // A real ?ref= still opens that one agent's claim page.
    const refText = String(req.query.ref ?? '').trim();
    const agent = refText ? await claimable(db, refText) : null;
    if (!agent) {
      const query = String(req.query.q ?? '').trim().slice(0, 80);
      const m = await memberOf(req);
      const [search, claims] = await Promise.all([
        query ? listingsForClaim(db, query) : { hits: [], listedTotal: 0, moreListed: false },
        m ? claimsForMember(db, m) : { mine: [], found: [] },
      ]);
      // Logged-out visitors all see the same page, so it can be cached. A signed-in member's copy is forced private.
      res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
      return res.send(claimLandingPage({ query, ...search, missingRef: Boolean(refText), member: m, claims }));
    }
    const m = await memberOf(req);
    const claim = (await db.claims.get(agent.ref)) ?? null;
    const mine = Boolean(m && claim?.member_id === m.id);
    // The owner decides whether Peeks of their agent show a "Peeked by Polly" badge (src/peek-badges.js).
    const peeks = mine ? ownerPeeksBlock({ rows: await db.liteChecks.forRefs([agent.ref, agent.row ? listedRef(agent.row) : null].filter(Boolean)), ownerId: m.id, ref: agent.name }) : '';
    // Polly's own batch Peek of this server, whatever the band: private notes for the verified owner (src/peek-notes.js).
    const batchNote = mine && agent.row?.source === 'mcp' ? await db.peekNotes.latest(agent.row.source_id) : null;
    // Every check of its Deep Peek, passed or not, for the verified owner only (src/deep-peek-notes.js).
    const deepNote = mine && agent.row?.source === 'mcp' ? await db.deepPeekNotes.latest(agent.row.source_id) : null;
    const notes = ownerDeepPeekBlock({ note: deepNote, shown: deepNote ? deepPeek(agent.row, now()) : null }) + ownerPeekNoteBlock({ note: batchNote, ref: agent.ref });
    res.set('Cache-Control', 'private, no-store');
    res.send(claimPage({
      peeks: notes + peeks,
      agent, claim, member: m, joined: Boolean(m?.consent_at),
      mine,
      byGithub: ownsByGithub(m, agent.targets),
      token: m ? claimToken(config.sessionSecret, m.id, agent.ref) : null,
      walletMessage: m ? walletMessage(agent.ref, m.id, claimToken(config.sessionSecret, m.id, agent.ref)) : null,
      check: checkResult(agent.row), canCheck: Boolean(agent.row?.endpoint),
      notice: CLAIM_NOTICES[req.query.claim] ? req.query.claim : null,
      contactEmail: config.contactEmail,
    }));
  });

  app.post('/claim', member, async (req, res) => {
    const agent = await claimable(db, req.body.ref);
    if (!agent) return res.status(404).send(pageNotFound());
    const held = await db.claims.get(agent.ref);
    if (held) return back(res, agent.ref, held.member_id === req.member.id ? 'claimed' : 'taken');
    let proof = null;
    if (req.body.method === 'github') {
      if (ownsByGithub(req.member, agent.targets)) proof = { method: 'github', proof: `GitHub sign-in as ${req.member.github_login}` };
      else return back(res, agent.ref, 'github');
    } else if (req.body.method === 'wallet') {
      const message = walletMessage(agent.ref, req.member.id, claimToken(config.sessionSecret, req.member.id, agent.ref));
      const signer = ownsByWallet(agent.targets, message, req.body.signature);
      if (!signer) return back(res, agent.ref, 'wallet');
      proof = { method: 'wallet', proof: `Signed by ${signer}` };
    } else {
      proof = await findToken(agent.targets, claimToken(config.sessionSecret, req.member.id, agent.ref), { fetchFn, lookup });
      if (!proof) return back(res, agent.ref, 'notfound');
    }
    const saved = await db.claims.save(agent.ref, req.member.id, proof.method, proof.proof);
    await db.reviews.hideOwners(); // a maker's own review stops counting once they claim
    back(res, agent.ref, saved.member_id === req.member.id ? 'claimed' : 'taken');
  });

  // The owner runs the free basic check now, instead of waiting for the next regular one.
  app.post('/claim/check', member, async (req, res) => {
    const agent = await claimable(db, req.body.ref);
    if (!agent) return res.status(404).send(pageNotFound());
    const claim = await db.claims.get(agent.ref);
    if (claim?.member_id !== req.member.id) return back(res, agent.ref, 'notyours');
    if (!agent.row?.endpoint) return back(res, agent.ref, 'noaddress');
    if (claim.checked_at && Date.now() - new Date(claim.checked_at) < CHECK_EVERY_MINUTES * 60000) return back(res, agent.ref, 'slow');
    await db.claims.markChecked(agent.ref);
    const result = await checkAgent(agent.row, { fetchFn, lookup });
    await db.listed.saveHealth([{ source: agent.row.source, source_id: agent.row.source_id, ...result }]);
    back(res, agent.ref, 'checked');
  });

  // The owner switches down alerts on or off for one agent.
  app.post('/claim/alerts', member, async (req, res) => {
    const ref = String(req.body.ref ?? '');
    const claim = await db.claims.get(ref);
    if (claim?.member_id !== req.member.id) return back(res, ref, 'notyours');
    const on = req.body.on === 'yes';
    await db.claims.setAlerts(ref, req.member.id, on);
    back(res, ref, on ? 'alertson' : 'alertsoff');
  });

  // "Stop these emails" from an alert. The link opens a page with one button; mail apps' one-click unsubscribe posts.
  const stopLink = (req) => {
    const { ref, m, t } = req.query;
    return typeof ref === 'string' && typeof m === 'string' && validStop(config.sessionSecret, m, ref, t) ? { ref, m } : null;
  };
  app.get('/claim/alerts/stop', async (req, res) => {
    const s = stopLink(req);
    if (!s) return res.status(400).send(messagePage({ title: 'That link did not work', text: 'The link looks incomplete. Sign in and switch alerts off on the claim page instead.' }));
    const agent = await claimable(db, s.ref);
    res.set('Cache-Control', 'private, no-store');
    res.send(stopAlertsPage({ action: req.originalUrl, agentName: agent?.name ?? s.ref }));
  });
  app.post('/claim/alerts/stop', async (req, res) => {
    const s = stopLink(req);
    if (!s) return res.status(400).send('Bad link');
    await db.claims.setAlerts(s.ref, s.m, false);
    res.send(messagePage({ title: 'Alerts stopped', text: "We won't email you about this agent going down. You can switch alerts back on from its claim page." }));
  });

  // The owner edits what their listing says.
  app.post('/claim/edit', member, async (req, res) => {
    const agent = await claimable(db, req.body.ref);
    if (!agent) return res.status(404).send(pageNotFound());
    const claim = await db.claims.get(agent.ref);
    if (claim?.member_id !== req.member.id) return back(res, agent.ref, 'notyours');
    if (agent.tested) return back(res, agent.ref, 'tested');
    const { edits, error } = cleanEdits(req.body);
    if (error) return back(res, agent.ref, `bad${error}`);
    await db.claims.saveEdits(agent.ref, req.member.id, edits);
    back(res, agent.ref, 'edited');
  });

  app.post('/claim/release', member, async (req, res) => {
    const agent = await claimable(db, req.body.ref);
    if (!agent) return res.status(404).send(pageNotFound());
    await db.claims.release(agent.ref, req.member.id);
    back(res, agent.ref, 'released');
  });

  // The badge. Only claimed agents get one, and it only says what we measured.
  app.get('/badge.svg', async (req, res) => {
    const agent = await claimable(db, req.query.ref);
    const claim = agent ? await db.claims.get(agent.ref) : null;
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    const look = badgeStyle(req.query);
    if (!claim) return res.status(404).send(badgeSvg({ message: 'not claimed', colour: 'grey', ...look }));
    db.claims.badgeSeen(agent.ref).catch(() => {});
    res.send(badgeSvg({ ...badgeFor(agent), ...look }));
  });

  // An example of the badge a Full Polly Test earns, for the pages that sell the test. It is the real badge of a real
  // tested agent (SAMPLE_BADGE_AGENT, our own Cheap First), drawn from its grade data, so it never says more than the
  // real one would. It needs no claim because it is labelled as an example wherever it is shown.
  app.get('/badge-example.svg', (req, res) => {
    const agent = agentById(SAMPLE_BADGE_AGENT);
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    if (!agent) return res.status(404).send(badgeSvg({ message: 'no example', colour: 'grey', ...badgeStyle(req.query) }));
    res.send(badgeSvg({ ...badgeFor({ tested: agent }), ...badgeStyle(req.query) }));
  });

  // ----- Organiser -----
  app.get('/admin/claims', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.send(adminClaimsPage({ claims: await db.claims.forAdmin() }));
  });
  app.post('/admin/claims/clear-edits', adminOnly, async (req, res) => {
    await db.claims.clearEdits(String(req.body.ref ?? ''));
    res.redirect(303, '/admin/claims');
  });
  app.post('/admin/claims/remove', adminOnly, async (req, res) => {
    await db.claims.remove(String(req.body.ref ?? ''));
    res.redirect(303, '/admin/claims');
  });

  return app;
}

// The tested agent whose real badge is shown as the example (the same one as SAMPLE_REPORT in views.js).
export const SAMPLE_BADGE_AGENT = 'cloudflare-docs-mcp';

const FRESH_DAYS = 8;
const GRADE_COLOURS = { A: 'green', B: 'green', C: 'yellow', D: 'red', F: 'red' };
// What the badge says. A grade only for a Polly Tested agent; "Up" only if the last check was recent and it answered.
export function badgeFor(agent, now = new Date()) {
  if (agent.tested) {
    const when = agent.tested.gradedAt
      ? new Date(agent.tested.gradedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      : '';
    // `aside` is the provenance and the test date. The flat badge shows it; the card and rosette keep it in the title
    // so the picture stays the same size (src/claim-views.js).
    return { message: `Polly Tested · ${agent.tested.grade} · Squawk ${Number(agent.tested.score)}`, colour: GRADE_COLOURS[agent.tested.grade] ?? 'grey', grade: agent.tested.grade, score: Number(agent.tested.score), ...(hasBlueCheck(agent.tested, now.getTime()) ? { check: true } : {}),
      aside: [PROVENANCE_LABEL[provenanceOf(agent.tested)], when].filter(Boolean).join(' · ') };
  }
  const c = checkResult(agent.row);
  if (c && now - new Date(c.at) < FRESH_DAYS * 864e5) {
    const day = new Date(c.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return c.up ? { message: `Claimed · Up · checked ${day}`, colour: 'green' } : { message: `Claimed · Down · checked ${day}`, colour: 'red' };
  }
  return { message: 'Claimed', colour: 'grey' };
}

// Sign-in matching: listings that look like this member's (the registry-checked GitHub login they signed in with).
export async function claimsForMember(db, m) {
  const mine = await db.claims.mine(m.id);
  const found = m.github_login ? await db.claims.unclaimedFor(`github:${String(m.github_login).toLowerCase()}`) : [];
  const names = await Promise.all(mine.map(async (c) => ({ ...c, agent: await claimable(db, c.agent_ref) })));
  return { mine: names.filter((c) => c.agent), found };
}
