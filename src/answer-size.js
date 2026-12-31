// Answer size and response time: the first two value signals beside the grade (display only here; the grader takes
// points off a tool server's score for them itself from rulebook 5.0, saved as `pointsOff`).
// Answer size is how much text an agent hands back per task, in tokens. Whoever calls the agent (another agent's
// model, usually) has to read all of it, and pays for those tokens. Worked out by `npm run sync-grades` from the
// grader's saved answers; response time comes from the grader's `answerMs` (runs from 16 Dec 2026 on).

// A token is roughly four characters of English text. An estimate, said as "about" wherever it is shown.
export const CHARS_PER_TOKEN = 4;
// Size bands for a typical answer, in tokens: light under LIGHT_BELOW, heavy from HEAVY_FROM.
export const LIGHT_BELOW = 1000;
export const HEAVY_FROM = 5000;
// A typical answer this quick counts as fast, and this slow as slow, on the rating report.
export const FAST_MS = 5000;
export const SLOW_MS = 30000;

export const estimateTokens = (text) => Math.ceil(String(text ?? '').length / CHARS_PER_TOKEN);

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// The middle answer size of a run's tasks, from the full saved answers (not the shortened excerpts on the site), or from
// the length the grader counted before it cut a long one (`reply`, from rulebook 5.0).
export function answerSizeOf(outputs, tasks = []) {
  const tokens = median((outputs ?? []).map((o, i) => (Number.isFinite(tasks[i]?.reply?.chars) ? Math.ceil(tasks[i].reply.chars / CHARS_PER_TOKEN) : estimateTokens(o))));
  return tokens === null ? null : { tokens, tasks: outputs.length };
}

// The middle response time of a run's tasks, or null when the grader didn't time them (older runs).
export const answerMsOf = (tasks) => median((tasks ?? []).map((t) => t.answerMs));

export const sizeBand = (tokens) => (!Number.isFinite(tokens) ? null : tokens < LIGHT_BELOW ? 'light' : tokens < HEAVY_FROM ? 'medium' : 'heavy');

// "about 400 tokens", "about 5,500 tokens".
export function tokensText(tokens) {
  const rounded = tokens < 1000 ? Math.max(10, Math.round(tokens / 10) * 10) : Math.round(tokens / 100) * 100;
  return `about ${rounded.toLocaleString('en-US')} tokens`;
}

// "0.4 seconds", "2.3 seconds", "14 seconds", "1 min 5 s".
export function secondsText(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const s = ms / 1000;
  if (s < 10) return `${s.toFixed(1)} seconds`;
  if (s < 60) return `${Math.round(s)} seconds`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}
