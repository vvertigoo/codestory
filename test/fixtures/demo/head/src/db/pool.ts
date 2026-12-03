import { Pool } from 'pg';
import { logger } from '../logger';
import { config } from '../../config';
// pool.ts: unchanged line 4
// pool.ts: unchanged line 5
// pool.ts: unchanged line 6

// pool.ts: unchanged line 8
// pool.ts: unchanged line 9
// pool.ts: unchanged line 10
// pool.ts: unchanged line 11
// pool.ts: unchanged line 12
// pool.ts: unchanged line 13

// pool.ts: unchanged line 15
// pool.ts: unchanged line 16
// pool.ts: unchanged line 17
// pool.ts: unchanged line 18
// pool.ts: unchanged line 19
// pool.ts: unchanged line 20
pool.on('error', (err) => {
  logger.warn('idle client error', { err });
});
// pool.ts: unchanged line 24
// pool.ts: unchanged line 25
// pool.ts: unchanged line 26
// pool.ts: unchanged line 27

// pool.ts: unchanged line 29
// pool.ts: unchanged line 30
// pool.ts: unchanged line 31
// pool.ts: unchanged line 32
// pool.ts: unchanged line 33
// pool.ts: unchanged line 34

  if (attempt > 1) {
    logger.warn('retrying query', { attempt, code: err.code });
  }
// pool.ts: unchanged line 39
// pool.ts: unchanged line 40
// pool.ts: unchanged line 41

// pool.ts: unchanged line 43
// pool.ts: unchanged line 44
// pool.ts: unchanged line 45
// pool.ts: unchanged line 46
// pool.ts: unchanged line 47
// pool.ts: unchanged line 48

// pool.ts: unchanged line 50
// pool.ts: unchanged line 51
// pool.ts: unchanged line 52
  if (ms > SLOW_QUERY_MS) {
    logger.warn('slow query', { ms, text: text.slice(0, 120) });
  }

// pool.ts: unchanged line 57
// pool.ts: unchanged line 58
// pool.ts: unchanged line 59
// pool.ts: unchanged line 60
// pool.ts: unchanged line 61
// pool.ts: unchanged line 62

// pool.ts: unchanged line 64
// pool.ts: unchanged line 65
// pool.ts: unchanged line 66
// pool.ts: unchanged line 67
// pool.ts: unchanged line 68
// pool.ts: unchanged line 69
  if (pool.waitingCount > 10) {
    logger.warn('pool saturated', { waiting: pool.waitingCount, total: pool.totalCount });
  }
// pool.ts: unchanged line 73
// pool.ts: unchanged line 74
// pool.ts: unchanged line 75
