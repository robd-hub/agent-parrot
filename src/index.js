// Entry point. Vercel imports the default export; `npm start` runs it as a normal server.
import { waitUntil } from '@vercel/functions';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { connect } from './db.js';
import { createRoutes } from './routes.js';

const env = process.env;
const isProd = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
const port = Number(env.PORT) || 3000;
const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;

const config = {
  baseUrl: (env.BASE_URL || vercelUrl || `http://localhost:${port}`).replace(/\/$/, ''),
  adminPassword: env.ADMIN_PASSWORD,
  sessionSecret: env.SESSION_SECRET,
  // IndexNow key (src/seo.js). Optional: without it a key is derived from SESSION_SECRET.
  indexNowKey: env.INDEXNOW_KEY,
  contactEmail: env.CONTACT_EMAIL,
  // Sign-in options. Each button only shows when its keys are set.
  linkedin: { clientId: env.LINKEDIN_CLIENT_ID, clientSecret: env.LINKEDIN_CLIENT_SECRET },
  google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
  github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
  // Claude API key for The Daily Hallucination. Without it /news shows plain headlines.
  anthropicApiKey: env.ANTHROPIC_API_KEY,
  // Vercel sends this with its cron calls, so nobody else can trigger them. Required on Vercel and in production:
  // without it every /api/cron/* call is refused (src/cron-auth.js).
  cronSecret: env.CRON_SECRET,
  requireCronSecret: isProd || Boolean(env.VERCEL),
  // Email: sign-in links and The Squawk. Brevo (free, no domain needed) or Resend.
  brevoApiKey: env.BREVO_API_KEY,
  resendApiKey: env.RESEND_API_KEY,
  emailFrom: env.EMAIL_FROM,
  adminEmail: env.ADMIN_EMAIL,
  adminMemberEmail: env.ADMIN_MEMBER_EMAIL,
  // Where grades and grade orders live (Agent Report Card).
  // Free Subgraph Studio key (thegraph.com/studio) for reading the ERC-8004 agent registry. Without it, only the
  // Official MCP Registry is synced. ERC8004_CHAINS picks chains, e.g. "base,ethereum" (default: all four).
  graphApiKey: env.GRAPH_API_KEY,
  githubToken: env.GITHUB_TOKEN,
  erc8004Chains: (env.ERC8004_CHAINS || '').split(',').map((c) => c.trim()).filter(Boolean),
  graderUrl: (env.GRADER_URL || 'https://grader.designimp.com').replace(/\/$/, ''),
  // The grader's Stripe Payment Link for paying a Polly Test by card (public; the one on the grader's own request page).
  // Stripe asks for the agent's link itself and the grader opens the request, so card buyers don't use our form.
  cardPaymentLink: env.CARD_PAYMENT_LINK ?? 'https://buy.stripe.com/cNi3cx0K45eD1GT7acasg01',
  // Free Polly Peeks (src/lite-checks.js): the shared secret for the grader's private POST /api/lite/ (the same value
  // as LITE_SECRET on the grader). Without it Polly Peeks are off. LITE_MONTHLY_USD is the monthly AI spend stop (default 15).
  liteSecret: env.LITE_SECRET,
  // Batch Peek notes (src/peek-notes.js): the same value as the grader's GitHub secret PEEK_BATCH_SECRET. Off without it.
  peekBatchSecret: env.PEEK_BATCH_SECRET,
  // Owner notices (src/notices.js): goes in every notice email's footer (the law needs one); drafts can't be approved without it.
  noticePostalAddress: env.NOTICE_POSTAL_ADDRESS,
  // The neutral-checker pilot (src/work-checks.js): the same value as PAIR_SECRET on the grader. Off without it.
  pairSecret: env.PAIR_SECRET,
  // The paid work-check service (src/work-check-api.js): a private key used ONLY to sign verdicts (a new wallet that
  // never holds money), and the fee per check in US dollars (default 0.25). It also needs PAIR_SECRET and X402_PAY_TO,
  // and stays shut until Rob opens it at /admin/work-checks.
  workCheckKey: env.WORK_CHECK_SIGNING_KEY,
  workCheckUsd: Number(env.WORK_CHECK_USD) || 0.25,
  liteMonthlyUsd: env.LITE_MONTHLY_USD,
  // Grades API paid plans (src/api-keys.js): Stripe Payment Links for the Developer ($29) and Business ($99) plans.
  // Without them the key page asks people to get in touch. Rob sets a key's plan at /admin/api once a payment comes in.
  apiDeveloperLink: env.API_DEVELOPER_LINK,
  apiBusinessLink: env.API_BUSINESS_LINK,
  // Cost Check (src/cost-checks.js): Stripe Payment Links for the Cost Check and the Cost Check + Polly Test (prices in src/prices.js).
  // Without them the order page says Rob will email a payment link. Rob marks orders paid at /admin/cost-checks.
  costCheckLink: env.COST_CHECK_LINK,
  costCheckBundleLink: env.COST_CHECK_BUNDLE_LINK,
  // Automatic card checkout (src/checkout.js): a restricted Stripe key that can write Checkout Sessions, the signing
  // secret of the webhook https://agentparrot.app/api/stripe/webhook, and the secret shared with the grader
  // (PARROT_GRADER_SECRET on both) so it accepts card-paid requests from us. Without the key the Payment Links above stay.
  // The front-door pilot (src/front-door.js): cited research briefs for invited buyers at FRONT_DOOR_HOST (default
  // jobs.designimp.com), $2 by card through the checkout above. HIRE_SECRET is the same value as on the grader; without it
  // nothing is hired. FRONT_DOOR_EMAIL_FROM (an address on a domain verified in Resend) emails buyers; without it they
  // follow their private link. FRONT_DOOR_MARKETS picks the markets it may buy from (default x402 and MCP).
  frontDoorHost: (env.FRONT_DOOR_HOST || 'jobs.designimp.com').toLowerCase(),
  hireSecret: env.HIRE_SECRET,
  frontDoorEmailFrom: env.FRONT_DOOR_EMAIL_FROM,
  frontDoorMarkets: env.FRONT_DOOR_MARKETS,
  stripeSecretKey: env.STRIPE_SECRET_KEY,
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  parrotGraderSecret: env.PARROT_GRADER_SECRET,
  // Prepaid credits (src/credits.js, docs/credits.md): on only with CREDITS_ON=1 and the three values above.
  creditsOn: env.CREDITS_ON === '1',
  // Retest reminder emails to builders who claimed a graded agent (src/retest-reminders.js): on only with 1.
  retestRemindersOn: env.RETEST_REMINDERS_ON === '1',
  // Pay-per-call grade history over x402: the wallet that receives USDC on Base. Off until it is set.
  x402PayTo: env.X402_PAY_TO,
  x402Facilitator: (env.X402_FACILITATOR_URL || 'https://facilitator.payai.network').replace(/\/$/, ''),
  x402LookupUsd: Number(env.X402_LOOKUP_USD) || 0.002,
  // On-chain grades through the ERC-8004 Validation Registry on Base (src/validations.js). The address is public and
  // switches on the read-only list; the key (a wallet used for this only) allows sending, one button press at a time.
  // Polly Trust Chains receipts (src/chain-receipts.js) are signed with this Ed25519 key (64 hex characters). Optional:
  // without it the key is derived from SESSION_SECRET. Recording stays off until the organiser opens it at /admin/chains.
  chainsSigningKey: env.CHAINS_SIGNING_KEY,
  validatorAddress: env.VALIDATOR_ADDRESS,
  validatorKey: env.VALIDATOR_PRIVATE_KEY,
  baseRpcUrl: env.BASE_RPC_URL || 'https://mainnet.base.org',
  validationMaxWei: env.VALIDATION_MAX_WEI,
  // Runs a job after the answer is sent (the front door's first step). Off locally and in tests.
  background: env.VERCEL ? (job) => waitUntil(job()) : null,
  logEmails: !isProd && !env.VERCEL,
  devFakeLogin: !isProd && !env.VERCEL && env.DEV_FAKE_LOGIN === '1',
};

if (!config.sessionSecret) {
  if (isProd) throw new Error('SESSION_SECRET must be set in production');
  config.sessionSecret = randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET not set; using a temporary one (sign-ins reset on restart).');
}
if (!config.adminPassword) console.warn('ADMIN_PASSWORD not set; /admin is locked.');

// Vercel's Postgres (Neon) integration provides DATABASE_URL; locally an embedded database in ./.data is used.
const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL;
if (env.VERCEL && !databaseUrl) throw new Error('DATABASE_URL is not set: connect a Neon database under the project Storage tab');
const db = await connect({ databaseUrl, localDir: env.LOCAL_DB_DIR || './.data/pg' });
// The database's cloud region (never the address or password), so it is easy to check the functions run close to it.
if (databaseUrl) console.log(`Database region: ${new URL(databaseUrl).hostname.split('.').slice(1).join('.')}`);
const app = express();
// Don't tell the world which server framework answers (Express adds X-Powered-By by default).
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(createRoutes({ db, config }));
export default app;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  app.listen(port, () => {
    console.log(`Agent Parrot running at ${config.baseUrl} (port ${port})`);
    if (config.devFakeLogin) console.log('DEV_FAKE_LOGIN is on: sign-in uses a fake test profile.');
  });
}
