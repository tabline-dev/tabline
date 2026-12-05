import type { DatabaseSync } from 'node:sqlite';
import { receiptMessage, serviceNameOf } from './account-emails.ts';
import { accountById } from './accounts.ts';
import { text } from './columns.ts';
import type { Mailer } from './mailer.ts';
import { type Npd, NpdFailed, type NpdSession, receiptUrlOf, refundComment } from './npd.ts';
import { kopecksOf, type Order, ordersWithReceiptsDue, rublesOf } from './orders.ts';

export interface ReceiptsOptions {
  readonly db: DatabaseSync;
  readonly npd: Npd;
  readonly mailer: Mailer;
  readonly now: () => Date;
  readonly log: (line: string) => void;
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
  const { db, npd, now, log } = options;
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
    try {
      return await work(await tokenFor(auth));
    } catch (error) {
      if (!(error instanceof NpdFailed) || error.status !== 401) throw error;
      session = null;
      return work(await tokenFor(auth));
    }
  };

  const issue = async (auth: NpdAuth, order: Order): Promise<void> => {
    const kopecks = order.receiptKopecks ?? kopecksOf(order.amount);
    const at = now();
    const uuid = await withToken(auth, (token) =>
      npd.income(
        token,
        serviceNameOf(order.months),
        kopecks,
        new Date(order.paidAt ?? at.getTime()),
        at,
      ),
    );
    const url = receiptUrlOf(auth.inn, uuid);
    db.prepare(
      `UPDATE orders SET receipt_state = 'issued', receipt_uuid = ?, receipt_url = ?, receipt_error = NULL
       WHERE id = ?`,
    ).run(uuid, url, order.id);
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
    const retained = kopecksOf(order.amount) - order.refundedKopecks;
    const at = now().getTime();
    if (retained > 0) {
      db.prepare(
        `UPDATE orders SET receipt_state = 'pending', receipt_kopecks = ?, receipt_uuid = NULL,
           receipt_url = NULL, receipt_attempts = 0, receipt_warned = 0, receipt_next_try_at = ?,
           receipt_since = ?, receipt_error = NULL
         WHERE id = ?`,
      ).run(retained, at, at, order.id);
    } else {
      db.prepare(
        `UPDATE orders SET receipt_state = 'canceled', receipt_url = NULL, receipt_error = NULL
         WHERE id = ?`,
      ).run(order.id);
    }
    log(
      `tracker-cloud: receipt ${uuid} cancelled after a refund of payment ${order.paymentId ?? ''}` +
        (retained > 0 ? `; a receipt for the remaining ${rublesOf(retained)} RUB follows` : ''),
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
        log('tracker-cloud: receipts are on but Мой налог is not signed in; run npd-login');
        toldNotSignedIn = true;
      }
      return;
    }
    for (const order of ordersWithReceiptsDue(db, now().getTime())) {
      try {
        if (order.receiptState === 'pending') await issue(auth, order);
        else await cancel(auth, order);
      } catch (error) {
        failed(order, error);
      }
    }
  };
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? text;
}
