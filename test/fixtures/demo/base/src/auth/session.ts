import { randomBytes } from 'node:crypto';
import type { CookieOptions } from 'express';
import { config } from '../../config';
import { redis } from '../redis';

export interface Session {
  id: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  ip?: string;
  userAgent?: string;
  cookieOptions: CookieOptions;
}

export interface SessionMeta {
  ip?: string;
  userAgent?: string;
}

const SESSION_PREFIX = 'sess:';
const USER_SESSIONS_PREFIX = 'user-sessions:';

function newSessionId(): string {
  // 256 bits, URL-safe. The id is the only secret in the cookie,
  // so it must never be logged.
  return randomBytes(32).toString('base64url');
}

/**
 * Creates a session for an authenticated user and stores it in Redis.
 * The caller sets the cookie; this module never touches the response.
 */
export async function createSession(
  userId: string,
  meta: SessionMeta = {},
): Promise<Session> {
  const now = Date.now();
  const { ttlSeconds, cookieMaxAgeMs } = config.session;
  const session: Session = {
    id: newSessionId(),
    userId,
    createdAt: now,
    expiresAt: now + ttlSeconds * 1000,
    ip: meta.ip,
    userAgent: meta.userAgent?.slice(0, 256),
    cookieOptions: {
      httpOnly: true,
      secure: config.env !== 'development',
      sameSite: 'lax',
      maxAge: cookieMaxAgeMs,
    },
  };

  await redis.set(SESSION_PREFIX + session.id, JSON.stringify(session), 'EX', ttlSeconds);
  await redis.sadd(USER_SESSIONS_PREFIX + userId, session.id);
  return session;
}

export async function readSession(id: string): Promise<Session | null> {
  const raw = await redis.get(SESSION_PREFIX + id);
  if (!raw) return null;
  const session = JSON.parse(raw) as Session;
  return session.expiresAt > Date.now() ? session : null;
}

export async function destroySession(id: string): Promise<void> {
  const session = await readSession(id);
  await redis.del(SESSION_PREFIX + id);
  if (session) await redis.srem(USER_SESSIONS_PREFIX + session.userId, id);
}
