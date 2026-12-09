// Draws the still share images in public/og/ for pages that have no card of their own to generate.
// Same flat Polly drawing as the generated cards (src/share-cards.js). Run: node scripts/make-og-images.mjs
// Then bump OG_PAGE_VERSION in src/views.js if an existing picture changed, so X fetches the new one.
// The words are STILLS in src/share-cards.js.
import { writeFileSync } from 'node:fs';
import { pageCardSvg, svgToPng, STILLS } from '../src/share-cards.js';

const BASE = 'https://agentparrot.app';

const out = new URL('../public/og/', import.meta.url);
for (const [name, card] of Object.entries(STILLS)) {
  writeFileSync(new URL(`${name}.png`, out), await svgToPng(pageCardSvg({ ...card, baseUrl: BASE })));
  console.log(`public/og/${name}.png`);
}
