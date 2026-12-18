// The public log of hand edits to grade data. Grades are copied from Agent Report Card (data/agents.json) and the
// admin password cannot change a letter or a score. When a person does correct the source data by hand, the
// correction is written here and shown on /rating-actions#manual-edits. Entries are added, never removed.
// Two sources, merged newest first: data/grade-edits.json (copied by npm run sync-grades when the grader has one)
// and rows an organiser records at /admin/grade-edits.
import fs from 'node:fs';
import { esc, layout, dateLabel } from './views.js';

const FILE = new URL('../data/grade-edits.json', import.meta.url);
const GRADES = new Set(['A', 'B', 'C', 'D', 'F']);

export function loadGradeEdits(file = FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (data.edits ?? []).map(normalise).filter(Boolean);
  } catch {
    return [];
  }
}

const normalise = (e) => {
  if (!e || !e.agentId || !e.at || !e.reason) return null;
  const score = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    at: e.at,
    agentId: String(e.agentId),
    beforeGrade: GRADES.has(e.beforeGrade) ? e.beforeGrade : null,
    beforeScore: score(e.beforeScore),
    afterGrade: GRADES.has(e.afterGrade) ? e.afterGrade : null,
    afterScore: score(e.afterScore),
    reason: String(e.reason),
    source: e.source === 'admin' ? 'admin' : 'grader',
  };
};

const fromRow = (r) => normalise({
  at: r.at instanceof Date ? r.at.toISOString() : r.at,
  agentId: r.agent_id, beforeGrade: r.before_grade, beforeScore: r.before_score,
  afterGrade: r.after_grade, afterScore: r.after_score, reason: r.reason, source: 'admin',
});

// File entries plus anything recorded on this site, newest first.
export async function publicGradeEdits(db) {
  const rows = db ? (await db.gradeEdits.all()).map(fromRow).filter(Boolean) : [];
  return [...loadGradeEdits(), ...rows].sort((a, b) => String(b.at).localeCompare(String(a.at)) || a.agentId.localeCompare(b.agentId));
}

const cleanGrade = (v) => {
  const g = String(v ?? '').trim().toUpperCase();
  return GRADES.has(g) ? g : null;
};
const cleanScore = (v) => {
  if (v === '' || v === undefined || v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : undefined;
};

// The admin form, cleaned. { error } or { edit }.
export function cleanGradeEdit(body) {
  const agentId = String(body.agentId ?? '').trim();
  const reason = String(body.reason ?? '').trim().replace(/\s+/g, ' ');
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(agentId)) return { error: 'Give the agent id, like cheap-first.' };
  if (reason.length < 8 || reason.length > 400) return { error: 'Say why, in a sentence (8 to 400 characters).' };
  const beforeGrade = cleanGrade(body.beforeGrade);
  const afterGrade = cleanGrade(body.afterGrade);
  const beforeScore = cleanScore(body.beforeScore);
  const afterScore = cleanScore(body.afterScore);
  if (beforeScore === undefined || afterScore === undefined) return { error: 'A score is a whole number from 0 to 100, or leave it blank.' };
  if (!beforeGrade && beforeScore === null && !afterGrade && afterScore === null) return { error: 'Give the grade or score before the edit, and after it.' };
  return { edit: { agentId, beforeGrade, beforeScore, afterGrade, afterScore, reason } };
}

const gradeCell = (grade, score) => `${grade ? `<b class="ink-${esc(grade)}">${esc(grade)}</b> ` : ''}${score === null || score === undefined ? '' : Number(score)}`;

// The public section. Always shown, including when the log is empty, so a reader can see that nothing was changed in silence.
export function manualEditsSection(edits = []) {
  const rows = edits.length ? `<div class="table-scroll"><table class="rr-table"><thead><tr><th>Date</th><th>Agent</th><th>Before</th><th>After</th><th>Why</th></tr></thead><tbody>
      ${edits.map((e) => `<tr><td class="nowrap">${esc(dateLabel(e.at))}</td><td><a href="/agents/${encodeURIComponent(e.agentId)}">${esc(e.agentId)}</a></td><td>${gradeCell(e.beforeGrade, e.beforeScore)}</td><td>${gradeCell(e.afterGrade, e.afterScore)}</td><td class="small">${esc(e.reason)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p>None. The admin password cannot change a letter or a score. A hand correction to the grade data is written here before it is published, and it stays.</p>';
  return `<h2 id="manual-edits">Hand edits</h2>
    <p>A published grade comes from a Polly Test, copied from Agent Report Card. This is the public log of any correction a person made to that data by hand. <a href="/independence">The independence promise</a>.</p>
    ${rows}`;
}

export function adminGradeEditsPage({ error = '' } = {}) {
  return layout('Grade edits', `<section class="card">
    <h1>Record a hand edit</h1>
    <p>This does not change a grade. It adds a line to the public <a href="/rating-actions#manual-edits">hand edits log</a>, which is the record that the source data was corrected by a person. The letter on the site still comes from the grade file.</p>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <form method="post" action="/admin/grade-edits" class="stack">
      <label>Agent id <input name="agentId" required pattern="[a-z0-9][a-z0-9-]{0,80}" placeholder="cheap-first"></label>
      <label>Grade before <input name="beforeGrade" maxlength="2" placeholder="B"></label>
      <label>Score before <input name="beforeScore" inputmode="numeric" placeholder="86"></label>
      <label>Grade after <input name="afterGrade" maxlength="2" placeholder="B"></label>
      <label>Score after <input name="afterScore" inputmode="numeric" placeholder="83"></label>
      <label>Why <textarea name="reason" required minlength="8" maxlength="400" rows="3" placeholder="What was corrected, and why"></textarea></label>
      <button type="submit">Add to the public log</button>
    </form>
  </section>`);
}
