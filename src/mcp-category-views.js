// Pages for the MCP server category hubs (src/mcp-categories.js): /mcp-servers and /mcp-servers/<category>.
import { esc, layout, blueCheck, dateLabel, ratingBadge, pageOgImage, breadcrumbLd, itemListLd, siteUrl } from './views.js';
import { listedPath } from './directory-views.js';

const strongPath = (s) => listedPath({ source: 'mcp', source_id: s.id });
const n = (x) => Number(x).toLocaleString('en-GB');

export function mcpHubIndexPage({ hubs }) {
  return layout('MCP servers by category, tested', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">MCP servers</p>
      <h1>MCP servers by category</h1>
      <p class="lead">Pick a field to see the MCP servers Polly has graded, then the ones that did well on Polly's quick check of three real calls.
        <a href="/methodology">How we grade</a>.</p>
    </div><img src="/polly/directory.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    <div class="article-grid">${hubs.map((h) => `<a class="article-card" href="/mcp-servers/${esc(h.slug)}"><span class="tag">${n(h.total)} servers</span>
      <h3>${esc(h.title)}</h3><p>${esc(h.intro)}</p></a>`).join('')}</div>
    <p class="listed-link"><a href="/listed/peeked-strong">Every Peeked Strong server</a> · <a href="/agents">The Pecking Order</a> · <a href="/listed">All listed agents</a></p>`,
  { description: `The best MCP servers by category (${hubs.map((h) => h.name).join(', ')}), checked by Polly with real calls.`, ogImage: pageOgImage('listed'),
    jsonLd: () => [breadcrumbLd([['MCP servers', '/mcp-servers']]), itemListLd('MCP servers by category', hubs.map((h) => ({ name: `${h.title} MCP servers`, path: `/mcp-servers/${h.slug}` })))].filter(Boolean) });
}

export function mcpHubPage({ hub, others = [] }) {
  const path = `/mcp-servers/${hub.slug}`;
  const graded = hub.graded.length ? `
    <section class="card section">
      <h2>Polly graded</h2>
      <p class="muted small">A Full Polly Test: real tasks, two independent judges. Best first.</p>
      <div class="agent-list">${hub.graded.map((a) => `<a class="agent-card" href="/agents/${encodeURIComponent(a.id)}">
        ${ratingBadge(a)}
        <span class="agent-main"><strong>${esc(a.name)}${blueCheck(a)}</strong><span class="muted small">${esc(a.description)}</span></span>
        <span class="agent-tags"><span class="num">${Number(a.score)}/100</span></span></a>`).join('')}</div>
    </section>` : '';
  const strong = hub.strong.length ? `
    <section class="section">
      <h2>Peeked Strong</h2>
      <p class="muted small">These did well on Polly's quick check of three real calls, on the date shown. <a href="/methodology#batch-peeks">How a Peek works</a>.</p>
      <div class="agent-list">${hub.strong.map((s) => `<a class="agent-card" href="${esc(strongPath(s))}">
        <span class="agent-main"><strong>${esc(s.title)}</strong> <span class="tag tag-peek">Peeked Strong</span>
        <span class="muted small">${esc(s.description)}</span>
        <span class="muted small">${esc(s.id)} · Peeked ${esc(dateLabel(`${s.peekedOn}T00:00:00Z`))}</span></span></a>`).join('')}</div>
    </section>` : '';
  const title = `Best ${hub.name} MCP servers, tested`;
  return layout(title, `
    <section class="page-head">
      <p class="eyebrow"><a href="/mcp-servers">MCP servers</a> · ${esc(hub.title)}</p>
      <h1>Best ${esc(hub.name)} MCP servers</h1>
      <p class="lead">${esc(hub.intro)} ${n(hub.total)} servers, ${hub.graded.length ? 'graded ones first' : 'all checked with real calls'}.</p>
    </section>
    ${graded}${strong}
    <section class="card cta-card section">
      <img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>Built a ${esc(hub.name)} MCP server?</h2>
        <p>Try a free Polly Peek, or get a Full Polly Test for a grade and a place in the Pecking Order.</p>
        <div class="cta-actions"><a class="btn" href="/request">Request a Full Polly Test</a><a class="btn ghost" href="/lite">Free Polly Peek</a></div></div>
    </section>
    ${others.length ? `<p class="listed-link">More fields: ${others.map((o) => `<a href="/mcp-servers/${esc(o.slug)}">${esc(o.title)}</a>`).join(' · ')}</p>` : ''}`,
  { description: `${n(hub.total)} ${hub.name} MCP servers checked by Polly${hub.graded.length ? `, with ${hub.graded.length} graded on real tasks by two independent judges` : ' with real calls'}. ${hub.intro}`,
    ogImage: pageOgImage('listed'),
    jsonLd: () => [breadcrumbLd([['MCP servers', '/mcp-servers'], [hub.title, path]]),
      itemListLd(title, [...hub.graded.map((a) => ({ name: a.name, path: `/agents/${encodeURIComponent(a.id)}` })), ...hub.strong.map((s) => ({ name: s.title, path: strongPath(s) }))])].filter(Boolean) });
}

// For llms.txt and the sitemap.
export const hubUrl = (h) => siteUrl(`/mcp-servers/${h.slug}`);
