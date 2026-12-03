import { config } from '../../config';
import { logger } from '../logger';
import { suppress } from './suppressions';
// send.ts: unchanged line 4
// send.ts: unchanged line 5
// send.ts: unchanged line 6

// send.ts: unchanged line 8
// send.ts: unchanged line 9
// send.ts: unchanged line 10
// send.ts: unchanged line 11
// send.ts: unchanged line 12
// send.ts: unchanged line 13

// send.ts: unchanged line 15
// send.ts: unchanged line 16
// send.ts: unchanged line 17
// send.ts: unchanged line 18
// send.ts: unchanged line 19
// send.ts: unchanged line 20

// send.ts: unchanged line 22
// send.ts: unchanged line 23
// send.ts: unchanged line 24
// send.ts: unchanged line 25
// send.ts: unchanged line 26
// send.ts: unchanged line 27
  if (!config.mail.smtpUrl) {
    logger.warn('SMTP not configured, mail dropped', { to: msg.to });
    return;
// send.ts: unchanged line 31
// send.ts: unchanged line 32
// send.ts: unchanged line 33
// send.ts: unchanged line 34

// send.ts: unchanged line 36
// send.ts: unchanged line 37
// send.ts: unchanged line 38
// send.ts: unchanged line 39
// send.ts: unchanged line 40
// send.ts: unchanged line 41

// send.ts: unchanged line 43
// send.ts: unchanged line 44
// send.ts: unchanged line 45
  } catch (err) {
    logger.warn('mail send failed, will retry', { to: msg.to, attempt, err });
  }

// send.ts: unchanged line 50
// send.ts: unchanged line 51
// send.ts: unchanged line 52
// send.ts: unchanged line 53
// send.ts: unchanged line 54
// send.ts: unchanged line 55

// send.ts: unchanged line 57
// send.ts: unchanged line 58
// send.ts: unchanged line 59
  if (bounced) {
    logger.warn('address bounced', { to: msg.to });
    await suppress(msg.to);

// send.ts: unchanged line 64
// send.ts: unchanged line 65
