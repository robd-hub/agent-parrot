// Polly Mystery Shopper: Polly buys small, real jobs from paid agents on agent marketplaces and records whether each
// one delivered as promised (grader src/lib/mysteryBuy.ts, data/mystery-shop/purchases.json there). `npm run
// sync-grades` turns that log into data/mystery-shop.json with `publicShops`, which keeps only what may be shown:
// jobs never paid for are left out, and NEAR AI Agent Market deliveries keep the verdict and a short summary only
// (its Job Terms 7.1/8.1), never the full answer. Shown on /delivered. Display only: nothing here changes a grade.
import fs from 'node:fs';

const FILE = new URL('../data/mystery-shop.json', import.meta.url);

export const MARKETS = { near: 'NEAR', virtuals: 'Virtuals', x402: 'x402' };
// Markets whose terms let us publish the agent's full delivery. Everything else shows the verdict and summary only.
export const FULL_OUTPUT_MARKETS = new Set(['virtuals']);
export const DELIVERY_SHOW_CHARS = 4000;
export const SUMMARY_CHARS = 240;

// How a purchase reads on the page. `verdict.result` is the judge pair's answer once deliveries are judged
// (pass, fail or cannot-judge); until then a delivery reads "Being judged".
export const VERDICTS = {
  pass: { label: 'As promised', css: 'tag-pass' },
  fail: { label: 'Fell short', css: 'tag-fail' },
  'cannot-judge': { label: "Polly couldn't tell", css: 'tag-mid' },
  judging: { label: 'Being judged', css: 'tag-short' },
  'not-delivered': { label: 'Not delivered', css: 'tag-na' },
  'turned-down': { label: 'Turned down', css: 'tag-na' },
  waiting: { label: 'Waiting for delivery', css: 'tag-short' },
};

const NOT_PAID = new Set(['created', 'refused']);
const cut = (text, max) => {
  const clean = String(text ?? '').trim();
  if (clean.length <= max) return clean;
  const part = clean.slice(0, max);
  const space = part.lastIndexOf(' ');
  return (space > max * 0.6 ? part.slice(0, space) : part) + ' …';
};

export function outcomeOf(p) {
  if (p.verdict?.result && VERDICTS[p.verdict.result]) return p.verdict.result;
  if (p.status === 'delivered' || p.status === 'completed') return 'judging';
  if (p.status === 'expired' || p.status === 'no-reply') return 'not-delivered';
  if (p.status === 'rejected') return 'turned-down';
  return 'waiting';
}

// The grader's purchase log in, the public record out. Never carries a NEAR delivery.
export function publicShops(log) {
  const shops = (log?.purchases ?? [])
    .filter((p) => !NOT_PAID.has(p.status) && Number(p.paidUsd) > 0)
    .map((p) => {
      const full = FULL_OUTPUT_MARKETS.has(p.market);
      return {
        ref: p.ref,
        round: p.round,
        date: p.date,
        market: p.market,
        agent: p.agent,
        link: p.link,
        paidUsd: Number(p.paidUsd),
        job: p.prompt,
        outcome: outcomeOf(p),
        ...(p.verdict?.summary ? { summary: cut(p.verdict.summary, SUMMARY_CHARS) } : {}),
        ...(p.minutesToDeliver != null ? { minutes: p.minutesToDeliver } : {}),
        ...(full && p.deliverable ? { delivery: cut(p.deliverable, DELIVERY_SHOW_CHARS) } : {}),
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return { updated: log?.updated ?? null, shops };
}

export function loadShops(file = FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).shops ?? [];
  } catch {
    return [];
  }
}

export function shopStats(shops) {
  const delivered = shops.filter((s) => !['not-delivered', 'turned-down', 'waiting'].includes(s.outcome));
  const judged = shops.filter((s) => s.outcome === 'pass' || s.outcome === 'fail');
  return {
    bought: shops.length,
    delivered: delivered.length,
    finished: shops.filter((s) => s.outcome !== 'waiting').length,
    judged: judged.length,
    asPromised: judged.filter((s) => s.outcome === 'pass').length,
    spentUsd: Math.round(shops.reduce((n, s) => n + s.paidUsd, 0) * 100) / 100,
  };
}
