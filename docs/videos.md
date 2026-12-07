# Videos on the site

Short Polly videos sit on the pages they explain. Everything is driven by `data/videos.json` and `src/videos.js`.

| Video | Page(s) | Live version (7 Dec 2026, Sam voice) |
| --- | --- | --- |
| `explainer` "What is Agent Parrot?" | home, `/about` | explainer-v6 |
| `polly-peek` | `/lite` (Polly Peek) | polly-peek-v8 |
| `how-a-grade-is-made` | `/methodology` | how-a-grade-is-made-v4 |
| `cheap-first-cost` | `/cost-check` | cheap-first-cost-v4 |
| `who-checked-make-fun`, `-erc8004`, `-neutral-checker` (4:5, 576x720) | the make.fun article, the launch story, "Who checked the work?" | who-checked-1-v4, -2-v4, -3-v3 |

Videos stay on our own site, not YouTube (Rob, 7 Dec 2026).

`/videos` lists every finished video (linked in the footer once there is one, and in the sitemap).
The weekly Pecking Order clip and builder shout-outs are for social posts only, not the site.

## Adding or replacing a video

1. Take the finished mp4 (from project files `video/<name>/`) and run
   `scripts/prepare-video.sh <source.mp4> <id>-<version> <poster second>`, e.g.
   `scripts/prepare-video.sh polly-peek-20s-v9.mp4 polly-peek-v9 12`. It writes a 720p copy and a poster into
   `public/video/` and prints the size (aim for under 3 MB; the test fails over 6 MB).
2. In `data/videos.json`, set that video's `file`, `poster`, `seconds`, `added` and `transcript` (the spoken words).
   For a 4:5 clip set `width` 576 / `height` 720.
3. Delete the old version's two files from `public/video/`. Names carry a version because they are cached for a year.
4. `npm test`, then a PR for Rob.

## How they load

- Nothing plays by itself: `preload="none"`, no autoplay, so a page only downloads the poster (about 50 KB) until
  someone presses play. Sound is on when they do; the captions are burned into the picture, and "Read the words" has
  the text.
- Files are served from `public/video/` by Vercel's CDN (same site, so no new security policy entries). That's fine
  for a handful of short clips. If the videos grow past roughly 50 MB in total, move them to Vercel Blob and put the
  full URLs in `file` and `poster` (the `media-src` in `CONTENT_SECURITY_POLICY` would then need the Blob host).
