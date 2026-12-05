import type { DatabaseSync } from 'node:sqlite';
import { proEndedMessage, proEndsSoonMessage } from './account-emails.ts';
import { integer, text } from './columns.ts';
import type { Mailer, MailMessage } from './mailer.ts';

export interface RemindersOptions {
  readonly db: DatabaseSync;
  readonly mailer: Mailer;
  readonly now: () => Date;
  readonly log: (line: string) => void;
}

type ReminderKind = 'ends_soon' | 'ended';

const dayMs = 24 * 60 * 60 * 1000;
const endsSoonAheadMs = 3 * dayMs;
const endedLookBackMs = 2 * dayMs;
const keepSignInCodesMs = dayMs;

export function createReminders(options: RemindersOptions): () => Promise<void> {
  const { db, now, log } = options;

  const due = (kind: ReminderKind, from: number, to: number) =>
    db
      .prepare(
        `SELECT id, email, pro_until FROM account
         WHERE pro_until > ? AND pro_until <= ?
           AND NOT EXISTS (
             SELECT 1 FROM reminder_sent r
             WHERE r.account_id = account.id AND r.kind = ? AND r.pro_until = account.pro_until
           )`,
      )
      .all(from, to, kind)
      .map((row) => ({
        id: integer(row, 'id'),
        email: text(row, 'email'),
        proUntil: integer(row, 'pro_until'),
      }));

  const remind = async (
    kind: ReminderKind,
    account: { id: number; proUntil: number },
    message: MailMessage,
  ): Promise<void> => {
    const marker = [account.id, kind, account.proUntil] as const;
    db.prepare(
      'INSERT INTO reminder_sent (account_id, kind, pro_until, sent_at) VALUES (?, ?, ?, ?)',
    ).run(...marker, now().getTime());
    try {
      await options.mailer.send(message);
    } catch (error) {
      db.prepare(
        'DELETE FROM reminder_sent WHERE account_id = ? AND kind = ? AND pro_until = ?',
      ).run(...marker);
      const reason = error instanceof Error ? error.message : String(error);
      log(
        `tracker-cloud: a ${kind} reminder for account ${String(account.id)} was not sent: ${reason}`,
      );
    }
  };

  return async () => {
    const at = now().getTime();
    db.prepare('DELETE FROM sign_in_code WHERE created_at < ?').run(at - keepSignInCodesMs);
    db.prepare('DELETE FROM failed_verification WHERE failed_at < ?').run(at - keepSignInCodesMs);
    for (const account of due('ends_soon', at, at + endsSoonAheadMs)) {
      await remind('ends_soon', account, proEndsSoonMessage(account.email, account.proUntil));
    }
    for (const account of due('ended', at - endedLookBackMs, at)) {
      await remind('ended', account, proEndedMessage(account.email));
    }
  };
}
