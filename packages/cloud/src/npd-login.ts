import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Npd } from './npd.ts';
import { storedNpdAuth } from './receipts.ts';

export class NpdLoginFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export interface PendingNpdLogin {
  readonly phone: string;
  readonly challengeToken: string;
}

export function russianPhoneOf(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 10) digits = `7${digits}`;
  else if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  if (digits.length !== 11 || !digits.startsWith('7')) {
    throw new NpdLoginFailed('The phone must be a Russian number');
  }
  return digits;
}

export async function startNpdLogin(npd: Npd, rawPhone: string): Promise<PendingNpdLogin> {
  const phone = russianPhoneOf(rawPhone);
  return { phone, challengeToken: await npd.startSms(phone) };
}

export async function finishNpdLogin(
  db: DatabaseSync,
  npd: Npd,
  pending: PendingNpdLogin,
  code: string,
  now: Date,
): Promise<string> {
  const deviceId = storedNpdAuth(db)?.deviceId ?? randomUUID();
  const session = await npd.verifySms(pending.phone, pending.challengeToken, code.trim(), deviceId);
  if (session.inn === null || session.refreshToken === null) {
    throw new NpdLoginFailed('Мой налог answered without an INN or a refresh token');
  }
  db.prepare(
    `INSERT INTO npd_auth (id, inn, refresh_token, device_id, enabled_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET inn = excluded.inn, refresh_token = excluded.refresh_token,
       device_id = excluded.device_id`,
  ).run(session.inn, session.refreshToken, deviceId, now.getTime());
  return session.inn;
}
