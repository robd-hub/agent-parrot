// Site videos. data/videos.json says which video goes on which page; a video only shows once its `file` is set,
// so a slot can wait for a finished cut without changing any page. How-to in docs/videos.md.
import { readFileSync } from 'node:fs';
import { BRAND, YOUTUBE_URL, esc, layout, siteUrl } from './views.js';

const DATA = JSON.parse(readFileSync(new URL('../data/videos.json', import.meta.url), 'utf8'));

export const allVideos = (list = DATA.videos) => list.filter((v) => v.file);
export const videosFor = (path, list = DATA.videos) => allVideos(list).filter((v) => (v.places ?? []).includes(path));

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// One video: plays only when pressed (no autoplay, nothing downloaded but the poster until then), sound on, captions
// burned in, and the words underneath for anyone who can't play it.
export function videoFigure(v, { className = '' } = {}) {
  const tall = v.height > v.width;
  return `<figure class="site-video${tall ? ' tall' : ''}${className ? ` ${esc(className)}` : ''}" id="video-${esc(v.id)}">
    <video controls playsinline preload="none"${v.poster ? ` poster="${esc(v.poster)}"` : ''} width="${Number(v.width)}" height="${Number(v.height)}"
      aria-label="${esc(v.title)}"><source src="${esc(v.file)}" type="video/mp4"></video>
    <figcaption><b>${esc(v.title)}</b>${v.seconds ? ` <span class="muted">· ${clock(v.seconds)}</span>` : ''}${v.blurb ? ` <span class="muted">${esc(v.blurb)}</span>` : ''}
      ${v.transcript ? `<details class="small"><summary>Read the words</summary><p>${esc(v.transcript)}</p></details>` : ''}</figcaption>
  </figure>`;
}

// Every finished video for a page, or '' when none is ready yet.
export function pageVideos(path, { heading = '', className = '' } = {}) {
  const list = videosFor(path);
  if (!list.length) return '';
  return `<section class="video-slot" aria-label="Video">${heading ? `<h2>${esc(heading)}</h2>` : ''}${list.map((v) => videoFigure(v, { className })).join('')}</section>`;
}

// schema.org VideoObject, so search engines and AI agents can find the videos.
export const videoJsonLd = (v) => ({
  '@type': 'VideoObject', name: v.title, description: v.blurb || v.title,
  thumbnailUrl: v.poster ? siteUrl(v.poster) : undefined, contentUrl: siteUrl(v.file),
  uploadDate: v.added || undefined, duration: v.seconds ? `PT${Math.round(v.seconds)}S` : undefined,
  ...(v.transcript ? { transcript: v.transcript } : {}),
});

// /videos: every finished video in one place, with a link to the page each one belongs to.
const PAGE_NAMES = { '/': 'the home page', '/about': 'How Agent Parrot works', '/lite': 'Free Polly Peek', '/methodology': 'How a Polly grade is made', '/cost-check': 'Cost Check' };
const placeName = (p) => PAGE_NAMES[p] ?? (p.startsWith('/articles/') ? 'the article' : p);

export function videosPage(list = DATA.videos) {
  const ready = allVideos(list);
  return layout('Videos', `<section class="page-head"><p class="eyebrow">Watch</p><h1>Polly on video</h1>
      <p class="lead">Short videos about how ${esc(BRAND)} checks AI agents. Each one plays only when you press play.</p>
      <p><a class="btn small ghost" href="${YOUTUBE_URL}" rel="noopener">More on our YouTube channel</a></p></section>
    ${ready.length ? ready.map((v) => `${videoFigure(v)}
      ${v.places?.length ? `<p class="muted small">More on ${v.places.map((p) => `<a href="${esc(p)}">${esc(placeName(p))}</a>`).join(', ')}.</p>` : ''}`).join('')
    : '<p class="card section">Polly is still filming. Check back soon.</p>'}`,
  { description: `Short videos about how ${BRAND} tests AI agents.`, jsonLd: () => (ready.length ? ready.map(videoJsonLd) : null) });
}
