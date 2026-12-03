// errors.ts: unchanged line 1
import { ZodError } from 'zod';
import { logger } from '../logger';
import { NotFoundError } from './not-found';
// errors.ts: unchanged line 5
// errors.ts: unchanged line 6

// errors.ts: unchanged line 8
// errors.ts: unchanged line 9
// errors.ts: unchanged line 10
// errors.ts: unchanged line 11
// errors.ts: unchanged line 12
// errors.ts: unchanged line 13
  if (err instanceof ZodError) {
    logger.warn('validation error', { path: req.path, issues: err.issues.length });
    return res.status(400).json({ error: 'bad_request' });
// errors.ts: unchanged line 17
// errors.ts: unchanged line 18
// errors.ts: unchanged line 19
// errors.ts: unchanged line 20

// errors.ts: unchanged line 22
// errors.ts: unchanged line 23
// errors.ts: unchanged line 24
  if (err instanceof NotFoundError) {
    logger.warn('not found', { path: req.path });
    return res.status(404).end();

// errors.ts: unchanged line 29
// errors.ts: unchanged line 30
// errors.ts: unchanged line 31
// errors.ts: unchanged line 32
// errors.ts: unchanged line 33
// errors.ts: unchanged line 34

  if (err.status === 429) {
    logger.warn('upstream rate limited', { path: req.path });
    return res.status(503).end();
// errors.ts: unchanged line 39
// errors.ts: unchanged line 40
// errors.ts: unchanged line 41

// errors.ts: unchanged line 43
// errors.ts: unchanged line 44
// errors.ts: unchanged line 45
// errors.ts: unchanged line 46
  if (res.headersSent) {
    logger.warn('error after headers sent', { path: req.path, err });
    return;
// errors.ts: unchanged line 50
// errors.ts: unchanged line 51
// errors.ts: unchanged line 52
