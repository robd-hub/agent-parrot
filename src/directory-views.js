// Pages for agents pulled in from other directories (src/directories.js).
import { readFileSync } from 'node:fs';
import { esc, layout, blueCheck, dateLabel, gradeBadge, peekButton, pageOgImage, breadcrumbLd, itemListLd, siteUrl } from './views.js';
import { ratingTag, ratingFact, reviewsBlock, makerReviewsBlock, makerRatingLine, makerRatingTag } from './review-views.js';
import { SOURCES, EXPLORERS } from './directories.js';
import { MAKER_KINDS, makerPath } from './makers.js';
import { securityFlags, cardFlags, toolPowers, POWERS } from './security.js';
import { publicSecurity, securityResult } from './security-check.js';
import { reportBox, flagItem } from './agent-report-views.js';
import { communityTag } from './agent-reports.js';
import { licenceInfo, privacyInfo } from './openness.js';
import { batchPeek, peekedStrongTag } from './batch-peeks.js';
import { COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD, usd } from './prices.js';

// A listed agent's own page: /listed/<source>/<id>. MCP ids have slashes, kept as path segments.
export const listedPath = (r) => `/listed/${encodeURIComponent(r.source)}/${String(r.source_id).split('/').map(encodeURIComponent).join('/')}`;

// One "label: value" line in a key details list. A blank shows as not known, with the reason when we have one.
const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener nofollow">${esc(text)}</a>`;
const row = (label, value, missing = 'Not given by the source') => `<div><dt>${esc(label)}</dt><dd>${value || `<span class="muted">${esc(missing)}</span>`}</dd></div>`;
const tags = (items) => (items?.length ? items.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ') : '');
// A link we found dead at our last look is shown as plain text with the reason, never as a live link.
const deadLink = (l) => `<span class="dead-link">${esc(l.name)} <span class="muted small">(${esc(l.dead)})</span></span>`;
// An agent's own address is for MCP or A2A clients, not a browser (opening one shows an error page), so it is shown as
// text to copy rather than a link.
const addressText = (l) => `${esc(l.name)}: <code class="address">${esc(l.url)}</code>`;
const linkList = (links) => links.filter(Boolean).filter((l) => l?.url).map((l) => (l.dead ? deadLink(l) : l.address ? addressText(l) : ext(l.url, l.name))).join(' · ');
const DEAD_LINKS = new Map(JSON.parse(readFileSync(new URL('../data/dead-links.json', import.meta.url), 'utf8')).links.map((l) => [l.url, l.reason]));

// Why a listed agent's own link is dead: it is in data/dead-links.json (checked by hand), or from what we already check
// (no extra visits): its GitHub repo wasn't found by
// the weekly code activity read, or its address answered "not found" (404) or "gone" (410) at the last health check.
// A wrong method or a key wall doesn't count: those addresses exist.
export function deadLinkReason(r, url) {
  if (!url) return null;
  if (DEAD_LINKS.has(url)) return `${DEAD_LINKS.get(url)} when we last looked`;
  const d = r.details ?? {};
  if (url === d.repo && /^https:\/\/github\.com\//.test(url) && r.activity && r.activity.found === false) return 'not found on GitHub at our last check';
  const gone = /^Answered (404|410)\b/.exec(r.health?.note ?? '');
  if (url === r.endpoint && r.checked_at && !r.up && gone) return `${gone[1] === '410' ? 'gone' : 'not found'} at our last check`;
  return null;
}
const day = (iso) => (iso ? esc(dateLabel(iso)) : '');
const makerLink = (name, key, url) => {
  const path = makerPath(key);
  const shown = url ? url.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
  return `${path ? `<a href="${esc(path)}">${esc(name)}</a>` : esc(name)}${url && shown !== name ? ` <span class="muted small">(${ext(url, shown)})</span>` : ''}`;
};
export const detailsList = (rows) => `<dl class="details">${rows.join('')}</dl>`;

// Health check results (src/health.js) for one listed agent.
const ms = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} seconds` : `${Number(n)} ms`);
export const healthTag = (r) => (!r.checked_at ? '' : r.up ? '<span class="tag tag-pass" title="Answered at the last health check">Up</span>'
  : '<span class="tag tag-fail" title="Did not answer at the last health check">Down</span>');
const toolsOf = (r) => r.health?.tools ?? null;
export function healthRows(r) {
  if (!r.endpoint) return [row('Health check', '', 'No address to check')];
  if (!r.checked_at) return [row('Health check', '', 'Not checked yet: Polly works through every listed agent, tested and claimed ones first')];
  const h = r.health ?? {};
  const uptime = r.checks ? Math.round((100 * r.up_checks) / r.checks) : null;
  return [
    row('Last health check', `${r.up ? '<b class="ok">Answered</b>' : '<b class="bad">No answer</b>'} on ${day(r.checked_at)}${h.note ? ` <span class="muted small">(${esc(h.note)})</span>` : ''}`),
    row('Response time', r.up && r.latency_ms != null ? esc(ms(r.latency_ms)) : '', 'Not measured'),
    row('Uptime', uptime == null ? '' : `${uptime}% <span class="muted small">of ${Number(r.checks)} ${r.checks === 1 ? 'check' : 'checks'}</span>`),
    h.server?.name ? row('Says it is', `${esc(h.server.name)}${h.server.version ? ` ${esc(h.server.version)}` : ''}${h.server.protocol ? ` <span class="muted small">protocol ${esc(h.server.protocol)}</span>` : ''}`) : '',
  ];
}
// Price per call, from the agent's own x402 offer at its last health check.
export function priceText(r) {
  const p = r?.health?.price;
  if (p?.display) return `${esc(p.display)} <span class="muted small">(the agent's own asking price at its last check; we never pay)</span>`;
  return '';
}
export const priceMissing = (r) => (r.x402 && !r.checked_at ? 'Takes x402 payments; the price is read at its first health check' : r.x402 ? 'Takes x402 payments, but did not name a price when asked without paying (it may only ask once a tool is used)'
  : r.source === 'mcp' ? 'Not stated' : 'No x402');
export const shortPrice = (r) => (Number.isFinite(r?.health?.price?.usd) ? `$${r.health.price.usd < 0.01 ? Number(r.health.price.usd.toFixed(6)) : r.health.price.usd.toFixed(2)}/call` : '');

// Code and on-chain activity rows.
export const ago = (iso) => {
  const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
  return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : d < 730 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`;
};
export function activityRows(r) {
  const d = r.details ?? {};
  const out = [];
  if (d.repo && /^https:\/\/github\.com\//.test(d.repo)) {
    const a = r.activity;
    out.push(row('Code activity', !a ? '' : !a.found ? '<span class="muted">Repository not found on GitHub (private, moved or deleted)</span>'
      : `${a.pushedAt ? `Last change ${esc(ago(a.pushedAt))} <span class="muted small">(${day(a.pushedAt)})</span>` : 'No changes recorded'}${a.archived ? ' · <b class="bad">Archived</b>' : ''}<br>
        <span class="muted small">${Number(a.stars).toLocaleString('en-GB')} ${a.stars === 1 ? 'star' : 'stars'} · ${Number(a.openIssues).toLocaleString('en-GB')} open issues and pull requests · ${Number(a.forks).toLocaleString('en-GB')} forks${a.language ? ` · ${esc(a.language)}` : ''}${a.license && a.license !== 'NOASSERTION' ? ` · ${esc(a.license)} licence` : ''}</span>`,
    'Not read yet: GitHub is checked for each repo once a week'));
  } else if (r.source === 'mcp') {
    out.push(row('Code activity', '', d.repo ? 'Code is not on GitHub, so not tracked' : 'No public code listed'));
  }
  if (r.source === 'erc8004') {
    out.push(row('Last on-chain activity', d.lastActivity ? `${esc(ago(d.lastActivity))} <span class="muted small">(${day(d.lastActivity)}, on the ERC-8004 registry)</span>` : '', 'Not recorded by the registry index'));
    out.push(row('Paid jobs', '', 'Not tracked: no public source counts them yet'));
  }
  return out;
}

// Licence and data-privacy rows (src/openness.js).
export const licenceHtml = (l) => (l.known ? `${l.open === true ? '<b class="ok">' : '<b>'}${esc(l.text)}</b>` : `<span class="muted">${esc(l.text)}</span>`)
  + (l.note ? ` <span class="muted small">(${esc(l.note)})</span>` : '');
export const privacyHtml = (p) => `${p.policy ? (p.policy.url ? ext(p.policy.url, p.policy.text) : esc(p.policy.text))
  : '<span class="muted">Privacy policy not known: the maker hasn\'t given us one</span>'}${p.lines.map((x) => `<br><span class="small">${esc(x)}</span>`).join('')}`;
const opennessRows = (l, p) => [row('Licence', licenceHtml(l)), row('Data privacy', privacyHtml(p))];

// The directory listing we health check for a tested agent: one with an address, MCP first.
export const mainRow = (rows = []) => rows.filter((r) => r.endpoint).sort((a, b) => (a.source === 'mcp' ? -1 : 1) - (b.source === 'mcp' ? -1 : 1))[0] ?? null;
export const compareHref = (ref) => `/compare?a=${encodeURIComponent(ref)}`;
export const listedRef = (r) => `${r.source}:${r.source_id}`;

export function toolsBlock(r) {
  const tools = toolsOf(r);
  if (!tools?.length) return '';
  const a2a = r.source === 'erc8004' && !r.details?.mcp;
  return `<section class="card section"><h2>What it can do: ${tools.length}${r.health?.toolsMore ? '+' : ''} ${a2a ? 'skills' : 'tools'}</h2>
    <p class="muted small">Read from the agent itself at its last health check.</p>
    <ul class="tool-list">${tools.map((t) => `<li><code>${esc(t.name)}</code>${toolPowers(t).map((p) => ` <span class="tag tag-mid">${esc(POWERS[p].label)}</span>`).join('')}${t.description ? ` <span class="muted">${esc(t.description)}</span>` : ''}</li>`).join('')}</ul></section>`;
}

// The Polly Security Check's result (src/security-check.js), or nothing when its tools haven't been read by it yet.
export function securityVerdict(s, { compact = false } = {}) {
  if (!s) return '';
  const head = `<strong class="sec-word sec-${esc(s.level)}">${esc(s.word)}</strong>`;
  if (compact) return `<p class="sec-line">${head}</p>`;
  // Powers and the address are in the flags below already.
  const found = s.reasons.filter((x) => !x.known);
  return `<p class="sec-line">Polly Security Check: ${head} <span class="muted">${esc(s.meaning)}</span></p>
    ${found.length ? `<ul class="flags">${found.map(flagItem).join('')}</ul>` : ''}`;
}

// Security flags (src/security.js) for an agent with a public address.
// `report` (from src/agent-reports.js reportSection) adds confirmed community reports to the flags, and the report button.
export function securityBlock(r, { intro = '', report = null, hiddenReply = false } = {}) {
  const flags = [...(report?.flags ?? []), ...securityFlags(r)];
  return `<section class="card section" id="security"><h2>Security</h2>
    ${securityVerdict(publicSecurity(r, { hiddenReply }))}${intro}<ul class="flags">${flags.map(flagItem).join('')}</ul>
    <p class="muted small">From the agent's address${r.source === 'graded' ? '' : ', its registry entry'} and the tools it listed at its last health check. Tool powers come from each tool's own safety notes where it gives them, otherwise from its name, so treat them as a guide, not a security audit.${report?.flags.length ? ' Community reports come from members and are shown only after Polly has checked them.' : ''}</p>
    ${reportBox(report)}</section>`;
}

// The reputation box on a maker's page and, smaller, on agent pages.
export function reputationBlock(rep, { compact = false, path } = {}) {
  if (!rep) return '';
  const cls = rep.label === 'Unproven' ? 'none' : rep.score >= 80 ? 'A' : rep.score >= 60 ? 'B' : rep.score >= 40 ? 'C' : 'F';
  const head = `<div class="rep-head"><span class="rep-score rep-${cls}">${Number(rep.score)}</span>
      <div><strong>Maker reputation: ${esc(rep.label)}</strong><br><span class="muted small">out of 100${path ? ` · <a href="${esc(path)}">See the maker</a>` : ''}</span></div></div>`;
  if (compact) return `<div class="rep compact">${head}</div>`;
  return `<div class="rep">${head}<ul class="rep-lines">${rep.lines.map((l) => `<li><b>${l.points > 0 ? '+' : ''}${Number(l.points)}</b>${l.of ? `<span class="muted">/${Number(l.of)}</span>` : ''} ${esc(l.text)}</li>`).join('')}</ul>
    <p class="muted small">Up to 70 points come from the grades of this maker's Polly Tested agents and up to 30 from trust signals. Makers with nothing tested can reach 30 at most.</p></div>`;
}

// Key details for a tested agent (from src/makers.js testedDetails). Only rows with a fact show (Rob, 15 Dec 2026:
// a list of "Not known yet" reads as a list of what's missing); the gaps become one invitation to the maker.
export function testedDetailsBlock(d, { gradedAt, rep, rows = [], own = null, report = null, makerRating = null, agentId = '', endpoint = '', hiddenReply = false } = {}) {
  const checked = mainRow(rows);
  const seen = checked ?? own; // its health check: its listing's, or its own when it has no listing (src/graded-health.js)
  const openserv = Boolean(d.connection?.startsWith('OpenServ'));
  const licence = licenceInfo({ row: checked ?? rows.find((r) => r.details?.repo), facts: d.facts, openserv });
  const privacy = privacyInfo({ row: checked, facts: d.facts, openserv, x402: d.x402 });
  const missing = [];
  const fact = (label, value, ask) => { if (value) return row(label, value); if (ask) missing.push(ask); return ''; };
  const connect = d.connection ? esc(d.connection) : endpoint ? `MCP server at <code>${esc(endpoint)}</code>` : '';
  const pricing = [esc(d.pricing ?? ''), seen ? priceText(seen) : ''].filter(Boolean).join('<br>') || (d.x402 ? 'Pay per call over x402' : '');
  const openness = [licence.known ? row('Licence', licenceHtml(licence)) : '', privacy.policy ? row('Data privacy', privacyHtml(privacy)) : ''];
  const list = [
    fact('Made by', d.maker ? makerLink(d.maker.name, d.makerKey, d.maker.url) : '', 'the maker'),
    fact('Links', linkList(d.links), 'links'),
    fact('First listed', d.firstListed ? `${day(d.firstListed)}${d.firstListedWhere ? ` <span class="muted small">(${esc(d.firstListedWhere)})</span>` : ''}` : ''),
    row('Polly Tested', day(gradedAt)),
    fact('Runs on', esc(d.platform ?? '')),
    fact('How to connect', connect),
    fact('AI model', esc(d.model ?? ''), 'the AI model'),
    d.version ? row('Version', esc(d.version)) : '',
    d.chains?.length ? row('Chains', tags(d.chains)) : '',
    fact('Pricing', pricing, 'pricing'),
    ...(seen ? [...healthRows(seen), ...activityRows(seen)] : []),
    ...openness,
  ];
  const ask = missing.length && agentId
    ? `<p class="details-ask">Is this yours? <a href="/claim?ref=${encodeURIComponent(agentId)}">Claim it</a> to add ${esc(missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0])}.</p>` : '';
  return `<section class="card section"><h2>Key details</h2>
    ${detailsList(list)}
    ${ask}
    ${d.note ? `<p class="muted small">${esc(d.note)}</p>` : ''}
    ${rep ? reputationBlock(rep, { compact: true, path: makerPath(d.makerKey) }) + makerRatingLine(makerRating, makerPath(d.makerKey)) : ''}
  </section>
  ${seen ? securityBlock(seen, { report, hiddenReply }) + toolsBlock(seen)
    : `<section class="card section" id="security"><h2>Security</h2>${report?.flags.length ? `<ul class="flags">${report.flags.map(flagItem).join('')}</ul>` : ''}${reportBox(report)}</section>`}`;
}

const PER_PAGE = 50;
export { PER_PAGE };

// Two letters for a card's picture when the owner hasn't added a logo (claimed listings can).
export function initials(name = '') {
  const words = String(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '?';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}
// The same picture, large (size 'xl'), heads the listed agent's own page.
const avatar = (r, size = '') => {
  const cls = `agent-avatar${size ? ` ${size}` : ''}`;
  const px = size === 'xl' ? 120 : 44;
  return r.owner_logo
    ? `<img class="${cls}" src="${esc(r.owner_logo)}" alt="" width="${px}" height="${px}" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="${cls}" aria-hidden="true">${esc(initials(r.name))}</span>`;
};

// Plain facts in quiet grey text: whether it answered its last check, tools, price, which registry.
function cardFacts(r) {
  const tools = toolsOf(r)?.length ? `${toolsOf(r).length}${r.health?.toolsMore ? '+' : ''} ${r.source === 'erc8004' && !r.details?.mcp ? 'skills' : 'tools'}` : '';
  return [r.checked_at ? (r.up ? 'Up' : 'Down') : '', tools, shortPrice(r) || '',
    r.source === 'erc8004' ? `ERC-8004${r.chain ? ` · ${r.chain}` : ''}` : 'MCP Registry', r.x402 ? 'x402' : '']
    .filter(Boolean).map(esc).join(' · ');
}

function listedCard(r, makerCounts = {}, rating = null, reports = null, makerRating = null, now = new Date()) {
  const link = listedPath(r);
  const others = (makerCounts[r.maker_key] ?? 0) - 1;
  const by = r.maker_name ? `by ${makerPath(r.maker_key) ? `<a href="${esc(makerPath(r.maker_key))}">${esc(r.maker_name)}</a>` : esc(r.maker_name)}${others > 0 ? ` (+${others.toLocaleString('en-GB')} more)` : ''}`
    : r.source === 'mcp' ? esc(r.source_id) : `Agent #${esc(r.source_id.split(':')[1])}`;
  const flags = [communityTag(reports), ...cardFlags(r)].filter(Boolean).slice(0, 2).map((f) => `<span class="tag ${f.level === 'bad' ? 'tag-fail' : 'tag-mid'}">${esc(f.text)}</span>`).join('');
  return `<div class="agent-card untested listed-card">
      ${avatar(r)}
      <span class="agent-main"><a class="agent-title" href="${esc(link)}">${esc(r.name)}</a>
        <span class="muted small">${by}</span>
        ${r.description ? `<span class="agent-desc">${esc(r.description)}</span>` : ''}
        <span class="agent-facts">${cardFacts(r)}</span></span>
      <span class="agent-tags">${peekedStrongTag(batchPeek(r, now))}${ratingTag(rating)}${makerRatingTag(makerRating)}${flags}
        <a class="owner-link small" href="/request?ref=${encodeURIComponent(listedRef(r))}">Is this yours? Get it graded</a></span>
    </div>`;
}

// A keyset cursor for /listed paging: where a row sits in the newest-first order (db.listed.search). Short and
// opaque in the address; readCursor turns it back, or gives null for anything malformed.
export const listedCursor = (r) => Buffer.from(JSON.stringify([r.sort_k, r.sort_n, r.source, r.source_id])).toString('base64url');
// A real date and time (no 31 February, no hour 25), as Postgres would accept it.
function realTime(k) {
  const [, y, mo, d] = k.match(/^(\d{4})-(\d\d)-(\d\d)/) ?? [];
  const day = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (day.getUTCMonth() !== Number(mo) - 1 || day.getUTCDate() !== Number(d)) return false;
  return Number.isFinite(Date.parse(k.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')));
}

export function readCursor(text) {
  if (!text || typeof text !== 'string' || text.length > 2000) return null;
  try {
    const [k, n, s, i] = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (![k, n, s, i].every((v) => typeof v === 'string') || !/^(-?infinity|\d{4}-\d\d-\d\d[ T][\d:.]+(Z|[+-]\d\d(:?\d\d)?)?)$/.test(k)) return null;
    // The shape alone lets "2026-13-45 99:99" through, which Postgres refuses with an error (a 500 page).
    if (!/^-?infinity$/.test(k) && !realTime(k)) return null;
    return { k, n, s, i };
  } catch {
    return null;
  }
}

export function listedPage({ rows, total, query, source, live = false, peeked = false, sort = 'new', strongTotal = 0, peekedCount = 0, now = new Date(), page, hasNewer = page > 1, hasOlder = false, counts, makerCounts = {}, ratings = {}, reports = {}, makerRatings = {} }) {
  const all = counts.reduce((n, c) => n + c.untested, 0);
  // Best first: the Peeked Strong agents fill the first pages and are read by page number; the rest by cursor.
  const strongPages = Math.ceil(strongTotal / PER_PAGE);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  // Older and Newer carry a cursor (the row at the edge of this page) so any page is a cheap read; page= only
  // numbers the page for the reader. Newer from page 2 goes straight back to the first page.
  const link = (p, s = source, l = live, cursor = null, pk = peeked, so = sort) => {
    const qs = new URLSearchParams();
    if (query) qs.set('q', query);
    if (s) qs.set('source', s);
    if (l) qs.set('live', '1');
    if (so === 'new') qs.set('sort', 'new');
    if (p > 1) qs.set('page', String(p));
    if (p > 1 && cursor) qs.set(cursor[0], cursor[1]);
    // Peeked Strong has its own address (MCP Registry only).
    return `${pk && (!s || s === 'mcp') ? '/listed/peeked-strong' : '/listed'}${qs.size ? `?${qs}` : ''}`;
  };
  const chip = (href, label, on) => `<a href="${esc(href)}"${on ? ' aria-current="page"' : ''}>${label}</a>`;
  const toggle = (href, label, on, title = '') => `<a class="toggle${on ? ' on' : ''}" href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}>${on ? '✓ ' : ''}${label}</a>`;
  const filtered = Boolean(query || live || peeked);
  return layout(peeked ? 'Peeked Strong MCP servers' : 'All agents', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">All agents</p>
      ${peeked ? `<h1>${peekedCount ? `${peekedCount.toLocaleString('en-GB')} ` : ''}Peeked Strong MCP servers</h1>
      <p class="lead">These MCP servers did well on Polly's quick check of three real calls. <a href="/methodology#batch-peeks">How a Peek works</a>. <a href="/mcp-servers">Browse them by category</a>.
        Graded agents are ranked in the <a href="/agents">Pecking Order</a>.</p>
      <p><a class="btn ghost" href="/peeked-strong-badge">Built one of these? Get your free README badge</a></p>` : `<h1>${all ? `${all.toLocaleString('en-GB')} agents` : 'Agents'} from public registries</h1>
      <p class="lead">Find one, <a href="/compare">compare two side by side</a>, or <a href="/request">get yours graded</a>.
        Graded agents are ranked in the <a href="/agents">Pecking Order</a>.</p>`}
    </div><img src="/polly/directory.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    <form method="get" action="${peeked ? '/listed/peeked-strong' : '/listed'}" class="listed-search" role="search">
      ${source ? `<input type="hidden" name="source" value="${esc(source)}">` : ''}
      <label class="sr-only" for="listed-q">Search agents</label>
      <input id="listed-q" name="q" value="${esc(query)}" maxlength="80" placeholder="Search by name or what it does">
      ${live ? '<input type="hidden" name="live" value="1">' : ''}
      ${sort === 'new' ? '<input type="hidden" name="sort" value="new">' : ''}
      <button type="submit">Search</button>
    </form>
    <nav class="tabs tabs-wrap listed-filters" aria-label="Filters">
      ${chip(link(1, ''), `All <span class="count">${all.toLocaleString('en-GB')}</span>`, !source)}
      ${Object.entries(SOURCES).map(([id, s]) => chip(link(1, id), `${esc(s.name)} <span class="count">${(counts.find((c) => c.source === id)?.untested ?? 0).toLocaleString('en-GB')}</span>`, source === id)).join('')}
      <span class="filter-gap" aria-hidden="true"></span>
      ${peekedCount && source !== 'erc8004' ? toggle(link(1, source, live, null, !peeked), `Peeked Strong <span class="count">${peekedCount.toLocaleString('en-GB')}</span>`, peeked, "Did well on Polly's quick check of three real calls") : ''}
      ${toggle(link(1, source, !live), 'Up now', live, 'Answered its last health check')}
    </nav>
    <p class="listed-sort small">${filtered && total ? `<span>${total.toLocaleString('en-GB')} ${total === 1 ? 'agent' : 'agents'}${query ? ` matching "${esc(query)}"` : ''}</span>` : ''}
      <span class="sort-switch">Sort: ${sort === 'new' ? `<a href="${esc(link(1, source, live, null, peeked, 'best'))}">Best first</a> · <b>Newest</b>` : `<b>Best first</b> · <a href="${esc(link(1, source, live, null, peeked, 'new'))}">Newest</a>`}</span></p>
    <div class="agent-list">${rows.map((r) => listedCard(r, makerCounts, ratings[listedRef(r)], reports[listedRef(r)], makerRatings[r.maker_key], now)).join('') || `<p class="muted">${all ? 'No agents match that search.' : 'Nothing synced yet. Check back tomorrow.'}</p>`}</div>
    ${pages > 1 && rows.length ? `<nav class="pager" aria-label="Pages">
      ${hasNewer ? `<a class="btn ghost small" href="${esc(link(page - 1, source, live, page - 1 > strongPages && !(sort === 'best' && peeked) ? ['before', listedCursor(rows[0])] : null))}">Previous</a>` : ''}
      <span class="muted small">Page ${page} of ${pages.toLocaleString('en-GB')}</span>
      ${hasOlder ? `<a class="btn ghost small" href="${esc(link(page + 1, source, live, (page > strongPages || (page === strongPages && strongTotal % PER_PAGE)) && !(sort === 'best' && peeked) ? ['after', listedCursor(rows.at(-1))] : null))}">Next</a>` : ''}</nav>` : ''}
    <section class="card cta-card section">
      <img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>Built one of these?</h2>
        <p>Get it Polly Tested and it moves into the directory with a real grade, every answer and a place in the Pecking Order.</p>
        <a class="btn" href="/request">Request a Full Polly Test</a></div>
    </section>`, { description: peeked
    ? `${peekedCount ? `${peekedCount.toLocaleString('en-GB')} MCP servers` : 'MCP servers'} from the Official MCP Registry that did well on Polly's quick check of three real calls, health-checked twice a day.`
    : 'Search and compare AI agents from the Official MCP Registry and the on-chain ERC-8004 registry, health-checked twice a day.', ogImage: pageOgImage('listed'),
    // Search results stay out of search engines, so they get no list markup.
    jsonLd: () => (query ? null : [breadcrumbLd(peeked ? [['All agents', '/listed'], ['Peeked Strong', '/listed/peeked-strong']] : [['All agents', '/listed']]),
      itemListLd(peeked ? 'Peeked Strong MCP servers' : 'AI agents from public registries', rows.map((r) => ({ name: r.name, path: listedPath(r) })))].filter(Boolean)) });
}

// "Listed on" badges for a tested agent's page.
export function listedOnBlock(list) {
  if (!list.length) return '';
  return `<div class="listed-on"><span class="muted small">Also listed on</span>
    ${list.map((l) => {
      const label = `${esc(l.name)}${l.detail ? ` <span class="muted">${esc(l.detail)}</span>` : ''}`;
      return l.url ? `<a class="tag" href="${esc(l.url)}" target="_blank" rel="noopener">${label}</a>` : `<span class="tag">${label}</span>`;
    }).join('')}</div>`;
}

// What the Polly Security Check found, for Rob to read: worst first, with the words each finding rests on.
export function adminSecurityPage({ counts, rows, isPublic }) {
  return layout('Security check', `<section class="card">
    <div class="card-head"><h1>Security check</h1><nav class="tabs inline-tabs"><a href="/admin">Admin</a><a href="/admin/directories">Directories</a></nav></div>
    <p><b>${Number(counts?.read ?? 0).toLocaleString('en-GB')}</b> agents read, <b>${Number(counts?.flagged ?? 0).toLocaleString('en-GB')}</b> with something to look at. ${isPublic ? 'Results show on the site.' : 'Nothing here shows on the site yet.'}</p>
  </section>
  ${rows.map((r) => {
    const s = securityResult(r);
    return s ? `<section class="card"><h2><a href="${esc(listedPath(r))}">${esc(r.name)}</a> <span class="sec-word sec-${esc(s.level)}">${esc(s.word)}</span></h2>
    <p class="muted small">${esc(r.endpoint ?? '')}</p><ul class="flags">${s.reasons.map(flagItem).join('')}</ul></section>` : '';
  }).join('') || '<section class="card"><p>Nothing found yet. It fills up as the health checks run, twice a day.</p></section>'}`);
}

export function adminDirectoriesPage({ counts, state, hasGraphKey, hasGithubToken = false, report, health, healthReport }) {
  const line = (id) => {
    const c = counts.find((x) => x.source === id);
    const at = state[`sync_${id}_at`];
    return `<tr><td>${esc(SOURCES[id].name)}</td><td>${Number(c?.total ?? 0).toLocaleString('en-GB')}</td><td>${Number(c?.untested ?? 0).toLocaleString('en-GB')}</td>
      <td>${at ? esc(dateLabel(at)) : '<span class="muted">not finished yet</span>'}</td></tr>`;
  };
  return layout('Directories', `<section class="card">
    <div class="card-head"><h1>Other directories</h1><nav class="tabs inline-tabs"><a href="/admin">Admin</a><a href="/admin/security">Security check</a><a href="/listed">See the page</a></nav></div>
    <p>Agents are copied in every morning at 05:00 UTC. A big first copy can take a few runs: each run carries on where the last stopped, and one run can take up to 3 minutes.
      Press the button to run one now.</p>
    ${report ? `<div class="notice"><ul>${report.map((r) => `<li><b>${esc(SOURCES[r.source].name)}:</b> ${r.skipped ? esc(r.skipped)
      : `${Number(r.saved)} saved, ${Number(r.removed)} taken out. ${r.done ? 'Up to date.' : 'More to copy: run it again.'}`}${r.error ? ` <span class="error">${esc(r.error)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
    ${hasGraphKey ? '' : '<p class="muted">ERC-8004 is off until GRAPH_API_KEY is set in Vercel (a free key from thegraph.com/studio).</p>'}
    <div class="table-scroll"><table><thead><tr><th>Directory</th><th>Agents</th><th>Not tested</th><th>Last full copy</th></tr></thead>
      <tbody>${Object.keys(SOURCES).map(line).join('')}</tbody></table></div>
    <form method="post" action="/admin/directories/sync"><button type="submit">Copy now</button></form>
  </section>
  <section class="card">
    <h2>Health checks</h2>
    <p>Each agent with an address gets one short visit at most once a day, to see if it answers and what tools it lists. Runs twice a day; each run checks the ones checked longest ago.</p>
    ${healthReport ? `<div class="notice">Checked ${Number(healthReport.checked)}; ${Number(healthReport.up)} answered.${healthReport.activity
      ? ` GitHub activity read for ${Number(healthReport.activity.checked)} ${healthReport.activity.checked === 1 ? 'repo' : 'repos'}.${healthReport.activity.stopped ? ` ${esc(healthReport.activity.stopped)}.` : ''}` : ''}</div>` : ''}
    ${hasGithubToken ? '' : '<p class="muted small">Code activity is read from GitHub without a key, so only about 25 repos a run. Add a GITHUB_TOKEN in Vercel (a fine-grained token with no extra permissions) to read up to 400.</p>'}
    ${health ? `<p><b>${Number(health.checked).toLocaleString('en-GB')}</b> of ${Number(health.checkable).toLocaleString('en-GB')} checked so far, <b>${Number(health.up).toLocaleString('en-GB')}</b> answered last time.</p>` : ''}
    <form method="post" action="/admin/directories/health"><button type="submit">Check a batch now</button></form>
  </section>`, { wide: true });
}

// A listing the directory sync took out (delisted_agents). Its old links land here instead of on a 404.
export function delistedPage({ gone }) {
  const source = SOURCES[gone.source]?.name ?? gone.source;
  return layout(`${gone.name}: no longer listed`, `<section class="card narrow"><img src="/parrot.svg" width="64" height="64" alt="">
    <p class="eyebrow">${esc(source)}</p>
    <h1>No longer listed</h1>
    <p><b>${esc(gone.name)}</b> has left our list${gone.removed_at ? ` (${esc(dateLabel(gone.removed_at))})` : ''}. Its entry in the ${esc(source)} was taken down, or no longer gives an address agents can call.</p>
    ${gone.name === gone.source_id ? '' : `<p class="muted small">${esc(gone.source_id)}</p>`}
    <p>Is it yours? Put the entry back and it returns here after our next daily update.</p>
    <p><a class="btn" href="/listed">Browse all agents</a></p></section>`, { noindex: true, ogImage: pageOgImage('listed') });
}

// One listed agent's page, with everything its directory says about it.
export function listedAgentPage({ r, rep, more = [], reviews = null, report = null, claim = '', makerRating = null, costCheck = '', peek = false, peeked = '', quickChecked = false, workRecord = '', robots = '' }) {
  const d = r.details ?? {};
  const isMcp = r.source === 'mcp';
  const kind = MAKER_KINDS[String(r.maker_key).split(':')[0]];
  const connect = isMcp
    ? [d.transports?.length ? `MCP over ${d.transports.join(', ')}` : 'MCP', d.needsKey ? 'needs a key or payment' : ''].filter(Boolean).join(', ')
    : [d.mcp ? `MCP${d.mcp.version ? ` ${d.mcp.version}` : ''}` : '', d.a2a ? `A2A${d.a2a.version ? ` ${d.a2a.version}` : ''}` : ''].filter(Boolean).join(' and ');
  const withDead = (l) => ({ ...l, dead: deadLinkReason(r, l.url) });
  const links = [
    r.url && r.url !== d.repo ? withDead({ name: 'Website', url: r.url }) : null,
    d.repo ? withDead({ name: 'Code', url: d.repo }) : null,
    r.endpoint ? { ...withDead({ name: 'Agent address', url: r.endpoint }), address: true } : null,
    d.registration ? { name: 'Registration file', url: d.registration } : null,
    isMcp ? { name: 'Registry entry (raw data)', url: `https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(r.source_id)}` } : null,
    !isMcp && d.owner && EXPLORERS[r.source_id.split(':')[0]] ? { name: 'Owner on the block explorer', url: r.maker_url } : null,
  ];
  return layout(r.name, `
    <section class="agent-hero">
      ${avatar(r, 'xl')}
      <div>
        <p class="eyebrow">${esc(SOURCES[r.source]?.name ?? r.source)}${r.chain ? ` · ${esc(r.chain)}` : ''}</p>
        ${healthTag(r)} ${claim}
        <h1>${esc(r.name)}</h1>
        ${r.description ? `<p class="lead">${esc(r.description)}</p>` : '<p class="lead muted">No description given.</p>'}
        ${r.owner_edited ? '<p class="muted small">Description and links from its maker.</p>' : ''}
        <div class="hero-actions">
          ${r.url && !deadLinkReason(r, r.url) ? `<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener nofollow">Visit the agent</a>` : ''}
          <a class="btn ghost" href="/request?ref=${encodeURIComponent(listedRef(r))}">Test this agent</a>
          <a class="btn ghost" rel="nofollow" href="${esc(compareHref(listedRef(r)))}">Compare</a>
        </div>
        <div class="listed-status">
          ${peeked}
          <p class="meaning">${quickChecked ? '' : "Polly hasn't checked this agent's work. "}The details below are what ${r.owner_edited ? 'its maker and its directory say' : 'its directory says'}.</p>
          ${reviews ? `<div class="facts">${ratingFact(reviews.summary)}</div>` : ''}
        </div>
      </div>
    </section>
    <section class="card section"><h2>Key details</h2>
      ${detailsList([
        row('Made by', r.maker_name ? `${makerLink(r.maker_name, r.maker_key, isMcp ? r.maker_url : null)}${kind ? ` <span class="muted small">${esc(kind.name)}${kind.checked ? ', checked by the registry' : ''}</span>` : ''}` : ''),
        row('Links', linkList(links)),
        row(isMcp ? 'First published' : 'Registered on chain', day(r.first_published_at)),
        row('Last updated', day(r.updated_at)),
        row(isMcp ? 'Registry name' : 'Agent number', esc(isMcp ? r.source_id : `#${r.source_id.split(':')[1]}`)),
        isMcp ? row('Version', esc(d.version ?? '')) : row('Chain', esc(r.chain ?? '')),
        row('How to connect', esc(connect)),
        isMcp ? row('Packages', tags([...new Set((d.packages ?? []).map((p) => `${p.type}: ${p.id}`))]), 'None: hosted only') : '',
        !isMcp ? row('ENS name', esc(d.ens ?? ''), 'None') : '',
        !isMcp ? row('Skills', tags(d.skills), 'None listed') : '',
        !isMcp ? row('Trust methods', tags(d.trusts), 'None listed') : '',
        !isMcp ? row('On-chain feedback', d.feedback ? `${Number(d.feedback).toLocaleString('en-GB')} ${d.feedback === 1 ? 'entry' : 'entries'}` : '', 'None yet') : '',
        row('Price per call', priceText(r), priceMissing(r)),
        row('AI model', '', 'Not published: neither registry asks for it'),
        ...healthRows(r),
        ...activityRows(r),
        ...opennessRows(licenceInfo({ row: r }), privacyInfo({ row: r })),
      ])}
    </section>
    ${costCheck}
    ${workRecord}
    ${securityBlock(r, { report })}
    ${toolsBlock(r)}
    ${reviews ? reviewsBlock(reviews) : ''}
    ${rep ? `<section class="card section"><h2>Who made it</h2>${reputationBlock(rep, { path: makerPath(r.maker_key) })}${makerRatingLine(makerRating, makerPath(r.maker_key))}
      ${more.length ? `<h3>More from ${esc(r.maker_name)}</h3><ul class="plain-list">${more.map((m) => `<li><a href="${esc(listedPath(m))}">${esc(m.name)}</a></li>`).join('')}</ul>` : ''}</section>` : ''}
    <section class="card cta-card section">
      <img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>Did you build ${esc(r.name)}?</h2>
        <p>Get it Polly Tested and it moves into the directory with a real grade, and your maker reputation goes up with it.${peek ? ' Not ready to pay? A free Polly Peek takes a quick look first, private to you.' : ''} Paying for an expensive model? A Cost Check shows what a cheap one would save.</p>
        <div class="cta-actions"><a class="btn" href="/request?ref=${encodeURIComponent(listedRef(r))}">Request a Full Polly Test</a>
        ${peek ? peekButton(listedRef(r)) : ''}
        <a class="btn ghost" href="/cost-check?ref=${encodeURIComponent(listedRef(r))}">Cost Check (${usd(COST_CHECK_PRICE_USD)})</a></div></div>
    </section>`, { description: `${r.name}${r.maker_name ? ` by ${r.maker_name}` : ''}: ${r.description || 'an AI agent'} Listed on ${SOURCES[r.source]?.name ?? r.source}.`, ogImage: pageOgImage('listed'), robots,
    jsonLd: () => [{ '@type': 'SoftwareApplication', name: r.name, ...(r.description ? { description: r.description } : {}), url: siteUrl(listedPath(r)),
      applicationCategory: isMcp ? 'MCP server' : 'AI agent', operatingSystem: 'Web',
      ...(r.maker_name ? { author: { '@type': 'Organization', name: r.maker_name } } : {}),
      ...(r.url && /^https:\/\//i.test(r.url) ? { sameAs: r.url } : {}) },
    breadcrumbLd([['All agents', '/listed'], [r.name, listedPath(r)]])] });
}

// A maker's page: their reputation, their tested agents and everything else they have listed.
export function makerPage({ key, name, url, rep, tested, listed, total, ratings = {}, memberRating = null, recentReviews = [] }) {
  const [kindId] = key.split(':');
  const kind = MAKER_KINDS[kindId];
  return layout(`${name}: maker reputation`, `
    <section class="page-head">
      <p class="eyebrow">Maker · ${esc(kind.name)}${kind.checked ? ', checked by the Official MCP Registry' : ''}</p>
      <h1>${esc(name)}</h1>
      ${url ? `<p>${ext(url, url.replace(/^https?:\/\//, ''))}</p>` : ''}
      ${kindId === 'wallet' ? '<p class="muted small">A wallet shows who controls these registrations, not who they are.</p>' : ''}
    </section>
    <section class="card section">${reputationBlock(rep)}</section>
    ${makerReviewsBlock({ summary: memberRating, recent: recentReviews, name, names: Object.fromEntries(tested.map((a) => [a.id, a.name])) })}
    <section class="section"><h2>Polly Tested</h2>
      <div class="agent-list">${tested.map((a) => `<a class="agent-card" href="/agents/${esc(a.id)}">${gradeBadge(a.grade)}<span class="agent-main"><strong>${esc(a.name)}${blueCheck(a)}</strong>
        <span class="muted small">Squawk Score ${Number(a.score)}</span><span class="agent-desc">${esc(a.description)}</span></span><span class="agent-tags">${ratingTag(ratings[a.id])}</span></a>`).join('') || '<p class="muted">Nothing tested yet.</p>'}</div></section>
    <section class="section"><h2>Listed elsewhere${total ? ` (${Number(total).toLocaleString('en-GB')})` : ''}</h2>
      <div class="agent-list">${listed.filter((r) => !r.tested_id).map((r) => listedCard(r, {}, ratings[listedRef(r)])).join('') || '<p class="muted">Nothing else listed.</p>'}</div>
      ${total > listed.length ? `<p class="muted small">Showing the newest ${listed.length}.</p>` : ''}</section>`,
  { description: `${name}: maker reputation ${rep.score}/100 (${rep.label}) on Agent Parrot, from the grades of their agents and trust signals.` });
}
