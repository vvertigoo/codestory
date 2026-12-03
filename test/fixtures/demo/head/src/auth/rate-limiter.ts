import type { Redis } from 'ioredis';
import { config } from '../../config';
import { logger } from '../logger';

/**
 * Sliding-window limiter for login attempts. Every failed attempt is a
 * member of a Redis sorted set, scored by its timestamp. A client is
 * blocked while the set holds `maxAttempts` entries inside the window.
 */

// Limits come from config so ops can tune them without a code change.
const { keyPrefix, maxAttempts, windowMs } = config.rateLimit.login;

export interface LimitVerdict {
  allowed: boolean;
  /** Failures counted inside the current window. */
  attempts: number;
  /** Seconds until the oldest counted failure leaves the window. */
  retryAfterSec: number;
}

export class SlidingWindowLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly max = maxAttempts,
    private readonly windowMillis = windowMs,
  ) {}

  private key(clientKey: string): string {
    return `${keyPrefix}login:${clientKey}`;
  }

  /**
   * Reports whether the client may attempt a login right now.
   * Records nothing; call recordFailure() after a wrong password.
   */
  async check(clientKey: string, now = Date.now()): Promise<LimitVerdict> {
    const key = this.key(clientKey);
    const windowStart = now - this.windowMillis;

    let entries: string[];
    try {
      const [, range] = await this.redis
        .multi()
        .zremrangebyscore(key, 0, windowStart - 1)
        .zrange(key, 0, -1, 'WITHSCORES')
        .exec()
        .then((res) => res ?? []);
      entries = (range?.[1] as string[]) ?? [];
    } catch (err) {
      // Fail open: a Redis outage must not lock every user out.
      logger.warn('rate limiter unavailable, allowing login', { err });
      return { allowed: true, attempts: 0, retryAfterSec: 0 };
    }

    const scores: number[] = [];
    for (let i = 1; i < entries.length; i += 2) scores.push(Number(entries[i]));
    const oldest = scores[0];

    const attempts = scores.length;
    const blocked = attempts >= this.max && now - oldest <= this.windowMillis;
    const retryAfterSec = blocked
      ? Math.ceil((oldest + this.windowMillis - now) / 1000)
      : 0;

    return { allowed: !blocked, attempts, retryAfterSec };
  }

  /** Records one failed attempt. The key expires with the window. */
  async recordFailure(clientKey: string, now = Date.now()): Promise<void> {
    const key = this.key(clientKey);
    const member = `${now}:${Math.random().toString(36).slice(2, 8)}`;
    await this.redis
      .multi()
      .zadd(key, now, member)
      .pexpire(key, this.windowMillis)
      .exec();
  }

  /** Clears the counter after a successful login. */
  async reset(clientKey: string): Promise<void> {
    await this.redis.del(this.key(clientKey));
  }
}

export function createLoginLimiter(redis: Redis): SlidingWindowLimiter {
  return new SlidingWindowLimiter(redis);
}
