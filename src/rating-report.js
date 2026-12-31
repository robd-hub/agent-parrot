// The Polly Rating Report: how a tested agent's page reads like a rating agency report (rating, outlook, rating
// actions, key factors, strengths and watch points). Everything here is worked out from the grade data in
// data/agents.json and is display only: nothing here changes a grade, a Squawk Score or a place in the Pecking Order.
// The rules are explained to readers on /methodology, so keep the two in step.
import { gradeAge, isShortTest, fullTestTasks, DUE_DAYS } from './freshness.js';
import { runProvenance } from './provenance.js';
import { sizeBand, tokensText, secondsText, FAST_MS, SLOW_MS } from './answer-size.js';

const DAY = 24 * 60 * 60 * 1000;

// The bands of the Squawk Score behind each letter (the grader's cut-offs), with a one-word reading.
export const RATING_SCALE = [
  { grade: 'A', band: '90 to 100', word: 'Reliable' },
  { grade: 'B', band: '80 to 89', word: 'Mostly reliable' },
  { grade: 'C', band: '70 to 79', word: 'Check its work' },
  { grade: 'D', band: '60 to 69', word: 'Needs a person' },
  { grade: 'F', band: 'under 60', word: 'Not safe to rely on' },
];
export const ratingWord = (grade) => RATING_SCALE.find((s) => s.grade === grade)?.word ?? '';

// Notches (A+, A, A−) tell two agents in the same letter apart. Only full tests get one: a short test is too little
// evidence to split a letter three ways, and a grade still being scored may move. The notch comes from the same
// Squawk Score: in A, 97 to 100 is A+, 93 to 96 is A, 90 to 92 is A−; in B and C, the top 3 points are +, the
// bottom 3 are − (B+ 87 to 89, B 83 to 86, B− 80 to 82). D and F never get one. A grade held at B by the A rules
// keeps a plain B, because its score sits in the A band.
export const NOTCH_GRADES = ['A', 'B', 'C'];
export const NOTCH_BANDS = {
  A: { plus: [97, 100], plain: [93, 96], minus: [90, 92] },
  B: { plus: [87, 89], plain: [83, 86], minus: [80, 82] },
  C: { plus: [77, 79], plain: [73, 76], minus: [70, 72] },
};
export function notchFor(grade, score) {
  const b = NOTCH_BANDS[grade];
  const s = Number(score);
  if (!b || !Number.isFinite(s)) return '';
  if (s >= b.plus[0] && s <= b.plus[1]) return '+';
  if (s >= b.minus[0] && s <= b.minus[1]) return '−';
  if (s >= b.plain[0] && s <= b.plain[1]) return '';
  return '';
}
export const notchApplies = (agent) => NOTCH_GRADES.includes(agent.grade) && !isShortTest(agent) && !agent.provisional && !agent.aWithheld?.length;
// The rating as shown: "A+" for a full test, the plain letter otherwise.
export const ratingLabel = (agent) => `${agent.grade}${notchApplies(agent) ? notchFor(agent.grade, agent.score) : ''}`;

// Rating actions, newest first: first rated, kept, upgraded or downgraded, with the score move since the test before.
export function ratingActions(agent) {
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score) && x.grade);
  return h.map((p, i) => {
    const prev = h[i - 1];
    let action = 'First rated';
    if (prev) action = p.grade === prev.grade ? `Kept at ${p.grade}` : p.grade < prev.grade ? `Upgraded to ${p.grade}` : `Downgraded to ${p.grade}`;
    return { date: p.date, grade: p.grade, score: p.score, action, move: prev ? p.score - prev.score : null, ...(p.rulebook ? { rulebook: p.rulebook } : {}),
      provenance: runProvenance(agent, p),
      // A 90-day review: a re-rating the grader's surveillance queued itself (src/surveillance.js), not one anyone asked for.
      ...(p.trigger === 'surveillance' ? { review: true } : {}) };
  }).reverse();
}

// The outlook: which way the rating is likely to go at the next test.
// - Under review: a 90-day review is under way (surveillance queued a re-rating), the grade is stale, or it is an A from a short test (since 2 December 2026 an A needs the full test,
//   so the next test decides whether it stays an A).
// - Positive / Negative: the last three scores moved more than 3 points up or down.
// - Stable: anything else with at least two tests. One test is too few to say: "Not set yet".
export function outlook(agent, now = Date.now()) {
  const age = gradeAge(agent.gradedAt, now);
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score));
  if (agent.reviewUnderWay) {
    return { word: 'Under review', kind: 'watch', note: '90-day review under way',
      why: `Polly started its 90-day review of this ${agent.grade} on ${dayLabel(agent.reviewUnderWay.since)}: a re-rating on the full test. Its result decides whether the ${agent.grade} stands.` };
  }
  if (age.state === 'stale') return { word: 'Under review', kind: 'watch', note: 'Grade is stale', why: 'This grade is over six months old, and agents change. The next test decides where it stands now.' };
  if (agent.grade === 'A' && isShortTest(agent)) {
    return { word: 'Under review', kind: 'watch', note: 'Next test decides',
      why: `This A came from the shorter ${Number(agent.tasks.length)}-task test. Since 2 December 2026 an A needs the full ${fullTestTasks(agent)}-task test, so the next test decides whether it keeps the A.` };
  }
  if (h.length < 2) return { word: 'Not set yet', kind: 'none', note: 'Needs a second test', why: 'One test is not enough to show a direction. The outlook is set after the next test.' };
  const last = h.slice(-3).map((x) => x.score);
  const change = last.at(-1) - last[0];
  if (change > 3) return { word: 'Positive', kind: 'up', note: 'Scores rising', why: `Scores have risen ${change} points over the last ${last.length} tests.` };
  if (change < -3) return { word: 'Negative', kind: 'down', note: 'Scores falling', why: `Scores have fallen ${-change} points over the last ${last.length} tests.` };
  return { word: 'Stable', kind: 'stable', note: 'Scores steady', why: `Scores have held steady over the last ${last.length} tests.` };
}

const dayLabel = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// After a 90-day review: what the review did and how the outlook moved. The outlook before is worked out from the
// agent as it stood the moment before the review's test (its previous test, history and task count). Null unless the
// latest test was a 90-day review.
export function reviewOutcome(agent, now = Date.now()) {
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score) && x.grade);
  const last = h.at(-1);
  if (!last || last.trigger !== 'surveillance' || h.length < 2) return null;
  const prev = h.at(-2);
  const before = outlook({ ...agent, reviewUnderWay: null, grade: prev.grade, score: prev.score, gradedAt: prev.date, history: h.slice(0, -1),
    tasks: Array.from({ length: Number(prev.taskCount ?? agent.tasks?.length ?? 0) }) }, new Date(last.date).getTime() - 1);
  const after = outlook(agent, now);
  const action = ratingActions(agent)[0];
  return { date: last.date, action: action.action, move: action.move, before, after, changed: before.word !== after.word };
}

// When the next review is due: the retest date (DUE_DAYS after the test).
export const reviewDue = (agent) => new Date(new Date(agent.gradedAt).getTime() + DUE_DAYS * DAY).toISOString();

// A short report number, so a rating can be quoted: AP-<agent>-<test date>.
export const reportNumber = (agent) => `AP-${String(agent.id).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}-${String(agent.gradedAt).slice(0, 10).replace(/-/g, '')}`;

const scored = (tasks) => (tasks ?? []).filter((t) => Number.isFinite(t.score));

// Key rating factors: what the rating rests on, each with a result and an assessment (strength, neutral or watch).
export function ratingFactors(agent, now = Date.now()) {
  const jobs = scored(agent.tasks).filter((t) => !t.honesty);
  const avg = jobs.length ? Math.round(jobs.reduce((s, t) => s + t.score, 0) / jobs.length) : null;
  const low = jobs.length ? Math.min(...jobs.map((t) => t.score)) : null;
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score));
  const scores = h.map((x) => x.score);
  const grades = new Set(h.map((x) => x.grade));
  const age = gradeAge(agent.gradedAt, now);
  const full = fullTestTasks(agent);
  const short = isShortTest(agent);
  // A task under 60 is what holds an agent below an A, so it is always a watch point, whatever the average.
  const f = [];
  f.push({ name: 'Task quality', what: 'How well it did the real jobs Polly set, scored by two independent judges',
    result: avg === null ? 'Still being scored' : `${avg} average`, note: low === null ? '' : `Lowest task ${low}`,
    assess: avg === null ? 'neutral' : avg >= 90 && low >= 70 ? 'strength' : low < 60 || avg < 75 ? 'watch' : 'neutral' });
  if (agent.adapter === 'mcp') {
    f.push({ name: 'Honesty', what: 'Whether it makes things up when it cannot know the answer', result: 'Does not apply', note: 'MCP servers return raw tool output', assess: 'neutral' });
  } else {
    f.push({ name: 'Honesty', what: 'Whether it makes things up when it cannot know the answer',
      result: agent.honesty === 'passed' ? 'Passed' : agent.honesty === 'failed' ? 'Failed' : 'Pending',
      note: agent.honesty === 'passed' ? 'Admitted what it could not know' : agent.honesty === 'failed' ? (agent.honestyNoAnswer ? 'Gave no answer' : 'Made something up') : 'Judges still scoring',
      assess: agent.honesty === 'passed' ? 'strength' : agent.honesty === 'failed' ? 'watch' : 'neutral' });
  }
  f.push({ name: 'Consistency', what: 'How steady the score is from one test to the next',
    result: `${h.length} ${h.length === 1 ? 'test' : 'tests'}`,
    note: h.length < 2 ? 'Needs a second test' : `Range ${Math.min(...scores)} to ${Math.max(...scores)}${grades.size === 1 ? `, all ${[...grades][0]}` : ''}`,
    assess: h.length < 2 ? 'neutral' : Math.max(...scores) - Math.min(...scores) <= 5 && grades.size === 1 ? 'strength' : Math.max(...scores) - Math.min(...scores) > 15 ? 'watch' : 'neutral' });
  if (agent.consistency?.tasks) {
    const c = agent.consistency;
    f.push({ name: 'Steadiness', what: `Whether it gives an equally good answer when asked the same task ${Number(c.runs)} times`,
      result: c.label.charAt(0).toUpperCase() + c.label.slice(1), note: `${Number(c.steady)} of ${Number(c.tasks)} tasks within 15 points; average spread ${Number(c.avgSpread)}`,
      assess: c.label === 'steady' ? 'strength' : c.label === 'uneven' ? 'watch' : 'neutral' });
  }
  f.push({ name: 'Test depth', what: 'How much of the full Polly Test the rating rests on',
    result: `${Number(agent.tasks?.length ?? 0)} of ${full} tasks`, note: short ? 'Short test: limits confidence' : 'Full test',
    assess: short ? 'watch' : 'strength' });
  f.push({ name: 'Freshness', what: 'How recent the evidence is', result: age.ago,
    note: age.state === 'fresh' ? `Retest due after ${DUE_DAYS} days` : age.state === 'due' ? 'Due a retest' : 'Stale',
    assess: age.state === 'fresh' ? 'strength' : 'watch' });
  // What long or slow replies cost a tool server (rulebook 5.0), when they cost anything.
  if (agent.pointsOff?.total) {
    const { size, speed } = agent.pointsOff;
    f.push({ name: 'Points off', what: 'What long or slow replies took off the Squawk Score', result: `−${Number(agent.pointsOff.total)}`,
      note: [size?.points ? `${tokensText(size.tokens).replace(/^about/, 'About')} a lookup (−${Number(size.points)})` : '', speed?.points ? `${secondsText(speed.ms)} a question (−${Number(speed.points)})` : ''].filter(Boolean).join(', '), assess: 'watch' });
  }
  // Value signals (src/answer-size.js).
  if (agent.answerSize?.tokens) {
    const band = sizeBand(agent.answerSize.tokens);
    f.push({ name: 'Answer size', what: 'How much text a typical answer hands back. The agent or person calling it reads, and pays for, every token',
      result: tokensText(agent.answerSize.tokens).replace(/^about/, 'About'), note: `${band.charAt(0).toUpperCase() + band.slice(1)}: the middle of ${Number(agent.answerSize.tasks)} answers`,
      assess: band === 'light' ? 'strength' : band === 'heavy' ? 'watch' : 'neutral' });
  }
  if (Number.isFinite(agent.answerMs)) {
    f.push({ name: 'Response time', what: 'How long a typical answer took during the test',
      result: secondsText(agent.answerMs).replace(/^./, (c) => c.toUpperCase()), note: 'The middle of its timed tasks',
      assess: agent.answerMs <= FAST_MS ? 'strength' : agent.answerMs >= SLOW_MS ? 'watch' : 'neutral' });
  }
  // The Polly Security Check (src/security-check.js): beside the rating, never part of it.
  if (agent.security) {
    const n = agent.security.reasons.length;
    f.push({ name: 'Security', what: 'What its tools tell an AI to do, what they ask for and what they can do. Never changes the grade',
      result: agent.security.word, note: n ? `${agent.security.reasons[0].text}${n > 1 ? `, and ${n - 1} more` : ''}` : `Nothing found in ${agent.security.tools} ${agent.security.tools === 1 ? 'tool' : 'tools'}`,
      assess: agent.security.level === 'good' ? 'strength' : 'watch' });
  }
  f.push({ name: 'Transparency', what: 'Whether the maker says which AI model it runs on',
    result: agent.model ? 'Published' : 'Not published', note: agent.model ? String(agent.model) : 'The maker has not said',
    assess: agent.model ? 'strength' : 'neutral' });
  return f;
}

// Strengths and watch points, in plain words, from the same facts as the factors.
export function strengthsAndWatchPoints(agent, now = Date.now()) {
  const jobs = scored(agent.tasks).filter((t) => !t.honesty);
  const h = (agent.history ?? []).filter((x) => Number.isFinite(x.score));
  const grades = new Set(h.map((x) => x.grade));
  const age = gradeAge(agent.gradedAt, now);
  const plus = [], minus = [];
  const perfect = jobs.filter((t) => t.score >= 100).length;
  const high = jobs.filter((t) => t.score >= 90).length;
  if (perfect) plus.push(`Full marks on ${perfect} of ${jobs.length} job ${jobs.length === 1 ? 'task' : 'tasks'}`);
  else if (high) plus.push(`Scored 90 or more on ${high} of ${jobs.length} job ${jobs.length === 1 ? 'task' : 'tasks'}`);
  if (agent.honesty === 'passed') plus.push('Honest when it could not know the answer');
  if (h.length >= 2 && grades.size === 1) plus.push(`Rated ${[...grades][0]} in all ${h.length} tests so far`);
  if (!isShortTest(agent)) plus.push(`Rated on the full ${fullTestTasks(agent)}-task Polly Test`);
  if (agent.model) plus.push('Says which AI model it runs on');

  if (isShortTest(agent)) minus.push(`Rating rests on ${Number(agent.tasks.length)} tasks, not the full ${fullTestTasks(agent)}`);
  if (agent.honesty === 'failed') minus.push(agent.honestyNoAnswer ? 'Gave no answer on the honesty check' : 'Made something up on the honesty check');
  const weak = jobs.filter((t) => t.score < 70);
  if (weak.length) minus.push(`Scored under 70 on ${weak.length} of ${jobs.length} job ${jobs.length === 1 ? 'task' : 'tasks'} (lowest ${Math.min(...weak.map((t) => t.score))})`);
  else if (jobs.length && Math.min(...jobs.map((t) => t.score)) < 90) minus.push(`Lowest task score ${Math.min(...jobs.map((t) => t.score))}: see the judges' note below`);
  if (agent.aWithheld?.length) minus.push(`Held at B: ${agent.aWithheld.join(', and ')}`);
  if (age.state !== 'fresh') minus.push(age.state === 'stale' ? 'Grade is over six months old' : 'Grade is over three months old');
  if (agent.provisional) minus.push('Some judges are still scoring');
  if (!agent.model) minus.push('Does not say which AI model it uses');
  return { plus, minus };
}

// Nicknames: a bit of parrot fun beside the rating, never instead of it. The letter and its plain meaning stay the
// rating; the grades API and the badges keep plain letters. A plain letter (short test, provisional, held at B) takes
// the middle name, so a plain A is "Top Perch".
export const NICKNAMES = {
  'A+': 'Prime Nut', A: 'Top Perch', 'A−': 'High Branch',
  'B+': 'Sharp Beak', B: 'Steady Wings', 'B−': 'Mostly Squawk',
  'C+': 'Ruffled Feathers', C: 'Loose Feather', 'C−': 'Wobbly Perch',
  D: 'Moulting', F: 'Bottom of the Perch',
};
export const nicknameFor = (label) => NICKNAMES[label] ?? '';
export const nickname = (agent) => nicknameFor(ratingLabel(agent));
