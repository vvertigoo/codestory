import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import Redis from 'ioredis';
import { SlidingWindowLimiter } from '../../src/auth/rate-limiter';

const redis = new Redis(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15');
const MINUTE = 60_000;
const WINDOW = 15 * MINUTE;
const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);

function limiter(max = 5, windowMs = WINDOW) {
  return new SlidingWindowLimiter(redis, max, windowMs);
}

/** Records `times` failures for `key`, `gapMs` apart, starting at `start`. */
async function fail(l: SlidingWindowLimiter, key: string, times: number, start = T0, gapMs = 1000) {
  for (let i = 0; i < times; i++) {
    await l.recordFailure(key, start + i * gapMs);
  }
}

beforeEach(async () => {
  await redis.flushdb();
});

afterAll(async () => {
  await redis.quit();
});

describe('SlidingWindowLimiter.check', () => {
  it('allows a client with no recorded failures', async () => {
    const verdict = await limiter().check('1.2.3.4|ana@example.com', T0);
    expect(verdict).toEqual({ allowed: true, attempts: 0, retryAfterSec: 0 });
  });

  it('blocks on the fifth failure inside the window', async () => {
    const l = limiter();
    await fail(l, 'k', 5);
    const verdict = await l.check('k', T0 + 10_000);
    expect(verdict.allowed).toBe(false);
    expect(verdict.attempts).toBe(5);
  });

  it('reports seconds until the oldest failure leaves the window', async () => {
    const l = limiter();
    await fail(l, 'k', 5, T0, MINUTE);
    const verdict = await l.check('k', T0 + 5 * MINUTE);
    // The failure at T0 leaves the window at T0 + 15 min: 10 minutes from now.
    expect(verdict.retryAfterSec).toBe(10 * 60);
  });

  it('still blocks exactly at the window boundary', async () => {
    const l = limiter();
    await fail(l, 'k', 5, T0, 0);
    const verdict = await l.check('k', T0 + WINDOW);
    expect(verdict.allowed).toBe(false);
  });

  it('allows again one millisecond after the boundary', async () => {
    const l = limiter();
    await fail(l, 'k', 5, T0, 0);
    const verdict = await l.check('k', T0 + WINDOW + 1);
    expect(verdict.allowed).toBe(true);
    expect(verdict.attempts).toBe(0);
  });

  it('slides: old failures stop counting one at a time', async () => {
    const l = limiter();
    await fail(l, 'k', 5, T0, MINUTE);
    // At T0 + 15 min + 1 ms only the failure at T0 has left the window.
    const verdict = await l.check('k', T0 + WINDOW + 1);
    expect(verdict.attempts).toBe(4);
    expect(verdict.allowed).toBe(true);
  });

  it('keeps clients apart', async () => {
    const l = limiter();
    await fail(l, '1.2.3.4|ana@example.com', 5);
    const other = await l.check('1.2.3.4|ben@example.com', T0 + 1000);
    expect(other.allowed).toBe(true);
  });

  it('fails open when Redis is unreachable', async () => {
    const broken = new Redis({ port: 1, lazyConnect: true, maxRetriesPerRequest: 0 });
    const verdict = await new SlidingWindowLimiter(broken).check('k', T0);
    expect(verdict.allowed).toBe(true);
    broken.disconnect();
  });
});

describe('SlidingWindowLimiter.recordFailure', () => {
  it('stores one member per failure, even within the same millisecond', async () => {
    const l = limiter();
    await fail(l, 'k', 3, T0, 0);
    expect(await redis.zcard('rl:login:k')).toBe(3);
  });

  it('expires the key with the window', async () => {
    await limiter().recordFailure('k', T0);
    const ttl = await redis.pttl('rl:login:k');
    expect(ttl).toBeGreaterThan(WINDOW - 1000);
    expect(ttl).toBeLessThanOrEqual(WINDOW);
  });
});

describe('SlidingWindowLimiter.reset', () => {
  it('clears the counter after a successful login', async () => {
    const l = limiter();
    await fail(l, 'k', 5);
    await l.reset('k');
    expect((await l.check('k', T0 + 1000)).allowed).toBe(true);
  });

  it('leaves other clients untouched', async () => {
    const l = limiter();
    await fail(l, 'a', 5);
    await fail(l, 'b', 5);
    await l.reset('a');
    expect((await l.check('b', T0 + 10_000)).allowed).toBe(false);
  });
});
