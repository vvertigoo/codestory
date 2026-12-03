import type { AppConfig } from './types';
import { sessionConfig } from './session';

export const config: AppConfig = {
  env: (process.env.NODE_ENV as AppConfig['env']) ?? 'development',
  port: Number(process.env.PORT ?? 3000),

  redis: {
    url: process.env.REDIS_URL ?? 'redis://localhost:6379/0',
    keyPrefix: process.env.REDIS_KEY_PREFIX ?? 'app:',
  },

  session: sessionConfig,
  rateLimit: {
    // Failed logins allowed per client inside a sliding window.
    login: {
      keyPrefix: 'rl:', maxAttempts: 5, windowMs: 15 * 60 * 1000,
    },
  },

  mail: {
    from: process.env.MAIL_FROM ?? 'no-reply@example.com',
    smtpUrl: process.env.SMTP_URL,
  },

  logLevel: (process.env.LOG_LEVEL as AppConfig['logLevel']) ?? 'info',
};
