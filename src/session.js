import { createHmac, timingSafeEqual } from 'node:crypto';

// Small signed-cookie session: the cookie holds JSON plus an HMAC so it can't be forged.
const COOKIE = 'ap_session';
// A plain marker the browser can read (the session cookie itself can't be read by scripts). It holds nothing but "1".
// Public pages are cached for signed-out visitors; when a member gets one of those copies, the page sees this
// marker and loads a fresh copy (see FRESH_FOR_MEMBERS in views.js).
export const MEMBER_MARK = 'ap_m';
// Members stay signed in for 90 days, and each visit pushes that back (at most once a day).
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

function sign(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function readSession(req, secret) {
  const raw = parseCookies(req.headers.cookie)[COOKIE];
  if (!raw) return {};
  const [payload, mac] = raw.split('.');
  if (!payload || !mac) return {};
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return {};
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp && data.exp < Date.now()) return {};
    return data;
  } catch {
    return {};
  }
}

export function writeSession(res, data, secret, secure, maxAgeSeconds = MAX_AGE_SECONDS) {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + maxAgeSeconds * 1000 })).toString('base64url');
  res.cookie(COOKIE, `${payload}.${sign(payload, secret)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: maxAgeSeconds * 1000,
    path: '/',
  });
  if (data.uid) setMemberMark(res, secure, maxAgeSeconds);
}

export function setMemberMark(res, secure, maxAgeSeconds = MAX_AGE_SECONDS) {
  res.cookie(MEMBER_MARK, '1', { sameSite: 'lax', secure, maxAge: maxAgeSeconds * 1000, path: '/' });
}

// Re-issue a signed-in member's cookie once it is a day old, so regular visitors never get logged out.
export function renewSession(req, res, secret, secure) {
  const { uid, exp } = req.session;
  if (uid && exp && exp - Date.now() < MAX_AGE_SECONDS * 1000 - RENEW_AFTER_MS) {
    writeSession(res, { uid }, secret, secure);
  }
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
  res.clearCookie(MEMBER_MARK, { path: '/' });
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const value = part.slice(i + 1).trim();
    // One badly encoded cookie (another site's script on the domain, a hand edit) must not break every page:
    // decodeURIComponent throws on a stray "%", so keep that value as it is.
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(value);
    } catch {
      out[part.slice(0, i).trim()] = value;
    }
  }
  return out;
}

// After sign-in, only a path on this site is followed. Protocol-relative //..., backslashes, spaces and
// sign-in pages themselves are refused so ?next= cannot send someone off-site or into a loop.
export function safeNext(v) {
  if (typeof v !== 'string' || !v) return null;
  if (!v.startsWith('/') || v.startsWith('//') || /[\\\s]/.test(v) || v.length > 300) return null;
  return /^\/(signin|signup|join|auth|logout|remove|me|login|register)(?:$|[/?#])/.test(v) ? null : v;
}

// Sign-in or sign-up address that brings the visitor back to `next` afterwards.
export function signInHref(next, mode = 'signin') {
  const path = mode === 'signup' ? '/signup' : '/signin';
  const safe = safeNext(next);
  return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
}
