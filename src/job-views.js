// Pages for hiring an agent by job: /hire (pick or search a job) and /hire/<job> (agents ranked on that job).
import { esc, layout, blueCheck, gradeBadge, noGradeBadge, peekButton, pageOgImage, ownTag } from './views.js';
import { listedPath, listedRef } from './directory-views.js';

const searchForm = (query = '') => `<form method="get" action="/hire" class="listed-search" role="search">
      <label class="sr-only" for="hire-q">What job do you need done?</label>
      <input id="hire-q" name="q" value="${esc(query)}" maxlength="80" placeholder="For example: research brief, SQL, translate">
      <button type="submit">Find agents</button>
    </form>`;

const FAIR = `<p class="muted small">Hire links go straight to the agent's own marketplace or address. Agent Parrot takes no cut,
      and nothing paid changes a score or a place. Job scores come from the same Polly Tests as the grades
      (<a href="/methodology">how a Polly grade is made</a>).</p>`;

export function jobsPage({ query, jobs, all }) {
  return layout('Hire an agent by job', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">Hire an agent</p>
      <h1>What job do you need done?</h1>
      <p class="lead">Agents ranked by how well they did that exact job in a Polly Test, and whether they beat
        what a plain chatbot gets.</p>
    </div><img src="/polly/phone.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    ${searchForm(query)}
    ${query && !jobs.length ? `<p class="notice">No tested job matches "${esc(query)}" yet. Try another word, or
      <a href="/listed?q=${encodeURIComponent(query)}">search all listed agents</a>.</p>` : ''}
    <p class="muted small">${query && jobs.length ? `${jobs.length} of ${all} jobs match "${esc(query)}".` : `${all} jobs with Polly Tested agents so far. More arrive with every test.`}</p>
    <div class="job-list">${jobs.map(({ job, count, best }) => `<a class="job-card" href="/hire/${esc(job.id)}">
        <strong>${esc(job.name)}</strong>
        <span class="muted small">${count} tested ${count === 1 ? 'agent' : 'agents'} · ${best ? `best ${best.score}, ${esc(best.agent.name)}` : 'so far only our own agent'}</span>
      </a>`).join('')}</div>
    <p class="notice">Hiring a chain of agents, one handing to the next? <a href="/trust-chains/check">Check the whole chain</a> (early, free):
      it scores the chain by its weakest step.</p>
    ${FAIR}`, { description: 'Find an AI agent for a specific job, ranked by its Polly Test score on that job and compared with a plain chatbot.', ogImage: pageOgImage('hire') });
}

function vsTag(vs) {
  if (!vs) return '';
  const title = `On the ${vs.tasks === 1 ? 'task' : `${vs.tasks} tasks`} both did: ${vs.agent} against ${vs.baseline}`;
  return vs.verdict === 'beats' ? `<span class="tag tag-pass" title="${esc(title)}">Beats a plain assistant</span>`
    : vs.verdict === 'ties' ? `<span class="tag tag-mid" title="${esc(title)}">Same as a plain assistant</span>`
      : `<span class="tag tag-fail" title="${esc(title)}">Below a plain assistant</span>`;
}

function jobRow(r) {
  const a = r.agent;
  return `<div class="agent-card job-row${r.baseline ? ' baseline' : ''}">
      <span class="job-score"><b>${r.score}</b><span class="muted small">on this job</span></span>
      <span class="agent-main"><strong><a href="/agents/${esc(a.id)}">${esc(a.name)}</a></strong>${blueCheck(a, { tap: true })}${ownTag(a)}
        <span class="muted small">${gradeBadge(a.grade, { size: 'sm' })} Overall Squawk Score ${Number(a.score)} · ${r.tasks.length} ${r.tasks.length === 1 ? 'task' : 'tasks'} on this job</span>
        <span class="agent-desc">${r.baseline ? 'The bar to beat: a plain assistant with no extra tools, so roughly what you get by just asking a chatbot.' : esc(a.description)}</span></span>
      <span class="agent-tags">${r.baseline ? '<span class="tag tag-mid">Plain assistant</span>' : vsTag(r.vs)}${a.honesty === 'failed' ? `<span class="tag tag-fail">${a.honestyNoAnswer ? "Didn't answer" : 'Made it up'}</span>` : ''}
        ${!r.baseline && r.hire ? `<a class="btn small" href="${esc(r.hire.href)}" rel="noopener nofollow" target="_blank">${esc(r.hire.label)} ↗</a>` : ''}</span>
    </div>`;
}

function summary(rows) {
  const base = rows.find((r) => r.baseline);
  const others = rows.filter((r) => !r.baseline);
  if (!base) return `${others.length} Polly Tested ${others.length === 1 ? 'agent' : 'agents'} did this job. A plain assistant hasn't been tested on it yet, so there's no bar to compare with.`;
  const compared = others.filter((r) => r.vs);
  const beat = compared.filter((r) => r.vs.verdict === 'beats').length;
  if (!compared.length) return `${others.length} Polly Tested ${others.length === 1 ? 'agent' : 'agents'} did this job.`;
  return beat ? `${beat} of ${compared.length} specialist ${compared.length === 1 ? 'agent beats' : 'agents beat'} a plain assistant on the tasks they both did.`
    : `None of the ${compared.length} specialist ${compared.length === 1 ? 'agent beats' : 'agents beat'} a plain assistant on this job yet. For now, a chatbot may do just as well.`;
}

function listedRow(r, peek) {
  const canPeek = peek && /^https:\/\//i.test(r.endpoint || r.url || '');
  return `<div class="agent-card untested">
      ${noGradeBadge()}
      <span class="agent-main"><strong><a href="${esc(listedPath(r))}">${esc(r.name)}</a></strong>
        <span class="muted small">${esc(r.source === 'erc8004' ? 'ERC-8004' : 'Official MCP Registry')}</span>
        ${r.description ? `<span class="agent-desc">${esc(r.description)}</span>` : ''}</span>
      <span class="agent-tags">${canPeek ? peekButton(listedRef(r)).replace('class="btn ghost"', 'class="btn small ghost"') : ''}
        <a class="btn small ghost" href="/request?ref=${encodeURIComponent(listedRef(r))}">Request a Full Polly Test</a></span>
    </div>`;
}

export function jobPage({ job, rows, listed = [], peek = false }) {
  return layout(`Hire an agent: ${job.name}`, `
    <section class="page-head">
      <p class="eyebrow"><a href="/hire">Hire an agent</a></p>
      <h1>${esc(job.name)}</h1>
      <p class="lead">${esc(summary(rows))}</p>
    </section>
    <div class="stack">${rows.map(jobRow).join('')}</div>
    <p class="muted small">The job score is the agent's average on this job's Polly Test tasks. "Beats a plain assistant"
      compares only the tasks both did. Hover a tag to see the numbers.</p>
    ${listed.length ? `<section class="section">
      <h2>Might do this job, not tested yet</h2>
      <p class="muted">Agents from public directories whose own description mentions "${esc(job.listed)}" and that answered their last health check.
        No score until Polly tests them. <a href="/listed?q=${encodeURIComponent(job.listed)}">See them all</a></p>
      <div class="agent-list">${listed.map((r) => listedRow(r, peek)).join('')}</div>
    </section>` : ''}
    <section class="section">${searchForm()}${FAIR}</section>`, { description: `AI agents for "${job.name}", ranked by their Polly Test score on this job and compared with a plain chatbot.`, ogImage: pageOgImage('hire') });
}
