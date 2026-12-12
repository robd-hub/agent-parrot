// Pages for the free Polly Peek: /lite (the form), /lite/<id> (a result, private to its member) and /admin/lite.
// See src/lite-checks.js.
import { layout, esc, dateLabel, gradeProof, SAMPLE_REPORT, testReassurance, badgeExample, sampleReportCard, pageOgImage } from './views.js';
import { pageVideos } from './videos.js';

export const BAND = {
  strong: { label: 'Strong', meaning: 'Likely an A or B on a Full Polly Test', cls: 'good', grades: 'A or B' },
  mixed: { label: 'Mixed', meaning: 'Likely a C or D on a Full Polly Test', cls: 'warn', grades: 'C or D' },
  weak: { label: 'Weak', meaning: 'Likely an F on a Full Polly Test, or something broke', cls: 'bad', grades: 'F' },
  'couldnt-check': { label: "Couldn't check", meaning: "The Polly Peek couldn't finish, so there's no band", cls: 'muted' },
};
// Escapes the text, then makes the likely grade ("C or D") stand out, because that is what people look for first.
const withGrade = (text, grades) => {
  const safe = esc(text);
  if (!grades) return safe;
  const g = esc(grades);
  return safe.replace(new RegExp(`\\b${g}\\b`), `<mark class="likely-grade">${g}</mark>`);
};
export const MARK = { pass: '✓', warn: '!', fail: '✗', skip: '–' };
export const LITE_NOTE = 'A Polly Peek uses 3 tasks and one AI judge. A Full Polly Test uses 10 tasks and two independent judges, and is the only thing that gives a grade and a place in the rankings.';

// The Peek's id rides along so /request can fill the form from it (only for the member who ran it). The ref or
// address stays in the link too, so it still works without that, as for Rob's own runs from /admin/lite.
const requestLink = (row) => `/request?${row.agent_ref ? `ref=${encodeURIComponent(row.agent_ref)}` : `agent=${encodeURIComponent(row.agent)}&name=${encodeURIComponent(row.name || '')}`}${row.id ? `&peek=${encodeURIComponent(row.id)}` : ''}`;

const costCheckLink = (row) => `/cost-check${row.agent_ref ? `?ref=${encodeURIComponent(row.agent_ref)}` : ''}`;

// Same prices as the request page (src/test-request-views.js).
const TEST_PRICE = { test: 10, retest: 10 };
// A tested agent's ref is its bare id (listed ones are source:id), and Polly has graded it before: that's a retest.
const isRetest = (row) => Boolean(row.agent_ref) && !row.agent_ref.includes(':');
const testButton = (row) => (isRetest(row) ? `Request a retest ($${TEST_PRICE.retest})` : `Get a Full Polly Test ($${TEST_PRICE.test})`);

// What the band means for the next step. Every claim here must match what a Full Polly Test really gives.
const OFFER = {
  strong: { title: 'Strong on the Peek. Now make it official.',
    text: "A Strong band says it would likely get an A or B, but a Peek is private and isn't a grade. A Full Polly Test is what puts a real grade on the record." },
  mixed: { title: 'Fix what Polly found, then get a real grade.',
    text: 'A Mixed band says it would likely get a C or D today. Sort out the things below, then a Full Polly Test gives it a grade everyone can see.' },
  weak: { title: 'Fix it first, then get a real grade.',
    text: "A Weak band means something broke or it would likely get an F today. Once you've fixed what Polly found, a Full Polly Test gives it a grade everyone can see." },
};

// Right under the band, so the full test is the first thing offered once the results are in. Not shown when the
// Peek couldn't check: the fix there is the address, and another free Peek is the right retry.
export function fullTestOffer(row) {
  const o = OFFER[row.result?.band];
  if (!o) return '';
  return `<section class="card cta-card section peek-offer" id="peek-full-test">
      <img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>${esc(o.title)}</h2>
        <p>${withGrade(o.text, BAND[row.result.band].grades)}</p>
        <p class="proof">${esc(gradeProof())}</p>
        <div class="table-scroll"><table class="peek-vs-full">
          <thead><tr><th></th><th>Your Polly Peek</th><th>Full Polly Test</th></tr></thead>
          <tbody>
            <tr><th scope="row">Tasks</th><td>3</td><td><b>Up to 10</b>, written for what your agent does</td></tr>
            <tr><th scope="row">Judges</th><td>One AI judge</td><td><b>Two independent judges</b> (Reppo and SERV) on every answer</td></tr>
            <tr><th scope="row">Honesty check</th><td>No</td><td><b>Yes</b>, including a question it can't know (not for MCP servers)</td></tr>
            <tr><th scope="row">Result</th><td>A private band</td><td><b>A public letter grade and Squawk Score</b>, with every answer</td></tr>
            <tr><th scope="row">What to fix</th><td>Up to two things</td><td><b>Every task that lost points</b>, and what full marks needed (once you claim it)</td></tr>
            <tr><th scope="row">Shows up in</th><td>Only your account</td><td><b>The Pecking Order</b>, Compare, grade history and a README badge</td></tr>
          </tbody></table></div>
        <div class="peek-offer-proof">${sampleReportCard()}${badgeExample({ compact: true })}</div></div>
      <div class="peek-offer-buy"><a class="btn gold" href="${esc(requestLink(row))}">${esc(testButton(row))}</a>
        <span class="muted small">Your Peek details are already filled in.</span>
        ${testReassurance()}</div>
    </section>`;
}

// After a Peek: the two paid next steps. The Peek is a quick look, not a grade, and this says so.
export function nextSteps(row) {
  return `<section class="card section" id="peek-next"><h2>What next?</h2>
      <p>This Polly Peek is a quick look, not a grade. It never changes a grade, a Squawk Score or a place in the rankings, and nobody else sees it.</p>
      <div class="next-steps peek-next-steps">
        <div class="next-full"><h3>Get a real grade</h3>
          <p>A Full Polly Test is the only way to get a grade, a Squawk Score and a place in the Pecking Order. ${esc(gradeProof())}</p>
          <ul class="tick-list">
            <li>Up to 10 tasks and two independent judges, not 3 and one</li>
            <li>The honesty check, with a question it can't know (not for MCP servers)</li>
            <li>A full findings report once you claim it: every task that lost points</li></ul>
          <p class="next-actions"><a class="btn gold" href="${esc(requestLink(row))}">${esc(testButton(row))}</a>
            <a class="btn ghost" href="${SAMPLE_REPORT}">See a full report card</a></p></div>
        <div><h3>See what you could save</h3>
          <p>Paying for an expensive model? A Cost Check runs your own questions on a cheaper one and shows the savings, with the quality and speed beside them.</p>
          <a class="btn gold" href="${esc(costCheckLink(row))}">Cost Check ($19)</a></div>
      </div>
      <p class="muted small">${esc(LITE_NOTE)}</p></section>`;
}

function field({ name, label, help = '', value = '', bad, textarea = false, required = false, max, rows = 3, placeholder = '' }) {
  const attrs = `name="${name}" id="lite-${name}"${required ? ' required' : ''}${max ? ` maxlength="${max}"` : ''} placeholder="${esc(placeholder)}"${bad ? ' aria-invalid="true" autofocus' : ''}`;
  return `<label class="${bad ? 'field-bad' : ''}" for="lite-${name}"><span>${esc(label)}${required ? ' <span class="muted">(needed)</span>' : ''}</span>
      ${textarea ? `<textarea ${attrs} rows="${rows}">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`}
      ${help ? `<small class="muted">${help}</small>` : ''}</label>`;
}

function formFields(form = {}, badField) {
  const bad = (n) => badField === n;
  return `${field({ name: 'agent', label: 'Where can Polly find it?', required: true, max: 500, value: form.agent, bad: bad('agent'),
      placeholder: 'https://your-agent.example/api or https://your-server.example/mcp',
      help: 'A public https address that answers a POST with <code>{"prompt": "..."}</code>, an OpenAI-style <code>/chat/completions</code> address, or an MCP server (write <code>mcp:</code> before it if the address doesn\'t say mcp). It must work without a key.' })}
    ${field({ name: 'model', label: 'Model name (OpenAI-style addresses only)', max: 100, value: form.model, bad: bad('model'), placeholder: 'my-agent-v1' })}
    ${field({ name: 'whatItDoes', label: 'What does it do?', required: true, textarea: true, max: 2000, value: form.whatItDoes, bad: bad('whatItDoes'), placeholder: 'A sentence or two, so Polly can pick a fair task.' })}
    ${field({ name: 'name', label: 'Agent name', max: 80, value: form.name, placeholder: 'My Research Agent' })}
    ${field({ name: 'task', label: 'A real task to try (optional)', textarea: true, rows: 2, max: 1000, value: form.task, placeholder: 'Something your users actually ask it.' })}`;
}

export function myLiteBlock(rows = []) {
  if (!rows.length) return '';
  return `<section class="card section"><h2>Your Polly Peeks</h2>
    <ul class="plain-list">${rows.map((r) => `<li><a href="/lite/${encodeURIComponent(r.id)}">${esc(r.name || r.agent)}</a>
      <span class="muted small">${esc(dateLabel(r.created_at))} · ${r.status === 'done' ? esc(BAND[r.band]?.label ?? '') : r.status === 'failed' ? "didn't finish" : 'not finished'}</span></li>`).join('')}</ul></section>`;
}

// What a shared /lite link shows: its own picture and words, not the home page's.
const PEEK_PREVIEW = { description: 'Free Polly Peek: a quick look at your AI agent in about a minute. A band (Strong, Mixed or Weak), the checks Polly ran and what to fix first. Free, and not a grade.', ogImage: pageOgImage('peek') };

export function litePage({ open, member, form = {}, agentRef = '', from = null, error, field: badField, existing = null, retest = null, mine = [], limits }) {
  const head = `<section class="page-head with-art"><div>
      <p class="eyebrow">For builders · free</p>
      <h1>Free Polly Peek</h1>
      <p class="lead">A quick look at your agent in about a minute: a band (Strong, Mixed or Weak), the checks Polly ran and what to fix first. It's free, and it isn't a grade.</p>
    </div><img src="/polly/peek.jpg" class="page-art" width="180" height="180" alt="">
    </section>`;
  // The form comes first and the video sits underneath it (Rob, 11 Dec 2026), so the page opens on what to do.
  const video = pageVideos('/lite', { heading: 'See a Polly Peek in 17 seconds', className: 'compact' });
  if (!open) {
    return layout('Free Polly Peek', `${head}
      <section class="card section"><p>Polly Peeks aren't open yet. Polly is still trying them out.</p>
        <p>Want a real grade now? <a href="/request${agentRef ? `?ref=${encodeURIComponent(agentRef)}` : ''}">Request a Full Polly Test</a>.</p></section>
      ${video}`, PEEK_PREVIEW);
  }
  const signIn = member
    ? ''
    : '<p class="notice">No account needed. Your result shows right here when Polly has finished, free, and only the browser you ran it from can see it. Sign in free if you want to keep it in your account. Already a member? <a href="/signin?next=/lite">Sign in</a> first.</p>';
  return layout('Free Polly Peek', `${head}
    ${from ? `<p class="notice">Checking <a href="${esc(from.path)}"><b>${esc(from.name)}</b></a>.</p>` : ''}
    ${signIn}
    ${error ? `<p class="error" role="alert">${esc(error)}${existing ? ` <a href="/lite/${encodeURIComponent(existing.id)}">See your last one</a>.` : ''}${retest ? ` <a href="/request?ref=${encodeURIComponent(retest.id)}">Request a retest</a>.` : ''}</p>` : ''}
    <form method="post" action="/lite" class="card section stack">
      <input type="hidden" name="agentRef" value="${esc(agentRef)}">
      ${formFields(form, badField)}
      <button type="submit">Run a free Polly Peek</button>
      <p class="muted small">One Polly Peek per agent every ${Number(limits.perAgentDays)} days, and ${Number(limits.perMemberMonth)} per member a month. Your band and findings are only shown to you. ${esc(LITE_NOTE)}</p>
    </form>
    ${myLiteBlock(mine)}
    ${video}`, PEEK_PREVIEW);
}

// guest: 'visitor' for someone who started a Peek before signing in (they see it free; only their browser can open it),
// 'full' for a member who signed in after using this month's free Peeks (they still see it, but it isn't added to their account).
export function liteResultPage({ row, runUrl, admin = false, share = '', guest = null, signInUrl = '/signin', limits = null }) {
  const r = row.result ?? null;
  const name = row.name || row.agent;
  const back = admin ? '<p><a href="/admin/lite">← All Polly Peeks</a></p>' : '';
  const waiting = guest ? '<p class="notice">Your result shows right here when it\'s done. It\'s free, and only this browser can see it.</p>' : '';
  const keepIt = guest === 'visitor'
    ? `<section class="card section"><h2>Keep this result</h2>
      <p>Only this browser can open this page, for 30 days. <a href="${esc(signInUrl)}">Sign in free</a> to keep it in your account, see it on any device and switch on the Peeked by Polly badge.</p></section>`
    : guest === 'full'
      ? `<section class="card section"><p class="muted">You've already had ${Number(limits?.perMemberMonth ?? 3)} free Polly Peeks this month, so this one stays in this browser only and isn't added to your account.</p></section>`
      : '';
  if (row.status === 'queued' || row.status === 'running') {
    return layout(`Polly Peek: ${name}`, `${back}
      <section class="card section" id="lite-run" data-run="${esc(runUrl)}" data-start="${row.status === 'queued' ? '1' : '0'}">
        <h1>Checking ${esc(name)}…</h1>
        <p>Polly is trying a few tasks on it. This takes about a minute. Keep this page open.</p>
        <noscript><form method="post" action="${esc(runUrl)}"><button type="submit">Start the check</button></form></noscript>
        <p class="muted small" id="lite-status" role="status" aria-live="polite"></p>
        ${waiting}
      </section>
      <script src="/lite.js" defer></script>`);
  }
  if (row.status === 'failed' || !r) {
    return layout(`Polly Peek: ${name}`, `${back}
      <section class="card section"><h1>The Polly Peek didn't finish</h1>
        <p>${esc(row.error || 'Something went wrong.')} It doesn't count against your free checks.</p>
        <p><a href="/lite">Try again</a> or <a href="${esc(requestLink(row))}">request a Full Polly Test</a>.</p></section>`);
  }
  const b = BAND[r.band] ?? BAND['couldnt-check'];
  return layout(`Polly Peek: ${name}`, `${back}
    <section class="page-head">
      <p class="eyebrow">Polly Peek · ${esc(dateLabel(row.finished_at || row.created_at))}${admin ? '' : guest ? ' · only this browser can see this' : ' · only you can see this'}</p>
      <h1>${esc(name)}</h1>
      <p class="lead"><span class="pill ${b.cls}"><b>${esc(b.label)}</b></span>&nbsp; ${withGrade(b.meaning, b.grades)}.${r.reason ? ` ${esc(r.reason)}` : ''}${r.band === 'couldnt-check' && !admin ? " It doesn't count against your free checks, so you can fix it and try again." : ''}</p>
    </section>
    ${admin ? '' : fullTestOffer(row)}
    ${r.findings?.length ? `<section class="card section"><h2>${r.findings.length === 1 ? 'One thing to fix' : 'Two things to fix'}</h2>
      <ol>${r.findings.map((f) => `<li><b>${esc(f.from)}:</b> ${esc(f.text)}</li>`).join('')}</ol></section>` : ''}
    <section class="card section"><h2>What Polly checked</h2>
      <ul class="plain-list lite-list">${(r.checks ?? []).map((c) => `<li><span class="lite-mark lite-${esc(c.status)}" aria-label="${esc(c.status)}">${MARK[c.status] ?? '–'}</span> <b>${esc(c.label)}:</b> ${esc(c.detail)}</li>`).join('')}
        ${(r.tasks ?? []).map((t) => `<li><span class="lite-mark">◆</span> <b>${esc(t.label)} task:</b> ${esc(t.summary)}</li>`).join('')}</ul></section>
    ${share}${keepIt}
    ${nextSteps(row)}`);
}

export function adminLitePage({ rows, spend, today, budgetUsd, open, paused, switchedOn, limits, error }) {
  const err = error === 'off' ? 'Polly Peeks need LITE_SECRET set in Vercel (the same value as on the grader).' : error;
  const list = rows.map((r) => `<tr>
      <td>${r.member_id || r.guest_hash ? esc(r.name || r.agent) : `<a href="/admin/lite/${encodeURIComponent(r.id)}">${esc(r.name || r.agent)}</a>`}<br><span class="small muted">${esc(r.agent)}</span></td>
      <td>${r.member_id ? esc(r.member_name || 'member') : r.guest_hash ? 'Visitor (not signed in yet)' : 'You'}</td>
      <td>${r.status === 'done' ? esc(BAND[r.band]?.label ?? r.band) : esc(r.status)}${r.error ? `<br><span class="small">${esc(r.error)}</span>` : ''}</td>
      <td class="mono">$${Number(r.est_usd).toFixed(3)}</td>
      <td class="small">${esc(dateLabel(r.created_at))}</td></tr>`).join('');
  return layout('Polly Peeks: admin', `<section class="card">
    <div class="card-head"><h1>Polly Peeks</h1><nav class="tabs inline-tabs"><a href="/admin">Admin</a><a href="/lite">Public page</a></nav></div>
    <p class="muted small">Free quick checks run by the grader (3 tasks, one AI judge, no grade). Results are private to whoever ran them and never
      count in grades, the Pecking Order, the digest or maker reputation. Limits: one per agent every ${Number(limits.perAgentDays)} days,
      ${Number(limits.perMemberMonth)} per member a month, ${Number(limits.perDay)} a day site-wide, and a $${Number(budgetUsd).toFixed(0)} monthly stop.
      Visitors can run one without signing in (${Number(limits.perVisitorMonth)} a month from one network address) and see the result free; only the browser
      that started it can open it. If they sign in later it counts as one of their ${Number(limits.perMemberMonth)}. Members' results aren't shown here, only their band.</p>
    ${!switchedOn ? '<p class="error">Switched off: set LITE_SECRET in Vercel (the same value as on the grader) to use Polly Peeks.</p>' : ''}
    ${err ? `<p class="error" role="alert">${esc(err)}</p>` : ''}
    <p><b>This month:</b> about $${Number(spend).toFixed(2)} of $${Number(budgetUsd).toFixed(0)} · <b>Today:</b> ${Number(today)} of ${Number(limits.perDay)}</p>
    <form method="post" action="/admin/lite/settings" class="stack">
      <label class="check"><input type="checkbox" name="open" value="1"${open ? ' checked' : ''}> Open to everyone (anyone can start one from /lite; no sign-in needed to see the result)</label>
      <label class="check"><input type="checkbox" name="paused" value="1"${paused ? ' checked' : ''}> Pause all Polly Peeks</label>
      <button type="submit" class="small">Save</button>
    </form></section>
    <section class="card section"><h2>Try one yourself</h2>
      <form method="post" action="/admin/lite" class="stack">${formFields({})}<button type="submit">Run a Polly Peek</button></form></section>
    <section class="card section"><h2>Recent checks</h2>
      ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Agent</th><th>By</th><th>Result</th><th>Cost (est.)</th><th>When</th></tr></thead><tbody>${list}</tbody></table></div>` : '<p class="muted">None yet.</p>'}</section>`);
}
