import type { DatabaseSync } from 'node:sqlite';
import { serviceNameOf } from './account-emails.ts';
import { integer, nullableText, text } from './columns.ts';
import type { Mailer } from './mailer.ts';
import { refundComment } from './npd.ts';
import { npdLoginCommand, receiptResolveCommand } from './operator-commands.ts';
import { kopecksOf, rublesOf } from './orders.ts';
import { storedNpdAuth } from './receipts.ts';

export interface OwnerAlertsOptions {
  readonly db: DatabaseSync;
  readonly mailer: Mailer;
  readonly ownerEmail: string | null;
  readonly receiptsEnabled: boolean;
  readonly now: () => Date;
  readonly log: (line: string) => void;
  readonly signInCapHitAt?: () => number | null;
  readonly newAddressCodesPerHour?: number;
}

const alertIntervalMs = 24 * 60 * 60 * 1000;
const resolve = receiptResolveCommand;

export function ownerProblemsOf(
  db: DatabaseSync,
  receiptsEnabled: boolean,
  earlier: readonly string[] = [],
): string[] {
  const problems: string[] = [...earlier];
  if (receiptsEnabled && storedNpdAuth(db) === null) {
    problems.push(
      `Мой налог is not signed in, so no receipts are made. On the server run: ${npdLoginCommand}`,
    );
  }
  const rows = db
    .prepare(
      `SELECT id, payment_id, months, amount, refunded_kopecks, receipt_state, receipt_kopecks, receipt_uuid
       FROM orders WHERE receipt_state IN ('unknown', 'failed', 'cancel_failed') ORDER BY id`,
    )
    .all();
  for (const row of rows) {
    const orderId = String(integer(row, 'id'));
    const paymentId = nullableText(row, 'payment_id') ?? '';
    const service = serviceNameOf(integer(row, 'months'));
    const kopecks =
      row['receipt_kopecks'] === null
        ? kopecksOf(text(row, 'amount')) - integer(row, 'refunded_kopecks')
        : integer(row, 'receipt_kopecks');
    const order = `Order ${orderId} (payment ${paymentId})`;
    const state = text(row, 'receipt_state');
    if (state === 'unknown') {
      problems.push(
        `${order}: Мой налог did not say whether it made the receipt (income from an individual, "${service}", ${rublesOf(kopecks)} RUB). Look for it in Мой налог, then run "${resolve} ${paymentId} <receipt uuid>", or "${resolve} ${paymentId} retry" if there is none.`,
      );
    } else if (state === 'failed') {
      problems.push(
        `${order}: the receipt could not be made for two days. Issue it by hand in Мой налог (income from an individual, "${service}", ${rublesOf(kopecks)} RUB) and run "${resolve} ${paymentId} <receipt uuid>", or run "${resolve} ${paymentId} retry" to let the cloud try again.`,
      );
    } else {
      problems.push(
        `${order}: receipt ${nullableText(row, 'receipt_uuid') ?? ''} could not be cancelled after a refund. Cancel it by hand in Мой налог with the reason "${refundComment}", then run "${resolve} ${paymentId} cancelled".`,
      );
    }
  }
  return problems;
}

export function createOwnerAlerts(options: OwnerAlertsOptions): () => Promise<void> {
  const { db, now, log } = options;
  return async () => {
    const ownerEmail = options.ownerEmail;
    if (ownerEmail === null) return;
    const capHitAt = options.signInCapHitAt?.() ?? null;
    const capProblems =
      capHitAt !== null && now().getTime() - capHitAt < alertIntervalMs
        ? [
            `The cloud stopped sending sign-in emails to new addresses at ${new Date(capHitAt).toISOString()}: more than ${String(options.newAddressCodesPerHour ?? 0)} were asked for within an hour. Check the nginx access log for abuse; if this is real demand, raise CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR in /etc/tracker-cloud/env and restart tracker-cloud.`,
          ]
        : [];
    const problems = ownerProblemsOf(db, options.receiptsEnabled, capProblems);
    if (problems.length === 0) return;
    const at = now().getTime();
    const last = db.prepare('SELECT sent_at FROM owner_alert_sent WHERE id = 1').get();
    if (last !== undefined && at - integer(last, 'sent_at') < alertIntervalMs) return;
    try {
      await options.mailer.send({
        to: ownerEmail,
        subject: 'Tracker cloud needs you',
        text: [
          'The Tracker cloud needs you:',
          '',
          ...problems.map((problem) => `- ${problem}`),
          '',
          'This email comes once a day until everything above is resolved.',
        ].join('\n'),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log(`tracker-cloud: the owner alert was not sent: ${reason}`);
      return;
    }
    db.prepare(
      `INSERT INTO owner_alert_sent (id, sent_at) VALUES (1, ?)
       ON CONFLICT (id) DO UPDATE SET sent_at = excluded.sent_at`,
    ).run(at);
  };
}
