import { randomBytes } from 'node:crypto';

export interface SignInLinks {
  readonly issue: () => string;
  readonly redeem: (code: string) => boolean;
}

export interface SignInLinkOptions {
  readonly lifetimeMs: number;
  readonly now?: () => number;
}

export const signInLinkLifetimeMs = 60_000;
const codeBytes = 24;

export function createSignInLinks(options: SignInLinkOptions): SignInLinks {
  const now = options.now ?? Date.now;
  const expiryByCode = new Map<string, number>();
  return {
    issue: () => {
      for (const [code, expiresAt] of expiryByCode) {
        if (expiresAt < now()) expiryByCode.delete(code);
      }
      const code = randomBytes(codeBytes).toString('base64url');
      expiryByCode.set(code, now() + options.lifetimeMs);
      return code;
    },
    redeem: (code) => {
      const expiresAt = expiryByCode.get(code);
      expiryByCode.delete(code);
      return expiresAt !== undefined && expiresAt >= now();
    },
  };
}
