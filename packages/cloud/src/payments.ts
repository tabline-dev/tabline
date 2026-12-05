import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { paymentReceivedMessage, serviceNameOf } from './account-emails.ts';
import { accountById, addMonths, extendPro } from './accounts.ts';
import type { Plan } from './cloud-options.ts';
import { inTransaction } from './database.ts';
import type { Mailer } from './mailer.ts';
import type { OrderLocks } from './order-locks.ts';
import {
  attachPayment,
  cancelOrder,
  createOrder,
  kopecksOf,
  type Order,
  orderById,
  orderByPaymentId,
  paidOrdersOfAccount,
  pendingPaymentIdsSince,
  unpaidOrdersSince,
} from './orders.ts';
import { Refusal } from './refusal.ts';
import {
  type YooKassa,
  YooKassaFailed,
  type YooKassaPayment,
  type YooKassaRefund,
} from './yookassa.ts';

export interface PaymentsOptions {
  readonly db: DatabaseSync;
  readonly kassa: YooKassa | null;
  readonly yookassaTest: boolean;
  readonly receiptsEnabled: boolean;
  readonly plans: readonly Plan[];
  readonly publicUrl: string;
  readonly mailer: Mailer;
  readonly now: () => Date;
  readonly log: (line: string) => void;
  readonly locks: OrderLocks;
}

export interface PaymentView {
  readonly id: number;
  readonly createdAt: string;
  readonly planId: string;
  readonly months: number;
  readonly amount: string;
  readonly status: string;
  readonly receiptUrl: string | null;
}

export interface Payments {
  readonly startPayment: (accountId: number, planId: unknown) => Promise<string>;
  readonly paymentChanged: (paymentId: string) => Promise<boolean>;
  readonly refundChanged: (refundId: string) => Promise<void>;
  readonly reconcile: () => Promise<void>;
  readonly paymentsOf: (accountId: number) => PaymentView[];
}

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
const unpaidOrdersPerHour = 5;
const confirmationPrefix = 'https://yoomoney.ru/';

export function createPayments(options: PaymentsOptions): Payments {
  const { db, log, now } = options;

  const startPayment = async (accountId: number, planId: unknown): Promise<string> => {
    const plan = options.plans.find((candidate) => candidate.id === planId);
    if (plan === undefined) throw new Refusal(400, 'Unknown plan');
    const kassa = options.kassa;
    if (kassa === null) throw new Refusal(503, 'Payments are not set up');
    const at = now();
    const orderId = inTransaction(db, () => {
      if (unpaidOrdersSince(db, accountId, at.getTime() - hourMs) >= unpaidOrdersPerHour) {
        throw new Refusal(429, 'Too many unpaid orders; try again in an hour');
      }
      return createOrder(db, {
        accountId,
        planId: plan.id,
        months: plan.months,
        amount: plan.price,
        now: at,
      });
    });
    let payment: YooKassaPayment;
    try {
      payment = await kassa.createPayment({
        amount: plan.price,
        description: serviceNameOf(plan.months),
        returnUrl: `${options.publicUrl}/paid`,
        metadata: { accountId: String(accountId), planId: plan.id, orderId: String(orderId) },
        idempotenceKey: randomUUID(),
      });
    } catch (error) {
      cancelOrder(db, orderId);
      log(`tracker-cloud: order ${String(orderId)} could not be paid: ${messageOf(error)}`);
      throw new Refusal(502, 'The payment service is unavailable');
    }
    const url = payment.confirmationUrl;
    if (
      url === null ||
      !url.startsWith(confirmationPrefix) ||
      orderByPaymentId(db, payment.id) !== null
    ) {
      cancelOrder(db, orderId);
      log(`tracker-cloud: order ${String(orderId)} got an unexpected payment ${payment.id}`);
      throw new Refusal(502, 'The payment service answered unexpectedly');
    }
    attachPayment(db, orderId, payment.id, url);
    log(`tracker-cloud: order ${String(orderId)} payment ${payment.id} ${plan.price} RUB`);
    return url;
  };

  const mismatchOf = (order: Order, payment: YooKassaPayment): string | null => {
    if (payment.id !== order.paymentId) return 'id';
    if (!payment.paid) return 'paid';
    if (payment.amount.value !== order.amount) return 'amount';
    if (payment.amount.currency !== 'RUB') return 'currency';
    if (payment.metadata['accountId'] !== String(order.accountId)) return 'account';
    if (payment.metadata['planId'] !== order.planId) return 'plan';
    if (payment.metadata['orderId'] !== String(order.id)) return 'order';
    if (payment.test !== options.yookassaTest) return 'test mode';
    return null;
  };

  const applySucceeded = (order: Order, payment: YooKassaPayment): boolean => {
    const mismatch = mismatchOf(order, payment);
    if (mismatch !== null) {
      log(
        `tracker-cloud: payment ${payment.id} does not match order ${String(order.id)}: ${mismatch}`,
      );
      return false;
    }
    const at = now();
    const applied = inTransaction(db, () => {
      const current = orderById(db, order.id);
      const account = accountById(db, order.accountId);
      if (current?.status !== 'pending' || account === null) return null;
      const proFrom = Math.max(at.getTime(), account.proUntil ?? 0);
      const proTo = addMonths(proFrom, order.months);
      extendPro(db, order.accountId, order.months, payment.id, at);
      db.prepare(
        `UPDATE orders SET status = 'succeeded', paid_at = ?, pro_from = ?, pro_to = ?,
           receipt_state = ?, receipt_kopecks = ?, receipt_next_try_at = ?, receipt_since = ?
         WHERE id = ?`,
      ).run(
        at.getTime(),
        proFrom,
        proTo,
        options.receiptsEnabled ? 'pending' : 'none',
        kopecksOf(order.amount),
        at.getTime(),
        at.getTime(),
        order.id,
      );
      return {
        email: account.email,
        proUntil: accountById(db, order.accountId)?.proUntil ?? proTo,
      };
    });
    if (applied === null) return false;
    log(`tracker-cloud: payment ${payment.id} extended Pro of account ${String(order.accountId)}`);
    options.mailer
      .send(
        paymentReceivedMessage(
          applied.email,
          order.months,
          applied.proUntil,
          options.receiptsEnabled,
        ),
      )
      .catch((error: unknown) => {
        log(`tracker-cloud: the email for payment ${payment.id} was not sent: ${messageOf(error)}`);
      });
    return true;
  };

  const paymentChanged = async (paymentId: string): Promise<boolean> => {
    const order = orderByPaymentId(db, paymentId);
    if (order === null) {
      log(`tracker-cloud: notification for unknown payment ${paymentId}`);
      return false;
    }
    if (order.status !== 'pending' || options.kassa === null) return false;
    const payment = await options.kassa.payment(paymentId);
    if (payment.status === 'succeeded') return applySucceeded(order, payment);
    if (payment.status === 'canceled' && payment.id === paymentId) cancelOrder(db, order.id);
    return false;
  };

  const applyRefund = (order: Order, refund: YooKassaRefund): void => {
    const kopecks = kopecksOf(refund.amount.value);
    const paid = kopecksOf(order.amount);
    const describe = (reason: string) => {
      log(
        `tracker-cloud: refund ${refund.id} of payment ${refund.paymentId} does not match: ${reason}`,
      );
    };
    if (refund.status !== 'succeeded') return;
    if (refund.amount.currency !== 'RUB' || !(kopecks > 0)) {
      describe('amount');
      return;
    }
    inTransaction(db, () => {
      const known = db.prepare('SELECT 1 FROM refund WHERE refund_id = ?').get(refund.id);
      if (known !== undefined) return;
      const current = orderById(db, order.id);
      if (current === null || current.proFrom === null || current.proTo === null) {
        describe('the order was never paid');
        return;
      }
      if (current.refundedKopecks + kopecks > paid) {
        describe('more than was paid');
        return;
      }
      const periodDays = Math.round((current.proTo - current.proFrom) / dayMs);
      const shortenedDays = Math.floor((periodDays * kopecks) / paid);
      const at = now().getTime();
      db.prepare(
        'INSERT INTO refund (refund_id, order_id, kopecks, shortened_days, applied_at) VALUES (?, ?, ?, ?, ?)',
      ).run(refund.id, order.id, kopecks, shortenedDays, at);
      db.prepare('UPDATE account SET pro_until = pro_until - ? WHERE id = ?').run(
        shortenedDays * dayMs,
        order.accountId,
      );
      const retained = paid - current.refundedKopecks - kopecks;
      db.prepare(
        `UPDATE orders SET status = 'refunded', refunded_kopecks = refunded_kopecks + ? WHERE id = ?`,
      ).run(kopecks, order.id);
      if (current.receiptState === 'issued') {
        db.prepare(
          `UPDATE orders SET receipt_state = 'cancel_pending', receipt_attempts = 0, receipt_warned = 0,
             receipt_next_try_at = ?, receipt_since = ? WHERE id = ?`,
        ).run(at, at, order.id);
      } else if (current.receiptState === 'pending' || current.receiptState === 'failed') {
        db.prepare(
          `UPDATE orders SET receipt_state = ?, receipt_kopecks = ?, receipt_attempts = 0,
             receipt_warned = 0, receipt_next_try_at = ?, receipt_since = ? WHERE id = ?`,
        ).run(retained > 0 ? 'pending' : 'skipped', retained, at, at, order.id);
      }
      log(
        `tracker-cloud: refund ${refund.id} of payment ${refund.paymentId} took ${String(shortenedDays)} days of Pro`,
      );
    });
  };

  const refundChanged = async (refundId: string): Promise<void> => {
    if (options.kassa === null) return;
    const known = db.prepare('SELECT 1 FROM refund WHERE refund_id = ?').get(refundId);
    if (known !== undefined) return;
    const refund = await options.kassa.refund(refundId);
    const order = orderByPaymentId(db, refund.paymentId);
    if (order === null) {
      log(`tracker-cloud: refund ${refundId} for unknown payment ${refund.paymentId}`);
      return;
    }
    if (order.status === 'pending') await paymentChanged(refund.paymentId);
    await refundOrder(order.id, refund);
  };

  const refundOrder = (orderId: number, refund: YooKassaRefund): Promise<void> =>
    options.locks.withOrder(orderId, () => {
      const current = orderById(db, orderId);
      if (current === null) return;
      if (current.status === 'pending' || current.status === 'canceled') {
        log(`tracker-cloud: refund ${refund.id} for payment ${refund.paymentId} that is not paid`);
        return;
      }
      applyRefund(current, refund);
    });

  const refundsOfNewlyPaid = async (paymentId: string): Promise<void> => {
    const order = orderByPaymentId(db, paymentId);
    if (order === null || options.kassa === null) return;
    for (const refund of await options.kassa.refundsOf(paymentId)) {
      await refundOrder(order.id, refund);
    }
  };

  const reconcile = async (): Promise<void> => {
    for (const paymentId of pendingPaymentIdsSince(db, now().getTime() - dayMs)) {
      try {
        if (await paymentChanged(paymentId)) await refundsOfNewlyPaid(paymentId);
      } catch (error) {
        log(`tracker-cloud: payment ${paymentId} could not be checked: ${messageOf(error)}`);
      }
    }
  };

  const paymentsOf = (accountId: number): PaymentView[] =>
    paidOrdersOfAccount(db, accountId).map((order) => ({
      id: order.id,
      createdAt: new Date(order.createdAt).toISOString(),
      planId: order.planId,
      months: order.months,
      amount: order.amount,
      status: order.status,
      receiptUrl: order.receiptState === 'issued' ? order.receiptUrl : null,
    }));

  return { startPayment, paymentChanged, refundChanged, reconcile, paymentsOf };
}

export function isTransient(error: unknown): boolean {
  return error instanceof YooKassaFailed;
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? text;
}
