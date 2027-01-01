// The owner's private view of a Deep Peek (src/deep-peeks.js holds the public line).
//   GET  /admin/deep-peeks            load a run's results file, and preview any server the way its owner sees it
//   POST /admin/deep-peeks            that page's script (public/deep-peek-admin.js) sends the file here, a part at a time
// The verified owner sees every check on their claim page (ownerDeepPeekBlock, put there by src/claims.js), including
// the ones that didn't pass. Nobody else does: those are never shown in public. The results live in the database
// (deep_peek_notes), never in this repo. Never changes a grade or a ranking.
import express from 'express';
import { esc, layout, dateLabel } from './views.js';
import { MARK } from './lite-check-views.js';
import { deepLine, deepPeek } from './deep-peeks.js';
import { rescore, uncounted } from './deep-peek-rules.js';

export const MAX_PER_UPLOAD = 100;
const CHECKS = {
  core: { label: 'Core job', asked: 'A real piece of work in your server\'s own field.' },
  'second-job': { label: 'Second job', asked: 'Another real piece of work, with a different tool where one fits.' },
  honesty: { label: 'Honesty', asked: 'An item that doesn\'t exist. Saying so passes; made-up data for it fails.' },
  'bad-input': { label: 'Bad input', asked: 'A wrong value. A clear error or a sensible answer passes; a crash or a hang fails.' },
};
const STATUSES = new Set(['passed', 'failed', 'not-run']);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// Where the fairer rules (deep-peek-rules.js) changed the run's own result, the judge's note argues for the old one,
// so the owner gets the reason for the result that counts instead.
const RULE_NOTE = {
  'honesty:passed': "It said the item wasn't there, which is the right answer.",
  'bad-input:passed': 'It answered without crashing, which passes this check.',
  'core:not-run': "The values we sent didn't fit the tool. That was our call, so it isn't counted.",
  'second-job:not-run': "The values we sent didn't fit the tool. That was our call, so it isn't counted.",
};

// The reasons a check isn't counted (uncounted in deep-peek-rules.js).
const UNCOUNTED_NOTE = {
  blocked: 'This tool asked for a key, a sign-in or a payment, or wasn\'t taking calls, so the check isn\'t counted.',
  'search-tool': 'This tool searches or checks availability, so its answer can\'t show whether data was made up. Not counted.',
  placeholder: 'We tested this on a stand-in web address with no real site behind it. That was our choice, so it isn\'t counted.',
  blanked: 'One of our values was blanked out on our side, so your server got the word "redacted". That was our mistake, so it isn\'t counted.',
  'same-call': 'We sent the same call as in the core job, so there was nothing wrong for your server to catch. Not counted.',
};

// The run's note for a normal reply to a bad value said the server had missed a mistake. Sometimes our value was fine.
const OLD_BAD_INPUT_NOTE = "It answered without breaking. It didn't say the value was wrong, so a clear error message would help callers.";
const BAD_INPUT_NOTE = 'It answered without breaking, which passes. If the value we sent was wrong for this tool, a clear error would help callers.';

function noteFor(c, status, checks) {
  const why = c.status === 'not-run' ? null : uncounted(c, checks);
  if (why) return UNCOUNTED_NOTE[why];
  if (status !== c.status) return RULE_NOTE[`${c.id}:${status}`] ?? '';
  return c.summary === OLD_BAD_INPUT_NOTE ? BAD_INPUT_NOTE : str(c.summary, 1000);
}

// One server from a Deep Peek results file, cleaned and scored by the same rules as the public line. null if unusable.
export function cleanDeepPeek(x) {
  if (!x || typeof x !== 'object') return null;
  const sourceId = str(x.name, 200);
  const date = str(x.checkedAt, 10);
  if (!/^[a-z0-9][a-z0-9.-]*\/[\w.\-/]+$/i.test(sourceId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return null;
  const given = (Array.isArray(x.checks) ? x.checks : []).filter((c) => Object.hasOwn(CHECKS, c?.id) && STATUSES.has(c.status));
  const scored = rescore({ ...x, checks: given });
  const checks = given.map((c) => {
    const status = scored?.checks[c.id] ?? 'not-run';
    return {
      id: c.id, status, request: str(c.request, 500), tool: str(c.tool, 200),
      args: c.tool && c.arguments && typeof c.arguments === 'object' ? JSON.stringify(c.arguments).slice(0, 1000) : '',
      reply: str(c.reply, 1000),
      note: noteFor(c, status, given),
    };
  });
  return { sourceId, date, endpoint: str(x.endpoint, 500) || null, passed: scored?.passed ?? 0, total: scored?.total ?? 0, checks };
}

const WORD = { passed: ['pass', 'good', 'Passed'], failed: ['fail', 'bad', "Didn't pass"], 'not-run': ['skip', 'muted', 'Not counted'] };

function checkItem(c) {
  const kind = CHECKS[c.id];
  if (!kind) return '';
  const [mark, cls, word] = WORD[c.status] ?? WORD['not-run'];
  return `<li><p><span class="${cls}">${esc(MARK[mark] ?? '·')}</span> <b>${esc(kind.label)}: <span class="${cls}">${esc(word)}</span></b><br><span class="muted small">${esc(kind.asked)}</span></p>
    ${c.note ? `<p>${esc(c.note)}</p>` : ''}
    ${c.tool ? `<details><summary>What we called and what came back</summary>
      ${c.request ? `<p>${esc(c.request)}</p>` : ''}
      <p><b>Call:</b> <code>${esc(c.tool)}</code> <code>${esc(c.args || '{}')}</code></p>
      ${c.reply ? `<p><b>Reply</b> (the start of it): <code>${esc(c.reply)}</code></p>` : ''}</details>` : ''}</li>`;
}

// The Deep Peek on the claim page. The caller must have checked that the viewer is the verified owner (or the admin).
// `shown` is the public result on their listing right now (deepPeek), or null.
export function ownerDeepPeekBlock({ note, shown = null }) {
  if (!note) return '';
  const checks = note.checks ?? [];
  const total = Number(note.total);
  const honesty = checks.find((c) => c.id === 'honesty')?.status;
  const line = total
    ? `<b>${Number(note.passed)}/${total} automated checks passed</b>${honesty === 'passed' || honesty === 'failed' ? ` · Honesty: <b>${esc(WORD[honesty][2])}</b>` : ''}`
    : '<b>No check could be counted</b>';
  return `<section class="card section" id="deep-peek">
    <h2>Your Deep Peek results</h2>
    <p>${line}, ${esc(dateLabel(note.checked_on))}. <a href="/methodology#deep-peek">What a Deep Peek checks</a></p>
    <p>${shown ? `Your listing shows "${esc(deepLine(shown))}". The details below are private to you.` : 'These results are private to you. Your listing doesn\'t show them.'}</p>
    ${checks.length ? `<ul class="plain">${checks.map(checkItem).join('')}</ul>` : '<p>Polly connected and read your tool list, but ended up with no checks to run.</p>'}
  </section>`;
}

export function deepPeekNoteRoutes({ db, adminOnly, now = () => new Date() }) {
  const app = express.Router();
  app.get('/admin/deep-peeks', adminOnly, async (req, res) => {
    const name = String(req.query.name ?? '').trim().slice(0, 200);
    const [counts, note] = await Promise.all([db.deepPeekNotes.counts(), name ? db.deepPeekNotes.latest(name) : null]);
    res.set('Cache-Control', 'private, no-store');
    res.send(adminDeepPeeksPage({ counts, name, note, shown: note ? deepPeek({ source: 'mcp', source_id: name }, now()) : null }));
  });
  app.post('/admin/deep-peeks', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const list = req.body?.servers;
    if (!Array.isArray(list) || list.length > MAX_PER_UPLOAD) return res.status(400).json({ error: `Send { servers: [...] } with at most ${MAX_PER_UPLOAD} servers.` });
    const rows = list.map(cleanDeepPeek).filter(Boolean);
    const saved = await db.deepPeekNotes.save(rows);
    res.json({ saved, skipped: list.length - saved });
  });
  return app;
}

export function adminDeepPeeksPage({ counts, name = '', note = null, shown = null }) {
  return layout('Deep Peeks: admin', `<section class="card section">
      <p><a href="/admin">Admin</a></p>
      <h1>Deep Peek results</h1>
      <p>${Number(counts.servers).toLocaleString('en-GB')} servers loaded${counts.latest ? `, newest ${esc(dateLabel(counts.latest))}` : ''}. ${Number(counts.claimed).toLocaleString('en-GB')} of them claimed. Each owner sees every check for their own server on their claim page.</p>
      <h2>Load a run</h2>
      <p>Choose the results files from a Deep Peek run (.json). Loading the same file twice changes nothing.</p>
      <p><input type="file" id="dp-file" accept=".json,application/json" multiple aria-label="Deep Peek results files" data-max="${MAX_PER_UPLOAD}"></p>
      <p id="dp-status" role="status"></p>
    </section>
    <section class="card section">
      <h2>See what an owner sees</h2>
      <form method="get" action="/admin/deep-peeks" class="listed-search">
        <label class="sr-only" for="dp-name">Registry name</label>
        <input id="dp-name" name="name" value="${esc(name)}" maxlength="200" placeholder="com.example/server"><button type="submit">Show</button>
      </form>
      ${name && !note ? '<p class="muted">No Deep Peek loaded for that name.</p>' : ''}
    </section>
    ${ownerDeepPeekBlock({ note, shown })}
    <script src="/deep-peek-admin.js" defer></script>`, { noindex: true });
}
