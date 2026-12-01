// Per-request timing, sent back as a Server-Timing header so anyone can see in the browser's network panel (or with
// curl -I) where a page's time went: waiting for a database connection, running queries, or building the HTML.
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage();

// Express middleware: starts the clock and adds the header just before the response goes out.
export function serverTiming(req, res, next) {
  const t = { start: performance.now(), db: 0, queries: 0, connect: 0, connects: 0 };
  const writeHead = res.writeHead;
  res.writeHead = function (...args) {
    if (!res.headersSent) {
      const total = performance.now() - t.start;
      const parts = [`total;dur=${total.toFixed(1)}`];
      if (t.queries) parts.push(`db;dur=${t.db.toFixed(1)};desc="${t.queries} queries"`);
      if (t.connects) parts.push(`connect;dur=${t.connect.toFixed(1)};desc="${t.connects} new connections"`);
      res.setHeader('Server-Timing', parts.join(', '));
    }
    return writeHead.apply(this, args);
  };
  store.run(t, next);
}

// Wraps a database call so its time counts towards this request. `kind` is 'db' (a query) or 'connect'.
export async function timed(kind, fn) {
  const t = store.getStore();
  if (!t) return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    const ms = performance.now() - start;
    if (kind === 'connect') { t.connect += ms; t.connects++; } else { t.db += ms; t.queries++; }
  }
}
