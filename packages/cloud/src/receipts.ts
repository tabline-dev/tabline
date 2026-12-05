import type { DatabaseSync } from 'node:sqlite';
import { receiptMessage, serviceNameOf } from './account-emails.ts';
import { accountById } from './accounts.ts';
import { text } from './columns.ts';
import { inTransaction } from './database.ts';
import type { Mailer } from './mailer.ts';
import {
  moscowTimeOf,
  type Npd,
  NpdFailed,
  type NpdSession,
  receiptUrlOf,
  refundComment,
} from './npd.ts';
import { npdLoginCommand, receiptResolveCommand } from './operator-commands.ts';
import type { OrderLocks } from './order-locks.ts';
import {
  kopecksOf,
  type Order,
  orderById,
  orderByPaymentId,
  ordersWithReceiptsDue,
  rublesOf,
} from './orders.ts';

export interface ReceiptsOptions {
  readonly db: DatabaseSync;
  readonly npd: Npd;
  readonly mailer: Mailer;
  readonly now: () => Date;
  readonly log: (line: string) => void;
  readonly locks: OrderLocks;
}

class UnclearIncome extends Error {
  constructor(cause: Error) {
    super(cause.message);
    this.name = new.target.name;
  }
}

interface NpdAuth {
  readonly inn: string;
  readonly refreshToken: string;
  readonly deviceId: string;
}

const warnAfterAttempts = 5;
const giveUpAfterMs = 48 * 60 * 60 * 1000;
const longestBackoffMinutes = 60;
const minuteMs = 60 * 1000;

export function storedNpdAuth(db: DatabaseSync): NpdAuth | null {
  const row = db.prepare('SELECT inn, refresh_token, device_id FROM npd_auth WHERE id = 1').get();
  if (row === undefined) return null;
  return {
    inn: text(row, 'inn'),
    refreshToken: text(row, 'refresh_token'),
    deviceId: text(row, 'device_id'),
  };
}

export function createReceipts(options: ReceiptsOptions): () => Promise<void> {
  const { db, npd, now, log, locks } = options;
  let session: NpdSession | null = null;
  let toldNotSignedIn = false;

  const tokenFor = async (auth: NpdAuth): Promise<string> => {
    if (session === null || session.expiresAt < now().getTime() + minuteMs) {
      const refreshed = await npd.refresh(auth.refreshToken, auth.deviceId);
      session = refreshed;
      if (refreshed.refreshToken !== null && refreshed.refreshToken !== auth.refreshToken) {
        db.prepare('UPDATE npd_auth SET refresh_token = ? WHERE id = 1').run(
          refreshed.refreshToken,
        );
      }
    }
    return session.token;
  };

  const withToken = async <T>(auth: NpdAuth, work: (token: string) => Promise<T>): Promise<T> => {
    const token = await tokenFor(auth);
    try {
      return await work(token);
    } catch (error) {
      if (!(error instanceof NpdFailed) || error.status !== 401) throw error;
      session = null;
      return work(await tokenFor(auth));
    }
  };

  const declareIncome = (token: string, order: Order, kopecks: number, at: Date) =>
    npd
      .income(token, serviceNameOf(order.months), kopecks, operationTimeOf(order, at), at)
      .catch((error: unknown) => {
        if (error instanceof NpdFailed && error.status === null) throw new UnclearIncome(error);
        throw error;
      });

  const issue = async (auth: NpdAuth, order: Order): Promise<void> => {
    const kopecks = order.receiptKopecks ?? kopecksOf(order.amount);
    const at = now();
    const uuid = await withToken(auth, (token) => declareIncome(token, order, kopecks, at));
    const url = receiptUrlOf(auth.inn, uuid);
    const stillWanted = inTransaction(db, () => {
      const current = orderById(db, order.id);
      const unchanged =
        current !== null &&
        current.receiptState === 'pending' &&
        current.refundedKopecks === order.refundedKopecks &&
        current.receiptKopecks === order.receiptKopecks;
      const written = now().getTime();
      db.prepare(
        `UPDATE orders SET receipt_state = ?, receipt_uuid = ?, receipt_url = ?, receipt_error = NULL,
           receipt_attempts = 0, receipt_warned = 0, receipt_next_try_at = ?, receipt_since = ?
         WHERE id = ?`,
      ).run(unchanged ? 'issued' : 'cancel_pending', uuid, url, written, written, order.id);
      return unchanged;
    });
    if (!stillWanted) {
      log(
        `tracker-cloud: receipt ${uuid} for payment ${order.paymentId ?? ''} was issued while the payment was refunded; it will be cancelled`,
      );
      return;
    }
    log(`tracker-cloud: receipt ${uuid} for payment ${order.paymentId ?? ''}`);
    const account = accountById(db, order.accountId);
    if (account === null) return;
    options.mailer
      .send(receiptMessage(account.email, order.months, url))
      .catch((error: unknown) => {
        log(
          `tracker-cloud: the receipt email for payment ${order.paymentId ?? ''} was not sent: ${messageOf(error)}`,
        );
      });
  };

  const cancel = async (auth: NpdAuth, order: Order): Promise<void> => {
    const uuid = order.receiptUuid;
    if (uuid === null) throw new Error(`Order ${String(order.id)} has no receipt to cancel`);
    await withToken(auth, (token) => npd.cancel(token, uuid, refundComment, now()));
    const retained = inTransaction(db, () => {
      const current = orderById(db, order.id) ?? order;
      const left = kopecksOf(current.amount) - current.refundedKopecks;
      const at = now().getTime();
      if (left > 0) {
        db.prepare(
          `UPDATE orders SET receipt_state = 'pending', receipt_kopecks = ?, receipt_uuid = NULL,
             receipt_url = NULL, receipt_attempts = 0, receipt_warned = 0, receipt_next_try_at = ?,
             receipt_since = ?, receipt_error = NULL
           WHERE id = ?`,
        ).run(left, at, at, order.id);
      } else {
        db.prepare(
          `UPDATE orders SET receipt_state = 'canceled', receipt_url = NULL, receipt_error = NULL
           WHERE id = ?`,
        ).run(order.id);
      }
      return left;
    });
    log(
      `tracker-cloud: receipt ${uuid} cancelled after a refund of payment ${order.paymentId ?? ''}` +
        (retained > 0 ? `; a receipt for the remaining ${rublesOf(retained)} RUB follows` : ''),
    );
  };

  const unclear = (order: Order, error: UnclearIncome): void => {
    const kopecks = order.receiptKopecks ?? kopecksOf(order.amount);
    const payment = order.paymentId ?? '';
    db.prepare(
      `UPDATE orders SET receipt_state = 'unknown', receipt_error = ?, receipt_warned = 1
       WHERE id = ?`,
    ).run(error.message, order.id);
    log(
      `tracker-cloud: OWNER ACTION Мой налог did not answer whether it made the receipt for payment ${payment} ` +
        `(income from an individual, "${serviceNameOf(order.months)}", ${rublesOf(kopecks)} RUB, ` +
        `${moscowTimeOf(operationTimeOf(order, now()))}). Look for it in Мой налог, then run ` +
        `"${receiptResolveCommand} ${payment} <receipt uuid>" to keep it, ` +
        `or "... ${payment} retry" if there is none`,
    );
  };

  const failed = (order: Order, error: unknown): void => {
    const attempts = order.receiptAttempts + 1;
    const at = now().getTime();
    const giveUp = at > (order.receiptSince ?? at) + giveUpAfterMs;
    const backoffMinutes = Math.min(2 ** Math.min(attempts, 10), longestBackoffMinutes);
    const warn = !order.receiptWarned && (attempts >= warnAfterAttempts || giveUp);
    const issuing = order.receiptState === 'pending';
    const reason = messageOf(error);
    db.prepare(
      `UPDATE orders SET receipt_attempts = ?, receipt_next_try_at = ?, receipt_error = ?,
         receipt_warned = ?, receipt_state = ?
       WHERE id = ?`,
    ).run(
      attempts,
      at + backoffMinutes * minuteMs,
      reason,
      order.receiptWarned || warn ? 1 : 0,
      giveUp ? (issuing ? 'failed' : 'cancel_failed') : order.receiptState,
      order.id,
    );
    const payment = order.paymentId ?? '';
    log(
      `tracker-cloud: receipt for payment ${payment} failed (attempt ${String(attempts)}): ${reason}`,
    );
    if (warn) {
      const kopecks = order.receiptKopecks ?? kopecksOf(order.amount);
      const action = issuing
        ? `issue it by hand in Мой налог: income from an individual, "${serviceNameOf(order.months)}", ${rublesOf(kopecks)} RUB`
        : `cancel receipt ${order.receiptUuid ?? ''} by hand in Мой налог with the reason "${refundComment}"`;
      log(
        `tracker-cloud: OWNER ACTION receipt for payment ${payment} keeps failing; ${action}` +
          (giveUp ? '' : '; retries go on'),
      );
    }
  };

  return async () => {
    const auth = storedNpdAuth(db);
    if (auth === null) {
      if (!toldNotSignedIn) {
        log(
          `tracker-cloud: OWNER ACTION receipts are on but Мой налог is not signed in; on the server run: ${npdLoginCommand}`,
        );
        toldNotSignedIn = true;
      }
      return;
    }
    for (const due of ordersWithReceiptsDue(db, now().getTime())) {
      await locks.withOrder(due.id, async () => {
        const order = orderById(db, due.id);
        if (order === null || (order.receiptNextTryAt ?? 0) > now().getTime()) return;
        try {
          if (order.receiptState === 'pending') await issue(auth, order);
          else if (order.receiptState === 'cancel_pending') await cancel(auth, order);
        } catch (error) {
          if (error instanceof UnclearIncome) unclear(order, error);
          else failed(order, error);
        }
      });
    }
  };
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? text;
}

function operationTimeOf(order: Order, fallback: Date): Date {
  return new Date(order.paidAt ?? fallback.getTime());
}

export class ReceiptResolveRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export function resolveReceipt(
  db: DatabaseSync,
  paymentId: string,
  answer: string,
  now: Date,
): string {
  return inTransaction(db, () => {
    const order = orderByPaymentId(db, paymentId);
    if (order === null) throw new ReceiptResolveRefused(`No order has payment ${paymentId}`);
    const at = now.getTime();
    const left = kopecksOf(order.amount) - order.refundedKopecks;
    if (order.receiptState === 'cancel_failed' && answer === 'cancelled') {
      db.prepare(
        `UPDATE orders SET receipt_state = ?, receipt_kopecks = ?, receipt_uuid = NULL,
           receipt_url = NULL, receipt_attempts = 0, receipt_warned = 0, receipt_next_try_at = ?,
           receipt_since = ?, receipt_error = NULL
         WHERE id = ?`,
      ).run(left > 0 ? 'pending' : 'canceled', left, at, at, order.id);
      return left > 0
        ? 'the receipt is cancelled and one for the rest will be issued'
        : 'the receipt is cancelled';
    }
    if (order.receiptState !== 'unknown' && order.receiptState !== 'failed') {
      throw new ReceiptResolveRefused(`The receipt of payment ${paymentId} is not in doubt`);
    }
    if (answer === 'retry') {
      db.prepare(
        `UPDATE orders SET receipt_state = ?, receipt_kopecks = ?, receipt_attempts = 0,
           receipt_warned = 0, receipt_next_try_at = ?, receipt_since = ?, receipt_error = NULL
         WHERE id = ?`,
      ).run(left > 0 ? 'pending' : 'skipped', left, at, at, order.id);
      return left > 0
        ? 'the receipt will be issued again'
        : 'no receipt is needed after the refund';
    }
    if (!/^[0-9a-z]{6,64}$/.test(answer)) {
      throw new ReceiptResolveRefused('Give the receipt uuid from Мой налог, or retry');
    }
    const auth = storedNpdAuth(db);
    if (auth === null) throw new ReceiptResolveRefused('Мой налог is not signed in');
    const stillWanted = order.refundedKopecks === 0;
    db.prepare(
      `UPDATE orders SET receipt_state = ?, receipt_uuid = ?, receipt_url = ?, receipt_attempts = 0,
         receipt_warned = 0, receipt_next_try_at = ?, receipt_since = ?, receipt_error = NULL
       WHERE id = ?`,
    ).run(
      stillWanted ? 'issued' : 'cancel_pending',
      answer,
      receiptUrlOf(auth.inn, answer),
      at,
      at,
      order.id,
    );
    return stillWanted
      ? 'the receipt is kept'
      : 'the receipt is kept and will be cancelled after the refund';
  });
}
