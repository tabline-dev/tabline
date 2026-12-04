import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type Redemption = 'redeemed' | 'unknown' | 'bad-proof';

export interface ChallengeBook {
  readonly issue: (now?: number) => string;
  readonly redeem: (nonce: string, proofHolds: () => boolean, now?: number) => Redemption;
}

export function createChallengeBook(validMs: number): ChallengeBook {
  const key = randomBytes(32);
  const used = new Map<string, number>();
  const macOf = (body: string) => createHmac('sha256', key).update(body).digest('base64url');
  const issuedAt = (nonce: string): number | null => {
    const [time, random, mac, ...rest] = nonce.split('.');
    if (time === undefined || random === undefined || mac === undefined || rest.length > 0) {
      return null;
    }
    const expected = Buffer.from(macOf(`${time}.${random}`));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return /^\d+$/.test(time) ? Number(time) : null;
  };
  return {
    issue: (now = Date.now()) => {
      const body = `${String(now)}.${randomBytes(16).toString('base64url')}`;
      return `${body}.${macOf(body)}`;
    },
    redeem: (nonce, proofHolds, now = Date.now()) => {
      for (const [seen, expiresAt] of used) {
        if (expiresAt <= now) used.delete(seen);
      }
      const at = issuedAt(nonce);
      if (at === null || now < at || now - at > validMs || used.has(nonce)) return 'unknown';
      if (!proofHolds()) return 'bad-proof';
      used.set(nonce, at + validMs + 1);
      return 'redeemed';
    },
  };
}
