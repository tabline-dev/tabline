import type { DatabaseSync } from 'node:sqlite';
import { integer, nullableInteger, nullableText, oneOf, type Row, text } from './columns.ts';

export const orderStatuses = ['pending', 'succeeded', 'canceled', 'refunded'] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const receiptStates = [
  'none',
  'pending',
  'issued',
  'cancel_pending',
  'canceled',
  'skipped',
  'failed',
  'cancel_failed',
  'unknown',
] as const;
export type ReceiptState = (typeof receiptStates)[number];

export interface Order {
  readonly id: number;
  readonly accountId: number;
  readonly planId: string;
  readonly months: number;
  readonly amount: string;
  readonly paymentId: string | null;
  readonly status: OrderStatus;
  readonly confirmationUrl: string | null;
  readonly createdAt: number;
  readonly paidAt: number | null;
  readonly proFrom: number | null;
  readonly proTo: number | null;
  readonly refundedKopecks: number;
  readonly receiptUuid: string | null;
  readonly receiptUrl: string | null;
  readonly receiptState: ReceiptState;
  readonly receiptKopecks: number | null;
  readonly receiptAttempts: number;
  readonly receiptNextTryAt: number | null;
  readonly receiptSince: number | null;
  readonly receiptWarned: boolean;
}

export function kopecksOf(amount: string): number {
  const match = /^(\d{1,9})\.(\d{2})$/.exec(amount);
  if (match === null) return Number.NaN;
  return Number(match[1]) * 100 + Number(match[2]);
}

export function rublesOf(kopecks: number): string {
  return `${String(Math.floor(kopecks / 100))}.${String(kopecks % 100).padStart(2, '0')}`;
}

function orderOf(row: Row): Order {
  return {
    id: integer(row, 'id'),
    accountId: integer(row, 'account_id'),
    planId: text(row, 'plan_id'),
    months: integer(row, 'months'),
    amount: text(row, 'amount'),
    paymentId: nullableText(row, 'payment_id'),
    status: oneOf(row, 'status', orderStatuses),
    confirmationUrl: nullableText(row, 'confirmation_url'),
    createdAt: integer(row, 'created_at'),
    paidAt: nullableInteger(row, 'paid_at'),
    proFrom: nullableInteger(row, 'pro_from'),
    proTo: nullableInteger(row, 'pro_to'),
    refundedKopecks: integer(row, 'refunded_kopecks'),
    receiptUuid: nullableText(row, 'receipt_uuid'),
    receiptUrl: nullableText(row, 'receipt_url'),
    receiptState: oneOf(row, 'receipt_state', receiptStates),
    receiptKopecks: nullableInteger(row, 'receipt_kopecks'),
    receiptAttempts: integer(row, 'receipt_attempts'),
    receiptNextTryAt: nullableInteger(row, 'receipt_next_try_at'),
    receiptSince: nullableInteger(row, 'receipt_since'),
    receiptWarned: integer(row, 'receipt_warned') === 1,
  };
}

export function orderById(db: DatabaseSync, id: number): Order | null {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  return row === undefined ? null : orderOf(row);
}

export function orderByPaymentId(db: DatabaseSync, paymentId: string): Order | null {
  const row = db.prepare('SELECT * FROM orders WHERE payment_id = ?').get(paymentId);
  return row === undefined ? null : orderOf(row);
}

export interface NewOrder {
  readonly accountId: number;
  readonly planId: string;
  readonly months: number;
  readonly amount: string;
  readonly now: Date;
}

export function createOrder(db: DatabaseSync, order: NewOrder): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO orders (account_id, plan_id, months, amount, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(order.accountId, order.planId, order.months, order.amount, order.now.getTime());
  return Number(lastInsertRowid);
}

export function attachPayment(
  db: DatabaseSync,
  orderId: number,
  paymentId: string,
  confirmationUrl: string,
): void {
  db.prepare('UPDATE orders SET payment_id = ?, confirmation_url = ? WHERE id = ?').run(
    paymentId,
    confirmationUrl,
    orderId,
  );
}

export function cancelOrder(db: DatabaseSync, orderId: number): void {
  db.prepare("UPDATE orders SET status = 'canceled' WHERE id = ? AND status = 'pending'").run(
    orderId,
  );
}

export function unpaidOrdersSince(db: DatabaseSync, accountId: number, since: number): number {
  const row = db
    .prepare(
      `SELECT count(*) AS unpaid FROM orders
       WHERE account_id = ? AND status = 'pending' AND created_at > ?`,
    )
    .get(accountId, since);
  return row === undefined ? 0 : integer(row, 'unpaid');
}

export function pendingPaymentIdsSince(db: DatabaseSync, since: number): string[] {
  return db
    .prepare(
      `SELECT payment_id FROM orders
       WHERE status = 'pending' AND payment_id IS NOT NULL AND created_at > ?
       ORDER BY id DESC LIMIT 200`,
    )
    .all(since)
    .map((row) => text(row, 'payment_id'));
}

export function paidOrdersOfAccount(db: DatabaseSync, accountId: number): Order[] {
  return db
    .prepare(
      `SELECT * FROM orders WHERE account_id = ? AND payment_id IS NOT NULL
       ORDER BY created_at DESC, id DESC`,
    )
    .all(accountId)
    .map(orderOf);
}

export function ordersWithReceiptsDue(db: DatabaseSync, now: number): Order[] {
  return db
    .prepare(
      `SELECT * FROM orders
       WHERE receipt_state IN ('pending', 'cancel_pending') AND receipt_next_try_at <= ?
       ORDER BY receipt_since, id LIMIT 20`,
    )
    .all(now)
    .map(orderOf);
}
