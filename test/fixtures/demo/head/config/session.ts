// How long a login lasts. Read by src/auth/session.ts.
export const sessionConfig = {
  ttlSeconds: 24 * 60 * 60,
  cookieMaxAgeMs: 24 * 60 * 60 * 1000,
  renewWhenRemainingSeconds: 60 * 60,
} as const;
