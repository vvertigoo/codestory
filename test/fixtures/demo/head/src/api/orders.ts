// orders.ts: unchanged line 1
// orders.ts: unchanged line 2
import { db } from '../db';
import { logger } from '../logger';
import { charge } from '../payments';
// orders.ts: unchanged line 6

// orders.ts: unchanged line 8
// orders.ts: unchanged line 9
// orders.ts: unchanged line 10
// orders.ts: unchanged line 11
// orders.ts: unchanged line 12
// orders.ts: unchanged line 13

// orders.ts: unchanged line 15
// orders.ts: unchanged line 16
// orders.ts: unchanged line 17
// orders.ts: unchanged line 18
// orders.ts: unchanged line 19
// orders.ts: unchanged line 20

// orders.ts: unchanged line 22
// orders.ts: unchanged line 23
// orders.ts: unchanged line 24
// orders.ts: unchanged line 25
// orders.ts: unchanged line 26
// orders.ts: unchanged line 27

// orders.ts: unchanged line 29
// orders.ts: unchanged line 30
// orders.ts: unchanged line 31
  if (!order) {
    logger.warn('order not found', { orderId });
    return res.status(404).end();

// orders.ts: unchanged line 36
// orders.ts: unchanged line 37
// orders.ts: unchanged line 38
// orders.ts: unchanged line 39
// orders.ts: unchanged line 40
// orders.ts: unchanged line 41

// orders.ts: unchanged line 43
// orders.ts: unchanged line 44
// orders.ts: unchanged line 45
// orders.ts: unchanged line 46
// orders.ts: unchanged line 47
// orders.ts: unchanged line 48

// orders.ts: unchanged line 50
  if (order.status === 'shipped') {
    logger.warn('cancel after shipping', { orderId: order.id });
    return res.status(409).json({ error: 'already_shipped' });
// orders.ts: unchanged line 54
// orders.ts: unchanged line 55

// orders.ts: unchanged line 57
// orders.ts: unchanged line 58
// orders.ts: unchanged line 59
// orders.ts: unchanged line 60
// orders.ts: unchanged line 61
// orders.ts: unchanged line 62

// orders.ts: unchanged line 64
// orders.ts: unchanged line 65
// orders.ts: unchanged line 66
// orders.ts: unchanged line 67
// orders.ts: unchanged line 68
  if (total !== order.expectedTotal) {
    logger.warn('order total mismatch', { orderId: order.id, total, expected: order.expectedTotal });
  }
// orders.ts: unchanged line 72
// orders.ts: unchanged line 73
// orders.ts: unchanged line 74
// orders.ts: unchanged line 75
// orders.ts: unchanged line 76

// orders.ts: unchanged line 78
// orders.ts: unchanged line 79
// orders.ts: unchanged line 80
// orders.ts: unchanged line 81
// orders.ts: unchanged line 82
// orders.ts: unchanged line 83

// orders.ts: unchanged line 85
// orders.ts: unchanged line 86
  for (const item of items.filter((i) => i.stock < i.qty)) {
    logger.warn('insufficient stock', { sku: item.sku, stock: item.stock, qty: item.qty });
  }
// orders.ts: unchanged line 90

// orders.ts: unchanged line 92
// orders.ts: unchanged line 93
// orders.ts: unchanged line 94
// orders.ts: unchanged line 95
// orders.ts: unchanged line 96
// orders.ts: unchanged line 97

// orders.ts: unchanged line 99
// orders.ts: unchanged line 100
// orders.ts: unchanged line 101
// orders.ts: unchanged line 102
// orders.ts: unchanged line 103
// orders.ts: unchanged line 104

// orders.ts: unchanged line 106
// orders.ts: unchanged line 107
// orders.ts: unchanged line 108
// orders.ts: unchanged line 109
// orders.ts: unchanged line 110
// orders.ts: unchanged line 111

// orders.ts: unchanged line 113
  } catch (err) {
    logger.warn('payment webhook rejected', { err });
    return res.status(400).end();
// orders.ts: unchanged line 117
// orders.ts: unchanged line 118

