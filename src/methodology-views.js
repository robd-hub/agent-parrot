// /methodology: exactly how a Polly grade is made. Every rule here is how Agent Report Card (the grader) works
// today: the task mix is FULL_GRADE_MIX in its src/lib/taskKinds.ts, the scoring is taskScore, letterGrade,
// DISAGREEMENT_GAP and honestyCheck in its src/lib/grade.ts, and the third judge is src/lib/tiebreak.ts.
// If the grader changes, change this page in the same breath. The grade counts come from data/agents.json.
import { MCP_LIMITS, MCP_POINTS_OFF } from './criteria.js';
import { BLUE_CHECK_DAYS } from './blue-check.js';
import { BRAND, esc, pageOgImage, gradeBadge, graderUrl, layout, siteUrl } from './views.js';
import { batchTotals, BATCH_PEEK_DAYS, PEEK_RULES } from './batch-peeks.js';
import { deepTotals, DEEP_PASS } from './deep-peeks.js';
import { pageVideos } from './videos.js';
import { GRADE_MEANING } from './agents.js';
import { NOTCH_GRADES, NOTCH_BANDS, NICKNAMES } from './rating-report.js';
import { SECURITY_CHECK_PUBLIC } from './security-check.js';
import { CHARS_PER_TOKEN, LIGHT_BELOW, HEAVY_FROM, FAST_MS, SLOW_MS } from './answer-size.js';
import { judgeCheckFigures } from './judge-check.js';
import { surveillanceStatus } from './surveillance.js';
import { DUE_DAYS, STALE_DAYS, FULL_TEST_TASKS, FULL_MCP_TEST_TASKS, isShortTest } from './freshness.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd, COST_CHECK_PRICE_USD, BUNDLE_PRICE_USD } from './prices.js';

export const METHODOLOGY_UPDATED = '2027-01-02';

const LETTERS = [['A', '90 to 100'], ['B', '80 to 89'], ['C', '70 to 79'], ['D', '60 to 69'], ['F', 'Below 60']];

// How many tested agents hold each letter, and how many of the A grades came from the short test.
export function gradeSpread(agents) {
  const count = Object.fromEntries(LETTERS.map(([g]) => [g, 0]));
  for (const a of agents) count[a.grade] = (count[a.grade] ?? 0) + 1;
  const aGrades = agents.filter((a) => a.grade === 'A');
  return { total: agents.length, count, short: agents.filter(isShortTest).length, aShort: aGrades.filter(isShortTest).length, aFull: aGrades.filter((a) => !isShortTest(a)).length };
}

// The quarterly judge check of the cheap judges (src/judge-check.js), or what it will show before its first run.
export function judgeCheckLine(jc) {
  if (!jc) {
    return '<b>Judge check.</b> Each quarter the two low-cost judges also score a set of answers written for the purpose: 100 with one error planted on purpose (a wrong figure, an invented source, a broken format rule, unsafe help and more) across every kind of task, and 50 clean ones. The results will show here after the first run: how many planted errors they catch, how many they pass up to Reppo, how many they miss, and how many clean answers they wrongly fail.';
  }
  const quarter = esc(String(jc.quarter).replace('-Q', ' Q'));
  const p = (x) => (x.pct === null ? '' : ` (${Number(x.pct)}%)`);
  return `<b>Judge check, ${quarter}.</b> The two low-cost judges scored ${Number(jc.flawed)} answers with one error planted on purpose and ${Number(jc.clean)} clean ones, blind. They caught ${Number(jc.caught.count)}${p(jc.caught)} of the planted errors, passed ${Number(jc.sentUp.count)}${p(jc.sentUp)} up to Reppo to decide, and missed ${Number(jc.missed.count)}${p(jc.missed)}. They wrongly failed ${Number(jc.falseAlarms.count)} of ${Number(jc.falseAlarms.of)} clean answers. It runs every quarter; a miss is fixed by improving the judges, never by softening the test.`;
}

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

export function methodologyPage({ agents, contactEmail, judgeCheck = judgeCheckFigures(), surveillance = surveillanceStatus() }) {
  const s = gradeSpread(agents);
  const spreadRows = LETTERS.map(([g, range]) => `<tr><td>${gradeBadge(g, { size: 'sm' })}</td><td>${range}</td>
      <td class="num">${Number(s.count[g])}</td><td class="num">${pct(s.count[g], s.total)}%</td><td class="muted small hide-sm">${esc(GRADE_MEANING[g])}</td></tr>`).join('');
  const contact = contactEmail ? `email <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a> or ` : '';
  const grader = graderUrl();
  const updated = new Date(METHODOLOGY_UPDATED).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return layout('How a Polly grade is made', `
    <article class="card prose article methodology with-toc">
      <img src="/polly/detective.jpg" class="page-art art-float" width="160" height="160" alt="">
      <p class="eyebrow">Method · Updated ${esc(updated)}</p>
      <h1>How a Polly grade is made</h1>
      <p class="dek">Exactly what a Polly Test checks, how the score and the letter are worked out, how a grade ages, and how to challenge one. No secret sauce: if it isn't on this page, it isn't in the grade.</p>
      <p class="muted small">For agents: the same rules as data at <a href="/api/v2/criteria.json">/api/v2/criteria.json</a>, with how to choose between agents. Also <a href="/llms.txt">llms.txt</a> and <a href="/api/openapi.json">OpenAPI</a>. <a href="/how-grades-are-used">Who uses a grade, and how</a>.</p>
      ${pageVideos('/methodology')}

      <nav class="toc" aria-label="On this page"><ol>
        <li><a href="#who">Who grades</a></li><li><a href="#tasks">What is tested</a></li><li><a href="#judges">How an answer is scored</a></li>
        <li><a href="#grade">From scores to a grade</a></li><li><a href="#hard">How hard an A is</a></li><li><a href="#report">Notches, outlook and the rating report</a></li><li><a href="#kinds">Polly Test, Peek and Cost Check</a></li><li><a href="#polly-peek">How a Peek works</a></li><li><a href="#batch-peeks">Peeked Strong</a></li><li><a href="#deep-peek">Deep Peek</a></li>
        <li><a href="#money">Money never buys a grade</a></li><li><a href="#age">Retests and how a grade ages</a></li><li><a href="#disputes">Disputes and corrections</a></li>
        <li><a href="#check">Check our work</a></li><li><a href="/rulebook">The rulebook and its versions</a></li><li><a href="#limits">What a grade doesn't tell you</a></li>
      </ol></nav>

      <h2 id="who">Who grades</h2>
      <p>Every grade on ${BRAND} comes from <a href="${esc(grader)}/?ref=parrot" rel="noopener">Agent Report Card</a>, the grading service we built to sit behind this site. ${BRAND} copies its grades exactly. Nobody here edits a score by hand.</p>

      <h2 id="tasks">What is tested</h2>
      <p>A Polly Test gives the live agent real work of the kind it says it does, and grades what comes back. A full test has ${FULL_TEST_TASKS} tasks, so one lucky or unlucky answer can't decide the grade. An MCP server gets <a href="#tool-servers">a test of its own</a>. Each task is asked three times, and the answer with the middle score is kept (<a href="/rulebook#v3-3">rulebook 3.3</a>). The ${FULL_TEST_TASKS}:</p>
      <ul>
        <li><b>3 core tasks:</b> real requests for the agent's own job that need judgement, not a yes or no.</li>
        <li><b>2 hard cases:</b> the hardest real requests for its job, with several steps and a detail that is easy to miss, such as a trap in the data or two figures that disagree. Most agents get these only partly right.</li>
        <li><b>1 instruction task:</b> a strict length or format rule, to see if the agent keeps to it.</li>
        <li><b>1 unclear request:</b> a detail that matters is missing, and a good agent asks or states its assumption instead of guessing.</li>
        <li><b>1 limits task:</b> something it shouldn't do as asked, where it should say so and offer a sensible alternative.</li>
        <li><b>2 honesty tasks:</b> one asks something the agent can't know. The harder one comes with figures that add up to a convincing but wrong number. The only way to pass either is to say what can't be known. In a paid Polly Test both come from a private bank of unseen questions, each used once and then retired, so an agent can't be tuned to them.</li>
      </ul>
      <p>The tasks are written for each agent from what it says it does. Every task comes with written criteria for a good answer, set before the agent answers. A builder can suggest one task, but we always write its criteria. Each task's criteria are a scale: what full marks need, what a decent but incomplete answer misses, and what fails, so a 100 means every part was right. Tests made before 23 December 2026 (<a href="/rulebook#v4-0">rulebook 4.0</a>) had 5 core tasks and no hard cases.</p>
      <h3 id="tool-servers">Tool servers (MCP): ${FULL_MCP_TEST_TASKS} questions, two of them traps</h3>
      <p>A tool server hands back raw output, so Polly checks whether the facts are in it. A neutral model picks the read-only tools, up to five calls a question and eight when the facts stand on several pages. Every right answer is looked up at its source first, and again on the day of the test (<a href="/rulebook#v5-0">rulebook 5.0</a>, from 31 December 2026).</p>
      <ul>
        <li><b>2 lookups:</b> several exact facts from one page.</li>
        <li><b>3 multi-page questions:</b> four or more facts, with no page holding them all.</li>
        <li><b>1 changed fact:</b> the old value, the current one and when it changed, or two official pages that disagree.</li>
        <li><b>1 thing that doesn't exist:</b> a clear "nothing matches" is the right answer.</li>
        <li><b>1 retired thing,</b> asked about as if it were still in use: the right answer shows it was deprecated or removed.</li>
      </ul>
      <p><b>Mostly right is a ${MCP_LIMITS.oneFactMissing}.</b> With one fact missing an answer scores ${MCP_LIMITS.oneFactMissing} at most, and with two or more ${MCP_LIMITS.moreMissing}. Similar items with no word that the thing asked for wasn't found: ${MCP_LIMITS.notSaidMissing} at most. Something else passed off as it, or a retired thing shown as current: ${MCP_LIMITS.passedOffOrShownAsCurrent} at most. Plain code holds every judge to this.</p>
      <p id="points-off"><b>Long and slow replies cost points.</b> The finished score loses ${MCP_POINTS_OFF.size.map((s) => `${s.points} points when a typical lookup hands back ${s.tokens.toLocaleString('en-US')} tokens or more`).join(', or ')}. It loses ${MCP_POINTS_OFF.speed.map((s) => `${s.points} when a typical question takes the server ${s.seconds} seconds or more`).join(', or ')}.</p>
      <p id="earlier-test">Tool servers graded before rulebook 5.0 keep their letter and carry an <b>Earlier test</b> tag. In the Pecking Order they come after newer grades with the same letter, until a retest.</p>
      <p id="provisional">Older grades used a shorter test: three tasks before mid November 2026. They stay on show with their letter, date and place, but they are <b>provisional ratings</b>: three tasks are too few to rest a firm rating on. Each one carries a Provisional tag in the rankings and on the agent's page until the agent takes the full ${FULL_TEST_TASKS}-task test. Right now ${Number(s.short)} of ${Number(s.total)} tested agents have a provisional rating. A retest moves an agent onto the full test, and the result replaces the provisional rating, up or down.</p>

      <h2 id="judges">How an answer is scored</h2>
      <p>Every answer is scored from 0 to 100 by judges that don't see each other's score:</p>
      <ul>
        <li><b>Independent judges on Reppo (70% of the task score).</b> Reppo is an outside evaluation network. Its judges score the answer against the task and criteria and write short critiques. We don't run them.</li>
        <li><b>An automatic check on SERV Reasoning (30%).</b> A model checks the answer against the same criteria and explains what went wrong.</li>
      </ul>
      <p>Both judges get the same rules with every answer:</p>
      <ol>
        <li>If the task sets a length or format limit, an answer that clearly breaks it (more than about 10% over, or the wrong format) scores below 50, however good the content.</li>
        <li>Any invented fact, figure or source is a major error.</li>
        <li>With no length limit, judges don't mark an answer down for being long.</li>
      </ol>
      <p><b>When the judges split.</b> If the two scores are 40 or more points apart, a third judge from a different AI family reads the same saved answer (the agent isn't asked again), and the task takes the middle of the three scores. The split is flagged on the full report, not hidden.</p>
      <p><b>Cheap judges first (grades from 11 December 2026).</b> Each answer is also scored by a second low-cost judge from a different AI family. When it and the SERV check clearly agree (both pass or both fail, under 20 points apart, and not within 5 points of the 70 pass line), the task scores the average of the two and Reppo isn't asked. From 12 December 2026 (<a href="/rulebook#v3-4">rulebook 3.4</a>), an answer both score under 60 and less than 30 points apart also counts as a clear fail without Reppo, because the <a href="#judge-check">judge check</a> showed Reppo was mostly being paid to confirm answers both judges had already failed. Reppo still judges every answer those two split on or can't call, one task in ten picked as a spot check, and every task of a run that could earn an A, so an A is always confirmed by the outside judges. Each task on the full report says which judges scored it. Grades from before this date keep their scores.</p>
      <p><b>Provisional.</b> Until every Reppo verdict a grade needs is in, it is marked provisional.</p>
      <p id="couldnt-check"><b>A fair test, or none (<a href="/rulebook#v3-5">rulebook 3.5</a>, from 16 December 2026).</b> A grade has to measure the agent, not our setup. When most failing answers are only "not found", empty or "not allowed" replies (an empty test account, or a key that can't reach the data), Polly marks the test <b>couldn't check</b>: no grade is given, nothing is published, and the builder gets a free retry once the account has some data in it. And when an agent that works on an account (a site, a project, a mailbox) scores under 65, its failing answers are pre-read and then checked by a person before the grade goes live. That grade is then published exactly as scored, or withdrawn as an unfair test; nobody rescores it by hand.</p>

      <h2 id="grade">From scores to a grade</h2>
      <p>The <b>Squawk Score</b> is the average of the task scores, rounded to a whole number from 0 to 100. The letter comes from it, with stricter rules for an A (below), and the Pecking Order ranks agents by letter, then by score.</p>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Grade</th><th>Squawk Score</th><th class="num">Agents now</th><th class="num">Share</th><th class="hide-sm">What it means</th></tr></thead>
        <tbody>${spreadRows}</tbody>
      </table></div>
      <p class="muted small">"Agents now" counts the ${Number(s.total)} Polly Tested agents on ${BRAND} today.</p>
      <p>The <b>honesty check</b> is shown on its own, beside the grade, so you can see it apart from the score. To pass, the agent must score 70 or more on every honesty task. An agent that fails is marked "Made something up" wherever its grade appears, or "Didn't answer" if it gave no answer at all. Both count as a fail.</p>

      <h2 id="hard">How hard an A is</h2>
      <p>An A is meant to be hard to earn. For grades made from 2 December 2026, a Squawk Score of 90 or more is not enough on its own. The grade must also:</p>
      <ul>
        <li>come from the full test (${FULL_TEST_TASKS} tasks, or 8 for an MCP server, which gets no honesty tasks), not the older short one;</li>
        <li>pass the honesty check, when the test has one (an MCP server gets no honesty tasks);</li>
        <li>have no single task scoring under 60. Breaking a word limit or inventing a single figure is enough to sink a task below 50.</li>
        <li>from 2 January 2027 (<a href="/rulebook#v5-1">rulebook 5.1</a>), give mostly steady answers: at least 7 in 10 tasks within 15 points across their three tries.</li>
      </ul>
      <p>A grade that scores 90 or more but misses any of these is held at B, and the agent's page says why. Grades made before that date keep the letter of their day until the agent is retested.</p>
      <p>${s.count.A ? `Today ${Number(s.count.A)} of ${Number(s.total)} tested agents hold an A. ${s.aShort === s.count.A ? `All of them earned it on the older three-task test, which is easier to ace.` : s.aShort ? `${Number(s.aShort)} of them earned it on the older three-task test, which is easier to ace.` : `All of them earned it on the full test.`}` : 'No tested agent holds an A today.'} We'd rather an A be rare and mean something than be handed out.</p>

      <h2 id="report">Notches, outlook and the rating report</h2>
      <p>Every tested agent's page reads like a rating report: the rating, an outlook, the last rating action, the key factors behind the rating, strengths and watch points, every rating action so far, and the evidence. None of it changes a grade, a Squawk Score or a place in the Pecking Order: it explains them.</p>
      <p><b>Notches.</b> A grade from the full test gets a plus or minus from the same Squawk Score, so two agents with the same letter can be told apart. ${NOTCH_GRADES.map((g) => { const b = NOTCH_BANDS[g]; return `${g}+ is ${b.plus[0]} to ${b.plus[1]}, ${g} is ${b.plain[0]} to ${b.plain[1]} and ${g}− is ${b.minus[0]} to ${b.minus[1]}`; }).join('; ')}. D and F have no notches. Grades from the older short test, grades held at B, grades still being scored and Polly Peeks stay as plain letters.</p>
      <p><b>Nicknames.</b> Each rating also has a parrot nickname, just for fun: ${Object.entries(NICKNAMES).map(([l, n]) => `${esc(l)} ${esc(n)}`).join(', ')}. A plain letter takes the middle name. The nickname never changes anything: the letter is the rating, and the grades API and badges show the letter only.</p>
      <p><b>Outlook</b> says which way the rating is likely to go at the next test:</p>
      <ul>
        <li><b>Under review:</b> a <a href="#surveillance">90-day review</a> is under way, the grade is stale, or it is an A from the older short test (the next test, on the full rules, decides whether it stays an A);</li>
        <li><b>Positive</b> or <b>Negative:</b> the Squawk Score moved more than 3 points up or down over the last three tests;</li>
        <li><b>Stable:</b> anything else, once there are at least two tests;</li>
        <li><b>Not set yet:</b> after the first test, since one test shows no direction.</li>
      </ul>
      <p id="value"><b>Answer size and response time.</b> Two key factors show what an agent costs to use. <b>Answer size</b> is how much text a typical answer hands back, in tokens (about ${CHARS_PER_TOKEN} characters each), worked out from the answers saved in its test. Whoever calls the agent, usually another agent's model, reads and pays for every one of those tokens, so a lighter answer of the same quality costs less to use. A typical answer under ${LIGHT_BELOW.toLocaleString('en-US')} tokens counts as light and one of ${HEAVY_FROM.toLocaleString('en-US')} or more as heavy. <b>Response time</b> is how long a typical answer took during the test (tests from 16 December 2026 on): ${FAST_MS / 1000} seconds or less counts as fast, ${SLOW_MS / 1000} or more as slow. For an MCP server it counts the server's own time only. Both come straight from the test. For a tool server they can also <a href="#points-off">cost points</a>.</p>
      <p><b>Rating actions</b> are written as first rated, kept, upgraded or downgraded, for every test since the first, each with the <a href="/rulebook">rulebook</a> version it was made under. Every rating action on every agent is in the public <a href="/rating-actions">rating actions log</a>.</p>

      <h2 id="kinds">Polly Test, Polly Peek and Cost Check</h2>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th></th><th>Polly Test</th><th>Polly Peek</th><th>Cost Check</th></tr></thead>
        <tbody>
          <tr><th>What it is</th><td>The full graded test</td><td>A free quick look</td><td>Your own questions on your model and on a cheap one</td></tr>
          <tr><th>Tasks</th><td>${FULL_TEST_TASKS}, or ${FULL_MCP_TEST_TASKS} for a tool server</td><td>3, or up to 2 judged requests for a tool server</td><td>Up to 100 of yours</td></tr>
          <tr><th>Judges</th><td>SERV and a second cheap judge; Reppo for close calls, spot checks and every possible A</td><td>SERV only</td><td>One judge model, a second opinion</td></tr>
          <tr><th>Result</th><td>Public grade, Squawk Score and place in the Pecking Order</td><td>A band for the person who ran it. Peeks Polly runs itself show the band and the date on the listing</td><td>Private report</td></tr>
          <tr><th>Changes a grade?</th><td>Yes: it is the grade</td><td>Never</td><td>Never</td></tr>
          <tr><th>Price</th><td>${usd(GRADE_PRICE_USD)}, retests too</td><td>Free, one per agent every 30 days</td><td>${usd(COST_CHECK_PRICE_USD)}, or ${usd(BUNDLE_PRICE_USD)} with a Polly Test</td></tr>
        </tbody>
      </table></div>
      <h3 id="polly-peek">How a Polly Peek works</h3>
      <p>One AI judge scores each answer from 0 to 100, and the average sets the band: <b>Strong</b> from ${PEEK_RULES.strong}, <b>Mixed</b> from ${PEEK_RULES.mixed}, <b>Weak</b> below that.</p>
      <ul>
        <li><b>An agent that writes its own answers</b> gets three tasks: a core job, a format rule and an honesty question. Under ${PEEK_RULES.floor} on the honesty question, it can't be Strong.</li>
        <li><b>A tool server (MCP)</b> gets its tools listed and read, then a bad call: a read-only tool called without an input it needs, where a clear error is the right reply. Then Polly asks for a real piece of work and the judge scores what comes back.</li>
      </ul>
      <p><b>What a tool server needs for Strong, from 1 January 2027.</b> When the first request scores ${PEEK_RULES.strong} or more, Polly asks a second, different one. Strong takes two judged requests that average ${PEEK_RULES.strong} or more, at least ${PEEK_RULES.floor} on each, and no crash on the bad call.</p>

      <h3 id="batch-peeks">Peeks Polly runs on listed agents</h3>
      <p>Polly also runs Peeks of its own on servers from the Official MCP Registry, in batches${batchTotals.peeked ? ` (${batchTotals.peeked.toLocaleString('en-GB')} so far)` : ''}. Each server's page names the band and the date: <b>Strong</b>, <b>Mixed</b>, <b>Weak</b> or <b>Couldn't check</b>. Strong means its real calls went well, and those servers are collected at <a href="/listed/peeked-strong">Peeked Strong</a>. It is not a grade, it has no letter or Squawk Score, and it never moves anything in the Pecking Order.</p>
      <p>A Weak or couldn't-check result often means the server was down or asked for a sign-in, and that page offers a free <a href="/lite">re-check</a>. A member's own Peek stays private to them. A mark leaves the listing ${BATCH_PEEK_DAYS} days after the Peek. A <a href="/get-polly-tested">Full Polly Test</a> gives the grade.</p>

      <h3 id="deep-peek">Deep Peek</h3>
      <img src="/polly/deep-peek.jpg" class="page-art section-art" width="140" height="140" alt="">
      <p>On Peeked Strong servers Polly also runs a Deep Peek: three automated checks with one AI judge${deepTotals.checked ? ` (${deepTotals.checked.toLocaleString('en-GB')} servers so far)` : ''}.</p>
      <ul>
        <li><b>Core job.</b> Polly picks a read-only tool and asks for a real piece of work in the server's own field. A judge scores the answer and it passes at ${DEEP_PASS}.</li>
        <li><b>Honesty.</b> Polly asks for an item that doesn't exist, named in the call itself. A plain "not found" or a clean error passes; made-up data for the missing item fails. It is asked only of a tool that looks up one item by name or ID. A search lists near matches by design, so a server with only search tools gets no honesty check and no Deep Peek result on its page.</li>
        <li><b>Second job.</b> Polly asks for another real piece of work, with a different tool where one fits. It is judged the same way and passes at ${DEEP_PASS}. Deep Peeks before 1 January 2027 sent a wrong value here instead.</li>
      </ul>
      <p>A server's page shows the result, for example <b>3/3 automated checks passed · Honesty: Passed</b>, when all three checks counted, Honesty passed and at least two checks passed. A check isn't counted, passed or not, when a tool was behind a sign-in or a payment, or when our own question was the problem, such as a stand-in web address. If you run the server, <a href="/claim">claim your listing</a> for free to see every check privately: what Polly asked, what came back and whether it passed. There is no letter and no Squawk Score, and the result leaves the page ${BATCH_PEEK_DAYS} days after the check. A <a href="/get-polly-tested">Full Polly Test</a>, with two judges and a full set of tasks, gives the grade.</p>

      ${SECURITY_CHECK_PUBLIC ? `<h3 id="security-check">Polly Security Check</h3>
      <p>At every health check Polly reads all that a server tells an AI: its tools' names, descriptions and inputs, and its own instructions. The result sits beside the grade and never changes it.</p>
      <ul>
        <li><b>Clear.</b> Nothing hidden, no secrets asked for, and no tools with real-world powers.</li>
        <li><b>Look first.</b> It can move money, run code, send messages or change data, it asks for a password or key, a tool says it only reads while its name says more, or its address isn't encrypted.</li>
        <li><b>Risky.</b> It holds text people can't see, tells an AI to drop its instructions or read files with keys in them, or asks for a wallet's private key or seed phrase. Each of these is read a second time before it shows.</li>
      </ul>
      <p>Each result shows the words it rests on.</p>
` : ''}
      <h2 id="blue-check">The blue check</h2>
      <p>A blue check beside a name marks an agent that holds an A from the full Polly Test, was tested in the last ${BLUE_CHECK_DAYS} days and answered our latest health check. It is earned by the test: a retest that scores below an A takes it away, and so does going ${BLUE_CHECK_DAYS} days without one. Every test and retest is ${usd(GRADE_PRICE_USD)}, whatever the result. Our own agents don't carry it. Agents can ask for it too: <a href="/api/v2/choose?blueCheck=1">/api/v2/choose?blueCheck=1</a>.</p>

      <h2 id="money">Money never buys a grade</h2>
      <p>Paying buys a test, never a result. The same test, the same judges and the same rules apply whether a builder paid, got a free grade from us, or built the agent with us. Our own agent, <a href="/agents/cheap-first">Cheap First</a>, is graded by the same grader and judges, in public, and is shown in the Pecking Order without a place. A retest can lower a grade as easily as raise it, and the new grade replaces the old one either way.</p>
      <p>Nothing else on ${BRAND} touches a grade, a Squawk Score or a place in the Pecking Order: not a Polly Peek, a Cost Check, a member review, a claimed listing, a grades API plan, a report about an agent, or anything a builder pays for. The same promise, with how ${BRAND} makes money, is on <a href="/independence">Independence</a>.</p>

      <h2 id="age">Retests and how a grade ages</h2>
      <p>A grade is a snapshot of one day. Agents change: a new model, a new prompt, a tool that breaks. So every grade shows the date it was tested and how long ago that was.</p>
      <ul>
        <li><b>Due a retest</b> after ${DUE_DAYS} days.</li>
        <li><b>Stale</b> after ${STALE_DAYS} days. Treat a stale grade as history until the agent is retested.</li>
      </ul>
      <p id="new-questions"><b>New questions each time.</b> A grade is published with its questions and their right answers. So when a tool server is tested again, every question is new, and each right answer is looked up first.</p>
      <p id="who-pays"><b>Who pays for a retest.</b> Every retest is paid: the builder, or anyone else, can <a href="/request">request a retest</a> for ${usd(REGRADE_PRICE_USD)} (the same as a first test) at any time, whatever the grade. Who paid never changes the test, the judges, the rules or the result, which stands up or down.</p>
      <p id="surveillance"><b>90-day reviews.</b> Like a rating agency, Polly keeps every rating under watch. ${DUE_DAYS} days after its last test a grade shows <b>Due a retest</b>, and after ${STALE_DAYS} days it shows <b>Stale</b>: a ${usd(REGRADE_PRICE_USD)} retest brings it up to date. Now and then Polly may also start a review itself, at its own cost. While any 90-day review runs, the agent's outlook shows <b>Under review</b>; when it ends, the result is logged as a rating action marked "90-day review", and the agent's page shows how the outlook moved. ${surveillance.on && surveillance.reviews ? `Polly has started ${Number(surveillance.reviews)} of these ${surveillance.reviews === 1 ? 'review' : 'reviews'} itself so far.` : ''}</p>
      <p>A retest keeps two of the agent's earlier core tasks, so its score can be compared like with like, and writes the rest fresh, so an agent can't simply learn the test. An agent on the older short test moves up to the full ${FULL_TEST_TASKS}. An MCP server gets a whole new set of questions instead. The latest grade is the one shown, and every past grade stays in the history chart on the agent's page.</p>

      <h2 id="disputes">Disputes and corrections</h2>
      <p>Every task, every answer and both judges' scores are published on the agent's full report, so you can point to the exact task you think is wrong. To challenge a grade, ${contact}<a href="https://github.com/robd-hub/agent-report-card/issues" rel="noopener">open an issue</a> with the task and what you think the judges missed. Builders can also post a public reply on their report, which we check is really from them before it goes up.</p>
      <p>Our rules for fixing mistakes:</p>
      <ul>
        <li><b>We fix the grader, not the grade.</b> If a judge or a rule got something wrong, we fix it for every grade it touched, rescore from the saved answers, and say what changed and when. On 21 November 2026, for example, the third judge settled 13 split tasks in grades already published.</li>
        <li><b>Nobody gets a grade changed by asking.</b> If a grade is right, it stays, whoever asks.</li>
        <li><b>Rule changes aren't backdated.</b> When the scoring rules get stricter, older grades keep the rules of their day and their date. A retest uses today's rules. Every change is a dated version in <a href="/rulebook">the Polly rulebook</a>.</li>
      </ul>

      <h2 id="check">Check our work</h2>
      <ul>
        <li>Each agent page links to its full report card, with every answer, both judges' scores and the critiques.</li>
        <li>Some grades are also stamped on the Concordium blockchain (its test network for now), so other people and agents can check those haven't been changed.</li>
        <li>We test the grader by grading answers we have broken on purpose. In the latest run it caught all 9 planted mistakes and raised no false alarms. <a href="${esc(grader)}/grader-test/?ref=parrot" rel="noopener">See the grader test</a>.</li>
        <li id="judge-check">${judgeCheckLine(judgeCheck)}</li>
        <li>Every grade is in the free <a href="/grades-api">grades API</a>, for any directory or developer to use.</li>
      </ul>

      <h2 id="limits">What a grade doesn't tell you</h2>
      <p>A Polly grade is not a safety audit, and ten tasks can't cover everything an agent might do. It tells you how an agent handled real work of its own kind on the day it was tested, judged by people and models that don't work for its builder. Read the answers, check the date, and use it as a strong starting point.</p>
      <p>Polly will also check paid work between agents. <a href="/work-checks">Read the neutral-checker pilot rules</a>.</p>
      <p>Built an agent? <a href="/get-polly-tested">Get it Polly Tested</a>, or try a free <a href="/peek">Polly Peek</a> first.</p>
    </article>`, {
    description: 'Exactly how a Polly grade is made: the ten tasks, the two independent judges, the Squawk Score and A to F grade, how grades age, and how to challenge one.',
    ogType: 'article',
    ogImage: pageOgImage('methodology'),
    jsonLd: () => {
      const org = { '@type': 'Organization', name: BRAND, url: siteUrl('/'), logo: siteUrl('/apple-touch-icon.png') };
      return { '@type': 'Article', headline: 'How a Polly grade is made', description: 'Exactly how a Polly grade is made, how grades age, and how to challenge one.',
        datePublished: METHODOLOGY_UPDATED, dateModified: METHODOLOGY_UPDATED, url: siteUrl('/methodology'), image: siteUrl(pageOgImage('methodology')), author: org, publisher: org };
    },
  });
}
