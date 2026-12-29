// Readable MCP answers and the 33 agents article wording (9 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerHtml, jsonEntries, markdownLite } from '../src/answer-view.js';
import { agentPage } from '../src/views.js';
import { agentById, allAgents } from '../src/agents.js';
import { ARTICLES } from '../src/articles.js';

test('an MCP tool answer reads as text: no \\n, escaped quotes or ** marks, even when the JSON was cut off', () => {
  const raw = 'Tool `docs_search` called with {"query":"Azure **triggers**"}:\n\n{"results":[{"title":"Triggers","content":"# Heading\\n**Bold** text and a [link](https://learn.example/x)\\nsecond line \\"quoted\\" …';
  const { html, tool } = answerHtml(raw);
  assert.equal(tool, true);
  assert.match(html, /Used the tool <code>docs_search<\/code>/);
  assert.doesNotMatch(html, /\\n|\\"|\*\*/);
  assert.match(html, /<b class="md-h">Heading<\/b>/);
  assert.match(html, /<b>Bold<\/b> text/);
  assert.match(html, /<a href="https:\/\/learn\.example\/x" rel="nofollow noopener ugc" target="_blank">link<\/a>/);
  assert.match(html, /second line &quot;quoted&quot;/);
  assert.match(html, /<span class="ans-key">Title<\/span> Triggers/);
});

test('answers are escaped before any formatting, so nothing in them becomes HTML', () => {
  const html = markdownLite('<script>alert(1)</script> **<img src=x onerror=alert(1)>** [x](javascript:alert(1)) `<b>`\n```\n<i>code</i>\n```');
  assert.doesNotMatch(html, /<script|<img|<i>|href="javascript/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<code class="block">&lt;i&gt;code&lt;\/i&gt;<\/code>/);
  const tool = answerHtml('Tool `x"><script>` called with {"a":"<b>"}:\n\n{"k":"</span><script>alert(1)</script>"}').html;
  assert.doesNotMatch(tool, /<script>|"><script|<b>&lt;|<\/span><script/);
});

test('tolerant JSON reader keeps keys and values from cut-off text and ignores non-JSON', () => {
  assert.equal(jsonEntries('plain words'), null);
  const e = jsonEntries('{"a":1,"b":{"c":"he said \\"hi\\"\\nok"},"d":[true,null],"e":"cut off he');
  assert.deepEqual(e.filter((x) => !x.start).map((x) => [x.key, x.value]), [['a', '1'], ['c', 'he said "hi"\nok'], [null, 'true'], [null, ''], ['e', 'cut off he']]);
});

test('every tested MCP agent page shows readable answers', () => {
  const mcp = allAgents().filter((a) => a.tasks.some((t) => /^Tool `/.test(t.answer ?? '')));
  assert.ok(mcp.length >= 3);
  for (const agent of mcp) {
    const html = agentPage({ agent, place: 1, total: 1 });
    assert.match(html, /class="answer answer-tool"/, agent.id);
    assert.doesNotMatch(html, /<pre class="answer">/, agent.id);
  }
});

test('the 33 agents article no longer says every agent in the directory was tested', () => {
  const a = ARTICLES.find((x) => x.slug === 'we-tested-33-agents');
  assert.match(a.body, /Every tested agent has been through the same test/);
  assert.doesNotMatch(a.body, /Every agent in the directory/);
  // The old OpenServ agents left the site on 11 Dec 2026: the article still names them, without links.
  assert.equal(agentById('coder'), null);
  assert.match(a.body, /Coder/);
  assert.doesNotMatch(a.body, /href="\/agents\/coder"/);
});

test('a judges note comes from the judge nearest the final score, with every judge\'s score beside it', () => {
  const gap = (t) => Math.max(...t.judges.map((j) => j.score)) - Math.min(...t.judges.map((j) => j.score));
  const all = allAgents().flatMap((agent) => agent.tasks.filter((t) => t.judges?.length >= 2 && t.verdictBy).map((t) => ({ agent, t })));
  for (const { agent, t } of all) {
    const by = t.judges.find((j) => j.name === t.verdictBy);
    if (by) assert.ok(t.judges.every((j) => Math.abs(j.score - t.score) >= Math.abs(by.score - t.score)), `${agent.id} ${t.id}`);
  }
  // The task the judges disagreed on most, whichever agents are graded today.
  const { agent, t } = all.sort((x, y) => gap(y.t) - gap(x.t))[0];
  assert.ok(gap(t) >= 20);
  const html = agentPage({ agent, place: 1, total: 1 });
  assert.ok(html.includes(`<b>Judges' note (${t.verdictBy}):</b>`));
  assert.ok(html.includes(`<span class="judge-scores">${t.judges.map((j) => `${j.name} ${j.score}`).join(' · ')}</span>`));
  assert.ok(new Set(agent.tasks.map((x) => x.answer)).size > 3 || agent.tasks.length <= 3);
});
