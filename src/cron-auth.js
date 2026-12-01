// Guard for the /api/cron/* endpoints. Vercel sends `Authorization: Bearer <CRON_SECRET>` with every cron call
// when CRON_SECRET is set in the project. On Vercel (and in production) the secret is required: without it the
// crons refuse to run at all, so nobody outside can trigger the heavy jobs. Locally and in tests, where
// requireCronSecret is off, the crons stay open unless a secret is given.
import { timingSafeEqual } from 'node:crypto';

export function cronGuard(config, req, res) {
  const secret = config.cronSecret;
  if (!secret) {
    if (!config.requireCronSecret) return true;
    res.status(503).json({ error: 'CRON_SECRET is not set' });
    return false;
  }
  const given = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  res.status(401).json({ error: 'unauthorised' });
  return false;
}
