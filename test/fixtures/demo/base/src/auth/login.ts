import type { Request, Response } from 'express';
import { z } from 'zod';
import { createSession } from './session';
import { verifyPassword } from './password';
import type { UserStore } from '../users/store';
import { logger } from '../logger';

const LoginBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(512),
});

// Same body for an unknown email and a wrong password, so the endpoint
// can't be used to find out which accounts exist.
const INVALID = { error: 'invalid_credentials' } as const;

// Hash of a random string, compared when the email is unknown so both
// failure paths take about the same time.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$Zq0n0ODqC3M6Wq2mXyqv3w';

function sendInvalid(res: Response): void {
  res.status(401).json(INVALID);
}

function clientAddress(req: Request): string {
  // `trust proxy` is set in app.ts, so req.ip is the real client address.
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

export interface LoginDeps {
  users: UserStore;
}

export function makeLoginHandler({ users }: LoginDeps) {
  return async function login(req: Request, res: Response): Promise<void> {
    const { email, password } = LoginBody.parse(req.body);
    // TODO(security): rate-limit failed attempts before this endpoint
    // is exposed on the public API (SEC-112).
    const user = await users.findByEmail(email);
    const ok = await verifyPassword(
      user?.passwordHash ?? DUMMY_HASH,
      password,
    );

    if (user && ok && user.disabledAt) {
      // A right password on a disabled account gets the same answer as a wrong one.
      logger.info('login to disabled account', { userId: user.id });
      return sendInvalid(res);
    }

    if (user && ok && user.passwordResetRequired) {
      res.status(403).json({ error: 'password_reset_required' });
      return;
    }

    if (!user || !ok) {
      logger.info('login failed', { email, ip: clientAddress(req) });
      return sendInvalid(res);
    }

    const session = await createSession(user.id, { ip: clientAddress(req), userAgent: req.get('user-agent') });
    res.cookie('sid', session.id, session.cookieOptions);
    res.status(200).json({ userId: user.id, expiresAt: session.expiresAt });
  };
}
