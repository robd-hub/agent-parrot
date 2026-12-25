// Text that comes from other people's servers, made safe to keep.

// One tidy line of at most `max` characters. JavaScript counts most emoji as two, so a plain cut can leave half of one
// behind, and Postgres refuses JSON with half an emoji in it (it stopped the health checks, Dec 2026).
export function clip(s, max) {
  const t = String(s ?? '').replace(/\0/g, '').replace(/\s+/g, ' ').trim();
  const cut = t.length > max ? `${t.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : t;
  return cut.toWellFormed();
}

// JSON that Postgres always takes: a half emoji becomes "�" and a zero character is dropped, wherever they sit.
export const safeJson = (value) => JSON.stringify(value, (key, v) => (typeof v === 'string' ? v.replace(/\0/g, '').toWellFormed() : v));
