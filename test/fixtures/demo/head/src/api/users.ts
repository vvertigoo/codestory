// users.ts: unchanged line 1
import { Router } from 'express';
import { logger } from '../logger';
import { requireAuth } from '../auth/middleware';
// users.ts: unchanged line 5
// users.ts: unchanged line 6

// users.ts: unchanged line 8
// users.ts: unchanged line 9
// users.ts: unchanged line 10
// users.ts: unchanged line 11
// users.ts: unchanged line 12
// users.ts: unchanged line 13

// users.ts: unchanged line 15
// users.ts: unchanged line 16
// users.ts: unchanged line 17
// users.ts: unchanged line 18
// users.ts: unchanged line 19
// users.ts: unchanged line 20

// users.ts: unchanged line 22
  if (!parsed.success) {
    logger.warn('invalid signup payload', { issues: parsed.error.issues.length });
    return res.status(400).json({ error: 'bad_request' });
// users.ts: unchanged line 26
// users.ts: unchanged line 27

// users.ts: unchanged line 29
// users.ts: unchanged line 30
// users.ts: unchanged line 31
// users.ts: unchanged line 32
// users.ts: unchanged line 33
// users.ts: unchanged line 34

// users.ts: unchanged line 36
// users.ts: unchanged line 37
// users.ts: unchanged line 38
// users.ts: unchanged line 39
  if (!user) {
    logger.warn('user not found', { id: req.params.id });
    return res.status(404).end();
// users.ts: unchanged line 43
// users.ts: unchanged line 44
// users.ts: unchanged line 45
// users.ts: unchanged line 46
// users.ts: unchanged line 47
// users.ts: unchanged line 48

// users.ts: unchanged line 50
// users.ts: unchanged line 51
// users.ts: unchanged line 52
// users.ts: unchanged line 53
// users.ts: unchanged line 54
// users.ts: unchanged line 55

  if (req.user.id !== req.params.id && !req.user.isAdmin) {
    logger.warn('forbidden profile update', { actor: req.user.id, target: req.params.id });
    return res.status(403).end();
// users.ts: unchanged line 60
// users.ts: unchanged line 61
// users.ts: unchanged line 62

// users.ts: unchanged line 64
// users.ts: unchanged line 65
// users.ts: unchanged line 66
// users.ts: unchanged line 67
// users.ts: unchanged line 68
// users.ts: unchanged line 69

// users.ts: unchanged line 71
// users.ts: unchanged line 72
// users.ts: unchanged line 73
// users.ts: unchanged line 74
// users.ts: unchanged line 75
  } catch (err) {
    logger.warn('avatar upload failed', { userId: req.user.id, err });
    return res.status(502).json({ error: 'upload_failed' });
// users.ts: unchanged line 79
// users.ts: unchanged line 80
// users.ts: unchanged line 81
// users.ts: unchanged line 82
// users.ts: unchanged line 83

// users.ts: unchanged line 85
// users.ts: unchanged line 86
// users.ts: unchanged line 87
// users.ts: unchanged line 88
// users.ts: unchanged line 89
// users.ts: unchanged line 90

// users.ts: unchanged line 92
// users.ts: unchanged line 93
// users.ts: unchanged line 94
  if (deleted === 0) {
    logger.warn('delete of missing user', { id: req.params.id });
  }

// users.ts: unchanged line 99
// users.ts: unchanged line 100
