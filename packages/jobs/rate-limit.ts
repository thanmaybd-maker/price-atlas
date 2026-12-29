import Redis from 'ioredis';
import { createHash } from 'node:crypto';
let client: Redis;
export const DAY = 24 * 3600_000;
/** Counts `by` against a subject and says whether that is more than its limit for the time span. */
export async function limited(subject: string, limit = 60, spanMs = 60_000, by = 1) {
  if (!process.env.REDIS_URL)
    throw new Error('REDIS_URL is required for distributed request limits.');
  if (!client) {
    client = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 5000,
      retryStrategy: () => null,
    });
    client.on('error', () => {});
  }
  const key = `atlas:limit:${createHash('sha256').update(subject).digest('hex')}`;
  const count = await client.eval(
    "local n=redis.call('INCRBY',KEYS[1],ARGV[2]); if n==tonumber(ARGV[2]) then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
    1,
    key,
    spanMs,
    by,
  );
  return Number(count) > limit;
}
