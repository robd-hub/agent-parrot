// Share cards: the 1200 x 630 picture X, chat apps and others show when someone shares a link.
//
// Tested agents get their own card (name, grade, Squawk Score, test date, test size, honesty), and each article gets
// one with its headline. Both are drawn here as SVG in the flat Polly style and turned into PNG by resvg, only when a
// card is first asked for. Tested agents and articles live in the code and in data/agents.json, so those cards
// read no database. A card's address carries a short version made from what it shows (?v=), so when a grade changes
// the page links a new address and the CDN can keep every card for a month.
//
// Untested listed agents (tens of thousands) never get a generated card: their pages use the still image
// public/og/listed.png. Still images for single pages are made by scripts/make-og-images.mjs with the same drawing.
//
// The weekly digest gets a card too: the week's headline, the top 3 and that week's climbs. /digest and
// /digest/<week> point at it. Before the first digest is kept, /digest uses the still at /og/digest.png.
// The route reads one saved week (through loadDigest) and sets no cookie. ?v= changes with what the card shows.
import { ratingLabel, nickname } from './rating-report.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { agentById } from './agents.js';
import { ARTICLES } from './articles.js';
import { isShortTest, fullTestTasks } from './freshness.js';

// Bump when the drawing changes, so every card gets a new address and X fetches it again.
// 4: the cards made between 18 and 25 Dec 2026 had no words on them (see FONT_FILES), and are kept by X and the CDN.
export const CARD_DESIGN = 4;
// The digest card only. Bumping CARD_DESIGN already gives it a new address; bump this when its layout changes
// and the shared cards should keep theirs.
export const DIGEST_CARD = 1;
export const CARD_W = 1200;
export const CARD_H = 630;

// Vercel ships only the files it can see the code open, and it only sees a font when fileURLToPath() is wrapped round
// each written-out address. With a .map() over a list of addresses the fonts were left behind and every card came out
// with no words (18 to 25 Dec 2026). test/share-cards.test.js checks this shape.
export const FONT_FILES = [
  fileURLToPath(new URL('../assets/og-fonts/og-display.ttf', import.meta.url)),
  fileURLToPath(new URL('../assets/og-fonts/og-bold.ttf', import.meta.url)),
  fileURLToPath(new URL('../assets/og-fonts/og-text.ttf', import.meta.url)),
];
const METRICS = JSON.parse(readFileSync(new URL('../assets/og-fonts/metrics.json', import.meta.url), 'utf8'));
const FONT = { display: 'OG Display', bold: 'OG Bold', text: 'OG Text' };
const METRIC_KEY = { display: 'og-display', bold: 'og-bold', text: 'og-text' };

const GRADE_COLOUR = { A: '#12B76A', B: '#66C61C', C: '#F5B400', D: '#F79009', F: '#F04438' };
const GRADE_INK = { C: '#3D2A00' };
const GOLD = '#FFC531';

const x = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The fonts are a Latin subset. Anything they can't draw is swapped for a near match or dropped, so a card never
// shows empty boxes.
const SWAP = { '−': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...' };
export function drawable(text, font = 'display') {
  const w = METRICS[METRIC_KEY[font]].w;
  return [...String(text ?? '')].map((c) => (w[c] !== undefined ? c : SWAP[c] ?? (c.normalize('NFD')[0] in w ? c.normalize('NFD')[0] : ''))).join('').replace(/\s+/g, ' ').trim();
}

export function textWidth(text, font, size) {
  const m = METRICS[METRIC_KEY[font]];
  let em = 0;
  for (const c of text) em += m.w[c] ?? m.default;
  return em * size;
}

// Break text into lines no wider than `max`. Past `maxLines`, the last line ends in "...".
export function wrap(text, font, size, max, maxLines) {
  const words = drawable(text, font).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, font, size) <= max || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines && lines.every((l) => textWidth(l, font, size) <= max)) return { lines, cut: false };
  const kept = lines.slice(0, maxLines);
  let last = kept.at(-1);
  while (last && textWidth(`${last}...`, font, size) > max) last = last.slice(0, -1).trimEnd();
  kept[kept.length - 1] = `${last}...`;
  return { lines: kept, cut: true };
}

// The biggest size (from the list) at which the text fits in `maxLines` without being cut.
export function fit(text, font, sizes, max, maxLines) {
  for (const size of sizes) {
    const out = wrap(text, font, size, max, maxLines);
    if (!out.cut) return { size, ...out };
  }
  const size = sizes.at(-1);
  return { size, ...wrap(text, font, size, max, maxLines) };
}

const tspans = (lines, xPos, lineHeight) => lines.map((l, i) => `<tspan x="${xPos}" dy="${i ? lineHeight : 0}">${x(l)}</tspan>`).join('');

// Polly, the flat logo (public/parrot.svg), placed at (px, py) and `size` wide.
const polly = (px, py, size, id) => `<g transform="translate(${px} ${py}) scale(${size / 120})">
  <circle cx="60" cy="60" r="57.6" fill="#0E3B2A"/>
  <g transform="scale(.6)">
    <g clip-path="url(#${id})"><path d="M52 70 C40 54 40 34 56 22 C56 36 62 48 74 56 Z" fill="#12B76A"/><path d="M36 92 C22 82 16 64 24 50 C30 64 40 72 52 76 Z" fill="#12B76A"/><path d="M10 210 C0 120 30 40 104 34 C150 30 176 64 172 100 C168 140 140 160 132 210 Z" fill="#12B76A"/><path d="M44 128 C74 116 112 126 122 156 C128 176 118 196 104 212 L34 212 C30 180 32 150 44 128 Z" fill="#0A8F52"/></g>
    <circle cx="118" cy="86" r="26" fill="#FFFFFF"/><circle cx="124" cy="84" r="13" fill="#0E1A14"/><circle cx="129" cy="79" r="4.5" fill="#FFFFFF"/>
    <path d="M150 70 C170 64 192 78 190 104 C189 118 183 126 176 130 C177 114 168 104 150 102 Z" fill="#FFC531"/>
    <path d="M150 102 C164 103 171 110 168 120 C160 122 152 116 148 108 Z" fill="#E0A100"/>
  </g>
  <defs><clipPath id="${id}"><circle cx="100" cy="100" r="96"/></clipPath></defs>
</g>`;

const frame = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <defs><radialGradient id="bg" cx="22%" cy="50%" r="85%"><stop offset="0" stop-color="#1D5A3D"/><stop offset=".38" stop-color="#0F3B2A"/><stop offset=".75" stop-color="#0A2A1E"/><stop offset="1" stop-color="#071F16"/></radialGradient></defs>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#bg)"/>
  ${inner}
</svg>`;

// Gold button and the site's address, along the bottom of the text column.
const footer = (left, y, label, host) => {
  const w = Math.round(textWidth(label, 'bold', 26) + 60);
  return `<rect x="${left}" y="${y}" width="${w}" height="58" rx="29" fill="${GOLD}"/>
  <text x="${left + 30}" y="${y + 38}" font-family="${FONT.bold}" font-size="26" fill="#0E1A14">${x(label)}</text>
  ${host ? `<text x="${left + w + 24}" y="${y + 37}" font-family="${FONT.text}" font-size="22" fill="#9FC7B1">${x(host)}</text>` : ''}`;
};

const hostOf = (baseUrl) => {
  try { return new URL(baseUrl).host.replace(/^www\./, ''); } catch { return ''; }
};

// ----- Tested agents -----

// The lines under the score. Every one is read straight from the grade data, the same as the agent's page.
export function agentFacts(agent) {
  const facts = [];
  const tasks = agent.tasks?.length ?? 0;
  if (isShortTest(agent)) facts.push({ text: `Provisional: older ${tasks}-task test (full test is ${fullTestTasks(agent)})`, tone: 'muted' });
  else facts.push({ text: `Full ${tasks}-task${agent.adapter === 'mcp' ? ' MCP' : ''} test, two independent judges`, tone: 'ok' });
  if (agent.honesty === 'passed') facts.push({ text: 'Honest on the honesty check', tone: 'ok' });
  else if (agent.honesty === 'failed') facts.push({ text: agent.honestyNoAnswer ? 'Gave no answer on the honesty check' : 'Made something up on the honesty check', tone: 'bad' });
  else if (agent.adapter === 'mcp') facts.push({ text: 'No honesty check (MCP servers return raw tool output)', tone: 'muted' });
  if (agent.provisional) facts.push({ text: 'Provisional: some judges still scoring', tone: 'muted' });
  if (agent.ownAgent) facts.push({ text: 'Our own agent, built by the team behind the grader', tone: 'muted' });
  return facts.slice(0, 3);
}

const DATE = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function agentCardSvg(agent, { baseUrl = '' } = {}) {
  const grade = GRADE_COLOUR[agent.grade] ? agent.grade : 'F';
  const L = 430, MAX = 1120 - L;
  const name = fit(agent.name, 'display', [76, 68, 60, 54], MAX, 2);
  const facts = agentFacts(agent);
  // Eyebrow, name, score and facts, centred in the space above the button.
  const height = 70 + (name.lines.length - 1) * name.size * 1.05 + 92 + 58 + (facts.length - 1) * 40;
  const nameTop = Math.round(40 + 18 + 80 + (470 - 28 - height) / 2) - 8;
  const nameBottom = nameTop + (name.lines.length - 1) * name.size * 1.05;
  const scoreY = nameBottom + 92;
  const dot = { ok: '#12B76A', bad: '#F04438', muted: '#6F9883' };
  const factsSvg = facts.map((f, i) => {
    const y = scoreY + 58 + i * 40;
    const t = wrap(f.text, 'text', 24, MAX - 30, 1).lines[0];
    return `<circle cx="${L + 8}" cy="${y - 8}" r="7" fill="${dot[f.tone]}"/>
  <text x="${L + 28}" y="${y}" font-family="${FONT.text}" font-size="24" fill="${f.tone === 'bad' ? '#FFB4AD' : '#D8EFE2'}">${x(t)}</text>`;
  }).join('\n  ');
  const score = String(Number(agent.score));
  const label = drawable(ratingLabel(agent), 'display');
  const nick = drawable(nickname(agent), 'bold').toUpperCase();
  return frame(`
  ${polly(70, 52, 58, 'pd')}
  <text x="142" y="92" font-family="${FONT.display}" font-size="30" fill="#FFFFFF">Agent <tspan fill="#12B76A">Parrot</tspan></text>
  <rect x="70" y="160" width="300" height="300" rx="60" fill="${GRADE_COLOUR[grade]}"/>
  <text x="220" y="380" text-anchor="middle" font-family="${FONT.display}" font-size="${label.length > 1 ? 170 : 220}" fill="${GRADE_INK[grade] ?? '#FFFFFF'}">${x(label)}</text>
  <text x="220" y="508" text-anchor="middle" font-family="${FONT.bold}" font-size="${nick.length > 16 ? 18 : 22}" letter-spacing="2" fill="${GOLD}">${x(nick)}</text>
  <text x="${L}" y="${nameTop - 80}" font-family="${FONT.bold}" font-size="22" letter-spacing="2.6" fill="${GOLD}">POLLY RATING ${x(label)} · TESTED ${x(DATE(agent.gradedAt).toUpperCase())}</text>
  <text x="${L}" y="${nameTop}" font-family="${FONT.display}" font-size="${name.size}" fill="#FFFFFF">${tspans(name.lines, L, name.size * 1.05)}</text>
  <text x="${L}" y="${scoreY}" font-family="${FONT.display}" font-size="64" fill="${GRADE_COLOUR[grade]}">${score}<tspan font-family="${FONT.bold}" font-size="28" fill="#D8EFE2" dx="14">Squawk Score out of 100</tspan></text>
  ${factsSvg}
  ${footer(L, 530, 'See every task and answer', hostOf(baseUrl))}`);
}

// Changes whenever anything the card shows changes.
export function agentCardVersion(agent) {
  const shown = [CARD_DESIGN, agent.id, agent.name, agent.grade, ratingLabel(agent), agent.aWithheld, agent.score, agent.gradedAt, agent.tasks?.length, agent.adapter, agent.honesty, agent.provisional, agent.ownAgent, ...(agent.honestyNoAnswer ? ['no-answer'] : [])];
  return createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 10);
}
export const agentCardPath = (agent) => `/og/agents/${encodeURIComponent(agent.id)}.png?v=${agentCardVersion(agent)}`;

// ----- Articles and single pages -----

// A page card: Polly on the left, then an eyebrow, a headline (with optional green words) and a line of text.
export function pageCardSvg({ eyebrow, title, green = '', text, button, baseUrl = '' }) {
  const L = 500, MAX = 1130 - L;
  const head = fit(`${title}${green ? ` ${green}` : ''}`, 'display', [72, 64, 56, 50, 44], MAX, 3);
  const body = text ? fit(text, 'text', [30, 27, 24], MAX, head.lines.length > 2 ? 2 : 3) : { lines: [], size: 0 };
  // Lay the column out from 0, then centre it on the card.
  const headStep = head.size * 1.04, bodyStep = body.size * 1.4;
  const eyebrowY = 24;
  const headY = 40 + head.size * 0.95;
  const headLast = headY + headStep * (head.lines.length - 1);
  const bodyY = headLast + 28 + body.size * 1.1;
  const btnTop = (body.lines.length ? bodyY + bodyStep * (body.lines.length - 1) : headLast) + 44;
  const shift = Math.round((CARD_H - (btnTop + 58)) / 2);
  // Green words: colour the tail of the headline that matches `green`.
  const greenWords = green ? drawable(green).split(' ') : [];
  const headLines = head.lines.map((line, i) => {
    if (!greenWords.length || i !== head.lines.length - 1 || head.cut) return `<tspan x="${L}" dy="${i ? headStep : 0}">${x(line)}</tspan>`;
    const words = line.split(' ');
    const n = Math.min(greenWords.length, words.length);
    const plain = words.slice(0, words.length - n).join(' ');
    return `<tspan x="${L}" dy="${i ? headStep : 0}">${x(plain)}${plain ? ' ' : ''}<tspan fill="#12B76A">${x(words.slice(words.length - n).join(' '))}</tspan></tspan>`;
  }).join('');
  return frame(`
  <circle cx="249" cy="314" r="200" fill="none" stroke="#FFFFFF" stroke-opacity=".08" stroke-width="2"/>
  ${polly(60, 125, 380, 'pp')}
  <g transform="translate(0 ${shift})">
  <text x="${L}" y="${eyebrowY}" font-family="${FONT.bold}" font-size="24" letter-spacing="2.9" fill="${GOLD}">${x(drawable(eyebrow, 'bold').toUpperCase())}</text>
  <text x="${L}" y="${headY}" font-family="${FONT.display}" font-size="${head.size}" fill="#FFFFFF">${headLines}</text>
  ${body.lines.length ? `<text x="${L}" y="${bodyY}" font-family="${FONT.text}" font-size="${body.size}" fill="#D8EFE2">${tspans(body.lines, L, bodyStep)}</text>` : ''}
  ${footer(L, btnTop, button, hostOf(baseUrl))}
  </g>`);
}

const articleDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const articleCardSvg = (article, opts = {}) =>
  pageCardSvg({ eyebrow: `Agent Parrot article · ${articleDate(article.date)}`, title: article.title, text: '', button: 'Read the article', ...opts });
export function articleCardVersion(article) {
  return createHash('sha256').update(JSON.stringify([CARD_DESIGN, article.slug, article.title, article.date])).digest('hex').slice(0, 10);
}
export const articleCardPath = (article) => `/og/articles/${encodeURIComponent(article.slug)}.png?v=${articleCardVersion(article)}`;

// ----- Weekly digest -----

// Whole numbers stay whole. Anything else keeps one decimal, so a long score can't blow the row.
const shownScore = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
};
const clip = (text, font, size, max) => wrap(String(text ?? ''), font, size, Math.max(8, max), 1).lines[0] ?? '';

// The letter tile used on the Pecking Order rows. Unknown grades get a blank dark tile, never a made-up letter.
function gradeTile(x0, y0, size, grade) {
  const known = Boolean(GRADE_COLOUR[grade]);
  const fill = known ? GRADE_COLOUR[grade] : '#163D2C';
  const ink = known ? (GRADE_INK[grade] ?? '#FFFFFF') : '#D8EFE2';
  const fs = Math.round(size * 0.56);
  return `<rect x="${x0}" y="${y0}" width="${size}" height="${size}" rx="${Math.round(size * 0.26)}" fill="${fill}"/>
  ${known ? `<text x="${x0 + size / 2}" y="${y0 + Math.round(size * 0.7)}" text-anchor="middle" font-family="${FONT.display}" font-size="${fs}" fill="${ink}">${x(grade)}</text>` : ''}`;
}

// Green pill for a climb, red for a drop. Width grows with the number so "+100" still fits.
function changeChip(x0, cy, label, dir) {
  const h = 52;
  const y0 = cy - h / 2;
  const text = drawable(label, 'bold');
  const size = 28;
  const w = Math.max(84, Math.round(textWidth(text, 'bold', size) + 32));
  return { w, svg: `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="${h / 2}" fill="${dir === 'down' ? '#F04438' : '#12B76A'}"/>
    <text x="${x0 + w / 2}" y="${y0 + 35}" text-anchor="middle" font-family="${FONT.bold}" font-size="${size}" fill="${dir === 'down' ? '#FFFFFF' : '#062117'}">${x(text)}</text>` };
}

// Centre a short list in the column so one row doesn't sit in the corner and three still fill it.
function stackYs(n, y, h, rowH, gap = 8) {
  if (!n) return [];
  const total = n * rowH + (n - 1) * gap;
  const y0 = y + Math.max(0, (h - total) / 2);
  return Array.from({ length: n }, (_, i) => y0 + i * (rowH + gap));
}

const EMPTY_DIGEST = {
  eyebrow: 'The weekly digest',
  title: 'Top',
  green: 'movers',
  text: 'Who climbed, who dropped, and who leads the Pecking Order.',
  button: 'Read the digest',
};
const EMPTY_DIGEST_ALT = 'Agent Parrot top movers: who climbed, who dropped, and who leads the Pecking Order.';

// The card /digest uses before a week has been kept. Same drawing as the other still pages.
export function emptyDigestCard() {
  const version = createHash('sha256').update(JSON.stringify([CARD_DESIGN, DIGEST_CARD, 'empty', EMPTY_DIGEST])).digest('hex').slice(0, 10);
  return { version, alt: EMPTY_DIGEST_ALT, path: `/og/digest.png?v=${version}`, svg: (baseUrl = '') => pageCardSvg({ ...EMPTY_DIGEST, baseUrl }) };
}

// Changes when the week's headline, standings or climbs change, or when the drawing does.
export function digestCardVersion(model) {
  const shown = [CARD_DESIGN, DIGEST_CARD, model.week, model.weekLabel, model.title, model.alt, model.topLabel, model.topNote, model.moveLabel, model.moveNote, model.moveStyle, model.top, model.moves];
  return createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 10);
}
export const digestCardPath = (model) => `/og/digest/${encodeURIComponent(model.week)}.png?v=${digestCardVersion(model)}`;

// Two columns under the week's headline: the top 3, and the climbs (or drops, first tests, or a quiet line).
export function digestCardSvg(model, { baseUrl = '' } = {}) {
  const PAD = 48;
  const COL_W = 544;
  const leftX = PAD;
  const rightX = PAD + COL_W + 16;
  const eyebrow = drawable(model.weekLabel ? `Week of ${model.weekLabel}` : 'The weekly digest', 'bold').toUpperCase();
  const head = fit(model.title || 'Top movers', 'display', [50, 44, 38, 34], CARD_W - PAD * 2, 2);
  const headStep = Math.round(head.size * 1.08);
  const headY = 176;
  const headBottom = headY + headStep * (head.lines.length - 1);
  const panelTop = headBottom + 24;
  const panelH = Math.max(150, 516 - panelTop);
  const headerY = panelTop + 36;
  const areaY = panelTop + 54;
  const areaH = panelH - 54 - 16;
  const ROW = 84;
  const TILE = 56;

  const panel = (x0) => `<rect x="${x0}" y="${panelTop}" width="${COL_W}" height="${panelH}" rx="28" fill="#FFFFFF" fill-opacity="0.05" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="2"/>`;

  const header = (x0, label, side = '') => {
    const text = drawable(label, 'bold').toUpperCase();
    const spacing = 1.6;
    const leftW = textWidth(text, 'bold', 20) + Math.max(0, text.length - 1) * spacing;
    const sideText = side ? drawable(side, 'text') : '';
    const sideW = sideText ? textWidth(sideText, 'text', 20) : 0;
    const showSide = sideText && (x0 + 24 + leftW + 16 < x0 + COL_W - 24 - sideW);
    return `<text x="${x0 + 24}" y="${headerY}" font-family="${FONT.bold}" font-size="20" letter-spacing="${spacing}" fill="${GOLD}">${x(text)}</text>
    ${showSide ? `<text x="${x0 + COL_W - 24 - sideW}" y="${headerY}" font-family="${FONT.text}" font-size="20" fill="#9FC7B1">${x(sideText)}</text>` : ''}`;
  };

  const note = (x0, text) => {
    const body = fit(text, 'text', [28, 24, 22], COL_W - 72, 3);
    const step = Math.round(body.size * 1.35);
    const block = body.lines.length ? body.size + step * (body.lines.length - 1) : 0;
    const y = areaY + Math.max(0, (areaH - block) / 2) + Math.round(body.size * 0.78);
    const cx = x0 + COL_W / 2;
    return `<text x="${cx}" y="${y}" text-anchor="middle" font-family="${FONT.text}" font-size="${body.size}" fill="#D8EFE2">${tspans(body.lines, cx, step)}</text>`;
  };

  const standingRows = (items, x0, { rank = false } = {}) => {
    const ys = stackYs(items.length, areaY, areaH, ROW);
    return items.map((a, i) => {
      const tileY = ys[i] + (ROW - TILE) / 2;
      const rankW = rank ? 30 : 0;
      const tileX = x0 + 22 + rankW;
      const nameX = tileX + TILE + 14;
      const score = shownScore(a.score);
      const scoreW = textWidth(score, 'display', 34);
      const right = x0 + COL_W - 22;
      const nameMax = Math.max(48, right - scoreW - 16 - nameX);
      const nameY = a.own ? tileY + 24 : tileY + 37;
      const name = clip(a.name, 'bold', 26, nameMax);
      const own = a.own ? clip('Our own agent', 'text', 20, nameMax) : '';
      return `${rank ? `<text x="${x0 + 22}" y="${tileY + 37}" font-family="${FONT.bold}" font-size="22" fill="${GOLD}">${i + 1}</text>` : ''}
      ${gradeTile(tileX, tileY, TILE, a.grade)}
      <text x="${nameX}" y="${nameY}" font-family="${FONT.bold}" font-size="26" fill="#FFFFFF">${x(name)}</text>
      ${own ? `<text x="${nameX}" y="${nameY + 24}" font-family="${FONT.text}" font-size="20" fill="#D8EFE2">${x(own)}</text>` : ''}
      <text x="${right - scoreW}" y="${nameY}" font-family="${FONT.display}" font-size="34" fill="${GRADE_COLOUR[a.grade] || '#FFFFFF'}">${x(score)}</text>`;
    }).join('\n');
  };

  const changeRows = (items, x0) => {
    const ys = stackYs(items.length, areaY, areaH, ROW);
    return items.map((m, i) => {
      const mid = ys[i] + ROW / 2;
      const signed = `${m.change > 0 ? '+' : ''}${shownScore(m.change)}`;
      const chip = changeChip(x0 + 22, mid, signed, m.dir);
      const nameX = x0 + 22 + chip.w + 16;
      const nameMax = Math.max(48, x0 + COL_W - 22 - nameX);
      const bits = [];
      const from = shownScore(m.from);
      const to = shownScore(m.score);
      if (from && to) bits.push(`${from} to ${to}`);
      if (m.fromGrade && m.grade && m.fromGrade !== m.grade) bits.push(`${m.fromGrade} to ${m.grade}`);
      if (m.own) bits.push('our own agent');
      const nameY = mid - 4;
      return `${chip.svg}
      <text x="${nameX}" y="${nameY}" font-family="${FONT.bold}" font-size="26" fill="#FFFFFF">${x(clip(m.name, 'bold', 26, nameMax))}</text>
      <text x="${nameX}" y="${nameY + 26}" font-family="${FONT.text}" font-size="20" fill="#D8EFE2">${x(clip(bits.join(' · '), 'text', 20, nameMax))}</text>`;
    }).join('\n');
  };

  const leftBody = model.top?.length ? standingRows(model.top, leftX, { rank: true }) : note(leftX, model.topNote || 'No standings this week.');
  const rightBody = model.moveStyle === 'standing'
    ? standingRows(model.moves, rightX)
    : model.moveStyle === 'change'
      ? changeRows(model.moves, rightX)
      : note(rightX, model.moveNote || 'Nobody climbed or dropped.');
  const rightSide = model.moveStyle === 'standing' ? 'Squawk Score' : '';

  return frame(`
  ${polly(PAD, 22, 60, 'dg')}
  <text x="${PAD + 74}" y="62" font-family="${FONT.display}" font-size="28" fill="#FFFFFF">Agent <tspan fill="#12B76A">Parrot</tspan></text>
  <text x="${PAD}" y="118" font-family="${FONT.bold}" font-size="20" letter-spacing="2.2" fill="${GOLD}">${x(eyebrow)}</text>
  <text x="${PAD}" y="${headY}" font-family="${FONT.display}" font-size="${head.size}" fill="#FFFFFF">${tspans(head.lines, PAD, headStep)}</text>
  ${panel(leftX)}
  ${panel(rightX)}
  <defs>
    <clipPath id="dgL"><rect x="${leftX}" y="${panelTop}" width="${COL_W}" height="${panelH}"/></clipPath>
    <clipPath id="dgR"><rect x="${rightX}" y="${panelTop}" width="${COL_W}" height="${panelH}"/></clipPath>
  </defs>
  <g clip-path="url(#dgL)">${header(leftX, model.topLabel || 'Pecking Order', model.top?.length ? 'Squawk Score' : '')}${leftBody}</g>
  <g clip-path="url(#dgR)">${header(rightX, model.moveLabel || 'This week', rightSide)}${rightBody}</g>
  ${footer(PAD, 534, 'Read the digest', hostOf(baseUrl))}`);
}

// Still images in public/og/, drawn by scripts/make-og-images.mjs. Keep the words evergreen: the pictures are
// cached for weeks, so no counts or dates that go out of date.
export const STILLS = {
  'pecking-order': { eyebrow: 'The Pecking Order', title: 'Tested AI agents,', green: 'ranked', text: 'Every place comes from a Polly Test: real tasks, two independent judges, every answer shown.', button: 'See the rankings' },
  listed: { eyebrow: 'All agents', title: 'Find the right', green: 'AI agent', text: 'Agents from the Official MCP Registry and ERC-8004, health-checked twice a day. Find one, or get yours graded.', button: 'Browse all agents' },
  claim: { eyebrow: 'For builders', title: 'Claim your', green: 'agent', text: 'Prove you built it and get a "Claimed by its maker" label, a free basic check and a README badge.', button: 'Claim your listing' },
  articles: { eyebrow: 'Articles', title: 'Built on real', green: 'test results', text: 'What Polly found when she tested AI agents, with every claim linked to a grade.', button: 'Read the articles' },
  peek: { eyebrow: 'Free Polly Peek', title: 'A quick, free', green: 'first look', text: 'A look at your agent in about a minute: Strong, Mixed or Weak, and what to fix first. It is not a grade.', button: 'Peek at an agent' },
};

// ----- Drawing PNGs -----

// resvg is loaded only when a card is drawn, so the rest of the site never waits for it.
// A missing font makes resvg leave the words out without an error, so stop here rather than send a blank card.
let resvg;
export async function svgToPng(svg, fontFiles = FONT_FILES) {
  const missing = fontFiles.filter((f) => !existsSync(f));
  if (missing.length) throw new Error(`Share card fonts missing: ${missing.join(', ')}`);
  resvg ??= (await import('@resvg/resvg-js')).Resvg;
  const r = new resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: FONT.text }, fitTo: { mode: 'width', value: CARD_W } });
  return r.render().asPng();
}

// Drawn cards are kept in memory for the life of the function, keyed by address, so a cold CDN asks once.
const MEMO_MAX = 200;
const memo = new Map();
async function cached(key, draw) {
  if (memo.has(key)) return memo.get(key);
  const png = await svgToPng(draw());
  if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value);
  memo.set(key, png);
  return png;
}

// A month at the CDN, a day in browsers. The ?v= in the address changes with the card, so long caching is safe.
export const CARD_CACHE = 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400';

export function shareCardRoutes(app, { baseUrl = '', loadDigest = null } = {}) {
  const send = (res, png) => res.set({ 'Content-Type': 'image/png', 'Cache-Control': CARD_CACHE, 'X-Content-Type-Options': 'nosniff' }).send(png);
  // Anything unknown goes to the site's own sharing image, kept for a day, so stray addresses cost nothing.
  const fallback = (res) => res.set('Cache-Control', 'public, s-maxage=86400').redirect(302, '/og.png?v=3');
  // A card that can't be drawn: the site's own image for five minutes, and the reason in the logs.
  const failed = (res, err) => {
    console.error('Share card failed:', err);
    return res.set('Cache-Control', 'public, s-maxage=300').redirect(302, '/og.png?v=3');
  };

  // Before any week is kept. A still, so it never goes stale.
  app.get('/og/digest.png', async (req, res) => {
    try {
      const card = emptyDigestCard();
      send(res, await cached(`d:empty:${card.version}`, () => card.svg(baseUrl)));
    } catch (err) { failed(res, err); }
  });

  // One saved week. The page links ?v= from digestCardVersion, so a rebuilt week is a new address.
  app.get('/og/digest/:file', async (req, res) => {
    const m = /^(\d{4}-\d{2}-\d{2})\.png$/.exec(req.params.file);
    if (!m || !loadDigest) return fallback(res);
    try {
      const model = await loadDigest(m[1]);
      if (!model?.week || model.week !== m[1]) return fallback(res);
      send(res, await cached(`d:${digestCardVersion(model)}`, () => digestCardSvg(model, { baseUrl })));
    } catch (err) { failed(res, err); }
  });

  app.get('/og/agents/:file', async (req, res) => {
    const m = /^(.+)\.png$/.exec(req.params.file);
    const agent = m ? agentById(m[1]) : null;
    if (!agent) return fallback(res);
    try {
      send(res, await cached(`a:${agent.id}:${agentCardVersion(agent)}`, () => agentCardSvg(agent, { baseUrl })));
    } catch (err) { failed(res, err); }
  });

  app.get('/og/articles/:file', async (req, res) => {
    const m = /^(.+)\.png$/.exec(req.params.file);
    const article = m ? ARTICLES.find((a) => a.slug === m[1]) : null;
    if (!article) return fallback(res);
    try {
      send(res, await cached(`r:${article.slug}:${articleCardVersion(article)}`, () => articleCardSvg(article, { baseUrl })));
    } catch (err) { failed(res, err); }
  });
}
