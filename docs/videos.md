# Videos on the site

Short Polly videos sit on the pages they explain. Everything is driven by `data/videos.json` and `src/videos.js`.

| Video | Page(s) | Status |
| --- | --- | --- |
| `explainer` (about a minute) | home, `/about` | waiting for the re-made cut |
| `polly-peek` | `/lite` (Polly Peek) | live: v8 (7 Dec 2026) |
| `how-a-grade-is-made` | `/methodology` | waiting |
| `cheap-first-cost` | `/cost-check` | waiting |
| `who-checked-make-fun`, `-erc8004`, `-neutral-checker` (4:5) | the matching articles | waiting |

`/videos` lists every finished video (linked in the footer once there is one, and in the sitemap).
The weekly Pecking Order clip and builder shout-outs are for social posts only, not the site.

## Adding or replacing a video

1. Take the finished mp4 (from project files `video/<name>/`) and run
   `scripts/prepare-video.sh <source.mp4> <id>-<version> <poster second>`, e.g.
   `scripts/prepare-video.sh polly-peek-20s-v9.mp4 polly-peek-v9 12`. It writes a 720p copy and a poster into
   `public/video/` and prints the size (aim for under 3 MB; the test fails over 6 MB).
2. In `data/videos.json`, set that video's `file`, `poster`, `seconds`, `added` and `transcript` (the spoken words).
   For a 4:5 clip keep `width` 864 / `height` 1080.
3. Delete the old version's two files from `public/video/`. Names carry a version because they are cached for a year.
4. `npm test`, then a PR for Rob.

## How they load

- Nothing plays by itself: `preload="none"`, no autoplay, so a page only downloads the poster (about 50 KB) until
  someone presses play. Sound is on when they do; the captions are burned into the picture, and "Read the words" has
  the text.
- Files are served from `public/video/` by Vercel's CDN (same site, so no new security policy entries). That's fine
  for a handful of short clips. If the videos grow past roughly 50 MB in total, move them to Vercel Blob and put the
  full URLs in `file` and `poster` (the `media-src` in `CONTENT_SECURITY_POLICY` would then need the Blob host).
