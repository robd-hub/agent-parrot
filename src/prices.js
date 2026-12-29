// Full Polly Test prices, in one place. Peeks and perks (badges, listing, claims) are free. Rob, 29 Dec 2026: the
// Full Polly Test is $5, up from $2.50, because one that might earn an A costs about $2.75 to $3.25 to run.
// A retest is the same work, so it costs the same, and the price never depends on the grade (Rob, 11 Dec 2026).
// Must match the grader (agent-report-card src/lib/links.ts): okPrice in test-requests.js refuses any other quote.
export const GRADE_PRICE_USD = 5;
export const REGRADE_PRICE_USD = GRADE_PRICE_USD;

// Cost Check launch price (Rob, 18 Dec 2026): up to 100 of the builder's questions. Model spend measured ~$0.82 per 100
// short questions; the dry-run estimate assumes ~$5 per 100, so quote higher when a dry run says more (docs/cost-check.md).
export const COST_CHECK_PRICE_USD = 5;
// The bundle is simply the sum of the two: one order, no made-up saving.
export const BUNDLE_PRICE_USD = GRADE_PRICE_USD + COST_CHECK_PRICE_USD;

// "$2.50", "$10", "$25": cents only when there are some.
export const usd = (n) => {
  const v = Number(n);
  return `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
};
