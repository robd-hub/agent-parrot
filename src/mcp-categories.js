// MCP server category hubs (SEO plan, 18 Dec 2026): /mcp-servers and /mcp-servers/<category>, "best <category>
// MCP servers" pages that put Polly graded servers first, then the Peeked Strong servers in that field.
//
// Everything comes from static files, plus one small read of which servers have left the registry (kept at the edge
// for a day), so crawlers hardly ever reach the database:
// - data/agents.json (grades) and TESTED below (which category a graded MCP server belongs to, by hand);
// - data/batch-peeks.json (who is Peeked Strong, and until when; src/batch-peeks.js);
// - data/mcp-categories.json (each Peeked Strong server's registry title, description and category), made by
//   scripts/make-mcp-categories.mjs from the Official MCP Registry with the rules in CATEGORIES. Remake it after
//   each Peek batch. A Peeked Strong server with no clear category is simply left out of the hubs.
// Display only: a hub never changes a grade or a place, and a Peek is labelled as a quick check.
import { readFileSync } from 'node:fs';
import { allAgents } from './agents.js';
import { batchPeek } from './batch-peeks.js';

// First match wins, so the narrower fields come first. `not` turns away common false matches.
export const CATEGORIES = [
  { slug: 'docs', name: 'documentation', title: 'Documentation and knowledge',
    intro: 'MCP servers that search and read documentation, API references and reference knowledge, so an agent answers from the source.',
    match: /\b(documentation|docs\b)/, not: /placeholder/ },
  { slug: 'security', name: 'security', title: 'Security',
    intro: 'MCP servers for vulnerability lookups, dependency and supply-chain checks, and scam or rug-pull screening.',
    match: /\b(cves?\b|vulnerab|malware|phishing|firewall|threat intel|pentest|supply-chain|security (checks?|scan|audit|advisor)|rug|drainer|scam (check|scan))/, not: /social security|home theater/ },
  { slug: 'crypto', name: 'crypto', title: 'Crypto and on-chain data',
    intro: 'MCP servers for blockchain data, token checks, wallets and crypto market data.',
    match: /\b(crypto|blockchain|bitcoin|btc\b|ethereum|solana|on-?chain|defi|stablecoins?|xrpl|tron\b|web3|nft|ens names?|tokens? (risk|launch|data))/ },
  { slug: 'finance', name: 'finance', title: 'Finance',
    intro: 'MCP servers for market data, tax, payroll, loans, insurance and money maths.',
    match: /\b(financial|finance\b|stocks?\b|market data|trading|investors?|investing|investment|tax(es)?\b|payroll|loans?\b|mortgages?|accounting|bookkeeping|invoices?|banking|forex|exchange rates?|bullion|insurance|salary|valuation|409a|options (flow|gamma|chain))/, not: /happy hour/ },
  { slug: 'developer-tools', name: 'developer tool', title: 'Developer tools',
    intro: 'MCP servers for code, deploys, hosting, databases, UI components and model sizing.',
    match: /\b(developers?|coding|source code|github|sdk\b|deploys?|database|sql\b|devops|ui components?|react\b|typescript|python|javascript|json\b|xml\b|regex|npm\b|docker|kubernetes|lint(er)?\b|gpu|vram|static (site|hosting)|api reference|hosting)/, not: /happy hour|profile of|portfolio/ },
  { slug: 'travel', name: 'travel', title: 'Travel',
    intro: 'MCP servers for flights, hotels, trips, eSIMs, visas and getting around.',
    match: /\b(travel|flights?|hotels?|trips?|esims?|airport|cruises?|tours?\b|vacations?|holidays?\b|visas?\b|ferry|airfare|car rental|campers?)/ },
  { slug: 'jobs', name: 'jobs', title: 'Jobs and hiring',
    intro: 'MCP servers for job listings, hiring signals and careers.',
    match: /\b(jobs?\b|hiring|careers?|recruit\w*|résumé|resumes?|vacanc\w*|job board)/, not: /job (envelope|chain)|jobs to be done/ },
  { slug: 'legal', name: 'legal', title: 'Legal and compliance',
    intro: 'MCP servers for laws, regulations, courts and compliance checks.',
    match: /\b(legal|laws?\b|court|regulations?|regulatory|gdpr|attorneys?|lawyers?|statutes?|legislation)/ },
  { slug: 'health', name: 'health', title: 'Health',
    intro: 'MCP servers for health, medicines, clinics and nutrition reference.',
    match: /\b(health|medical|clinics?|drugs?|medicines?|peptides?|doctors?|dentists?|therapy|nutrition|calories?|hospitals?|patients?|medicare|supplements?)/, not: /domain health|site health|healthcheck/ },
  { slug: 'real-estate', name: 'real estate', title: 'Real estate',
    intro: 'MCP servers for property listings, rents and housing data.',
    match: /\b(property|properties|real estate|rentals?|housing|landlords?|apartments?|homes? for sale|rent\b)/, not: /car rental|trailer rental|ice rental/ },
  { slug: 'marketing', name: 'marketing', title: 'Marketing and SEO',
    intro: 'MCP servers for SEO, ads, email deliverability and AI search visibility.',
    match: /\b(seo\b|marketing|advertising|google ads|deliverability|social media|lead generation|influencers?|sponsorships?|ai visibility|aeo\b)/ },
  { slug: 'ecommerce', name: 'ecommerce', title: 'Shopping and ecommerce',
    intro: 'MCP servers for online stores, product catalogues, deals and discount codes.',
    match: /\b(shopify|ecommerce|e-commerce|online store|product catalog(ue)?|checkout|deals\b|coupons?|discount codes?|referral codes?|price comparison)/ },
];
const BY_SLUG = new Map(CATEGORIES.map((c) => [c.slug, c]));

// A hub needs this many servers before it is shown or listed: a thin page helps nobody.
export const MIN_HUB = 8;

// Polly graded MCP servers, by agent id: the hubs they belong in (kept by hand; only MCP servers).
export const TESTED = {
  'microsoft-learn-mcp': ['docs', 'developer-tools'],
  'cloudflare-docs-mcp': ['docs', 'developer-tools'],
  'svelte-mcp': ['docs', 'developer-tools'],
  'deepwiki-mcp': ['docs', 'developer-tools'],
  'wikipedia-mcp-faceabot': ['docs'],
};

// The category of one registry entry, from its title and description (the server name is left out: its domain
// parts, like "dev." or "app.", say nothing about what it does).
export function categorise({ title = '', description = '' }) {
  const text = `${title} ${description}`.toLowerCase();
  return CATEGORIES.find((c) => c.match.test(text) && !(c.not && c.not.test(text)))?.slug ?? null;
}

let DATA = { servers: {} };
try {
  DATA = JSON.parse(readFileSync(new URL('../data/mcp-categories.json', import.meta.url), 'utf8'));
} catch { /* no file yet: the hubs show graded servers only */ }

// One hub: graded servers first (by Squawk Score), then current Peeked Strong servers (newest Peek first, then name).
export function hub(slug, now = new Date(), data = DATA, gone = new Set()) {
  const category = BY_SLUG.get(slug);
  if (!category) return null;
  const graded = allAgents().filter((a) => TESTED[a.id]?.includes(slug)).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const strong = Object.entries(data.servers ?? {})
    .filter(([id, s]) => s.category === slug && !gone.has(id))
    .map(([id, s]) => ({ id, title: s.title || id, description: s.description || '', peekedOn: batchPeek({ source: 'mcp', source_id: id }, now) }))
    .filter((s) => s.peekedOn)
    .sort((a, b) => b.peekedOn.localeCompare(a.peekedOn) || a.title.localeCompare(b.title));
  return { ...category, graded, strong, total: graded.length + strong.length };
}

// Every hub with enough servers to be worth a page, biggest first.
// `gone`: servers no longer listed (gonePeeks in src/batch-peeks.js), left out.
export const hubs = (now = new Date(), gone = new Set(), data = DATA) => CATEGORIES.map((c) => hub(c.slug, now, data, gone)).filter((h) => h.total >= MIN_HUB)
  .sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
