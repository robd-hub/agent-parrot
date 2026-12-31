// Likely causes for the findings report (src/findings.js): for each task that lost points, where the problem probably
// sits, why we think so, what else it could be, and a line the maker can try. Written by a person who has read the saved
// answers, from grades already stored, so it needs no new test.
//   GET  /admin/findings        load a causes file, and see which tested agents have their causes
//   POST /admin/findings        that page's script (public/findings-admin.js) sends the file here
// Kept in the database (finding_causes), never in this public repo: only the maker who claimed the agent and the
// organiser see them. Each set belongs to one test (agent and gradedAt), so a retest drops it. Never changes a grade.
import express from 'express';
import { allAgents, agentById } from './agents.js';
import { clip } from './clip.js';
import { esc, layout, dateLabel } from './views.js';

export const LEVELS = { likely: 'Likely', possible: 'Possible' };
export const MAX_AGENTS = 100;
// A line to try that repeats this many words in a row from a task or its marking would give the test away.
const SHARED_WORDS = 6;

const words = (s) => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
export function sharesWording(text, sources) {
  const w = words(text);
  const runs = new Set();
  for (let i = 0; i + SHARED_WORDS <= w.length; i += 1) runs.add(w.slice(i, i + SHARED_WORDS).join(' '));
  return sources.some((s) => {
    const v = words(s);
    for (let i = 0; i + SHARED_WORDS <= v.length; i += 1) if (runs.has(v.slice(i, i + SHARED_WORDS).join(' '))) return true;
    return false;
  });
}

const FIELDS = { area: 60, headline: 200, why: 900, other: 600, tryThis: 600, answered: 600, needed: 600, judges: 600 };

// One agent from a causes file, checked against the grade on show: { row } or { error }.
export function cleanCauses(x, find = agentById) {
  const id = typeof x?.agentId === 'string' ? x.agentId : '';
  const agent = find(id);
  if (!agent) return { error: `${clip(id || 'No name', 80)}: not a tested agent.` };
  if (x.gradedAt !== agent.gradedAt) return { error: `${agent.name}: these causes are for another test, not the one on show.` };
  const start = { title: clip(x.start?.title, 160), text: clip(x.start?.text, 600) };
  if (!start.title || !start.text) return { error: `${agent.name}: "start" needs a title and a text.` };
  const findings = Array.isArray(x.findings) ? x.findings : [];
  if (!findings.length) return { error: `${agent.name}: no findings.` };
  const secrets = agent.tasks.flatMap((t) => [t.prompt, t.criteria]);
  if (sharesWording(`${start.title} ${start.text}`, secrets)) return { error: `${agent.name}: "start" repeats the wording of a test question.` };
  const causes = {};
  for (const f of findings) {
    const task = agent.tasks.find((t) => t.id === f?.task);
    if (!task) return { error: `${agent.name}: no task called ${clip(String(f?.task ?? ''), 80) || '(blank)'}.` };
    if (causes[task.id]) return { error: `${agent.name}, ${task.id}: listed twice.` };
    if (!Object.hasOwn(LEVELS, f.level)) return { error: `${agent.name}, ${task.id}: level must be likely or possible.` };
    const c = { level: f.level };
    for (const [k, max] of Object.entries(FIELDS)) {
      c[k] = clip(f[k], max + 1);
      if (!c[k]) return { error: `${agent.name}, ${task.id}: "${k}" is missing.` };
      if (c[k].length > max) return { error: `${agent.name}, ${task.id}: "${k}" is over ${max} characters.` };
    }
    if (sharesWording(c.tryThis, secrets)) return { error: `${agent.name}, ${task.id}: "tryThis" repeats the wording of a test question.` };
    causes[task.id] = c;
  }
  return { row: { agentId: agent.id, gradedAt: agent.gradedAt, start, causes } };
}

export function findingCauseRoutes({ db, adminOnly, needsCause }) {
  const app = express.Router();
  app.get('/admin/findings', adminOnly, async (req, res) => {
    const rows = await db.findingCauses.all();
    const list = allAgents().map((agent) => {
      const row = rows.find((r) => r.agent_id === agent.id && r.graded_at === agent.gradedAt);
      const need = needsCause(agent);
      return { agent, need: need.length, have: need.filter((t) => row?.causes?.[t.id]).length };
    }).filter((x) => x.need);
    res.set('Cache-Control', 'private, no-store').send(adminFindingsPage(list));
  });
  app.post('/admin/findings', adminOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const list = req.body?.agents;
    if (!Array.isArray(list) || !list.length || list.length > MAX_AGENTS) return res.status(400).json({ error: `Send { agents: [...] } with 1 to ${MAX_AGENTS} agents.` });
    const out = list.map((x) => cleanCauses(x));
    const rows = out.map((o) => o.row).filter(Boolean);
    for (const r of rows) await db.findingCauses.save(r);
    res.json({ saved: rows.length, errors: out.map((o) => o.error).filter(Boolean) });
  });
  return app;
}

function adminFindingsPage(list) {
  return layout('Findings reports: admin', `<section class="card section">
      <p><a href="/admin">Admin</a></p>
      <h1>Findings reports</h1>
      <p>Every tested agent with a task under 90. Its maker sees the report once they claim the agent.</p>
      <h2>Load likely causes</h2>
      <p>Choose the causes file (.json). Loading it again replaces what was there.</p>
      <p><input type="file" id="fc-file" accept=".json,application/json" aria-label="Causes file"></p>
      <p id="fc-status" role="status"></p>
      <div class="table-scroll"><table class="rr-table"><thead><tr><th>Agent</th><th>Tested</th><th>Findings with a cause</th></tr></thead><tbody>
      ${list.map(({ agent, need, have }) => `<tr><td><a href="/admin/findings/${encodeURIComponent(agent.id)}">${esc(agent.name)}</a></td><td class="nowrap">${esc(dateLabel(agent.gradedAt))}</td><td>${have} of ${need}</td></tr>`).join('')}
      </tbody></table></div>
    </section>
    <script src="/findings-admin.js" defer></script>`, { noindex: true });
}
