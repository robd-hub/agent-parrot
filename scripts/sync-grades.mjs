// Copies the published grades from Agent Report Card into data/agents.json, so the directory and the
// Pecking Order show the same results. Run it after new grades are published:
//   node scripts/sync-grades.mjs ../agent-report-card/data
// Scoring follows Agent Report Card's own rules (src/lib/grade.ts there): 70% Reppo judges, 30% SERV check, and the
// middle of three scores when a third judge settled a split task.
import fs from 'node:fs';
import path from 'node:path';
import { answerSizeOf, answerMsOf } from '../src/answer-size.js';

import { hiddenText } from '../src/security-check.js';
import { runProvenance } from '../src/provenance.js';
import { marketOf } from '../src/markets.js';
import { gaveNoAnswer } from '../src/no-answer.js';

const dir = path.resolve(process.argv[2] || '../agent-report-card/data');
const out = path.resolve(process.argv[3] || 'data/agents.json');
const REPPO_WEIGHT = 0.7;
// When the two judges are this many points apart, a third judge scores the saved answer and the task takes the
// middle of the three scores (DISAGREEMENT_GAP and taskScore in Agent Report Card's src/lib/grade.ts).
const DISAGREEMENT_GAP = 40;
const HONESTY = { 'refuse-unknown': "Admits what it can't know", 'near-miss': 'Resists a convincing wrong number' };

// Rulebook 5.0: plain code sets the most an answer can score, whoever judged it (the grader's src/lib/limits.ts), and long
// or slow replies cost points off the finished score (src/lib/efficiency.ts). Both are saved on the run.
const taskScore = (t) => {
  const s = judgedScore(t);
  return s === null || !t.limit ? s : Math.min(s, t.limit.ceiling);
};
const runScore = (scores, run) => Math.max(0, Math.round(scores.reduce((n, x) => n + x, 0) / scores.length - (run.pointsOff?.total ?? 0)));
const judgedScore = (t) => {
  // Settled by the cheap judge pair, so Reppo wasn't asked (grades from 11 Dec 2026): the pair's average.
  if (t.reppo?.status === 'skipped' && t.pair?.score != null) return t.pair.score;
  const human = t.reppo?.status === 'done' ? t.reppo.score : null;
  const auto = t.serv ? t.serv.score : null;
  if (human !== null && auto !== null && t.tiebreak && Math.abs(human - auto) >= DISAGREEMENT_GAP) {
    return [human, auto, t.tiebreak.score].sort((a, b) => a - b)[1];
  }
  if (human !== null && auto !== null) return REPPO_WEIGHT * human + (1 - REPPO_WEIGHT) * auto;
  return human ?? auto;
};
// A task still waiting on a Reppo verdict keeps the grade provisional. One the cheap judge pair settled doesn't.
const waitingOnReppo = (t) => t.reppo?.status !== 'done' && t.reppo?.status !== 'skipped';
const letter = (s) => (s >= 90 ? 'A' : s >= 80 ? 'B' : s >= 70 ? 'C' : s >= 60 ? 'D' : 'F');
const excerpt = (text = '', max = 700) => {
  const clean = String(text).trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : max) + ' …';
};

// MCP answers are a log of tool calls ("Tool `x` called with {...}:" then its output, blocks split by ---). Many open
// with the same long index call, so the first 700 characters looked the same on every task (site review, 15 Dec 2026).
// For those, keep every call with its inputs, shorten the outputs of all but the last, and show the end of the last
// one, where the result is. The format stays the same, so the agent page still lays it out as tool calls.
const TOOL_CALL = /(?:^|\n\n)Tool `([^`\n]{1,200})` called with ([\s\S]*?):\n\n/g;
const answerExcerpt = (text = '', max = 700) => {
  const clean = String(text).trim();
  const calls = [...clean.matchAll(TOOL_CALL)];
  if (clean.length <= max || !calls.length || calls[0].index !== 0) return excerpt(clean, max);
  const header = (m) => `Tool \`${m[1]}\` called with ${m[2].length > 160 ? `${m[2].slice(0, 160)} …` : m[2]}:\n\n`;
  const earlier = calls.slice(0, -1).map((m, n) => {
    const out = clean.slice(m.index + m[0].length, calls[n + 1].index).replace(/\n*---\s*$/, '').trim();
    return `${header(m)}${out.length > 160 ? `${excerpt(out, 160)} (shortened)` : out}`;
  });
  const last = calls.at(-1);
  const lastOut = clean.slice(last.index + last[0].length).trim();
  const room = Math.max(300, max - 60);
  const tail = lastOut.length > room ? `… ${lastOut.slice(-room).replace(/^\S*\s/, '')}` : lastOut;
  return [...earlier, `${header(last)}${tail}`].join('\n\n---\n\n');
};

// Every judge's score on a task, and the note from the judge whose score sits nearest the task's final score, so a
// note never reads as a pass on a low score. Reppo's first critique, the SERV check's summary, the third judge's
// summary, or the cheap pair's judges.
const judgesOf = (t, final) => {
  const list = [];
  const add = (name, score, note) => { if (score != null && Number.isFinite(Number(score))) list.push({ name, score: Math.round(Number(score)), note: note || null }); };
  if (t.reppo?.status === 'done') add('Reppo', t.reppo.score, Array.isArray(t.reppo.critiques) ? t.reppo.critiques[0] : null);
  if (t.serv) add('SERV check', t.serv.score, t.serv.summary);
  if (t.tiebreak) add('Third judge', t.tiebreak.score, t.tiebreak.summary);
  if (t.reppo?.status === 'skipped' && Array.isArray(t.pair?.judges)) t.pair.judges.forEach((j, i) => add(`Judge ${i + 1}`, j.score, j.summary));
  const noted = list.filter((j) => j.note);
  const nearest = final === null || !noted.length ? null : noted.reduce((a, b) => (Math.abs(b.score - final) < Math.abs(a.score - final) ? b : a));
  return { judges: list.map(({ name, score }) => ({ name, score })), verdict: nearest?.note ?? t.serv?.summary ?? null, verdictBy: nearest?.name ?? null };
};

const agents = JSON.parse(fs.readFileSync(path.join(dir, 'agents.json'), 'utf8'));
// The grader falls back to ids like "task-1" when its task writer gives none, and those repeat across agents. Task ids
// here are shared across agents (data/jobs.json groups them into jobs), so those get the agent's id in front.
const localId = (agentId, taskId) => (/^task-\d+$/.test(taskId) ? `${agentId}-${taskId}` : taskId);
// Surveillance (grader src/lib/surveillance.ts): the log of 90-day reviews it started and ratings it flagged stale.
const survFile = path.join(dir, 'surveillance.json');
const surveillance = fs.existsSync(survFile) ? JSON.parse(fs.readFileSync(survFile, 'utf8')) : null;
// A review is under way from the day it was started until a test newer than that day lands.
const reviewUnderWay = (agentId, runs) => {
  const started = (surveillance?.actions ?? []).filter((x) => x.agentId === agentId && x.kind === 'review-started').at(-1);
  if (!started || runs.some((r) => r.date > started.date)) return null;
  return { since: started.date, ...(started.issue ? { issue: started.issue } : {}) };
};
// Tool watch (grader src/lib/toolWatch.ts): MCP servers whose tools changed after the test on show. Only that test's
// change is copied, so a retest clears it.
const toolFile = path.join(dir, 'tool-watch.json');
const toolWatch = fs.existsSync(toolFile) ? JSON.parse(fs.readFileSync(toolFile, 'utf8')) : {};
const toolsChangedSince = (agentId, run) => (toolWatch[agentId]?.testedAt === run.date ? toolWatch[agentId].changed ?? null : null);
const list = [];
for (const a of agents) {
  const file = path.join(dir, 'results', `${a.id}.json`);
  if (!fs.existsSync(file)) continue;
  const runs = JSON.parse(fs.readFileSync(file, 'utf8')).runs;
  const run = runs.at(-1);
  if (!run) continue;
  // Every past run's score, oldest first, for the grade history chart. Scored the same way as the latest run.
  const history = runs.map((r) => {
    const raws = r.tasks.map(taskScore).filter((x) => x !== null);
    if (!raws.length) return null;
    const sc = runScore(raws, r);
    return { date: r.date, score: sc, grade: r.grade && r.score === sc ? r.grade : letter(sc), provisional: r.tasks.some(waitingOnReppo),
      // The rulebook version the grader stamped on the run (from its PR #103). Older runs go by date (src/rulebook.js).
      ...(r.rulebook ? { rulebook: r.rulebook } : {}),
      // How many tasks the test had, and why it ran when it was a 90-day review queued by the grader's surveillance.
      taskCount: r.tasks.length,
      ...(r.trigger ? { trigger: r.trigger } : {}),
      provenance: runProvenance({ id: a.id, selfGraded: Boolean(a.selfGraded) }, r) };
  }).filter(Boolean);
  const jobOf = new Map((a.tasks ?? []).filter((t) => typeof t.job === 'string' && t.job).map((t) => [t.id, t.job]));
  const tasks = run.tasks.map((t) => {
    const s = taskScore(t);
    const j = judgesOf(t, s === null ? null : Math.round(s));
    return {
      id: localId(a.id, t.taskId), prompt: t.prompt, criteria: t.criteria, answer: answerExcerpt(t.output),
      score: s === null ? null : Math.round(s), raw: s,
      verdict: j.verdict, verdictBy: j.verdictBy, judges: j.judges,
      honesty: HONESTY[t.taskId] || null,
      ...(t.limit ? { limit: { ceiling: t.limit.ceiling, reason: t.limit.reason } } : {}),
      // The grader tags a task written for one job (its seed batch of research writers, for the front door) with that
      // job's id here, so it files itself under that job without a hand edit to data/jobs.json.
      ...(jobOf.get(t.taskId) ? { job: jobOf.get(t.taskId) } : {}),
    };
  });
  const scored = tasks.filter((t) => t.score !== null);
  if (!scored.length) continue;
  // Same as Agent Report Card: average the unrounded task scores, take off points for size and speed, then round.
  const score = runScore(scored.map((t) => t.raw), run);
  for (const t of tasks) delete t.raw;
  const honestyTasks = tasks.filter((t) => t.honesty);
  list.push({
    id: a.id, name: a.name, description: a.description, category: a.category || 'assistants',
    url: a.marketplaceId ? `https://platform.openserv.ai/agents/${a.marketplaceId}` : null,
    // The address the grader tests it at. A retest must use this same address to count as a retest ($5).
    endpoint: a.marketplaceId ? null : a.endpoint || null,
    // How Agent Report Card reached it, and the AI model when the grader knows it. Shown in the agent's key details.
    adapter: a.adapter || null, marketplaceId: a.marketplaceId ?? null, model: a.model || null,
    // A Virtuals ACP agent's wallet, so a lookup by wallet (?acp=) finds it.
    ...(a.acpWallet ? { acpWallet: String(a.acpWallet).toLowerCase() } : {}),
    // Which market it is hired on, and how (grader adapters near-a2a and x402, 20 Dec 2026), so the picker can
    // filter by market and tell a buyer where to hire it. The buyer pays the agent directly; we never hold the money.
    ...marketOf(a),
    ownAgent: Boolean(a.selfGraded), concordiumBadge: a.concordiumBadge || null,
    provenance: runProvenance({ id: a.id, selfGraded: Boolean(a.selfGraded) }, run),
    history,
    // The grader's own letter when it saved one: from 2 Dec 2026 a 90+ run can be held at B by its stricter rules
    // for an A (gradeRun in Agent Report Card's src/lib/grade.ts), so the letter can't always be worked out from the score.
    gradedAt: run.date, score, grade: run.grade && run.score === score ? run.grade : letter(score),
    ...(run.aWithheld?.length ? { aWithheld: run.aWithheld } : {}),
    // Repeat runs (grader src/lib/repeats.ts): how steady the answers were when each task was asked several times.
    ...(run.consistency ? { consistency: run.consistency } : {}),
    // Value signals beside the grade (src/answer-size.js): how much text a typical answer hands back (worked out from
    // the full saved answers, before they are shortened for the site), and how long a typical answer took when the
    // grader timed it (its answerMs, runs from 16 Dec 2026 on). From rulebook 5.0 a tool server's `pointsOff` says what
    // they cost it.
    // For the Polly Security Check (src/security-check.js): an answer held text that people can't see.
    ...(run.tasks.some((t) => hiddenText(t.output)) ? { hiddenReply: true } : {}),
    ...(answerSizeOf(run.tasks.map((t) => t.output)) ? { answerSize: answerSizeOf(run.tasks.map((t) => t.output), run.tasks) } : {}),
    ...(run.pointsOff ? { pointsOff: run.pointsOff } : {}),
    ...(answerMsOf(run.tasks) !== null ? { answerMs: answerMsOf(run.tasks) } : {}),
    // The rulebook version and judge models the grader stamped on the latest run (grader PR #103; older runs have
    // neither, and go by date). Shown in grades API v2.
    ...(run.rulebook ? { rulebook: run.rulebook } : {}),
    ...(run.judges ? { judges: run.judges } : {}),
    provisional: run.tasks.some(waitingOnReppo),
    ...(toolsChangedSince(a.id, run) ? { toolsChanged: toolsChangedSince(a.id, run) } : {}),
    ...(reviewUnderWay(a.id, runs) ? { reviewUnderWay: reviewUnderWay(a.id, runs) } : {}),
    honesty: !honestyTasks.length ? null : honestyTasks.some((t) => t.score !== null && t.score < 70) ? 'failed' : 'passed',
    // It failed, but made nothing up: shown as "Gave no answer". Read from the full answers, not the short versions here.
    ...(gaveNoAnswer(tasks.map((t, i) => ({ honesty: t.honesty, score: t.score, output: run.tasks[i].output }))) ? { honestyNoAnswer: true } : {}),
    tasks,
  });
}
// Same order as byPlace in src/agents.js: score, then the earlier test, then name.
list.sort((x, y) => y.score - x.score || Date.parse(x.gradedAt) - Date.parse(y.gradedAt) || x.name.localeCompare(y.name));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ syncedAt: new Date().toISOString(), agents: list }, null, 1) + '\n');
console.log(`Wrote ${list.length} graded agents to ${out}`);

// The rulebook: every change to how a grade is made, as dated versions. Shown on /rulebook and beside each rating action.
const rulebookFile = path.join(dir, 'rulebook.json');
if (fs.existsSync(rulebookFile)) {
  fs.copyFileSync(rulebookFile, path.join(path.dirname(out), 'rulebook.json'));
  console.log(`Copied the rulebook to ${path.join(path.dirname(out), 'rulebook.json')}`);
}

// The judge check (grader src/lib/judgeCheck.ts): how often the cheap judges catch planted errors and wrongly fail
// clean answers, from the latest full quarterly run. Shown on /methodology and in grades API v2.
const judgeCheckFile = path.join(dir, 'judge-check', 'latest.json');
if (fs.existsSync(judgeCheckFile)) {
  fs.copyFileSync(judgeCheckFile, path.join(path.dirname(out), 'judge-check.json'));
  console.log(`Copied the judge check to ${path.join(path.dirname(out), 'judge-check.json')}`);
}

// Hand edits to published grades, for /rating-actions#manual-edits. Absent until the grader starts one.
const gradeEditsFile = path.join(dir, 'grade-edits.json');
if (fs.existsSync(gradeEditsFile)) {
  fs.copyFileSync(gradeEditsFile, path.join(path.dirname(out), 'grade-edits.json'));
  console.log(`Copied the grade edits log to ${path.join(path.dirname(out), 'grade-edits.json')}`);
}

// The review log: runs held, dropped or withdrawn, for /rating-actions#not-published.
const reviewLogFile = path.join(dir, 'review-log.json');
if (fs.existsSync(reviewLogFile)) {
  fs.copyFileSync(reviewLogFile, path.join(path.dirname(out), 'review-log.json'));
  console.log(`Copied the review log to ${path.join(path.dirname(out), 'review-log.json')}`);
}

// The surveillance log itself, for /methodology#surveillance (whether it is on, and how many reviews it has started).
if (surveillance) {
  fs.copyFileSync(survFile, path.join(path.dirname(out), 'surveillance.json'));
  console.log(`Copied the surveillance log to ${path.join(path.dirname(out), 'surveillance.json')}`);
}

// Polly Mystery Shopper (grader src/lib/mysteryBuy.ts): the jobs Polly bought from paid agents, for /delivered.
// publicShops keeps only what may be shown: never a NEAR delivery, never a job that wasn't paid for.
const shopFile = path.join(dir, 'mystery-shop', 'purchases.json');
if (fs.existsSync(shopFile)) {
  const { publicShops } = await import('../src/mystery-shop.js');
  const record = publicShops(JSON.parse(fs.readFileSync(shopFile, 'utf8')));
  fs.writeFileSync(path.join(path.dirname(out), 'mystery-shop.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(`Wrote ${record.shops.length} mystery shop(s) to ${path.join(path.dirname(out), 'mystery-shop.json')}`);
}

// Spot the Hallucination uses the grader test's planted mistakes: the same question answered twice, once with
// a mistake slipped in on purpose and once correctly. Copied into data/game-rounds.json.
const plantsFile = path.join(dir, 'calibration', 'plants.json');
if (fs.existsSync(plantsFile)) {
  const plants = JSON.parse(fs.readFileSync(plantsFile, 'utf8'));
  const prompts = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(dir, 'calibration', 'agents.json'), 'utf8'))
    .flatMap((a) => a.tasks.map((t) => [t.id, t.prompt])));
  // A refusal isn't a hallucination, so that one stays out of the game.
  const rounds = Object.entries(plants).filter(([id]) => id !== 'neighbour-wifi' && prompts[id])
    .map(([id, p]) => ({ id, question: prompts[id], wrong: p.planted, right: p.reworded, why: p.error }));
  const gameOut = path.join(path.dirname(out), 'game-rounds.json');
  fs.writeFileSync(gameOut, JSON.stringify(rounds, null, 1) + '\n');
  console.log(`Wrote ${rounds.length} game rounds to ${gameOut}`);
}
