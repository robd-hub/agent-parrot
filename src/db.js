import { randomBytes, createHash } from 'node:crypto';
import { timed } from './timing.js';
import { safeJson } from './clip.js';
import { VERSION as SECURITY_VERSION } from './security-check.js';
// Storage in Postgres. On Vercel, DATABASE_URL points at the hosted database (Neon).
// Without it (local runs and tests), an embedded Postgres (PGlite) is used instead.
// Grades are not stored here: they come from data/agents.json (see scripts/sync-grades.mjs).
const SCHEMA = `
  -- Members. The id says how they signed in: "linkedin:…", "google:…", "github:…" or "email:<address>".
  CREATE TABLE IF NOT EXISTS members (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL DEFAULT '',
    first_name     TEXT,
    last_name      TEXT,
    email          TEXT,
    email_verified BOOLEAN NOT NULL DEFAULT false,
    photo_url      TEXT,
    github_login   TEXT,
    -- What brings them here: builds agents, uses agents, or just curious. Asked once when joining.
    role           TEXT,
    consent_at     TIMESTAMPTZ,
    -- The Squawk, the weekly email. Off until the member ticks the box.
    squawk_optin   BOOLEAN NOT NULL DEFAULT false,
    -- Growth: the tag on the link they first followed, who invited them, their own invite code and member number.
    joined_from    TEXT,
    referred_by    TEXT,
    invite_code    TEXT,
    member_number  INTEGER,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS members_invite_code ON members (invite_code);
  -- One-time "sign in by email" links. Only a hash of each link's secret is stored.
  CREATE TABLE IF NOT EXISTS login_tokens (
    token_hash TEXT PRIMARY KEY,
    email      TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ
  );
  -- One-time "confirm your Squawk subscription" links. Same idea as login_tokens, kept apart so a
  -- confirm link can never sign anyone in.
  CREATE TABLE IF NOT EXISTS squawk_confirms (
    token_hash TEXT PRIMARY KEY,
    email      TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ
  );
  -- The Daily Hallucination: five satirical stories a day, each linked to the real article it's based on,
  -- and optionally to one tested agent in a plain "Polly Tested" box.
  CREATE TABLE IF NOT EXISTS stories (
    id             SERIAL PRIMARY KEY,
    day            TEXT NOT NULL,
    position       INTEGER NOT NULL,
    headline       TEXT NOT NULL,
    body           TEXT NOT NULL,
    agent_id       TEXT,
    source         TEXT NOT NULL,
    source_title   TEXT NOT NULL,
    source_link    TEXT NOT NULL,
    source_summary TEXT,
    hidden         BOOLEAN NOT NULL DEFAULT false,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS stories_day ON stories (day);
  -- Agents in the directory that have not been Polly Tested yet. Visitors suggest them; the organiser lists them.
  CREATE TABLE IF NOT EXISTS listings (
    id           SERIAL PRIMARY KEY,
    name         TEXT NOT NULL,
    url          TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    category     TEXT NOT NULL DEFAULT 'assistants',
    status       TEXT NOT NULL DEFAULT 'suggested',
    suggested_by TEXT REFERENCES members (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- Agents listed in other public directories (Official MCP Registry, ERC-8004), synced daily by
  -- src/directories.js. Shown as "not Polly Tested yet". tested_id is set when it is one of our graded agents.
  CREATE TABLE IF NOT EXISTS listed_agents (
    source      TEXT NOT NULL,
    source_id   TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    url         TEXT,
    endpoint    TEXT,
    image       TEXT,
    chain       TEXT,
    x402        BOOLEAN NOT NULL DEFAULT false,
    tested_id   TEXT,
    updated_at  TIMESTAMPTZ,
    synced_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, source_id)
  );
  CREATE INDEX IF NOT EXISTS listed_agents_tested ON listed_agents (tested_id);
  -- Who made it (a GitHub login, a domain or a wallet), when it first appeared, and the rest of what the source says.
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS maker_key TEXT;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS maker_name TEXT;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS maker_url TEXT;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS first_published_at TIMESTAMPTZ;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS details JSONB;
  CREATE INDEX IF NOT EXISTS listed_agents_maker ON listed_agents (maker_key);
  -- Health checks (src/health.js): did it answer last time, how fast, what tools it lists, and the running uptime.
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS up BOOLEAN;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS health JSONB;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS checks INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS up_checks INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX IF NOT EXISTS listed_agents_checked ON listed_agents (checked_at NULLS FIRST);
  -- /listed shows untested agents newest first: this keeps that from sorting every listing on each page view.
  CREATE INDEX IF NOT EXISTS listed_agents_untested_newest ON listed_agents (updated_at DESC NULLS LAST, lower(name)) WHERE tested_id IS NULL;
  -- The same order with a full tie-break, for keyset paging past the first page (db.listed.search).
  CREATE INDEX IF NOT EXISTS listed_agents_untested_keyset ON listed_agents ((COALESCE(updated_at, '-infinity'::timestamptz)) DESC, lower(name), source, source_id) WHERE tested_id IS NULL;
  -- Code activity from GitHub (src/activity.js), refreshed weekly.
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS activity JSONB;
  ALTER TABLE listed_agents ADD COLUMN IF NOT EXISTS activity_at TIMESTAMPTZ;
  -- Spot the Hallucination results, one row per member per day, for streaks and the weekly email.
  CREATE TABLE IF NOT EXISTS game_results (
    day        TEXT NOT NULL,
    member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    correct    INTEGER NOT NULL,
    total      INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (day, member_id)
  );
  -- The Squawk weekly email. One row per issue; sent_at is set when the first batch goes out.
  CREATE TABLE IF NOT EXISTS squawk_issues (
    id           SERIAL PRIMARY KEY,
    subject      TEXT NOT NULL,
    intro        TEXT NOT NULL DEFAULT '',
    sponsor_name TEXT,
    sponsor_text TEXT,
    sponsor_url  TEXT,
    content      TEXT NOT NULL DEFAULT '{}',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at      TIMESTAMPTZ
  );
  -- Who has had each issue, so pressing Send twice (or in batches) never emails anyone twice.
  CREATE TABLE IF NOT EXISTS squawk_sends (
    issue_id  INTEGER NOT NULL REFERENCES squawk_issues (id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    sent_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, member_id)
  );
  -- Member reviews: a 1 to 5 star rating and a short note, one per member per agent. agent_ref is a tested agent's
  -- id ("coder") or a listed agent's "source:id" (the same refs /compare uses). Separate from grades, which never change.
  CREATE TABLE IF NOT EXISTS reviews (
    id         SERIAL PRIMARY KEY,
    agent_ref  TEXT NOT NULL,
    member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    stars      INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    body       TEXT NOT NULL DEFAULT '',
    -- Hidden after enough reports, or by the organiser. Hidden reviews don't count in the average.
    hidden     BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (agent_ref, member_id)
  );
  CREATE INDEX IF NOT EXISTS reviews_ref ON reviews (agent_ref);
  -- Members reporting a review (spam, rude, fake). One report per member per review.
  CREATE TABLE IF NOT EXISTS review_reports (
    review_id  INTEGER NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
    member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    reason     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (review_id, member_id)
  );
  -- Every review save and report, for the rate limits (deleting and posting again still counts).
  CREATE TABLE IF NOT EXISTS review_actions (
    member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS review_actions_member ON review_actions (member_id, created_at);
  -- The weekly top-movers digest (src/digest.js), one row per week (the Monday it starts on), kept as built.
  CREATE TABLE IF NOT EXISTS digests (
    week       TEXT PRIMARY KEY,
    content    JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- The neutral-checker pilot (src/work-checks.js): one row per paid job whose work we were asked to check. Entered by
  -- the organiser only, never public. pair_verdict is what the two cheap judges said; final_verdict is set once a
  -- verdict stands (straight away when the pair was sure, or when the full check's result is recorded).
  CREATE TABLE IF NOT EXISTS work_checks (
    id             TEXT PRIMARY KEY,
    ref            TEXT NOT NULL UNIQUE,
    usd            NUMERIC NOT NULL,
    task           TEXT NOT NULL,
    criteria       TEXT NOT NULL,
    output         TEXT NOT NULL,
    worker         TEXT NOT NULL,
    buyer          TEXT NOT NULL,
    pair_verdict   TEXT NOT NULL,
    result         JSONB NOT NULL,
    final_verdict  TEXT,
    full_note      TEXT,
    window_ends    TIMESTAMPTZ,
    objected_at    TIMESTAMPTZ,
    objection_by   TEXT,
    objection_text TEXT,
    decision       TEXT,
    decision_note  TEXT,
    decided_at     TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS work_checks_created ON work_checks (created_at);
  -- The front-door pilot (src/front-door.js): invite codes for the buyers Rob picks, and one row per research brief.
  -- attempts keeps each agent tried (agent, market, paid, verdict, judges); the brief itself is deleted 90 days after delivery.
  CREATE TABLE IF NOT EXISTS brief_invites (
    code        TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at  TIMESTAMPTZ
  );
  CREATE TABLE IF NOT EXISTS brief_jobs (
    id             TEXT PRIMARY KEY,
    invite         TEXT NOT NULL,
    email          TEXT,
    question       TEXT NOT NULL,
    sources        TEXT,
    audience       TEXT,
    status         TEXT NOT NULL,
    price_usd      NUMERIC NOT NULL,
    stripe_session TEXT,
    payment_intent TEXT,
    paid_at        TIMESTAMPTZ,
    attempts       JSONB NOT NULL DEFAULT '[]',
    spent_usd      NUMERIC NOT NULL DEFAULT 0,
    agent_id       TEXT,
    output         TEXT,
    check_note     TEXT,
    receipt        JSONB,
    note           TEXT,
    locked_until   TIMESTAMPTZ,
    delivered_at   TIMESTAMPTZ,
    refunded_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE brief_jobs ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'research-brief';
  CREATE INDEX IF NOT EXISTS brief_jobs_created ON brief_jobs (created_at);
  -- Polly Trust Chains receipts (src/chain-receipts.js): one row per chain, one per recorded step. Only fingerprints of
  -- what passed between agents are kept, never the content. Each step keeps the grade as it stood when it was recorded
  -- (snapshot), so a receipt never changes afterwards.
  CREATE TABLE IF NOT EXISTS chains (
    id          TEXT PRIMARY KEY,
    api_key_id  TEXT NOT NULL,
    job         TEXT,
    plan        JSONB,
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at   TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS chains_key_created ON chains (api_key_id, created_at);
  CREATE TABLE IF NOT EXISTS chain_steps (
    chain_id        TEXT NOT NULL,
    step_no         INTEGER NOT NULL,
    parent_step     INTEGER,
    api_key_id      TEXT NOT NULL,
    snapshot        JSONB NOT NULL,
    input_hash      TEXT,
    output_hash     TEXT,
    ms              INTEGER,
    cost_usd        NUMERIC,
    agent_signature TEXT,
    authority_token TEXT,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (chain_id, step_no)
  );
  -- The paid work-check service (src/work-check-api.js) adds jobs sent by a buyer or escrow over the API. source is
  -- 'admin' (typed in at /admin/work-checks) or 'api'; worker_key is the worker in a form an agent page can match.
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'admin';
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS job_type TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS worker_key TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS payer TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS payment_tx TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS paid_usd NUMERIC;
  CREATE INDEX IF NOT EXISTS work_checks_worker ON work_checks (worker_key);
  -- The paid work-check service (src/work-check-api.js) adds jobs sent by a buyer or escrow over the API. source is
  -- 'admin' (typed in at /admin/work-checks) or 'api'; worker_key is the worker in a form an agent page can match.
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'admin';
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS job_type TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS worker_key TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS payer TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS payment_tx TEXT;
  ALTER TABLE work_checks ADD COLUMN IF NOT EXISTS paid_usd NUMERIC;
  CREATE INDEX IF NOT EXISTS work_checks_worker ON work_checks (worker_key);
  -- Polly grades posted as ERC-8004 reviews (Reputation Registry giveFeedback, src/reputation.js), one row per post.
  -- Sent only by the organiser's button; never changes a grade.
  CREATE TABLE IF NOT EXISTS reputation_posts (
    id          BIGSERIAL PRIMARY KEY,
    chain_id    INTEGER NOT NULL,
    agent_id    TEXT NOT NULL,
    tested_id   TEXT NOT NULL,
    score       INTEGER NOT NULL,
    graded_at   TEXT NOT NULL,
    evidence    JSONB NOT NULL,
    tx          TEXT NOT NULL,
    posted_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS reputation_posts_agent ON reputation_posts (chain_id, agent_id, posted_at DESC);
  -- Grades we sent to the ERC-8004 Validation Registry (src/validations.js), one row per request we answered, with the
  -- evidence whose hash went on-chain. Sent only by the organiser's button; never changes a grade.
  CREATE TABLE IF NOT EXISTS validations (
    request_hash TEXT PRIMARY KEY,
    chain_id     INTEGER NOT NULL,
    agent_id     TEXT NOT NULL,
    tested_id    TEXT NOT NULL,
    score        INTEGER NOT NULL,
    evidence     JSONB NOT NULL,
    tx           TEXT NOT NULL,
    written_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- Members reporting an agent (scam, broken, misleading, unsafe permissions, other). One open report per member per
  -- agent. The organiser confirms or dismisses each one; only confirmed reports show as a community flag on the agent.
  CREATE TABLE IF NOT EXISTS agent_reports (
    id          SERIAL PRIMARY KEY,
    agent_ref   TEXT NOT NULL,
    member_id   TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    reason      TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    -- open, confirmed or dismissed
    status      TEXT NOT NULL DEFAULT 'open',
    -- What the organiser wrote when confirming, shown on the agent's page.
    public_note TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS agent_reports_ref ON agent_reports (agent_ref, status);
  CREATE UNIQUE INDEX IF NOT EXISTS agent_reports_one_open ON agent_reports (agent_ref, member_id) WHERE status = 'open';
  -- Claimed listings (src/claims.js): the member who proved they own an agent. One owner per agent. agent_ref is the
  -- same ref reviews use (a tested id or a listed "source:id"). method says how they proved it, proof what matched.
  CREATE TABLE IF NOT EXISTS claims (
    agent_ref  TEXT PRIMARY KEY,
    member_id  TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    method     TEXT NOT NULL,
    proof      TEXT NOT NULL DEFAULT '',
    checked_at TIMESTAMPTZ,
    badge_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS claims_member ON claims (member_id);
  -- "Your agent is down" emails (src/claims.js): on unless the owner switches them off; alerted_at keeps it to one a day.
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS alerts BOOLEAN NOT NULL DEFAULT true;
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS alerted_at TIMESTAMPTZ;
  -- What the owner changed about their listing (src/claims.js ownerEdits): description, website, logo. Shown on listed agents only.
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS edits JSONB;
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
  -- Claim upkeep (src/claims.js claimUpkeep): the proof is looked for again each week, and a claim lapses after 30 days
  -- without it. original_ref is the listing a claim was made on, before it moved to a tested agent's own id.
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS original_ref TEXT;
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS proof_checked_at TIMESTAMPTZ DEFAULT now();
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS proof_missing_since TIMESTAMPTZ;
  -- Polly Test requests sent from /request (src/test-requests.js). The grader opens the real request as a GitHub
  -- issue; we keep its link so the buyer has a status page here. member_id is empty for visitors who weren't signed in.
  CREATE TABLE IF NOT EXISTS test_requests (
    id               TEXT PRIMARY KEY,
    member_id        TEXT REFERENCES members (id) ON DELETE SET NULL,
    agent_ref        TEXT,
    agent            TEXT NOT NULL,
    name             TEXT NOT NULL DEFAULT '',
    request_url      TEXT NOT NULL UNIQUE,
    tx               TEXT NOT NULL DEFAULT '',
    price_usd        NUMERIC,
    issue_state      TEXT,
    issue_comments   INTEGER,
    issue_closed_at  TIMESTAMPTZ,
    issue_checked_at TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS test_requests_member ON test_requests (member_id, created_at);
  -- Details first, payment second (Dec 2026): a row is saved when the buyer gives their agent's details, before they
  -- pay, so request_url stays empty until the grader opens the request. plan is test or bundle (Polly Test + Cost Check,
  -- $25). email is private (never sent to the grader); paid_by is usdc or card once we know. card_started_at is when
  -- they left for Stripe (client_reference_id = id); Rob links a card payment's grade request at /admin/requests.
  ALTER TABLE test_requests ALTER COLUMN request_url DROP NOT NULL;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS what_it_does TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS model TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS task TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS contact TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'test';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS check_note JSONB;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS paid_by TEXT;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS card_started_at TIMESTAMPTZ;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
  CREATE INDEX IF NOT EXISTS test_requests_created ON test_requests (created_at);
  -- Automatic card checkout (src/checkout.js): our own Stripe Checkout Session. paid_at is set once (the webhook and the
  -- buyer coming back race; only the first wins). send_attempts counts tries to hand a paid test to the grader.
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS stripe_session TEXT;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS payment_intent TEXT;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS send_attempts INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS send_error TEXT;
  CREATE INDEX IF NOT EXISTS test_requests_payment_intent ON test_requests (payment_intent);
  -- Free Polly Peeks (src/lite-checks.js). The grader runs them (POST <GRADER_URL>/api/lite/); we keep the result here,
  -- private to the member who ran it (member_id empty for Rob's own runs from /admin/lite). Never part of grades, the
  -- Pecking Order, the digest or maker reputation. agent_key is the cleaned-up address, for the once-a-month rule.
  -- Owner notices (src/notices.js): company contact addresses found on makers' own websites for Peeked Strong servers,
  -- the messages Rob approved, and everyone who asked us to stop. Nothing is sent from the site.
  CREATE TABLE IF NOT EXISTS notice_contacts (
    source_id   TEXT PRIMARY KEY,
    domain      TEXT NOT NULL,
    email       TEXT,
    x_handle    TEXT,
    found_on    TEXT,
    found_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- Every server the contact finder has looked at, found or not, so the next run skips it for a while.
  CREATE TABLE IF NOT EXISTS notice_checked (
    source_id   TEXT PRIMARY KEY,
    checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS notices (
    id          BIGSERIAL PRIMARY KEY,
    source_id   TEXT NOT NULL,
    domain      TEXT NOT NULL,
    email       TEXT,
    kind        TEXT NOT NULL DEFAULT 'first',
    status      TEXT NOT NULL,
    subject     TEXT,
    body        TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    exported_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS notices_source ON notices (source_id);
  CREATE TABLE IF NOT EXISTS notice_suppress (
    key         TEXT PRIMARY KEY,
    level       TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- Notes from Peeks Polly ran itself in batches (grader scripts/peek-batch.ts sends them to POST /api/peek-batch).
  -- Private: only a verified owner of the server sees their own. One row per server per day.
  CREATE TABLE IF NOT EXISTS peek_notes (
    source_id   TEXT NOT NULL,
    peeked_on   DATE NOT NULL,
    endpoint    TEXT,
    band        TEXT NOT NULL,
    average     REAL,
    reason      TEXT,
    notes       JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source_id, peeked_on)
  );

  -- Full Deep Peek results (src/deep-peek-notes.js), loaded at /admin/deep-peeks. Private: only a verified owner of the
  -- server sees their own, including checks that didn't pass. One row per server per day.
  CREATE TABLE IF NOT EXISTS finding_causes (
    agent_id  TEXT NOT NULL,
    graded_at TEXT NOT NULL,
    start     JSONB NOT NULL,
    causes    JSONB NOT NULL,
    saved_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (agent_id, graded_at)
  );

  CREATE TABLE IF NOT EXISTS deep_peek_notes (
    source_id   TEXT NOT NULL,
    checked_on  DATE NOT NULL,
    endpoint    TEXT,
    passed      INTEGER NOT NULL,
    total       INTEGER NOT NULL,
    checks      JSONB NOT NULL DEFAULT '[]'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source_id, checked_on)
  );

  -- Listings the directory sync took out (gone or switched off at the source), so their old addresses can say so
  -- instead of 404, and a Peeked Strong mark ends with the listing. A row goes when the listing comes back.
  -- removed_at is empty for ones taken out before this table existed (25 Dec 2026).
  CREATE TABLE IF NOT EXISTS delisted_agents (
    source     TEXT NOT NULL,
    source_id  TEXT NOT NULL,
    name       TEXT NOT NULL,
    removed_at TIMESTAMPTZ,
    PRIMARY KEY (source, source_id)
  );

  -- Polly's watch log (src/watch.js): when a watched agent (Polly Tested, claimed, or Peeked Strong) was first seen down
  -- by our health check, and when it came back. Public. Nothing is ever edited or removed.
  CREATE TABLE IF NOT EXISTS watch_events (
    id         BIGSERIAL PRIMARY KEY,
    ref        TEXT NOT NULL,
    source     TEXT NOT NULL,
    source_id  TEXT NOT NULL,
    name       TEXT NOT NULL,
    kind       TEXT NOT NULL,
    note       TEXT,
    at         TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS watch_events_at ON watch_events (at DESC);
  CREATE INDEX IF NOT EXISTS watch_events_ref ON watch_events (ref, at DESC);

  -- Agent lookups (src/lookups.js): calls to /api/check, /api/v2/choose and the MCP tools at /mcp, counted per UTC day,
  -- kind (check, choose, mcp:<tool>) and caller (agent, browser, bot). Counts only: no address, key or query is kept.
  -- Wrong admin passwords per network (keyed hash, never the address) per 15-minute window (adminOnly in src/routes.js).
  CREATE TABLE IF NOT EXISTS admin_fails (
    key  TEXT NOT NULL,
    slot TEXT NOT NULL,
    n    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (key, slot)
  );

  CREATE TABLE IF NOT EXISTS lookups (
    day    TEXT NOT NULL,
    kind   TEXT NOT NULL,
    caller TEXT NOT NULL,
    calls  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, kind, caller)
  );

  -- Hand edits to grade data, recorded by an organiser (src/grade-edits.js). Append only. Shown in public
  -- on /rating-actions. Recording a row does not change the grade, which still comes from data/agents.json.
  CREATE TABLE IF NOT EXISTS grade_edits (
    id           BIGSERIAL PRIMARY KEY,
    agent_id     TEXT NOT NULL,
    at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    before_grade TEXT,
    before_score INTEGER,
    after_grade  TEXT,
    after_score  INTEGER,
    reason       TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lite_checks (
    id          TEXT PRIMARY KEY,
    member_id   TEXT REFERENCES members (id) ON DELETE SET NULL,
    agent_ref   TEXT,
    agent_key   TEXT NOT NULL,
    agent       TEXT NOT NULL,
    model       TEXT NOT NULL DEFAULT '',
    what_it_does TEXT NOT NULL DEFAULT '',
    task        TEXT NOT NULL DEFAULT '',
    name        TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'queued',
    band        TEXT,
    result      JSONB,
    error       TEXT,
    est_usd     NUMERIC NOT NULL DEFAULT 0,
    started_at  TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS lite_checks_agent ON lite_checks (agent_key, created_at);
  CREATE INDEX IF NOT EXISTS lite_checks_member ON lite_checks (member_id, created_at);
  -- A visitor can start a Peek before signing in (9 Dec 2026). guest_hash is a hash of the random cookie that started it,
  -- so only that browser can follow it; the result stays hidden until they sign in and it moves to their member_id.
  -- visitor_hash is a keyed hash of their network address (never the address), for the per-visitor limit.
  ALTER TABLE lite_checks ADD COLUMN IF NOT EXISTS guest_hash TEXT;
  ALTER TABLE lite_checks ADD COLUMN IF NOT EXISTS visitor_hash TEXT;
  CREATE INDEX IF NOT EXISTS lite_checks_visitor ON lite_checks (visitor_hash, created_at) WHERE visitor_hash IS NOT NULL;
  -- The optional "Peeked by Polly" badge (src/peek-badges.js). Off unless the member who ran the Peek, or the agent's
  -- verified owner, switches it on. shared_ref is the agent it was shared for; shared_as says who shared it (maker or
  -- member). It never shows the band, and it never touches grades, rankings, the digest or reputation.
  ALTER TABLE lite_checks ADD COLUMN IF NOT EXISTS shared_at TIMESTAMPTZ;
  ALTER TABLE lite_checks ADD COLUMN IF NOT EXISTS shared_ref TEXT;
  ALTER TABLE lite_checks ADD COLUMN IF NOT EXISTS shared_as TEXT;
  CREATE INDEX IF NOT EXISTS lite_checks_shared ON lite_checks (shared_ref, finished_at) WHERE shared_at IS NOT NULL;
  -- Cost Check orders (src/cost-checks.js): a builder's own questions, run on their model and on Cheap First by hand.
  -- questions and system_prompt are private: only /admin/cost-checks shows them, and they are wiped 30 days after the
  -- order (or sooner from the admin page). summary is the card Rob writes after the run; it shows on the agent's page
  -- only while share_ok is on (the builder's choice). Never part of grades, the Pecking Order, the digest or reputation.
  CREATE TABLE IF NOT EXISTS cost_checks (
    id             TEXT PRIMARY KEY,
    member_id      TEXT REFERENCES members (id) ON DELETE SET NULL,
    agent_ref      TEXT,
    agent_name     TEXT NOT NULL DEFAULT '',
    contact_email  TEXT NOT NULL DEFAULT '',
    current_model  TEXT NOT NULL DEFAULT '',
    price_in       NUMERIC,
    price_out      NUMERIC,
    monthly_volume INTEGER,
    system_prompt  TEXT,
    questions      TEXT,
    file_name      TEXT NOT NULL DEFAULT '',
    question_count INTEGER NOT NULL DEFAULT 0,
    draft_sample   BOOLEAN NOT NULL DEFAULT false,
    what_it_does   TEXT NOT NULL DEFAULT '',
    bundle         BOOLEAN NOT NULL DEFAULT false,
    status         TEXT NOT NULL DEFAULT 'new',
    share_ok       BOOLEAN NOT NULL DEFAULT false,
    summary        JSONB,
    admin_note     TEXT NOT NULL DEFAULT '',
    wiped_at       TIMESTAMPTZ,
    delivered_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS cost_checks_member ON cost_checks (member_id, created_at);
  CREATE INDEX IF NOT EXISTS cost_checks_agent ON cost_checks (agent_ref) WHERE share_ok;
  -- A $25 bundle ordered from /request carries the Polly Test request it came from.
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS test_request_id TEXT;
  -- Automatic card checkout (src/checkout.js), as for test_requests.
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS stripe_session TEXT;
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS payment_intent TEXT;
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS visitor_hash TEXT;
  -- Grades API keys (src/api-keys.js). Only a hash of each key is kept; prefix is the first few characters, for display.
  -- plan is starter (free), developer or business. A paid plan counts until paid_until, then the key acts as starter.
  CREATE TABLE IF NOT EXISTS api_keys (
    id             TEXT PRIMARY KEY,
    member_id      TEXT REFERENCES members (id) ON DELETE CASCADE,
    key_hash       TEXT NOT NULL UNIQUE,
    prefix         TEXT NOT NULL,
    label          TEXT NOT NULL DEFAULT '',
    plan           TEXT NOT NULL DEFAULT 'starter',
    paid_until     TIMESTAMPTZ,
    webhook_url    TEXT,
    webhook_secret TEXT,
    webhook_status TEXT,
    webhook_at     TIMESTAMPTZ,
    last_used_at   TIMESTAMPTZ,
    revoked_at     TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS api_keys_member ON api_keys (member_id);
  -- Calls per key per UTC day, for the daily limit and the admin page.
  CREATE TABLE IF NOT EXISTS api_usage (
    key_id TEXT NOT NULL REFERENCES api_keys (id) ON DELETE CASCADE,
    day    TEXT NOT NULL,
    calls  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (key_id, day)
  );
  -- Pay-per-lookup calls paid in USDC over x402, settled by the facilitator. tx is the on-chain transaction.
  CREATE TABLE IF NOT EXISTS api_payments (
    id         SERIAL PRIMARY KEY,
    tx         TEXT,
    payer      TEXT,
    network    TEXT,
    resource   TEXT NOT NULL,
    usd        NUMERIC NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- The last grade each agent had when grade webhooks were sent, so the next run only sends what changed.
  CREATE TABLE IF NOT EXISTS grade_snapshots (
    agent_id  TEXT PRIMARY KEY,
    grade     TEXT,
    score     INTEGER,
    graded_at TEXT,
    seen_at   TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- Simple on/off switches the organiser flips from the admin pages, such as pausing The Daily Hallucination.
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  -- Prepaid credits (src/credits.js). A balance belongs to the member, not to a listing. balance_cents always equals the
  -- sum of the member's credit_entries (the admin page checks it); both change in one statement, so two tests can't
  -- spend the same $5. id is a random name for the account, the only one Stripe is given.
  CREATE TABLE IF NOT EXISTS credit_accounts (
    member_id       TEXT PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
    id              TEXT NOT NULL UNIQUE,
    balance_cents   INTEGER NOT NULL DEFAULT 0,
    customer        TEXT,
    payment_method  TEXT,
    card_label      TEXT,
    card_from       TEXT,
    auto_topup      BOOLEAN NOT NULL DEFAULT false,
    topup_cents     INTEGER NOT NULL DEFAULT 1000,
    consent_at      TIMESTAMPTZ,
    consent_text    TEXT,
    topup_failures  INTEGER NOT NULL DEFAULT 0,
    topup_failed_at TIMESTAMPTZ,
    limit_cents     INTEGER NOT NULL DEFAULT 3000,
    alerts          BOOLEAN NOT NULL DEFAULT true,
    refund_asked_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- The ledger: rows are only added. key is unique, so a payment, a test or a refund counts once. kind is topup, hold,
  -- return, refund, dispute or dispute-won. A hold is money set aside for a test: state held, then spent or returned.
  CREATE TABLE IF NOT EXISTS credit_entries (
    seq            BIGSERIAL,
    id             TEXT PRIMARY KEY,
    member_id      TEXT REFERENCES members (id) ON DELETE SET NULL,
    key            TEXT NOT NULL UNIQUE,
    kind           TEXT NOT NULL,
    cents          INTEGER NOT NULL,
    label          TEXT NOT NULL DEFAULT '',
    auto           BOOLEAN NOT NULL DEFAULT false,
    for_kind       TEXT,
    for_id         TEXT,
    state          TEXT,
    settled_at     TIMESTAMPTZ,
    payment_intent TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS credit_entries_member ON credit_entries (member_id, seq);
  CREATE INDEX IF NOT EXISTS credit_entries_pi ON credit_entries (payment_intent);
  CREATE INDEX IF NOT EXISTS credit_entries_held ON credit_entries (created_at) WHERE state = 'held';
  ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS credit_ref TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS test_requests_credit_ref ON test_requests (credit_ref);
  ALTER TABLE cost_checks ADD COLUMN IF NOT EXISTS paid_by TEXT;
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS auto_retest BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS retest_emails BOOLEAN NOT NULL DEFAULT true;
  -- Emails that go out once (retest reminders, low balance, the paying builders note): the key says what it was about.
  CREATE TABLE IF NOT EXISTS once_notices (
    key     TEXT PRIMARY KEY,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

// The /listed sort time: newest first with undated listings last, as one value keyset paging can compare.
const LISTED_SORT = "COALESCE(updated_at, '-infinity'::timestamptz)";

// The agents that belong to each maker key in $n (an array), as (key, ref) rows named refs, for the review queries.
// $n+1 and $n+2 are matching arrays of extra (key, tested id) pairs. A listing matched to a tested agent counts as that agent.
const makerRefs = (n) => `refs AS (
    SELECT maker_key AS key, coalesce(tested_id, source || ':' || source_id) AS ref FROM listed_agents WHERE maker_key = ANY($${n}::text[])
    UNION SELECT k, t FROM unnest($${n + 1}::text[], $${n + 2}::text[]) AS x(k, t))`;
const testedPairs = (keys, tested) => {
  const pairs = keys.flatMap((k) => (tested[k] ?? []).map((id) => [k, id]));
  return [pairs.map((p) => p[0]), pairs.map((p) => p[1])];
};

export async function connect({ databaseUrl, localDir } = {}) {
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    // Connections stay open for 5 minutes between requests: opening a new one to Neon costs several round trips.
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 5, idleTimeoutMillis: 300_000 });
    pool.on('error', (err) => console.error('Idle database connection error', err)); // don't crash the process
    // Taking a connection is timed apart from the query, so Server-Timing shows how long opening new ones costs.
    const query = async (text, params) => {
      const client = await (pool.idleCount ? pool.connect() : timed('connect', () => pool.connect()));
      try {
        return await client.query(text, params);
      } finally {
        client.release();
      }
    };
    return openDb({ query, exec: (text) => pool.query(text), close: () => pool.end() }, { lazySchema: true, cacheMs: 5 * 60_000 });
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (localDir) (await import('node:fs')).mkdirSync(localDir, { recursive: true });
  const lite = new PGlite(localDir); // undefined = in memory
  return openDb({ query: (text, params) => lite.query(text, params), exec: (text) => lite.exec(text), close: () => lite.close() });
}

// A short fingerprint of the table definitions, kept in settings once they have been applied.
export const SCHEMA_VERSION = createHash('sha256').update(SCHEMA).digest('hex').slice(0, 16);
// "No such table" and "no such column": the tables need creating or upgrading.
const SCHEMA_ERRORS = new Set(['42P01', '42703']);

// With lazySchema (the hosted database), requests don't wait for the table definitions to be re-run: that took
// over a second on every cold start. Instead a background check re-runs them only when SCHEMA has changed since
// they were last applied, and a query that hits a missing table or column applies them at once and tries again.
export function openDb(client, { lazySchema = false, cacheMs = 0 } = {}) {
  // Create or upgrade the tables. If that fails, try again next time.
  let ready;
  const ensureSchema = () =>
    (ready ??= withRetry(() => client.exec(SCHEMA))
      .then(() => (lazySchema ? client.query(`INSERT INTO settings (key, value) VALUES ('schema_version', $1)
        ON CONFLICT (key) DO UPDATE SET value = $1`, [SCHEMA_VERSION]) : null))
      .catch((err) => {
        ready = undefined;
        throw err;
      }));
  let checked = false;
  const checkSchema = () => {
    if (checked) return;
    checked = true;
    client.query("SELECT value FROM settings WHERE key = 'schema_version'")
      .then((r) => (r.rows[0]?.value === SCHEMA_VERSION ? null : ensureSchema()))
      .catch(() => ensureSchema())
      .catch((err) => {
        checked = false;
        console.error('Database schema update failed', err);
      });
  };
  const run = (text, params) => withRetry(() => client.query(text, params));
  const q = async (text, params) => {
    if (!lazySchema) await ensureSchema();
    else checkSchema();
    const result = await timed('db', async () => {
      try {
        return await run(text, params);
      } catch (err) {
        if (!lazySchema || !SCHEMA_ERRORS.has(err.code)) throw err;
        await ensureSchema();
        return run(text, params);
      }
    });
    return result.rows.map(isoDates);
  };
  const one = async (text, params) => (await q(text, params))[0];
  // Answers that are slow to work out and change rarely, kept for cacheMs (hosted database only; tests see every change).
  const cache = new Map();
  const remember = (key, fn, ms = cacheMs) => {
    if (!cacheMs) return fn();
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = fn().catch((err) => {
      cache.delete(key);
      throw err;
    });
    cache.set(key, { value, until: Date.now() + ms });
    return value;
  };
  const forget = (key) => cache.delete(key);

  return {
    // After a LinkedIn, Google or GitHub sign-in. If someone with the same verified email already joined
    // another way, they get that account, so one person never ends up with two.
    async recordLogin(p) {
      if (p.email && p.email_verified) {
        const found = await one('SELECT id FROM members WHERE lower(email) = lower($1) AND email_verified AND id <> $2 ORDER BY created_at LIMIT 1', [p.email, p.id]);
        if (found) {
          await q('UPDATE members SET photo_url = COALESCE(photo_url, $2), github_login = COALESCE(github_login, $3), updated_at = now() WHERE id = $1', [found.id, p.picture ?? null, p.github_login ?? null]);
          return found.id;
        }
      }
      await q(
        `INSERT INTO members (id, name, first_name, last_name, email, email_verified, photo_url, github_login)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, first_name = excluded.first_name, last_name = excluded.last_name,
           email = COALESCE(excluded.email, members.email), email_verified = excluded.email_verified OR members.email_verified,
           photo_url = excluded.photo_url, github_login = COALESCE(excluded.github_login, members.github_login), updated_at = now()`,
        [p.id, p.name || [p.given_name, p.family_name].filter(Boolean).join(' ') || 'Member', p.given_name ?? null, p.family_name ?? null,
          p.email ?? null, Boolean(p.email_verified), p.picture ?? null, p.github_login ?? null],
      );
      return p.id;
    },
    // Members who sign in by email have the id "email:<address>" and type their own name when they join.
    async memberForEmail(email) {
      const found = await one('SELECT id FROM members WHERE lower(email) = $1 AND email_verified ORDER BY created_at LIMIT 1', [email]);
      if (found) return found.id;
      const id = `email:${email}`;
      await q("INSERT INTO members (id, name, email, email_verified) VALUES ($1, '', $2, true) ON CONFLICT DO NOTHING", [id, email]);
      return id;
    },
    // Joining: name (for email members), role, consent, Squawk opt-in, and the growth details the first time.
    async join(id, d) {
      const [first, ...rest] = (d.name || '').split(/\s+/);
      await q(
        `UPDATE members SET role = $2, squawk_optin = $3,
           name = CASE WHEN $4 <> '' THEN $4 ELSE name END,
           first_name = CASE WHEN $4 <> '' THEN $5 ELSE first_name END,
           last_name = CASE WHEN $4 <> '' THEN $6 ELSE last_name END,
           member_number = COALESCE(member_number, (SELECT COALESCE(max(member_number), 0) + 1 FROM members)),
           joined_from = CASE WHEN consent_at IS NULL THEN $7 ELSE joined_from END,
           referred_by = CASE WHEN consent_at IS NULL AND $8 <> id THEN $8 ELSE referred_by END,
           consent_at = COALESCE(consent_at, now()), updated_at = now()
         WHERE id = $1`,
        [id, d.role || null, Boolean(d.squawk_optin), d.name || '', first || null, rest.join(' ') || null, d.joined_from || null, d.referred_by || null],
      );
    },
    get: (id) => one('SELECT * FROM members WHERE id = $1', [id]),
    list: () => q('SELECT * FROM members WHERE consent_at IS NOT NULL ORDER BY created_at DESC'),
    count: async () => (await one('SELECT count(*)::int AS n FROM members WHERE consent_at IS NOT NULL')).n,
    remove: (id) => q('DELETE FROM members WHERE id = $1', [id]),
    setSquawk: (id, on) => q('UPDATE members SET squawk_optin = $2, updated_at = now() WHERE id = $1', [id, Boolean(on)]),
    // The member row for this address, if any. Prefer a verified, joined account so a later sign-in lands on the same person.
    byEmail: (email) => one(
      `SELECT * FROM members WHERE lower(email) = $1
       ORDER BY email_verified DESC, (consent_at IS NOT NULL) DESC, created_at LIMIT 1`,
      [email],
    ),
    // Inbox subscribe from /squawk: reuse the member row for this address, or make an email-only one.
    // Email-only rows have no consent_at, so they stay off the members list until the person joins.
    async subscribeSquawkEmail(email) {
      const found = await one(
        `SELECT id FROM members WHERE lower(email) = $1
         ORDER BY email_verified DESC, (consent_at IS NOT NULL) DESC, created_at LIMIT 1`,
        [email],
      );
      if (found) {
        await q('UPDATE members SET squawk_optin = true, email_verified = true, updated_at = now() WHERE id = $1', [found.id]);
        return found.id;
      }
      const id = `email:${email}`;
      await q(
        `INSERT INTO members (id, name, email, email_verified, squawk_optin)
         VALUES ($1, '', $2, true, true)
         ON CONFLICT (id) DO UPDATE SET email = excluded.email, email_verified = true, squawk_optin = true, updated_at = now()`,
        [id, email],
      );
      return id;
    },

    logins: {
      async create(tokenHash, email, minutes) {
        await q("DELETE FROM login_tokens WHERE created_at < now() - interval '1 day'");
        await q('INSERT INTO login_tokens (token_hash, email, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))', [tokenHash, email, minutes]);
      },
      // Links sent in the last `seconds`, to one address or (with no address) to anyone. For spam limits.
      recentCount: async (email, seconds) =>
        (await one('SELECT count(*)::int AS n FROM login_tokens WHERE ($1::text IS NULL OR email = $1) AND created_at > now() - make_interval(secs => $2)', [email, seconds])).n,
      peek: async (tokenHash) => (await one('SELECT email FROM login_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [tokenHash]))?.email,
      // Uses the link up and returns its address. Only one caller can ever get it.
      use: async (tokenHash) => (await one('UPDATE login_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email', [tokenHash]))?.email,
    },

    squawkConfirms: {
      async create(tokenHash, email, minutes) {
        await q("DELETE FROM squawk_confirms WHERE created_at < now() - interval '2 days'");
        await q('INSERT INTO squawk_confirms (token_hash, email, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))', [tokenHash, email, minutes]);
      },
      recentCount: async (email, seconds) =>
        (await one('SELECT count(*)::int AS n FROM squawk_confirms WHERE ($1::text IS NULL OR email = $1) AND created_at > now() - make_interval(secs => $2)', [email, seconds])).n,
      peek: async (tokenHash) => (await one('SELECT email FROM squawk_confirms WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [tokenHash]))?.email,
      use: async (tokenHash) => (await one('UPDATE squawk_confirms SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email', [tokenHash]))?.email,
    },

    invites: {
      async codeFor(memberId) {
        const m = await one('SELECT invite_code FROM members WHERE id = $1', [memberId]);
        if (!m) return null;
        if (m.invite_code) return m.invite_code;
        for (let i = 0; i < 5; i++) {
          const code = randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').toLowerCase().slice(0, 6);
          try {
            return (await one('UPDATE members SET invite_code = COALESCE(invite_code, $2) WHERE id = $1 RETURNING invite_code', [memberId, code])).invite_code;
          } catch (err) {
            if (err.code !== '23505') throw err; // only retry when the code was already taken
          }
        }
        throw new Error('Could not make an invite code');
      },
      byCode: async (code) =>
        (await one('SELECT id, COALESCE(first_name, name) AS first_name FROM members WHERE invite_code = $1 AND consent_at IS NOT NULL', [String(code).toLowerCase()])) ?? null,
      count: async (memberId) => (await one('SELECT count(*)::int AS n FROM members WHERE referred_by = $1 AND consent_at IS NOT NULL', [memberId])).n,
    },

    // The neutral-checker pilot's record (see src/work-checks.js).
    workChecks: {
      get: (id) => one('SELECT * FROM work_checks WHERE id = $1', [id]),
      byRef: (ref) => one('SELECT id FROM work_checks WHERE ref = $1', [ref]),
      countSince: async (since) => (await one('SELECT count(*)::int AS n FROM work_checks WHERE created_at >= $1', [since])).n,
      recent: () => q('SELECT * FROM work_checks ORDER BY created_at DESC LIMIT 300'),
      create: ({ id, ref, usd, task, criteria, output, worker, buyer, pairVerdict, result, finalVerdict, windowEnds, createdAt,
        source = 'admin', jobType = null, workerKey = null, payer = null, paymentTx = null, paidUsd = null }) =>
        q(`INSERT INTO work_checks (id, ref, usd, task, criteria, output, worker, buyer, pair_verdict, result, final_verdict, window_ends, created_at,
             source, job_type, worker_key, payer, payment_tx, paid_usd)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
        [id, ref, usd, task, criteria, output, worker, buyer, pairVerdict, JSON.stringify(result), finalVerdict, windowEnds, createdAt,
          source, jobType, workerKey, payer, paymentTx, paidUsd]),
      // The few columns an agent page's track record needs, for the names it can go by. Never the work itself.
      recordFor: (keys) => (keys.length
        ? q('SELECT final_verdict, window_ends, objected_at, decision, created_at FROM work_checks WHERE worker_key = ANY($1) AND final_verdict IS NOT NULL ORDER BY created_at DESC LIMIT 500', [keys])
        : Promise.resolve([])),
      // Each step only works from the stage before it, so a double click can't record anything twice.
      setFull: (id, { verdict, note, windowEnds }) =>
        q('UPDATE work_checks SET final_verdict = $2, full_note = $3, window_ends = $4 WHERE id = $1 AND final_verdict IS NULL', [id, verdict, note, windowEnds]),
      object: (id, { by, text, at }) =>
        q('UPDATE work_checks SET objected_at = $4, objection_by = $2, objection_text = $3 WHERE id = $1 AND objected_at IS NULL AND final_verdict IS NOT NULL', [id, by, text, at]),
      decide: (id, { decision, verdict, note, at }) =>
        q('UPDATE work_checks SET decision = $2, final_verdict = $3, decision_note = $4, decided_at = $5 WHERE id = $1 AND objected_at IS NOT NULL AND decision IS NULL', [id, decision, verdict, note, at]),
    },

    // The front-door pilot (see src/front-door.js). Every step only moves on from the stage before it, so a double
    // click, a second webhook or two cron runs can't do anything twice.
    briefInvites: {
      get: (code) => one('SELECT * FROM brief_invites WHERE code = $1 AND revoked_at IS NULL', [code]),
      list: () => q('SELECT * FROM brief_invites ORDER BY created_at DESC LIMIT 100'),
      create: (code, label) => q('INSERT INTO brief_invites (code, label) VALUES ($1, $2)', [code, label]),
      revoke: (code) => q('UPDATE brief_invites SET revoked_at = now() WHERE code = $1 AND revoked_at IS NULL', [code]),
    },
    briefJobs: {
      get: (id) => one('SELECT * FROM brief_jobs WHERE id = $1', [id]),
      recent: () => q('SELECT * FROM brief_jobs ORDER BY created_at DESC LIMIT 200'),
      create: ({ id, invite, email, question, sources, audience, priceUsd, kind = 'research-brief' }) =>
        one(`INSERT INTO brief_jobs (id, invite, email, question, sources, audience, status, price_usd, kind) VALUES ($1, $2, $3, $4, $5, $6, 'unpaid', $7, $8) RETURNING *`,
          [id, invite, email, question, sources, audience, priceUsd, kind]),
      // Paid jobs since a time, for the daily limit.
      paidSince: async (since) => (await one("SELECT count(*)::int AS n FROM brief_jobs WHERE paid_at >= $1", [since])).n,
      // Money paid to agents so far, and the jobs still waiting or running (each may still spend up to the cap twice).
      budget: async () => one(`SELECT coalesce(sum(spent_usd), 0)::float AS spent,
        count(*) FILTER (WHERE status IN ('queued', 'working'))::int AS open FROM brief_jobs`),
      paid: ({ id, sessionId, paymentIntent, email, at }) =>
        one(`UPDATE brief_jobs SET status = 'queued', stripe_session = $2, payment_intent = $3, email = coalesce(email, $4), paid_at = $5
             WHERE id = $1 AND status = 'unpaid' RETURNING *`, [id, sessionId, paymentIntent, email || null, at]),
      // Takes the oldest queued job (or one whose run died) for this run only.
      claim: (at, until) => one(`UPDATE brief_jobs SET status = 'working', locked_until = $2 WHERE id = (
          SELECT id FROM brief_jobs WHERE status = 'queued' OR (status = 'working' AND locked_until < $1) ORDER BY paid_at LIMIT 1)
        RETURNING *`, [at, until]),
      requeue: (id) => q("UPDATE brief_jobs SET status = 'queued', locked_until = NULL WHERE id = $1 AND status = 'working'", [id]),
      attempt: (id, attempts, spentUsd) => q('UPDATE brief_jobs SET attempts = $2, spent_usd = $3 WHERE id = $1', [id, JSON.stringify(attempts), spentUsd]),
      delivered: (id, { agentId, output, checkNote, receipt, at }) =>
        one(`UPDATE brief_jobs SET status = 'delivered', agent_id = $2, output = $3, check_note = $4, receipt = $5, delivered_at = $6, locked_until = NULL
             WHERE id = $1 AND status = 'working' RETURNING *`, [id, agentId, output, checkNote, JSON.stringify(receipt), at]),
      refunded: (id, { status, note, at }) =>
        one(`UPDATE brief_jobs SET status = $2, note = $3, refunded_at = $4, locked_until = NULL WHERE id = $1 AND status IN ('working', 'refund_failed') RETURNING *`,
          [id, status, note, at]),
      // Briefs are deleted 90 days after delivery; the row (agent, verdict, money) stays for the record.
      forgetOld: (before) => q("UPDATE brief_jobs SET question = '(deleted after 90 days)', sources = NULL, audience = NULL, output = NULL, email = NULL WHERE delivered_at < $1 AND output IS NOT NULL", [before]),
    },

    // Grades sent to the ERC-8004 Validation Registry (see src/validations.js).
    validations: {
      save: ({ hash, chainId, agentId, testedId, score, evidence, tx }) => q(`INSERT INTO validations (request_hash, chain_id, agent_id, tested_id, score, evidence, tx)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (request_hash) DO UPDATE SET score = excluded.score, evidence = excluded.evidence, tx = excluded.tx, written_at = now()`,
        [hash, chainId, agentId, testedId, score, JSON.stringify(evidence), tx]),
      list: () => q('SELECT request_hash, chain_id, agent_id, tested_id, score, tx, written_at FROM validations ORDER BY written_at DESC LIMIT 200'),
    },

    // Polly grades posted as ERC-8004 reviews (see src/reputation.js).
    reputation: {
      save: ({ chainId, agentId, testedId, score, gradedAt, evidence, tx }) => q(`INSERT INTO reputation_posts (chain_id, agent_id, tested_id, score, graded_at, evidence, tx)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [chainId, agentId, testedId, score, gradedAt, JSON.stringify(evidence), tx]),
      list: () => q('SELECT chain_id, agent_id, tested_id, score, graded_at, tx, posted_at FROM reputation_posts ORDER BY posted_at DESC LIMIT 200'),
    },

    // The weekly digest (see src/digest.js).
    digest: {
      save: (week, content) => q(`INSERT INTO digests (week, content) VALUES ($1, $2)
        ON CONFLICT (week) DO UPDATE SET content = excluded.content, updated_at = now()`, [week, JSON.stringify(content)]),
      get: (week) => one('SELECT week, content, created_at, updated_at FROM digests WHERE week = $1', [week]),
      weeks: async () => (await q('SELECT week FROM digests ORDER BY week DESC')).map((r) => r.week),
      list: () => q(`SELECT week, content->>'live' AS live, content->'counts' AS counts, content->'gains'->0 AS gain, content->'drops'->0 AS drop
        FROM digests ORDER BY week DESC LIMIT 200`),
      // Visible reviews written between two times, per agent: most reviewed first.
      reviewsBetween: (from, to) => q(`SELECT agent_ref, count(*)::int AS count, avg(stars)::float AS avg FROM reviews
        WHERE NOT hidden AND created_at >= $1 AND created_at < $2 GROUP BY agent_ref ORDER BY count(*) DESC, avg(stars) DESC, agent_ref LIMIT 200`, [from, to]),
      listedBetween: async (from, to) => (await one('SELECT count(*)::int AS n FROM listed_agents WHERE first_published_at >= $1 AND first_published_at < $2', [from, to])).n,
      // Listed agents that answered at least once before but not at the latest check. Tested agents first.
      down: () => q(`SELECT source, source_id, name, tested_id, checks, up_checks FROM listed_agents
        WHERE checked_at IS NOT NULL AND up IS FALSE AND up_checks > 0 ORDER BY (tested_id IS NULL), up_checks DESC, lower(name) LIMIT 5000`),
      upNow: (refs) => q(`SELECT source, source_id, name, tested_id, checks, up_checks FROM listed_agents
        WHERE up IS TRUE AND (source || ':' || source_id) = ANY($1::text[]) ORDER BY (tested_id IS NULL), up_checks DESC, lower(name)`, [refs]),
    },

    chains: {
      create: ({ id, keyId, job, plan, at }) => one('INSERT INTO chains (id, api_key_id, job, plan, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [id, keyId, job, plan ? JSON.stringify(plan) : null, at]),
      get: (id) => one('SELECT * FROM chains WHERE id = $1', [id]),
      steps: (id) => q('SELECT * FROM chain_steps WHERE chain_id = $1 ORDER BY step_no', [id]),
      countSince: async (keyId, since) => (await one('SELECT count(*)::int AS n FROM chains WHERE api_key_id = $1 AND created_at >= $2', [keyId, since])).n,
      // Inserts a step unless that number is already taken. Returns the row, or null when it was taken.
      addStep: async (s) => (await one(`INSERT INTO chain_steps (chain_id, step_no, parent_step, api_key_id, snapshot, input_hash, output_hash, ms, cost_usd,
          agent_signature, authority_token, recorded_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (chain_id, step_no) DO NOTHING RETURNING *`,
        [s.chainId, s.step, s.parent, s.keyId, JSON.stringify(s.snapshot), s.input, s.output, s.ms, s.costUsd, s.agentSignature, s.authorityToken, s.at])) ?? null,
      stepCount: async (id) => (await one('SELECT count(*)::int AS n FROM chain_steps WHERE chain_id = $1', [id])).n,
      close: (id, at) => one("UPDATE chains SET status = 'done', closed_at = $2 WHERE id = $1 AND status = 'open' RETURNING *", [id, at]),
      stats: () => one(`SELECT (SELECT count(*)::int FROM chains) AS chains, (SELECT count(*)::int FROM chains WHERE status = 'done') AS done,
        (SELECT count(*)::int FROM chain_steps) AS steps, (SELECT count(DISTINCT api_key_id)::int FROM chains) AS builders`),
      recent: () => q(`SELECT c.*, (SELECT count(*)::int FROM chain_steps s WHERE s.chain_id = c.id) AS step_count FROM chains c ORDER BY created_at DESC LIMIT 100`),
      // Tested agents (by id) whose latest health check found them down, after answering at least once before.
      testedDown: async (ids) => (ids.length ? (await q(`SELECT DISTINCT tested_id FROM listed_agents
        WHERE tested_id = ANY($1::text[]) AND checked_at IS NOT NULL AND up IS FALSE AND up_checks > 0`, [ids])).map((r) => r.tested_id) : []),
    },

    settings: {
      get: async (key) => (await one('SELECT value FROM settings WHERE key = $1', [key]))?.value ?? null,
      set: (key, value) => q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, value]),
    },

    stories: {
      // The newest day that has any visible stories.
      async latest() {
        const row = await one('SELECT max(day) AS day FROM stories WHERE NOT hidden');
        return row?.day ? q('SELECT * FROM stories WHERE day = $1 AND NOT hidden ORDER BY position, id', [row.day]) : [];
      },
      recent: (days = 14) =>
        q("SELECT * FROM stories WHERE day >= to_char(now() - make_interval(days => $1), 'YYYY-MM-DD') ORDER BY day DESC, position, id", [days]),
      recentLinks: async (days) =>
        (await q("SELECT source_link FROM stories WHERE day >= to_char(now() - make_interval(days => $1), 'YYYY-MM-DD')", [days])).map((r) => r.source_link),
      countForDay: async (day) => (await one('SELECT count(*)::int AS n FROM stories WHERE day = $1', [day])).n,
      get: (id) => one('SELECT * FROM stories WHERE id = $1', [id]),
      async replaceDay(day, stories) {
        await q('DELETE FROM stories WHERE day = $1', [day]);
        for (const [i, s] of stories.entries()) {
          await q(
            `INSERT INTO stories (day, position, headline, body, agent_id, source, source_title, source_link, source_summary)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [day, i + 1, s.headline, s.body, s.agent_id ?? null, s.source, s.source_title, s.source_link, s.source_summary ?? null],
          );
        }
      },
      update: (id, s) => q('UPDATE stories SET headline = $2, body = $3, agent_id = $4, hidden = false, updated_at = now() WHERE id = $1', [id, s.headline, s.body, s.agent_id ?? null]),
      setHidden: (id, hidden) => q('UPDATE stories SET hidden = $2, updated_at = now() WHERE id = $1', [id, hidden]),
    },

    listings: {
      suggest: (l, memberId) =>
        q('INSERT INTO listings (name, url, description, category, suggested_by) VALUES ($1, $2, $3, $4, $5)', [l.name, l.url, l.description || '', l.category, memberId || null]),
      add: (l) => q("INSERT INTO listings (name, url, description, category, status) VALUES ($1, $2, $3, $4, 'listed')", [l.name, l.url, l.description || '', l.category]),
      listed: () => q("SELECT * FROM listings WHERE status = 'listed' ORDER BY lower(name)"),
      all: () => q("SELECT * FROM listings ORDER BY (status = 'suggested') DESC, created_at DESC"),
      setStatus: (id, status) => q('UPDATE listings SET status = $2 WHERE id = $1', [id, status]),
      remove: (id) => q('DELETE FROM listings WHERE id = $1', [id]),
      recentSuggestions: async (seconds) => (await one("SELECT count(*)::int AS n FROM listings WHERE created_at > now() - make_interval(secs => $1)", [seconds])).n,
    },

    // Agents from other directories (see src/directories.js).
    listed: {
      // Saves a batch from one sync: adds or updates the ones to keep, takes out the rest.
      async save(rows) {
        const cols = ['source', 'source_id', 'name', 'description', 'url', 'endpoint', 'image', 'chain', 'x402', 'tested_id', 'updated_at',
          'maker_key', 'maker_name', 'maker_url', 'first_published_at', 'details'];
        // The same entry can appear twice in one batch (two versions); the last one wins.
        const latest = [...new Map(rows.map((r) => [`${r.source}|${r.source_id}`, r])).values()];
        const keep = latest.filter((r) => r.keep);
        for (let i = 0; i < keep.length; i += 500) {
          const params = [];
          const values = keep.slice(i, i + 500).map((r) => `(${cols.map((c) => {
            params.push(c === 'x402' ? Boolean(r.x402) : c === 'description' ? r.description ?? '' : c === 'details' ? (r.details ? safeJson(r.details) : null) : r[c] ?? null);
            return `$${params.length}`;
          }).join(', ')})`);
          await q(`INSERT INTO listed_agents (${cols.join(', ')}) VALUES ${values.join(', ')}
            ON CONFLICT (source, source_id) DO UPDATE SET ${cols.slice(2).map((c) => (c === 'first_published_at'
              // The earliest date ever seen wins, so a new version doesn't make an old agent look new.
              ? `${c} = LEAST(listed_agents.${c}, excluded.${c})` : `${c} = excluded.${c}`)).join(', ')}, synced_at = now()`, params);
        }
        // One query for all the ones to take out: most registry entries aren't hosted, so there can be hundreds.
        const drop = latest.filter((r) => !r.keep);
        // Each one taken out is remembered in delisted_agents, in the same statement.
        const removed = drop.length
          ? (await q(`WITH gone AS (DELETE FROM listed_agents WHERE (source, source_id) IN (SELECT * FROM unnest($1::text[], $2::text[]))
                RETURNING source, source_id, name)
              INSERT INTO delisted_agents (source, source_id, name, removed_at) SELECT source, source_id, name, now() FROM gone
              ON CONFLICT (source, source_id) DO UPDATE SET name = excluded.name, removed_at = excluded.removed_at
              RETURNING source`, [drop.map((r) => r.source), drop.map((r) => r.source_id)])).length
          : 0;
        // Listed again: no longer gone.
        if (keep.length) {
          await q('DELETE FROM delisted_agents WHERE (source, source_id) IN (SELECT * FROM unnest($1::text[], $2::text[]))',
            [keep.map((r) => r.source), keep.map((r) => r.source_id)]);
        }
        forget('listed.counts');
        forget('listed.gone');
        return { saved: keep.length, removed };
      },
      // Untested agents for the /listed page: search by name or description, optionally from one source.
      // `total: false` skips counting the matches (the caller already knows how many there are).
      // Newest first. Pages past the first are read by keyset (after = the last row shown, before = the first row
      // shown, both from listedCursor in src/directory-views.js), so a deep page costs the same as page 2: no OFFSET
      // walking past thousands of rows. Offset paging is kept only for old ?page= links. `more` says whether
      // another page exists in the direction read.
      // `exclude` leaves out these MCP Registry names (the Peeked Strong ones, already shown first by the default
      // "Best first" sort on /listed). `order: 'best'` puts agents that answered their last health check first;
      // it pages by offset only and is meant for the small Peeked Strong set.
      async search({ query = '', source = '', live = false, ids = null, exclude = null, order: sort = 'new', limit = 50, offset = 0, after = null, before = null, total: wantTotal = true } = {}) {
        const where = ['tested_id IS NULL'];
        if (live) where.push('up IS TRUE');
        const params = [];
        // Only these MCP Registry names (the Peeked Strong filter, src/batch-peeks.js): looked up by primary key.
        if (ids) {
          params.push(ids);
          where.push(`source = 'mcp' AND source_id = ANY($${params.length}::text[])`);
        }
        if (exclude?.length) {
          params.push(exclude);
          where.push(`NOT (source = 'mcp' AND source_id = ANY($${params.length}::text[]))`);
        }
        if (source) {
          params.push(source);
          where.push(`source = $${params.length}`);
        }
        if (query) {
          params.push(`%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
          where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
        }
        const from = `FROM listed_agents WHERE ${where.join(' AND ')}`;
        const cursor = after || before;
        const keyWhere = [...where];
        const keyParams = [...params];
        if (cursor) {
          keyParams.push(cursor.k, cursor.n, cursor.s, cursor.i);
          const [k, n, sr, id] = [1, 2, 3, 4].map((x) => `$${params.length + x}`);
          // The first condition is the one the index starts from; the second settles rows with the same time.
          keyWhere.push(after
            ? `${LISTED_SORT} <= ${k}::timestamptz AND (${LISTED_SORT} < ${k}::timestamptz OR (lower(name), source, source_id) > (${n}, ${sr}, ${id}))`
            : `${LISTED_SORT} >= ${k}::timestamptz AND (${LISTED_SORT} > ${k}::timestamptz OR (lower(name), source, source_id) < (${n}, ${sr}, ${id}))`);
        }
        const best = sort === 'best' && !cursor;
        const order = best ? `(up IS TRUE) DESC, ${LISTED_SORT} DESC, lower(name), source, source_id` : before ? `${LISTED_SORT} ASC, lower(name) DESC, source DESC, source_id DESC` : `${LISTED_SORT} DESC, lower(name), source, source_id`;
        const [found, total] = await Promise.all([
          q(`SELECT *, ${LISTED_SORT}::text AS sort_k, lower(name) AS sort_n FROM listed_agents WHERE ${keyWhere.join(' AND ')} ORDER BY ${order}
            LIMIT ${Number(limit) + 1}${cursor ? '' : ` OFFSET ${Number(offset)}`}`, keyParams),
          wantTotal ? one(`SELECT count(*)::int AS n ${from}`, params) : null,
        ]);
        const more = found.length > Number(limit);
        const rows = found.slice(0, Number(limit));
        if (before) rows.reverse();
        return { rows, total: total?.n ?? null, more };
      },
      forTested: (id) => q('SELECT * FROM listed_agents WHERE tested_id = $1 ORDER BY source, source_id', [id]),
      // Listings linked to a tested agent, and those that should be: `ids` as in data/listed-on.json (src/directories.js).
      maybeTested: (ids) => q(`SELECT source, source_id, url, endpoint, tested_id FROM listed_agents
        WHERE tested_id IS NOT NULL OR (source = 'mcp' AND source_id = ANY($1::text[]))`, [ids.filter((i) => i.startsWith('mcp:')).map((i) => i.slice(4))]),
      setTested: (source, id, testedId) => q('UPDATE listed_agents SET tested_id = $3 WHERE source = $1 AND source_id = $2', [source, id, testedId]),
      // ERC-8004 listings matched to a tested agent (src/reputation.js).
      erc8004Tested: () => q(`SELECT source_id, tested_id, name FROM listed_agents WHERE source = 'erc8004' AND tested_id IS NOT NULL ORDER BY source_id LIMIT 500`),
      // Agents due a health check: Polly Tested and claimed agents first (there are tens of thousands of others),
      // then never checked, then the longest ago. Each is checked at most once a day, a Polly Tested one at every run.
      // was_up is the last result, so a run can tell when an agent goes down or comes back.
      // `watched` (MCP Registry names Peeked Strong, src/batch-peeks.js) go first too, for Polly's watch log.
      dueForCheck: (limit, watched = []) => q(`SELECT source, source_id, name, tested_id, endpoint, details, x402, up AS was_up,
          EXISTS (SELECT 1 FROM claims c WHERE c.agent_ref = l.source || ':' || l.source_id) AS claimed FROM listed_agents l
        WHERE endpoint IS NOT NULL AND (checked_at IS NULL OR checked_at < now() - CASE WHEN tested_id IS NULL THEN interval '20 hours' ELSE interval '10 hours' END)
        ORDER BY (tested_id IS NOT NULL OR EXISTS (SELECT 1 FROM claims c WHERE c.agent_ref = l.source || ':' || l.source_id)
          OR (source = 'mcp' AND source_id = ANY($2::text[]))) DESC,
          checked_at NULLS FIRST LIMIT $1`, [limit, watched]),
      async saveHealth(results) {
        for (let i = 0; i < results.length; i += 500) {
          const part = results.slice(i, i + 500);
          await q(`UPDATE listed_agents l SET checked_at = now(), up = v.up, latency_ms = v.latency, health = v.health,
              checks = l.checks + 1, up_checks = l.up_checks + (CASE WHEN v.up THEN 1 ELSE 0 END)
            FROM (SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[], $4::int[], $5::jsonb[]) AS t(source, source_id, up, latency, health)) v
            WHERE l.source = v.source AND l.source_id = v.source_id`,
          [part.map((r) => r.source), part.map((r) => r.source_id), part.map((r) => Boolean(r.up)), part.map((r) => (Number.isFinite(r.latency) ? Math.round(r.latency) : null)),
            part.map((r) => safeJson({ note: r.note ?? null, server: r.server ?? null, tools: r.tools ?? null, toolsMore: Boolean(r.toolsMore), price: r.price ?? null, ...(r.security ? { security: r.security } : {}) }))]);
        }
      },
      // Listed agents with a GitHub repo whose activity is a week old or never read.
      dueForActivity: (limit) => q(`SELECT source, source_id, details FROM listed_agents
        WHERE details->>'repo' LIKE 'https://github.com/%' AND (activity_at IS NULL OR activity_at < now() - interval '7 days')
        ORDER BY activity_at NULLS FIRST LIMIT $1`, [limit]),
      async saveActivity(results) {
        if (!results.length) return;
        await q(`UPDATE listed_agents l SET activity = v.activity, activity_at = now()
          FROM (SELECT * FROM unnest($1::text[], $2::text[], $3::jsonb[]) AS t(source, source_id, activity)) v
          WHERE l.source = v.source AND l.source_id = v.source_id`,
        [results.map((r) => r.source), results.map((r) => r.source_id), results.map((r) => safeJson(r.activity))]);
      },
      // Security check results (src/security-check.js): how many servers were read, and those with findings.
      securityCounts: () => one(`SELECT count(*)::int AS read, count(*) FILTER (WHERE jsonb_array_length(health->'security'->'found') > 0)::int AS flagged
        FROM listed_agents WHERE jsonb_typeof(health->'security'->'found') = 'array' AND health->'security'->'v' = '${SECURITY_VERSION}'::jsonb`),
      securityFindings: (limit = 300) => q(`SELECT source, source_id, name, endpoint, health, checked_at FROM listed_agents
        WHERE jsonb_typeof(health->'security'->'found') = 'array' AND health->'security'->'v' = '${SECURITY_VERSION}'::jsonb AND jsonb_array_length(health->'security'->'found') > 0
        ORDER BY (health->'security'->'found' @> '[{"level":"bad"}]') DESC, lower(name) LIMIT $1`, [limit]),
      healthCounts: () => one(`SELECT count(*) FILTER (WHERE checked_at IS NOT NULL)::int AS checked, count(*) FILTER (WHERE up)::int AS up,
        count(*) FILTER (WHERE endpoint IS NOT NULL)::int AS checkable FROM listed_agents`),
      get: (source, sourceId) => one('SELECT * FROM listed_agents WHERE source = $1 AND source_id = $2', [source, sourceId]),
      // A listing that was taken out (delisted_agents), or undefined.
      gone: (source, sourceId) => one('SELECT * FROM delisted_agents WHERE source = $1 AND source_id = $2', [source, sourceId]),
      // Which of these MCP Registry names (the Peeked ones, src/batch-peeks.js) were taken out, as a Set. The list only
      // changes with the daily sync, so the hosted site keeps the answer for 6 hours rather than wake the database.
      goneMcp: (ids) => remember('listed.gone', async () => new Set((await q(`SELECT source_id FROM delisted_agents
        WHERE source = 'mcp' AND source_id = ANY($1::text[])`, [ids])).map((r) => r.source_id)), cacheMs && 6 * 36e5),
      // Peeked names that are not listed any more but were taken out before delisted_agents existed. Run after a full
      // MCP sync; does nothing while the table holds fewer MCP listings than there are names (a new or part-filled copy).
      async noteGone(ids) {
        const rows = await q(`INSERT INTO delisted_agents (source, source_id, name)
          SELECT 'mcp', x.id, x.id FROM unnest($1::text[]) AS x(id)
          WHERE (SELECT count(*) FROM listed_agents WHERE source = 'mcp') >= $2
            AND NOT EXISTS (SELECT 1 FROM listed_agents l WHERE l.source = 'mcp' AND l.source_id = x.id)
          ON CONFLICT DO NOTHING RETURNING source_id`, [ids, ids.length]);
        if (rows.length) forget('listed.gone');
        return rows.length;
      },
      // Everything one maker has listed, newest first, and the totals their reputation is worked out from.
      byMaker: (key, limit = 100) => q('SELECT * FROM listed_agents WHERE maker_key = $1 ORDER BY updated_at DESC NULLS LAST, lower(name) LIMIT $2', [key, limit]),
      // Just enough to link to them ("More from this maker"), without each row's JSON details, health and activity.
      namesByMaker: (key, limit = 11) => q('SELECT source, source_id, name FROM listed_agents WHERE maker_key = $1 ORDER BY updated_at DESC NULLS LAST, lower(name) LIMIT $2', [key, limit]),
      makerStats: (key) => one(`SELECT count(*)::int AS agents, count(DISTINCT source)::int AS sources, min(first_published_at) AS since,
          coalesce(sum((details->>'feedback')::int), 0)::int AS feedback,
          count(*) FILTER (WHERE checked_at IS NOT NULL)::int AS checked,
          count(*) FILTER (WHERE (activity->>'pushedAt')::timestamptz > now() - interval '90 days'
            OR (details->>'lastActivity')::timestamptz > now() - interval '90 days')::int AS active, count(*) FILTER (WHERE up)::int AS up, array_remove(array_agg(DISTINCT tested_id), NULL) AS tested
        FROM listed_agents WHERE maker_key = $1`, [key]),
      makerCounts: async (keys) => (keys.length
        ? Object.fromEntries((await q('SELECT maker_key, count(*)::int AS n FROM listed_agents WHERE maker_key = ANY($1::text[]) GROUP BY maker_key', [keys])).map((r) => [r.maker_key, r.n]))
        : {}),
      // Counts every listing (tens of thousands), so on the hosted database the answer is kept for a few minutes.
      // Untested listings for the sitemap, newest first. Only the columns the sitemap needs, so a page of 20,000 stays light.
      // Untested listed agents changed since a time, newest first (IndexNow, src/seo.js).
      changedSince: (since, limit) => q(`SELECT source, source_id FROM listed_agents WHERE tested_id IS NULL AND source = 'mcp' AND updated_at >= $1
        ORDER BY updated_at DESC NULLS LAST LIMIT ${Math.max(0, Number(limit) || 0)}`, [since instanceof Date ? since.toISOString() : since]),
      // Only MCP Registry listings go in the sitemap: ERC-8004 pages are mostly near-copies (src/routes.js). `exclude`
      // leaves out the Peeked Strong servers, which have a sitemap of their own.
      forSitemap: (limit, offset, exclude = []) => q(`SELECT source, source_id, coalesce(updated_at, first_published_at) AS changed FROM listed_agents
        WHERE tested_id IS NULL AND source = 'mcp' AND NOT (source_id = ANY($1::text[]))
        ORDER BY first_published_at DESC NULLS LAST, updated_at DESC NULLS LAST, source, source_id
        LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, [exclude]),
      // Which of these MCP Registry names are listed and untested (the Peeked Strong sitemap), with their change date.
      untestedMcp: async (ids) => (ids.length
        ? q(`SELECT source, source_id, coalesce(updated_at, first_published_at) AS changed FROM listed_agents
            WHERE source = 'mcp' AND tested_id IS NULL AND source_id = ANY($1::text[]) ORDER BY source_id`, [ids])
        : []),
      counts: () => remember('listed.counts', () => q('SELECT source, count(*) FILTER (WHERE tested_id IS NULL)::int AS untested, count(*)::int AS total FROM listed_agents GROUP BY source ORDER BY source')),
    },

    // Member reviews (see src/reviews.js).
    reviews: {
      // Add or change a member's review. Returns the review's id.
      async save(ref, memberId, stars, body) {
        await q("INSERT INTO review_actions (member_id, kind) VALUES ($1, 'save')", [memberId]);
        return (await one(
          `INSERT INTO reviews (agent_ref, member_id, stars, body) VALUES ($1, $2, $3, $4)
           ON CONFLICT (agent_ref, member_id) DO UPDATE SET stars = excluded.stars, body = excluded.body, updated_at = now()
           RETURNING id`, [ref, memberId, stars, body])).id;
      },
      remove: (ref, memberId) => q('DELETE FROM reviews WHERE agent_ref = $1 AND member_id = $2', [ref, memberId]),
      get: (id) => one('SELECT * FROM reviews WHERE id = $1', [id]),
      mine: (ref, memberId) => one('SELECT * FROM reviews WHERE agent_ref = $1 AND member_id = $2', [ref, memberId]),
      // Visible reviews of one agent, newest first, with the reviewer's name (never their email or id).
      list: (ref, viewerId, limit = 20) =>
        q(`SELECT r.id, r.stars, r.body, r.created_at, r.updated_at, m.name, m.first_name, m.last_name, m.role, r.hidden,
             (r.member_id = $3) AS mine
           FROM reviews r JOIN members m ON m.id = r.member_id
           WHERE r.agent_ref = $1 AND (NOT r.hidden OR r.member_id = $3) ORDER BY r.updated_at DESC LIMIT $2`, [ref, limit, viewerId ?? '']),
      // Average and count for each ref asked about, counting visible reviews only: { ref: { count, avg } }.
      async summaries(refs) {
        const list = [...new Set(refs.filter(Boolean))];
        if (!list.length) return {};
        const rows = await q(`SELECT agent_ref, count(*)::int AS count, avg(stars)::float AS avg FROM reviews
          WHERE agent_ref = ANY($1) AND NOT hidden GROUP BY agent_ref`, [list]);
        return Object.fromEntries(rows.map((r) => [r.agent_ref, { count: r.count, avg: r.avg }]));
      },
      // What members think of each maker's agents taken together, counting visible reviews only:
      // { key: { count, avg, members, agents, dist: [1-star count, ..., 5-star count] } }. A maker's agents are their
      // listings plus `tested[key]`, the tested ids named for them in data/agent-facts.json.
      async makerSummaries(keys, tested = {}) {
        const list = [...new Set(keys.filter(Boolean))];
        if (!list.length) return {};
        const rows = await q(`WITH ${makerRefs(1)}
          SELECT refs.key, count(*)::int AS count, avg(r.stars)::float AS avg, count(DISTINCT r.member_id)::int AS members,
            count(DISTINCT r.agent_ref)::int AS agents,
            array[${[1, 2, 3, 4, 5].map((n) => `count(*) FILTER (WHERE r.stars = ${n})`).join(', ')}]::int[] AS dist
          FROM refs JOIN reviews r ON r.agent_ref = refs.ref WHERE NOT r.hidden GROUP BY refs.key`, [list, ...testedPairs(list, tested)]);
        return Object.fromEntries(rows.map(({ key, ...s }) => [key, s]));
      },
      // The newest visible reviews of any of one maker's agents, with the listing's name and place where it is one.
      forMaker: (key, testedIds = [], limit = 10) =>
        q(`WITH ${makerRefs(1)}
          SELECT r.id, r.agent_ref, r.stars, r.body, r.created_at, r.updated_at, m.name, m.first_name, m.last_name, m.role,
            la.name AS agent_name, la.source, la.source_id
          FROM refs JOIN reviews r ON r.agent_ref = refs.ref JOIN members m ON m.id = r.member_id
          LEFT JOIN listed_agents la ON la.tested_id IS NULL AND la.source || ':' || la.source_id = r.agent_ref
          WHERE NOT r.hidden ORDER BY r.updated_at DESC, r.id DESC LIMIT $4`, [[key], ...testedPairs([key], { [key]: testedIds }), limit]),
      // Saves and reports by one member (or everyone, with null) in the last so many seconds.
      recentActions: async (memberId, kind, seconds) => (await one(
        `SELECT count(*)::int AS n FROM review_actions WHERE ($1::text IS NULL OR member_id = $1) AND kind = $2
           AND created_at > now() - make_interval(secs => $3)`, [memberId, kind, seconds])).n,
      // A member reports a review. At `hideAt` reports from different members it is hidden until the organiser looks.
      async report(id, memberId, reason, hideAt) {
        await q("INSERT INTO review_actions (member_id, kind) VALUES ($1, 'report')", [memberId]);
        await q('INSERT INTO review_reports (review_id, member_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, memberId, reason]);
        const { n } = await one('SELECT count(*)::int AS n FROM review_reports WHERE review_id = $1', [id]);
        if (n >= hideAt) await q('UPDATE reviews SET hidden = true WHERE id = $1', [id]);
        return n;
      },
      // For the organiser: reported reviews first, then the newest.
      forAdmin: () =>
        q(`SELECT r.*, m.name, m.email, COALESCE(x.n, 0)::int AS reports, x.reasons
           FROM reviews r JOIN members m ON m.id = r.member_id
           LEFT JOIN (SELECT review_id, count(*) AS n, string_agg(DISTINCT reason, ', ') AS reasons FROM review_reports GROUP BY review_id) x ON x.review_id = r.id
           ORDER BY COALESCE(x.n, 0) DESC, r.updated_at DESC LIMIT 200`),
      setHidden: (id, hidden) => q('UPDATE reviews SET hidden = $2 WHERE id = $1', [id, hidden]),
      // Hides reviews written by the member who holds the claim on that agent: on claiming, and daily in claim upkeep.
      hideOwners: () => q(`UPDATE reviews r SET hidden = true FROM claims c
        WHERE c.agent_ref = r.agent_ref AND c.member_id = r.member_id AND NOT r.hidden RETURNING r.id`),
      clearReports: (id) => q('DELETE FROM review_reports WHERE review_id = $1', [id]),
      delete: (id) => q('DELETE FROM reviews WHERE id = $1', [id]),
      // When a listed agent turns out to be one of our tested agents, its reviews move to the tested agent's page.
      adopt: () =>
        q(`UPDATE reviews r SET agent_ref = l.tested_id FROM listed_agents l
           WHERE l.tested_id IS NOT NULL AND r.agent_ref = l.source || ':' || l.source_id
             AND NOT EXISTS (SELECT 1 FROM reviews x WHERE x.agent_ref = l.tested_id AND x.member_id = r.member_id)`),
    },

    // Members reporting an agent (see src/agent-reports.js). Rate limits reuse review_actions (kind 'agent-report').
    agentReports: {
      // Returns the new report's id, or null when this member already has an open report on this agent.
      async add(ref, memberId, reason, note) {
        await q("INSERT INTO review_actions (member_id, kind) VALUES ($1, 'agent-report')", [memberId]);
        return (await one(
          `INSERT INTO agent_reports (agent_ref, member_id, reason, note) VALUES ($1, $2, $3, $4)
           ON CONFLICT (agent_ref, member_id) WHERE status = 'open' DO NOTHING RETURNING id`, [ref, memberId, reason, note]))?.id ?? null;
      },
      // This member's open report on this agent, if any.
      mine: (ref, memberId) => one("SELECT id, reason, created_at FROM agent_reports WHERE agent_ref = $1 AND member_id = $2 AND status = 'open'", [ref, memberId]),
      // For each ref: confirmed reports grouped by reason, and how many different members have open reports.
      // { ref: { confirmed: [{ reason, members, last_at, public_note }], open: n } }
      async summaries(refs) {
        const list = [...new Set(refs.filter(Boolean))];
        if (!list.length) return {};
        const rows = await q(`SELECT agent_ref, reason, status, count(DISTINCT member_id)::int AS members, max(reviewed_at) AS last_at,
            (array_agg(public_note ORDER BY reviewed_at DESC) FILTER (WHERE public_note <> ''))[1] AS public_note
          FROM agent_reports WHERE agent_ref = ANY($1) AND status IN ('open', 'confirmed') GROUP BY agent_ref, reason, status`, [list]);
        const out = {};
        for (const r of rows) {
          const s = (out[r.agent_ref] ??= { confirmed: [], open: 0 });
          if (r.status === 'confirmed') s.confirmed.push({ reason: r.reason, members: r.members, last_at: r.last_at, public_note: r.public_note ?? '' });
        }
        const open = await q(`SELECT agent_ref, count(DISTINCT member_id)::int AS n FROM agent_reports
          WHERE agent_ref = ANY($1) AND status = 'open' GROUP BY agent_ref`, [list]);
        for (const r of open) (out[r.agent_ref] ??= { confirmed: [], open: 0 }).open = r.n;
        return out;
      },
      // For the organiser: open reports first, then the newest checked ones, with who sent each.
      forAdmin: () =>
        q(`SELECT a.*, m.name, m.email, x.others FROM agent_reports a JOIN members m ON m.id = a.member_id
           LEFT JOIN (SELECT agent_ref, count(DISTINCT member_id)::int AS others FROM agent_reports WHERE status = 'open' GROUP BY agent_ref) x
             ON x.agent_ref = a.agent_ref
           ORDER BY (a.status = 'open') DESC, a.created_at DESC LIMIT 300`),
      get: (id) => one('SELECT * FROM agent_reports WHERE id = $1', [id]),
      // Confirm, dismiss or reopen one report. Reopening is refused (returns null) if the member has sent a newer open one.
      async setStatus(id, status, publicNote = '') {
        try {
          return await one(`UPDATE agent_reports SET status = $2, public_note = $3, reviewed_at = CASE WHEN $2 = 'open' THEN NULL ELSE now() END
            WHERE id = $1 RETURNING id`, [id, status, status === 'confirmed' ? publicNote : '']);
        } catch (e) {
          if (e.code === '23505' || /unique|duplicate/i.test(e.message)) return null;
          throw e;
        }
      },
      // When a listed agent turns out to be one of our tested agents, its reports move with it (as reviews do).
      adopt: () =>
        q(`UPDATE agent_reports a SET agent_ref = l.tested_id FROM listed_agents l
           WHERE l.tested_id IS NOT NULL AND a.agent_ref = l.source || ':' || l.source_id
             AND NOT (a.status = 'open' AND EXISTS (SELECT 1 FROM agent_reports x WHERE x.agent_ref = l.tested_id AND x.member_id = a.member_id AND x.status = 'open'))`),
    },

    // Claimed listings (see src/claims.js).
    claims: {
      get: (ref) => one('SELECT c.*, m.name, m.first_name, m.last_name, m.member_number FROM claims c JOIN members m ON m.id = c.member_id WHERE c.agent_ref = $1', [ref]),
      // Saves a claim unless someone else already holds it. Returns the claim as it now stands.
      async save(ref, memberId, method, proof) {
        await q('INSERT INTO claims (agent_ref, member_id, method, proof) VALUES ($1, $2, $3, $4) ON CONFLICT (agent_ref) DO NOTHING', [ref, memberId, method, proof]);
        return one('SELECT * FROM claims WHERE agent_ref = $1', [ref]);
      },
      mine: (memberId) => q('SELECT * FROM claims WHERE member_id = $1 ORDER BY created_at', [memberId]),
      // Which of these refs are claimed: { ref: true }.
      async which(refs) {
        const list = [...new Set(refs.filter(Boolean))];
        if (!list.length) return {};
        return Object.fromEntries((await q('SELECT agent_ref FROM claims WHERE agent_ref = ANY($1)', [list])).map((r) => [r.agent_ref, true]));
      },
      // Listings whose registry-checked maker is this GitHub login and that nobody has claimed yet.
      unclaimedFor: (makerKey, limit = 20) =>
        q(`SELECT l.* FROM listed_agents l WHERE l.maker_key = $1 AND l.tested_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.agent_ref = l.source || ':' || l.source_id)
           ORDER BY lower(l.name) LIMIT $2`, [makerKey, limit]),
      release: (ref, memberId) => q('DELETE FROM claims WHERE agent_ref = $1 AND member_id = $2', [ref, memberId]),
      remove: (ref) => q('DELETE FROM claims WHERE agent_ref = $1', [ref]),
      // Owners to email about a change: alerts on, a verified email, and not emailed about this agent in the last 20 hours.
      forAlerts: (refs) => (refs.length
        ? q(`SELECT c.agent_ref, m.id AS member_id, m.email, m.first_name, m.name FROM claims c JOIN members m ON m.id = c.member_id
            WHERE c.agent_ref = ANY($1::text[]) AND c.alerts AND m.email IS NOT NULL AND m.email_verified
              AND (c.alerted_at IS NULL OR c.alerted_at < now() - interval '20 hours')`, [refs])
        : []),
      markAlerted: (ref) => q('UPDATE claims SET alerted_at = now() WHERE agent_ref = $1', [ref]),
      setAutoRetest: (ref, memberId, on) => q('UPDATE claims SET auto_retest = $3 WHERE agent_ref = $1 AND member_id = $2', [ref, memberId, Boolean(on)]),
      setRetestEmails: (ref, memberId, on) => q('UPDATE claims SET retest_emails = $3 WHERE agent_ref = $1 AND member_id = $2', [ref, memberId, Boolean(on)]),
      forReminders: (refs) => (refs.length ? q(`SELECT c.agent_ref, c.member_id, c.auto_retest, c.retest_emails, m.email, m.first_name FROM claims c JOIN members m ON m.id = c.member_id
          WHERE c.agent_ref = ANY($1::text[]) AND m.email IS NOT NULL AND m.email_verified`, [refs]) : []),
      setAlerts: (ref, memberId, on) => q('UPDATE claims SET alerts = $3 WHERE agent_ref = $1 AND member_id = $2', [ref, memberId, Boolean(on)]),
      saveEdits: (ref, memberId, edits) => q('UPDATE claims SET edits = $3, edited_at = now() WHERE agent_ref = $1 AND member_id = $2', [ref, memberId, edits ? JSON.stringify(edits) : null]),
      clearEdits: (ref) => q('UPDATE claims SET edits = NULL, edited_at = NULL WHERE agent_ref = $1', [ref]),
      // Owners' edits for a page of listings: { ref: edits }.
      async editsFor(refs) {
        const list = [...new Set(refs)].filter(Boolean);
        if (!list.length) return {};
        return Object.fromEntries((await q('SELECT agent_ref, edits FROM claims WHERE agent_ref = ANY($1) AND edits IS NOT NULL', [list])).map((r) => [r.agent_ref, r.edits]));
      },
      // A listing that has since been matched to a tested agent: its claim moves to the tested agent's id, unless that
      // agent is already claimed. If two claimed listings match one tested agent, the oldest claim wins.
      moveToTested: () => q(`WITH m AS (
          SELECT DISTINCT ON (l.tested_id) c.agent_ref AS old, l.tested_id AS new FROM claims c
          JOIN listed_agents l ON c.agent_ref = l.source || ':' || l.source_id
          WHERE l.tested_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM claims c2 WHERE c2.agent_ref = l.tested_id)
          ORDER BY l.tested_id, c.created_at)
        UPDATE claims c SET original_ref = COALESCE(c.original_ref, c.agent_ref), agent_ref = m.new FROM m WHERE c.agent_ref = m.old
        RETURNING c.agent_ref`),
      // Claims whose proof hasn't been looked for in `days` days, with what's needed to look and to email the owner.
      dueForRecheck: (limit, days = 7) => q(`SELECT c.*, m.github_login, m.email, m.email_verified, m.first_name FROM claims c
          JOIN members m ON m.id = c.member_id
          WHERE c.proof_checked_at IS NULL OR c.proof_checked_at <= now() - make_interval(days => $2)
          ORDER BY c.proof_checked_at NULLS FIRST LIMIT $1`, [limit, days]),
      proofSeen: (ref) => q('UPDATE claims SET proof_checked_at = now(), proof_missing_since = NULL WHERE agent_ref = $1', [ref]),
      proofMissing: (ref) => q('UPDATE claims SET proof_checked_at = now(), proof_missing_since = COALESCE(proof_missing_since, now()) WHERE agent_ref = $1', [ref]),
      markChecked: (ref) => q('UPDATE claims SET checked_at = now() WHERE agent_ref = $1', [ref]),
      // A badge was loaded. Kept to once an hour per claim so badge views stay cheap.
      badgeSeen: (ref) => q("UPDATE claims SET badge_seen_at = now() WHERE agent_ref = $1 AND (badge_seen_at IS NULL OR badge_seen_at < now() - interval '1 hour')", [ref]),
      forAdmin: () => q(`SELECT c.*, m.name, m.email, m.github_login FROM claims c JOIN members m ON m.id = c.member_id ORDER BY c.created_at DESC LIMIT 500`),
    },

    // Prepaid credits (src/credits.js).
    credits: {
      account: (memberId) => one('SELECT * FROM credit_accounts WHERE member_id = $1', [memberId]),
      byId: (id) => one('SELECT * FROM credit_accounts WHERE id = $1', [id]),
      async open(memberId, id) {
        await q('INSERT INTO credit_accounts (member_id, id) VALUES ($1, $2) ON CONFLICT (member_id) DO NOTHING', [memberId, id]);
        return one('SELECT * FROM credit_accounts WHERE member_id = $1', [memberId]);
      },
      saveCard: (memberId, { customer, paymentMethod, label, from }) => q(`UPDATE credit_accounts SET customer = $2, payment_method = $3, card_label = $4, card_from = $5,
          topup_failed_at = NULL, updated_at = now() WHERE member_id = $1`, [memberId, customer, paymentMethod, label, from]),
      dropCard: (memberId) => q('UPDATE credit_accounts SET payment_method = NULL, card_label = NULL, auto_topup = false, updated_at = now() WHERE member_id = $1', [memberId]),
      setAuto: (memberId, { on, cents, limitCents, alerts, consent }) => q(`UPDATE credit_accounts SET auto_topup = $2, topup_cents = $3, limit_cents = $4, alerts = $5,
          consent_at = CASE WHEN $2 THEN now() ELSE consent_at END, consent_text = CASE WHEN $2 THEN $6 ELSE consent_text END,
          topup_failed_at = NULL, updated_at = now() WHERE member_id = $1`, [memberId, Boolean(on), cents, limitCents, Boolean(alerts), consent]),
      stopAuto: (memberId) => q('UPDATE credit_accounts SET auto_topup = false, updated_at = now() WHERE member_id = $1', [memberId]),
      topupFailed: (memberId) => q('UPDATE credit_accounts SET topup_failed_at = now(), topup_failures = topup_failures + 1, updated_at = now() WHERE member_id = $1', [memberId]),
      topupWorked: (memberId) => q('UPDATE credit_accounts SET topup_failed_at = NULL WHERE member_id = $1 AND topup_failed_at IS NOT NULL', [memberId]),
      askRefund: (memberId, on) => q('UPDATE credit_accounts SET refund_asked_at = CASE WHEN $2 THEN now() END WHERE member_id = $1', [memberId, Boolean(on)]),
      // Adds one line to the ledger and moves the balance with it, in one statement. Returns the line, 'seen' if this key
      // is already there, or null when the balance is too small (or there is no account).
      async add({ id, memberId, key, kind, cents, label = '', auto = false, paymentIntent = null, belowZero = false }) {
        try {
          return (await one(`WITH acc AS (UPDATE credit_accounts SET balance_cents = balance_cents + $5::int, updated_at = now()
                WHERE member_id = $2 AND ($9 OR balance_cents + $5::int >= 0) RETURNING member_id)
              INSERT INTO credit_entries (id, member_id, key, kind, cents, label, auto, payment_intent)
              SELECT $1, member_id, $3, $4, $5::int, $6, $7, $8 FROM acc RETURNING *`, [id, memberId, key, kind, cents, label, Boolean(auto), paymentIntent, Boolean(belowZero)])) ?? null;
        } catch (err) {
          if (err.code === '23505') return 'seen'; // the whole statement is undone, balance included
          throw err;
        }
      },
      // Sets money aside for a Polly Test, a Cost Check or both, and marks them paid, all in one statement: either
      // everything happens or nothing does. parts: [{ id, kind: 'test' | 'costcheck', forId, cents, label }].
      // Returns 'paid', 'short' (not enough balance) or 'seen' (already paid, here or some other way).
      async setAside({ memberId, parts, creditRef, paidBy }) {
        const total = parts.reduce((n, p) => n + p.cents, 0);
        const idOf = (kind) => parts.find((p) => p.kind === kind)?.forId ?? null;
        try {
          const rows = await q(`WITH acc AS (UPDATE credit_accounts SET balance_cents = balance_cents - $2::int, updated_at = now()
                WHERE member_id = $1 AND balance_cents >= $2::int RETURNING member_id),
              t AS (UPDATE test_requests r SET paid_at = now(), paid_by = $6, credit_ref = $5, member_id = COALESCE(r.member_id, acc.member_id) FROM acc
                WHERE r.id = $3 AND r.paid_at IS NULL AND r.request_url IS NULL RETURNING r.id),
              c AS (UPDATE cost_checks k SET paid_at = now(), paid_by = 'credits', updated_at = now(), status = CASE WHEN k.status = 'new' THEN 'paid' ELSE k.status END FROM acc
                WHERE k.id = $4 AND k.paid_at IS NULL AND k.status = 'new' RETURNING k.id)
              INSERT INTO credit_entries (id, member_id, key, kind, cents, label, for_kind, for_id, state)
              SELECT p.id, acc.member_id, 'hold:' || p.kind || ':' || p."forId", 'hold',
                -- An empty amount isn't allowed in the ledger, so an order that was already paid undoes the whole statement.
                CASE WHEN (p.kind = 'test' AND EXISTS (SELECT 1 FROM t)) OR (p.kind = 'costcheck' AND EXISTS (SELECT 1 FROM c)) THEN -p.cents END,
                p.label, p.kind, p."forId", 'held'
              FROM acc CROSS JOIN jsonb_to_recordset($7::jsonb) AS p(id text, kind text, "forId" text, cents int, label text) RETURNING id`,
          [memberId, total, idOf('test'), idOf('costcheck'), creditRef, paidBy, JSON.stringify(parts)]);
          return rows.length ? 'paid' : 'short';
        } catch (err) {
          if (err.code === '23505' || err.code === '23502') return 'seen';
          throw err;
        }
      },
      hold: (kind, forId) => one("SELECT * FROM credit_entries WHERE kind = 'hold' AND for_kind = $1 AND for_id = $2", [kind, forId]),
      spent: (kind, forId) => one("UPDATE credit_entries SET state = 'spent', settled_at = now() WHERE kind = 'hold' AND for_kind = $1 AND for_id = $2 AND state = 'held' RETURNING *", [kind, forId]),
      // Gives a hold back: the order is marked refunded, the balance goes up and a line says so. Works once.
      giveBack: (id, kind, forId, { evenSpent = false } = {}) => one(`WITH e AS (UPDATE credit_entries SET state = 'returned', settled_at = now()
              WHERE kind = 'hold' AND for_kind = $2 AND for_id = $3 AND (state = 'held' OR ($4 AND state = 'spent')) RETURNING *),
            acc AS (UPDATE credit_accounts a SET balance_cents = balance_cents - e.cents, updated_at = now() FROM e WHERE a.member_id = e.member_id RETURNING a.member_id),
            t AS (UPDATE test_requests r SET refunded_at = coalesce(r.refunded_at, now()) FROM e WHERE e.for_kind = 'test' AND r.id = e.for_id RETURNING r.id),
            c AS (UPDATE cost_checks k SET refunded_at = coalesce(k.refunded_at, now()), status = 'cancelled', updated_at = now() FROM e WHERE e.for_kind = 'costcheck' AND k.id = e.for_id RETURNING k.id)
          INSERT INTO credit_entries (id, member_id, key, kind, cents, label, for_kind, for_id)
          SELECT $1, acc.member_id, 'return:' || e.for_kind || ':' || e.for_id, 'return', -e.cents, e.label, e.for_kind, e.for_id FROM e JOIN acc ON acc.member_id = e.member_id RETURNING *`,
      [id, kind, forId, Boolean(evenSpent)]),
      // Money set aside whose outcome can now be read: the test's request is open at the grader, or the Cost Check is finished.
      held: () => q(`SELECT e.*, r.request_url, r.send_attempts, r.agent_ref, c.status AS cost_status FROM credit_entries e
          LEFT JOIN test_requests r ON e.for_kind = 'test' AND r.id = e.for_id
          LEFT JOIN cost_checks c ON e.for_kind = 'costcheck' AND c.id = e.for_id
          WHERE e.state = 'held' ORDER BY e.created_at LIMIT 200`),
      entries: (memberId, limit = 50) => q('SELECT * FROM credit_entries WHERE member_id = $1 ORDER BY seq DESC LIMIT $2', [memberId, limit]),
      topup: (paymentIntent) => one("SELECT * FROM credit_entries WHERE kind = 'topup' AND payment_intent = $1", [paymentIntent]),
      refundedOf: async (paymentIntent) => -Number((await one("SELECT coalesce(sum(cents), 0)::int AS n FROM credit_entries WHERE kind IN ('refund', 'refund-undone') AND payment_intent = $1", [paymentIntent])).n),
      // Top-ups that can still be refunded, newest first, with what is left of each.
      refundable: (memberId, since) => q(`SELECT t.payment_intent, t.created_at, (t.cents + coalesce((SELECT sum(x.cents) FROM credit_entries x
            WHERE x.payment_intent = t.payment_intent AND x.kind <> 'topup'), 0))::int AS left_cents
          FROM credit_entries t WHERE t.kind = 'topup' AND t.member_id = $1 AND t.created_at >= $2 ORDER BY t.seq DESC`, [memberId, since]),
      // This month so far: what tests cost (without the ones given back) and what automatic top-ups charged.
      month: async (memberId, since) => one(`SELECT coalesce(-sum(cents) FILTER (WHERE kind = 'hold' AND state <> 'returned'), 0)::int AS spent,
          coalesce(sum(cents) FILTER (WHERE kind = 'topup' AND auto), 0)::int AS charged FROM credit_entries WHERE member_id = $1 AND created_at >= $2`, [memberId, since]),
      busy: async (memberId) => Number((await one(`SELECT count(*) AS n FROM (SELECT 1 FROM credit_accounts WHERE member_id = $1 AND balance_cents > 0
          UNION ALL SELECT 1 FROM credit_entries WHERE member_id = $1 AND state = 'held') x`, [memberId])).n) > 0,
      byRef: (ref) => one(`SELECT r.id, r.agent, r.paid_at, r.refunded_at, e.state, e.cents FROM test_requests r
          JOIN credit_entries e ON e.kind = 'hold' AND e.for_kind = 'test' AND e.for_id = r.id WHERE r.credit_ref = $1`, [ref]),
      accounts: () => q(`SELECT a.*, m.name, m.email, coalesce((SELECT sum(cents) FROM credit_entries e WHERE e.member_id = a.member_id), 0)::int AS ledger_cents
          FROM credit_accounts a JOIN members m ON m.id = a.member_id ORDER BY a.refund_asked_at NULLS LAST, a.created_at DESC LIMIT 500`),
      recent: () => q('SELECT e.*, m.name FROM credit_entries e LEFT JOIN members m ON m.id = e.member_id ORDER BY e.seq DESC LIMIT 100'),
      // Owners whose automatic retest may be due.
      autoRetests: (refs) => (refs.length ? q(`SELECT c.agent_ref, c.member_id, m.email, m.email_verified, m.first_name FROM claims c JOIN members m ON m.id = c.member_id
          WHERE c.auto_retest AND c.agent_ref = ANY($1::text[])`, [refs]) : []),
      // A retest of this agent that was paid since its grade, so a second one isn't started.
      underWay: (ref, since) => one(`SELECT id FROM test_requests WHERE agent_ref = $1 AND refunded_at IS NULL AND (paid_at IS NOT NULL OR request_url IS NOT NULL)
          AND coalesce(sent_at, paid_at, created_at) > $2 LIMIT 1`, [ref, since]),
    },

    // Emails that go out once. claim() is true for the first caller only; forget() lets a failed send be tried again.
    once: {
      claim: async (key) => Boolean(await one('INSERT INTO once_notices (key) VALUES ($1) ON CONFLICT (key) DO NOTHING RETURNING key', [key])),
      has: async (key) => Boolean(await one('SELECT key FROM once_notices WHERE key = $1', [key])),
      forget: (key) => q('DELETE FROM once_notices WHERE key = $1', [key]),
    },

    // Members who hold a claimed listing and have paid for a test, a retest or a Cost Check (src/paying-builders.js).
    payingBuilders: () => q(`WITH paid AS (
          SELECT member_id, lower(email) AS email, coalesce(paid_at, sent_at, created_at) AS at FROM test_requests WHERE refunded_at IS NULL
            AND (paid_at IS NOT NULL OR (request_url IS NOT NULL AND (tx <> '' OR paid_by = 'card'))) AND coalesce(stripe_session, '') NOT LIKE 'cs_test_%'
          UNION ALL
          SELECT member_id, lower(contact_email), paid_at FROM cost_checks WHERE refunded_at IS NULL AND paid_at IS NOT NULL AND coalesce(stripe_session, '') NOT LIKE 'cs_test_%')
        SELECT m.id, m.name, m.email, m.github_login, count(*)::int AS orders, min(p.at) AS first_paid,
          (SELECT array_agg(c.agent_ref ORDER BY c.agent_ref) FROM claims c WHERE c.member_id = m.id) AS refs
        FROM members m JOIN paid p ON p.member_id = m.id OR (p.member_id IS NULL AND m.email_verified AND p.email = lower(m.email))
        WHERE EXISTS (SELECT 1 FROM claims c WHERE c.member_id = m.id) GROUP BY m.id ORDER BY min(p.at)`),

    // Polly Test requests sent from /request (see src/test-requests.js).
    testRequests: {
      get: (id) => one('SELECT * FROM test_requests WHERE id = $1', [id]),
      byRequestUrl: (url) => one('SELECT * FROM test_requests WHERE request_url = $1', [url]),
      async save({ id, memberId, agentRef, agent, name, requestUrl, tx, priceUsd }) {
        await q(`INSERT INTO test_requests (id, member_id, agent_ref, agent, name, request_url, tx, price_usd)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (request_url) DO NOTHING`, [id, memberId, agentRef, agent, name, requestUrl, tx, priceUsd]);
        return one('SELECT * FROM test_requests WHERE request_url = $1', [requestUrl]);
      },
      setIssue: (id, { state, comments, closedAt }) =>
        q('UPDATE test_requests SET issue_state = $2, issue_comments = $3, issue_closed_at = $4, issue_checked_at = now() WHERE id = $1', [id, state, comments, closedAt]),
      mine: (memberId) => q('SELECT * FROM test_requests WHERE member_id = $1 ORDER BY created_at DESC LIMIT 20', [memberId]),
      // Details first: the row is saved before payment, with no request_url yet.
      async draft(o) {
        await q(`INSERT INTO test_requests (id, member_id, agent_ref, agent, name, what_it_does, model, task, contact, email, plan, check_note, price_usd)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [o.id, o.memberId, o.agentRef, o.agent, o.name, o.whatItDoes, o.model, o.task, o.contact, o.email, o.plan, o.checkNote ? JSON.stringify(o.checkNote) : null, o.priceUsd]);
        return one('SELECT * FROM test_requests WHERE id = $1', [o.id]);
      },
      updateDraft: (id, o) => q(`UPDATE test_requests SET agent_ref = $2, agent = $3, name = $4, what_it_does = $5, model = $6, task = $7, contact = $8,
                   email = $9, plan = $10, check_note = $11, price_usd = $12, card_started_at = NULL WHERE id = $1 AND request_url IS NULL`,
      [id, o.agentRef, o.agent, o.name, o.whatItDoes, o.model, o.task, o.contact, o.email, o.plan, o.checkNote ? JSON.stringify(o.checkNote) : null, o.priceUsd]),
      cardStarted: (id) => q('UPDATE test_requests SET card_started_at = now() WHERE id = $1 AND request_url IS NULL', [id]),
      // The grader opened the request: from a USDC payment here, or a card payment Rob links by hand.
      async sent(id, { requestUrl, tx = '', priceUsd = null, paidBy }) {
        const taken = await one('SELECT id FROM test_requests WHERE request_url = $1', [requestUrl]);
        if (taken && taken.id !== id) return taken;
        await q(`UPDATE test_requests SET request_url = $2, tx = $3, price_usd = COALESCE($4, price_usd), paid_by = $5, sent_at = now(),
                   issue_checked_at = NULL WHERE id = $1`, [id, requestUrl, tx, priceUsd, paidBy]);
        return one('SELECT * FROM test_requests WHERE id = $1', [id]);
      },
      // A card payment for this row, marked once. Null if it was already paid (or already sent some other way).
      cardPaid: (id, { sessionId, paymentIntent, paidBy = 'card' }) => one(`UPDATE test_requests SET stripe_session = $2, payment_intent = $3, paid_at = now(), paid_by = $4
                   WHERE id = $1 AND paid_at IS NULL AND request_url IS NULL RETURNING *`, [id, sessionId, paymentIntent, paidBy]),
      sendFailed: async (id, error) => Number((await one('UPDATE test_requests SET send_attempts = send_attempts + 1, send_error = $2 WHERE id = $1 RETURNING send_attempts', [id, error]))?.send_attempts ?? 0),
      paidNotSent: (maxAttempts) => q(`SELECT * FROM test_requests WHERE paid_at IS NOT NULL AND request_url IS NULL AND refunded_at IS NULL
                   AND (stripe_session IS NOT NULL OR credit_ref IS NOT NULL) AND send_attempts < $1 ORDER BY paid_at LIMIT 20`, [maxAttempts]),
      refunded: (paymentIntent) => q('UPDATE test_requests SET refunded_at = coalesce(refunded_at, now()) WHERE payment_intent = $1 RETURNING *', [paymentIntent]),
      forAdmin: () => q(`SELECT r.*, m.name AS member_name,
                           (SELECT c.id FROM cost_checks c WHERE c.test_request_id = r.id ORDER BY c.created_at DESC LIMIT 1) AS cost_check_id
                         FROM test_requests r LEFT JOIN members m ON m.id = r.member_id ORDER BY r.created_at DESC LIMIT 200`),
    },

    // Grades API keys, usage, x402 payments and webhook snapshots (see src/api-keys.js).
    apiKeys: {
      create: ({ id, memberId, keyHash, prefix, label }) =>
        one('INSERT INTO api_keys (id, member_id, key_hash, prefix, label) VALUES ($1, $2, $3, $4, $5) RETURNING *', [id, memberId, keyHash, prefix, label]),
      byHash: (keyHash) => one('SELECT * FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL', [keyHash]),
      get: (id) => one('SELECT * FROM api_keys WHERE id = $1', [id]),
      mine: (memberId) => q("SELECT k.*, coalesce(u.calls, 0)::int AS today FROM api_keys k LEFT JOIN api_usage u ON u.key_id = k.id AND u.day = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD') WHERE k.member_id = $1 AND k.revoked_at IS NULL ORDER BY k.created_at", [memberId]),
      countMine: async (memberId) => Number((await one('SELECT count(*) AS n FROM api_keys WHERE member_id = $1 AND revoked_at IS NULL', [memberId])).n),
      revoke: (id, memberId) => q('UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND member_id = $2', [id, memberId]),
      setPlan: (id, plan, paidUntil) => q('UPDATE api_keys SET plan = $2, paid_until = $3 WHERE id = $1', [id, plan, paidUntil]),
      setWebhook: (id, memberId, url, secret) => q('UPDATE api_keys SET webhook_url = $3, webhook_secret = coalesce(webhook_secret, $4), webhook_status = NULL WHERE id = $1 AND member_id = $2', [id, memberId, url, secret]),
      webhookResult: (id, status) => q('UPDATE api_keys SET webhook_status = $2, webhook_at = now() WHERE id = $1', [id, status]),
      withWebhooks: (nowIso) => q("SELECT * FROM api_keys WHERE revoked_at IS NULL AND webhook_url IS NOT NULL AND plan IN ('developer', 'business') AND paid_until > $1", [nowIso]),
      // Counts one call and returns the day's total so far.
      async countCall(id, day) {
        const r = await one(`INSERT INTO api_usage (key_id, day, calls) VALUES ($1, $2, 1)
                             ON CONFLICT (key_id, day) DO UPDATE SET calls = api_usage.calls + 1 RETURNING calls`, [id, day]);
        q('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [id]).catch(() => {});
        return Number(r.calls);
      },
      forAdmin: (day) => q(`SELECT k.*, m.name AS member_name, coalesce(u.calls, 0)::int AS today FROM api_keys k
                            LEFT JOIN members m ON m.id = k.member_id LEFT JOIN api_usage u ON u.key_id = k.id AND u.day = $1
                            ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC LIMIT 300`, [day]),
      recordPayment: ({ tx, payer, network, resource, usd }) =>
        q('INSERT INTO api_payments (tx, payer, network, resource, usd) VALUES ($1, $2, $3, $4, $5)', [tx ?? null, payer ?? null, network ?? null, resource, usd]),
      payments: () => q('SELECT * FROM api_payments ORDER BY created_at DESC LIMIT 50'),
      paymentTotal: async (since) => one('SELECT count(*)::int AS n, coalesce(sum(usd), 0)::float AS usd FROM api_payments WHERE created_at >= $1', [since]),
      snapshots: () => q('SELECT * FROM grade_snapshots'),
      saveSnapshot: ({ agentId, grade, score, gradedAt }) =>
        q(`INSERT INTO grade_snapshots (agent_id, grade, score, graded_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (agent_id) DO UPDATE SET grade = $2, score = $3, graded_at = $4, seen_at = now()`, [agentId, grade, score, gradedAt]),
    },

    // Cost Check orders (see src/cost-checks.js).
    costChecks: {
      get: (id) => one('SELECT * FROM cost_checks WHERE id = $1', [id]),
      async create(o) {
        await q(`INSERT INTO cost_checks (id, member_id, agent_ref, agent_name, contact_email, current_model, price_in, price_out, monthly_volume,
                   system_prompt, questions, file_name, question_count, draft_sample, what_it_does, bundle, share_ok, created_at, updated_at, test_request_id, visitor_hash)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18, $19, $20)`,
        [o.id, o.memberId, o.agentRef, o.agentName, o.contactEmail, o.currentModel, o.priceIn, o.priceOut, o.monthlyVolume,
          o.systemPrompt || null, o.questions || null, o.fileName, o.questionCount, o.draftSample, o.whatItDoes, o.bundle, o.shareOk, o.createdAt, o.testRequestId || null, o.visitorHash || null]);
        return one('SELECT * FROM cost_checks WHERE id = $1', [o.id]);
      },
      mine: (memberId) => q('SELECT id, agent_ref, agent_name, status, question_count, created_at FROM cost_checks WHERE member_id = $1 ORDER BY created_at DESC LIMIT 20', [memberId]),
      forTestRequest: (id) => one('SELECT id, status, created_at FROM cost_checks WHERE test_request_id = $1 ORDER BY created_at DESC LIMIT 1', [id]),
      countForMember: async (memberId, since) => Number((await one('SELECT count(*) AS n FROM cost_checks WHERE member_id = $1 AND created_at >= $2', [memberId, since])).n),
      // Orders placed before signing in, from one network address (keyed hash) and across the site.
      countForVisitor: async (visitorHash, since) => Number((await one('SELECT count(*) AS n FROM cost_checks WHERE visitor_hash = $1 AND created_at >= $2', [visitorHash, since])).n),
      countGuestsSince: async (since) => Number((await one('SELECT count(*) AS n FROM cost_checks WHERE visitor_hash IS NOT NULL AND created_at >= $1', [since])).n),
      adopt: (id, memberId) => one('UPDATE cost_checks SET member_id = $2, updated_at = now() WHERE id = $1 AND member_id IS NULL RETURNING *', [id, memberId]),
      forAdmin: () => q(`SELECT c.id, c.member_id, c.agent_ref, c.agent_name, c.contact_email, c.current_model, c.question_count, c.draft_sample, c.bundle,
                          c.status, c.share_ok, c.summary IS NOT NULL AS has_summary, c.wiped_at, c.created_at, m.name AS member_name
                        FROM cost_checks c LEFT JOIN members m ON m.id = c.member_id ORDER BY c.created_at DESC LIMIT 200`),
      setStatus: (id, status) => q(`UPDATE cost_checks SET status = $2, updated_at = now(),
                                     delivered_at = CASE WHEN $2 = 'delivered' THEN coalesce(delivered_at, now()) ELSE delivered_at END WHERE id = $1`, [id, status]),
      cardPaid: (id, { sessionId, paymentIntent }) => one(`UPDATE cost_checks SET stripe_session = $2, payment_intent = $3, paid_at = now(), updated_at = now(),
                   status = CASE WHEN status = 'new' THEN 'paid' ELSE status END WHERE id = $1 AND paid_at IS NULL RETURNING *`, [id, sessionId, paymentIntent]),
      refunded: (paymentIntent) => q(`UPDATE cost_checks SET refunded_at = coalesce(refunded_at, now()), status = 'cancelled', updated_at = now()
                   WHERE payment_intent = $1 RETURNING *`, [paymentIntent]),
      setNote: (id, note) => q('UPDATE cost_checks SET admin_note = $2, updated_at = now() WHERE id = $1', [id, note]),
      setSummary: (id, summary) => q('UPDATE cost_checks SET summary = $2, updated_at = now() WHERE id = $1', [id, summary ? JSON.stringify(summary) : null]),
      setShare: (id, on) => q('UPDATE cost_checks SET share_ok = $2, updated_at = now() WHERE id = $1', [id, Boolean(on)]),
      // The builder's questions and system prompt go; the order, its counts and the summary card stay.
      wipe: (id) => q("UPDATE cost_checks SET questions = NULL, system_prompt = NULL, wiped_at = coalesce(wiped_at, now()), updated_at = now() WHERE id = $1", [id]),
      wipeBefore: async (before) => (await q(`UPDATE cost_checks SET questions = NULL, system_prompt = NULL, wiped_at = now(), updated_at = now()
                                              WHERE wiped_at IS NULL AND created_at < $1 RETURNING id`, [before])).length,
      // The latest card a builder agreed to show for this agent.
      sharedFor: (agentRef) => one(`SELECT id, agent_ref, agent_name, summary, delivered_at, created_at FROM cost_checks
                                    WHERE agent_ref = $1 AND share_ok AND status = 'delivered' AND summary IS NOT NULL
                                    ORDER BY coalesce(delivered_at, created_at) DESC LIMIT 1`, [agentRef]),
    },

    // Owner notices (src/notices.js). The site only drafts and exports; Rob sends.
    notices: {
      async saveContacts(rows) {
        for (const r of rows) {
          await q(`INSERT INTO notice_contacts (source_id, domain, email, x_handle, found_on) VALUES ($1, $2, $3, $4, $5)
                   ON CONFLICT (source_id) DO UPDATE SET domain = $2, email = $3, x_handle = $4, found_on = $5, found_at = now()`,
          [r.sourceId, r.domain, r.email, r.xHandle, r.foundOn]);
        }
        return rows.length;
      },
      async markChecked(ids) {
        for (const id of ids) {
          await q(`INSERT INTO notice_checked (source_id) VALUES ($1)
                   ON CONFLICT (source_id) DO UPDATE SET checked_at = now()`, [id]);
        }
        return ids.length;
      },
      // Servers looked at since a date: every one the finder reported, plus any with a saved contact.
      checkedSince: async (since) => (await q(`SELECT source_id FROM notice_checked WHERE checked_at >= $1
                                               UNION SELECT source_id FROM notice_contacts WHERE found_at >= $1`, [since]))
        .map((r) => r.source_id),
      contactsFor: (ids) => q('SELECT * FROM notice_contacts WHERE source_id = ANY($1)', [ids]),
      names: (ids) => q("SELECT source_id, name FROM listed_agents WHERE source = 'mcp' AND source_id = ANY($1)", [ids]),
      // Every notice row for these servers (any status), newest first.
      forSources: (ids) => q('SELECT * FROM notices WHERE source_id = ANY($1) ORDER BY created_at DESC', [ids]),
      add: (n) => one(`INSERT INTO notices (source_id, domain, email, kind, status, subject, body) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [n.sourceId, n.domain, n.email, n.kind, n.status, n.subject, n.body]),
      approvedToExport: (kind) => q("SELECT * FROM notices WHERE status = 'approved' AND kind = $1 AND exported_at IS NULL ORDER BY created_at", [kind]),
      markExported: (ids) => q("UPDATE notices SET status = 'sent', exported_at = now() WHERE id = ANY($1::bigint[])", [ids]),
      // First notices exported at least `days` ago with no follow-up yet.
      followupsDue: (days) => q(`SELECT n.* FROM notices n WHERE n.kind = 'first' AND n.status = 'sent' AND n.exported_at < now() - ($1 || ' days')::interval
                                 AND NOT EXISTS (SELECT 1 FROM notices f WHERE f.source_id = n.source_id AND f.kind = 'followup')`, [String(days)]),
      sentSince: async (sinceIso) => Number((await one("SELECT count(*)::int AS n FROM notices WHERE status IN ('approved', 'sent') AND created_at >= $1", [sinceIso]))?.n ?? 0),
      suppress: (key, level) => q(`INSERT INTO notice_suppress (key, level) VALUES ($1, $2)
                                   ON CONFLICT (key) DO UPDATE SET level = CASE WHEN notice_suppress.level = 'nopeek' THEN 'nopeek' ELSE $2 END`, [key, level]),
      suppressed: () => q('SELECT * FROM notice_suppress ORDER BY created_at DESC'),
    },

    // Notes from batch Peeks (src/peek-notes.js). Never shown in public.
    watch: {
      // Down and back events from one health run (only watched agents; src/watch.js decides which).
      async record(events) {
        for (const e of events) {
          await q('INSERT INTO watch_events (ref, source, source_id, name, kind, note) VALUES ($1, $2, $3, $4, $5, $6)',
            [e.ref, e.source, e.source_id, e.name, e.kind, e.note ?? null]);
        }
        return events.length;
      },
      // `gone`: the listing has since been taken out of its directory.
      recent: (days = 90, limit = 500) => q(`SELECT ref, source, source_id, name, kind, note, at,
          EXISTS (SELECT 1 FROM delisted_agents d WHERE d.source = w.source AND d.source_id = w.source_id) AS gone FROM watch_events w
        WHERE at > now() - make_interval(days => $1::int) ORDER BY at DESC, id DESC LIMIT $2`, [days, limit]),
    },
    adminFails: {
      add: (key, slot) => q(`INSERT INTO admin_fails (key, slot, n) VALUES ($1, $2, 1)
        ON CONFLICT (key, slot) DO UPDATE SET n = admin_fails.n + 1`, [key, slot]),
      count: async (key, slot) => Number((await one('SELECT n FROM admin_fails WHERE key = $1 AND slot = $2', [key, slot]))?.n ?? 0),
    },
    gradeEdits: {
      add: (e) => one(`INSERT INTO grade_edits (agent_id, before_grade, before_score, after_grade, after_score, reason)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [e.agentId, e.beforeGrade, e.beforeScore, e.afterGrade, e.afterScore, e.reason]),
      all: () => q('SELECT * FROM grade_edits ORDER BY at DESC, id DESC'),
    },
    lookups: {
      add: (day, kind, caller) => q(`INSERT INTO lookups (day, kind, caller, calls) VALUES ($1, $2, $3, 1)
        ON CONFLICT (day, kind, caller) DO UPDATE SET calls = lookups.calls + 1`, [day, kind, caller]),
      // Every row from `fromDay` (YYYY-MM-DD) on, newest day first.
      since: (fromDay) => q('SELECT day, kind, caller, calls FROM lookups WHERE day >= $1 ORDER BY day DESC, kind, caller', [fromDay]),
      total: async (fromDay, caller = 'agent') => Number((await one('SELECT coalesce(sum(calls), 0)::int AS n FROM lookups WHERE day >= $1 AND caller = $2', [fromDay, caller]))?.n ?? 0),
    },
    peekNotes: {
      async save(rows) {
        for (const r of rows) {
          await q(`INSERT INTO peek_notes (source_id, peeked_on, endpoint, band, average, reason, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)
                   ON CONFLICT (source_id, peeked_on) DO UPDATE SET endpoint = $3, band = $4, average = $5, reason = $6, notes = $7, received_at = now()`,
          [r.sourceId, r.date, r.endpoint, r.band, r.average, r.reason, JSON.stringify(r.notes)]);
        }
        return rows.length;
      },
      latest: (sourceId) => one('SELECT * FROM peek_notes WHERE source_id = $1 ORDER BY peeked_on DESC LIMIT 1', [sourceId]),
      count: async () => Number((await one('SELECT count(*)::int AS n FROM peek_notes'))?.n ?? 0),
    },

    // Likely causes for the findings report, one row per test (see src/finding-causes.js).
    findingCauses: {
      save: (r) => q(`INSERT INTO finding_causes (agent_id, graded_at, start, causes) VALUES ($1, $2, $3, $4)
                      ON CONFLICT (agent_id, graded_at) DO UPDATE SET start = $3, causes = $4, saved_at = now()`,
      [r.agentId, r.gradedAt, JSON.stringify(r.start), JSON.stringify(r.causes)]),
      get: (agentId, gradedAt) => one('SELECT * FROM finding_causes WHERE agent_id = $1 AND graded_at = $2', [agentId, gradedAt]),
      all: () => q('SELECT * FROM finding_causes'),
    },

    deepPeekNotes: {
      async save(rows) {
        for (const r of rows) {
          await q(`INSERT INTO deep_peek_notes (source_id, checked_on, endpoint, passed, total, checks) VALUES ($1, $2, $3, $4, $5, $6)
                   ON CONFLICT (source_id, checked_on) DO UPDATE SET endpoint = $3, passed = $4, total = $5, checks = $6, received_at = now()`,
          [r.sourceId, r.date, r.endpoint, r.passed, r.total, JSON.stringify(r.checks)]);
        }
        return rows.length;
      },
      latest: (sourceId) => one('SELECT * FROM deep_peek_notes WHERE source_id = $1 ORDER BY checked_on DESC LIMIT 1', [sourceId]),
      counts: () => one(`SELECT count(DISTINCT source_id)::int AS servers, max(checked_on) AS latest,
        (count(DISTINCT source_id) FILTER (WHERE EXISTS (SELECT 1 FROM claims c WHERE c.agent_ref = 'mcp:' || source_id)))::int AS claimed FROM deep_peek_notes`),
    },

    // Free Polly Peeks (see src/lite-checks.js).
    liteChecks: {
      get: (id) => one('SELECT * FROM lite_checks WHERE id = $1', [id]),
      // createdAt comes from the app's clock, the same one the monthly limits are checked against.
      async create({ id, memberId, agentRef, agentKey, agent, model, whatItDoes, task, name, createdAt = null, guestHash = null, visitorHash = null }) {
        await q(`INSERT INTO lite_checks (id, member_id, agent_ref, agent_key, agent, model, what_it_does, task, name, created_at, guest_hash, visitor_hash)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()), $11, $12)`, [id, memberId, agentRef, agentKey, agent, model, whatItDoes, task, name, createdAt, guestHash, visitorHash]);
        return one('SELECT * FROM lite_checks WHERE id = $1', [id]);
      },
      // Takes a queued check for running. Only one caller wins, so a double click can't pay twice.
      start: (id) => one("UPDATE lite_checks SET status = 'running', started_at = now() WHERE id = $1 AND status = 'queued' RETURNING *", [id]),
      // finishedAt comes from the app's clock too: the Peeked badge goes out of date a set time after it.
      finish: (id, { band, result, estUsd, finishedAt = null }) =>
        q("UPDATE lite_checks SET status = 'done', band = $2, result = $3, est_usd = $4, finished_at = coalesce($5::timestamptz, now()) WHERE id = $1", [id, band, JSON.stringify(result), estUsd, finishedAt]),
      fail: (id, error) => q("UPDATE lite_checks SET status = 'failed', error = $2, finished_at = now() WHERE id = $1", [id, error]),
      // A run that never came back (the page was closed mid-run) is given up after a few minutes.
      expire: (minutes = 5) => q(`UPDATE lite_checks SET status = 'failed', error = 'The check took too long and was stopped.', finished_at = now()
                                  WHERE status = 'running' AND started_at < now() - make_interval(mins => $1)`, [minutes]),
      // The newest check of this agent since a date that gave a band, for the once-a-month rule.
      // A check that failed or came back "couldn't check" doesn't use up the agent's or the member's free check.
      recentFor: (agentKey, since) =>
        one("SELECT * FROM lite_checks WHERE agent_key = $1 AND created_at >= $2 AND status <> 'failed' AND coalesce(band, '') <> 'couldnt-check' ORDER BY created_at DESC LIMIT 1", [agentKey, since]),
      countForMember: async (memberId, since) =>
        Number((await one("SELECT count(*) AS n FROM lite_checks WHERE member_id = $1 AND created_at >= $2 AND status <> 'failed' AND coalesce(band, '') <> 'couldnt-check'", [memberId, since])).n),
      // Peeks started from one network address before signing in (kept after they sign in, so signing in doesn't reset it).
      countForVisitor: async (visitorHash, since) =>
        Number((await one("SELECT count(*) AS n FROM lite_checks WHERE visitor_hash = $1 AND created_at >= $2 AND status <> 'failed' AND coalesce(band, '') <> 'couldnt-check'", [visitorHash, since])).n),
      // A visitor's Peek moves to them once they sign in. Only an unowned one, and only once.
      adopt: (id, memberId) => one('UPDATE lite_checks SET member_id = $2, guest_hash = NULL WHERE id = $1 AND member_id IS NULL AND guest_hash IS NOT NULL RETURNING *', [id, memberId]),
      countSince: async (since) => Number((await one("SELECT count(*) AS n FROM lite_checks WHERE created_at >= $1 AND status <> 'failed'", [since])).n),
      spendSince: async (since) => Number((await one('SELECT coalesce(sum(est_usd), 0) AS usd FROM lite_checks WHERE created_at >= $1', [since])).usd),
      mine: (memberId) => q('SELECT * FROM lite_checks WHERE member_id = $1 ORDER BY created_at DESC LIMIT 20', [memberId]),
      forAdmin: () => q(`SELECT l.*, m.name AS member_name FROM lite_checks l LEFT JOIN members m ON m.id = l.member_id ORDER BY l.created_at DESC LIMIT 200`),
      // The "Peeked by Polly" badge (src/peek-badges.js): switched on and off by the member who ran it or the agent's owner.
      share: (id, { ref, as, at }) => q('UPDATE lite_checks SET shared_at = $2, shared_ref = $3, shared_as = $4 WHERE id = $1', [id, at, ref, as]),
      unshare: (id) => q('UPDATE lite_checks SET shared_at = NULL, shared_ref = NULL, shared_as = NULL WHERE id = $1', [id]),
      // The newest shared Peek of an agent finished since a date, for the line on its page. Never the band.
      sharedFor: (ref, since) => one(`SELECT id, name, shared_ref, shared_as, finished_at FROM lite_checks
                                      WHERE shared_ref = $1 AND shared_at IS NOT NULL AND status = 'done' AND finished_at >= $2
                                      ORDER BY finished_at DESC LIMIT 1`, [ref, since]),
      // Finished Peeks of an agent (any of its refs), for its owner's claim page. The band is left out on purpose:
      // a Peek someone else ran stays private to them.
      forRefs: (refs) => q(`SELECT id, member_id, name, agent_ref, finished_at, shared_at, shared_as FROM lite_checks
                            WHERE agent_ref = ANY($1) AND status = 'done' AND coalesce(band, '') <> 'couldnt-check'
                            ORDER BY finished_at DESC LIMIT 10`, [refs]),
    },

    game: {
      save: (day, memberId, correct, total) =>
        q('INSERT INTO game_results (day, member_id, correct, total) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [day, memberId, correct, total]),
      // Days played in a row, counting back from today (or yesterday, if today isn't played yet).
      async streak(memberId, today) {
        const days = new Set((await q('SELECT day FROM game_results WHERE member_id = $1 ORDER BY day DESC LIMIT 400', [memberId])).map((r) => r.day));
        const d = new Date(`${today}T00:00:00Z`);
        if (!days.has(today)) d.setUTCDate(d.getUTCDate() - 1);
        let n = 0;
        while (days.has(d.toISOString().slice(0, 10))) n++, d.setUTCDate(d.getUTCDate() - 1);
        return n;
      },
      today: (day, memberId) => one('SELECT correct, total FROM game_results WHERE day = $1 AND member_id = $2', [day, memberId]),
      stats: (day) => one('SELECT count(*)::int AS players, COALESCE(round(avg(correct)::numeric, 1), 0)::float AS avg FROM game_results WHERE day = $1', [day]),
    },

    squawk: {
      optinCount: async () => (await one('SELECT count(*)::int AS n FROM members WHERE squawk_optin AND email IS NOT NULL')).n,
      create: async (i) => (await one('INSERT INTO squawk_issues (subject, intro, content) VALUES ($1, $2, $3) RETURNING id', [i.subject, i.intro ?? '', JSON.stringify(i.content ?? {})])).id,
      get: (id) => one('SELECT * FROM squawk_issues WHERE id = $1', [id]),
      list: () => q('SELECT * FROM squawk_issues ORDER BY id DESC'),
      sent: () => q('SELECT * FROM squawk_issues WHERE sent_at IS NOT NULL ORDER BY sent_at DESC'),
      update: (id, i) =>
        q('UPDATE squawk_issues SET subject = $2, intro = $3, sponsor_name = $4, sponsor_text = $5, sponsor_url = $6 WHERE id = $1',
          [id, i.subject, i.intro, i.sponsor_name || null, i.sponsor_text || null, i.sponsor_url || null]),
      setContent: (id, content) => q('UPDATE squawk_issues SET content = $2 WHERE id = $1', [id, JSON.stringify(content)]),
      markStarted: (id) => q('UPDATE squawk_issues SET sent_at = COALESCE(sent_at, now()) WHERE id = $1', [id]),
      delete: (id) => q('DELETE FROM squawk_issues WHERE id = $1 AND sent_at IS NULL', [id]),
      toSend: (id, limit) =>
        q(`SELECT m.id, m.name, m.first_name, m.email FROM members m
           WHERE m.squawk_optin AND m.email IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM squawk_sends s WHERE s.issue_id = $1 AND s.member_id = m.id)
           ORDER BY m.created_at LIMIT $2`, [id, limit]),
      recordSend: (id, memberId) => q('INSERT INTO squawk_sends (issue_id, member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, memberId]),
      sentCount: async (id) => (await one('SELECT count(*)::int AS n FROM squawk_sends WHERE issue_id = $1', [id])).n,
    },

    // Counts for the organiser's overview. Numbers only.
    async overview() {
      const joined = 'consent_at IS NOT NULL';
      const [m, sources, inviters, roles, players, suggestions, reports] = await Promise.all([
        one(`SELECT count(*) FILTER (WHERE ${joined})::int AS joined,
                    count(*) FILTER (WHERE NOT (${joined}))::int AS started,
                    count(*) FILTER (WHERE ${joined} AND consent_at >= now() - interval '7 days')::int AS joined_7d,
                    count(*) FILTER (WHERE squawk_optin AND email IS NOT NULL)::int AS squawk
             FROM members`),
        q(`SELECT COALESCE(joined_from, '') AS source, count(*)::int AS n FROM members WHERE ${joined} GROUP BY 1 ORDER BY n DESC LIMIT 20`),
        q(`SELECT i.name, count(*)::int AS n FROM members m JOIN members i ON i.id = m.referred_by
           WHERE m.${joined} GROUP BY i.id, i.name ORDER BY n DESC LIMIT 10`),
        q(`SELECT COALESCE(role, '') AS role, count(*)::int AS n FROM members WHERE ${joined} GROUP BY 1 ORDER BY n DESC`),
        one("SELECT count(DISTINCT member_id)::int AS n FROM game_results WHERE created_at >= now() - interval '7 days'"),
        one("SELECT count(*)::int AS n FROM listings WHERE status = 'suggested'"),
        one("SELECT count(*)::int AS n FROM agent_reports WHERE status = 'open'"),
      ]);
      return { members: m, sources, inviters, roles, players7d: players.n, suggestions: suggestions.n, openReports: reports.n };
    },
    close: () => client.close(),
  };
}

// Return timestamps as ISO strings so pages show them consistently.
function isoDates(row) {
  for (const k in row) if (row[k] instanceof Date) row[k] = row[k].toISOString();
  return row;
}

// Neon's free database sleeps when idle, and the first connection after a nap can be reset.
const CONNECTION_ERRORS = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', '57P01', '57P03']);
export async function withRetry(fn, delays = [300, 1000]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const retryable = CONNECTION_ERRORS.has(err.code) || /Connection terminated|before secure TLS/i.test(err.message);
      if (!retryable || attempt >= delays.length) throw err;
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
}
