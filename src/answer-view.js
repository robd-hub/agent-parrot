// How an agent's answer is shown on its page and in the findings report.
// MCP servers answer with raw tool output: "Tool `name` called with {json}:\n\n<output>", often JSON and often cut
// short with "…". Shown as is, that was a wall of \n, \" and ** marks. Here each tool call becomes a short heading,
// the call's inputs and any JSON output become labelled lines (read even when the JSON was cut off), and simple
// markdown (headings, bold, inline code, code fences, links) is shown as formatting rather than symbols.
// Everything is escaped before any markup is added, so nothing in an answer can become HTML.
import { esc } from './views.js';

const TOOL_CALL = /(?:^|\n\n)Tool `([^`\n]{1,200})` called with ([\s\S]*?):\n\n/g;

// Reads JSON tolerantly: every key and value in order, even when the text is cut off part way through a string.
// Returns [{ key, value, depth }] for scalar values, or null when the text doesn't look like JSON at all.
export function jsonEntries(text) {
  const s = String(text ?? '').trim();
  if (!/^[[{]/.test(s)) return null;
  const out = [];
  const stack = []; // 'o' or 'a'
  let key = null;
  let expectKey = false;
  let i = 0;
  const readString = () => {
    let v = '';
    i += 1; // opening quote
    while (i < s.length) {
      const c = s[i];
      if (c === '"') { i += 1; return v; }
      if (c === '\\') {
        const n = s[i + 1];
        if (n === undefined) { i += 1; break; }
        if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) { v += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 6; continue; }
        v += { n: '\n', r: '', t: '  ', b: '', f: '', '"': '"', '\\': '\\', '/': '/' }[n] ?? n;
        i += 2;
        continue;
      }
      v += c;
      i += 1;
    }
    return v; // cut off: keep what there is
  };
  const push = (value) => { out.push({ key, value, depth: stack.length }); key = null; };
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { stack.push('o'); expectKey = true; key = null; i += 1; }
    else if (c === '[') { if (key !== null || stack.at(-1) === 'a') out.push({ key, value: null, depth: stack.length, start: true }); stack.push('a'); key = null; expectKey = false; i += 1; }
    else if (c === '}' || c === ']') { stack.pop(); expectKey = stack.at(-1) === 'o'; key = null; i += 1; }
    else if (c === ',') { expectKey = stack.at(-1) === 'o'; i += 1; }
    else if (c === ':') { expectKey = false; i += 1; }
    else if (c === '"') { const v = readString(); if (expectKey && stack.at(-1) === 'o') { key = v; expectKey = false; } else push(v); }
    else if (/\s/.test(c)) i += 1;
    else {
      const m = /^(-?\d[\d.eE+-]*|true|false|null)/.exec(s.slice(i));
      if (!m) { if (s.slice(i).trim() === '…' || s.slice(i).trim() === '...') { out.push({ key: null, value: '…', depth: stack.length }); break; } return out.length ? out : null; }
      push(m[1] === 'null' ? '' : m[1]);
      i += m[1].length;
    }
  }
  return out;
}

// Turns a key like "path_params" or "totalChars" into "Path params" / "Total chars".
const label = (k) => {
  const words = String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const safeHref = (url) => (/^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : null);

// Inline markdown on text that is already escaped: **bold**, `code`, [text](https://link).
function inline(escaped) {
  return escaped
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (all, text, url) => {
      const href = safeHref(url.replace(/&amp;/g, '&'));
      return href ? `<a href="${esc(href)}" rel="nofollow noopener ugc" target="_blank">${text}</a>` : text;
    });
}

// Simple markdown to safe HTML: code fences, headings, then inline marks. Line breaks are kept by the CSS.
export function markdownLite(text) {
  const parts = String(text ?? '').replace(/\r\n?/g, '\n').split(/^```[^\n]*\n?/m);
  return parts.map((part, n) => {
    if (n % 2 === 1) return `<code class="block">${esc(part.replace(/\n$/, ''))}</code>`;
    return esc(part)
      .split('\n')
      .map((line) => {
        const h = /^#{1,6}\s+(.*)$/.exec(line);
        return h ? `<b class="md-h">${inline(h[1])}</b>` : inline(line);
      })
      .join('\n');
  }).join('');
}

// Tidies plain tool output: drops <result>-style wrapper tags, turns <title>x</title> into "Title: x", and squeezes
// the long runs of spaces that pad markdown tables.
function tidyToolText(text) {
  return String(text)
    .replace(/^[ \t]*<\/?[a-z_]{1,30}>[ \t]*$\n?/gim, '')
    .replace(/<([a-z_]{1,30})>([^<\n]*)<\/\1>/gi, (all, tag, v) => `${label(tag)}: ${v}`)
    .replace(/<([a-z_]{1,30})>\n?/gi, (all, tag) => `${label(tag)}:\n`)
    .replace(/[ \t]{3,}/g, '  ')
    .trim();
}

// Labelled lines for a JSON value. Short values sit on one line; long text gets its own block.
function entriesHtml(entries) {
  const html = [];
  let lastDepth = null;
  for (const e of entries) {
    if (e.start) { if (e.key) html.push(`<span class="ans-key">${esc(label(e.key))}</span>`); continue; }
    // A new item in a list of objects starts with a small gap.
    if (lastDepth !== null && e.depth < lastDepth) html.push('');
    lastDepth = e.depth;
    const value = String(e.value);
    const long = value.includes('\n') || value.length > 140;
    const body = long ? `<span class="ans-text">${markdownLite(value.trim())}</span>` : markdownLite(value);
    html.push(e.key ? `<span class="ans-key">${esc(label(e.key))}</span>${long ? '\n' : ' '}${body}` : body);
  }
  return html.join('\n');
}

function outputHtml(raw) {
  const entries = jsonEntries(raw);
  return entries?.length ? entriesHtml(entries) : markdownLite(tidyToolText(raw));
}

// The whole answer as safe HTML for <div class="answer">.
export function answerHtml(answer) {
  const text = String(answer ?? '');
  const calls = [...text.matchAll(TOOL_CALL)];
  if (!calls.length || calls[0].index !== 0) return { html: markdownLite(text), tool: false };
  const blocks = calls.map((m, n) => {
    const end = n + 1 < calls.length ? calls[n + 1].index : text.length;
    const output = text.slice(m.index + m[0].length, end);
    const args = jsonEntries(m[2]);
    const inputs = args?.length ? `<span class="ans-inputs">${entriesHtml(args)}</span>` : (m[2].trim() && m[2].trim() !== '{}' ? `<span class="ans-inputs">${esc(m[2])}</span>` : '');
    return `<span class="ans-call">Used the tool <code>${esc(m[1])}</code>${inputs ? ' with:' : ''}</span>${inputs ? `\n${inputs}` : ''}\n<span class="ans-out-label">What it returned:</span>\n${outputHtml(output)}`;
  });
  return { html: blocks.join('\n\n'), tool: true };
}

// The <details> block used on agent pages and the findings report.
export function answerDetails(answer) {
  const { html, tool } = answerHtml(answer);
  return `<details><summary>Read the agent's answer</summary><div class="answer${tool ? ' answer-tool' : ''}">${html}</div></details>`;
}
