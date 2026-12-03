import { redis } from '../redis';
import { logger } from '../logger';
// cleanup.ts: unchanged line 3
// cleanup.ts: unchanged line 4
// cleanup.ts: unchanged line 5
// cleanup.ts: unchanged line 6

// cleanup.ts: unchanged line 8
// cleanup.ts: unchanged line 9
// cleanup.ts: unchanged line 10
// cleanup.ts: unchanged line 11
// cleanup.ts: unchanged line 12
// cleanup.ts: unchanged line 13

// cleanup.ts: unchanged line 15
// cleanup.ts: unchanged line 16
  if (!lock) {
    logger.warn('cleanup already running, skipping');
    return;
// cleanup.ts: unchanged line 20

// cleanup.ts: unchanged line 22
// cleanup.ts: unchanged line 23
// cleanup.ts: unchanged line 24
// cleanup.ts: unchanged line 25
// cleanup.ts: unchanged line 26
// cleanup.ts: unchanged line 27

// cleanup.ts: unchanged line 29
// cleanup.ts: unchanged line 30
// cleanup.ts: unchanged line 31
// cleanup.ts: unchanged line 32
// cleanup.ts: unchanged line 33
  if (expired.length > BATCH_LIMIT) {
    logger.warn('cleanup batch truncated', { found: expired.length, limit: BATCH_LIMIT });
  }
// cleanup.ts: unchanged line 37
// cleanup.ts: unchanged line 38
// cleanup.ts: unchanged line 39
// cleanup.ts: unchanged line 40
// cleanup.ts: unchanged line 41

// cleanup.ts: unchanged line 43
// cleanup.ts: unchanged line 44
// cleanup.ts: unchanged line 45
// cleanup.ts: unchanged line 46
// cleanup.ts: unchanged line 47
    } catch (err) {
      logger.warn('failed to delete session', { id, err });
    }
// cleanup.ts: unchanged line 51
// cleanup.ts: unchanged line 52
// cleanup.ts: unchanged line 53
// cleanup.ts: unchanged line 54
// cleanup.ts: unchanged line 55

// cleanup.ts: unchanged line 57
// cleanup.ts: unchanged line 58
// cleanup.ts: unchanged line 59
// cleanup.ts: unchanged line 60
// cleanup.ts: unchanged line 61
  if (Date.now() - started > 30_000) {
    logger.warn('cleanup slow', { ms: Date.now() - started });
  }
// cleanup.ts: unchanged line 65
// cleanup.ts: unchanged line 66
// cleanup.ts: unchanged line 67
