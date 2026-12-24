import { createHash } from 'node:crypto';
import {
  accountForCloud,
  cloudAccountOf,
  cloudPublicKeyOf,
  cloudUrlOf,
  isSafeCloudUrl,
  readAccountFile,
  type StoredAccount,
  writeAccountFile,
} from '@tracker/core/account';
import type {
  AccountPlan,
  AccountView,
  CloudAccount,
  Viewer,
  WaitlistPlan,
  WaitlistSignUp,
} from '@tracker/core/types';
import { HttpError } from './http-json.ts';

export const accountRefreshMs = 6 * 60 * 60 * 1000;
const cloudTimeoutMs = 15_000;

export const cloudUnreachable = 'The cloud is unreachable; try again later';
const cloudFailed = 'The cloud could not do that right now; try again later';
const signedOutByCloud = 'The cloud signed this board out; sign in again';
const waitlistPlans: readonly WaitlistPlan[] = ['pro', 'team'];

export interface AccountServiceOptions {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  readonly hostname: string;
  readonly now?: () => Date;
  readonly refreshMs?: number;
}

export interface AccountService {
  readonly view: (viewer: Viewer) => AccountView;
  readonly refresh: () => Promise<void>;
  readonly requestCode: (email: unknown) => Promise<AccountView>;
  readonly verify: (code: unknown) => Promise<AccountView>;
  readonly buy: (planId: unknown) => Promise<{ readonly confirmationUrl: string }>;
  readonly joinWaitlist: (
    email: unknown,
    plan: unknown,
    consent: unknown,
  ) => Promise<WaitlistSignUp>;
  readonly revokeSession: (sessionId: number) => Promise<AccountView>;
  readonly signOut: () => Promise<AccountView>;
  readonly stop: () => void;
}

class CloudUnreachable extends Error {}

interface CloudAnswer {
  readonly status: number;
  readonly body: unknown;
}

function fieldOf(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return (value as Readonly<Record<string, unknown>>)[name];
}

export function keyFingerprintOf(publicKey: string): string {
  const digest = createHash('sha256').update(publicKey.trim()).digest('hex').slice(0, 16);
  return digest.replace(/(.{4})(?!$)/g, '$1:');
}

export function createAccountService(options: AccountServiceOptions): AccountService {
  const { home, env } = options;
  const now = options.now ?? (() => new Date());
  let offline = false;
  let pendingEmail: string | null = null;
  let signInGeneration = 0;

  const stored = (): StoredAccount => accountForCloud(readAccountFile(home), env);
  const cloudUrl = (): string => cloudUrlOf(env, readAccountFile(home));
  const deviceName = (): string =>
    env['TABLINE_DEVICE_NAME']?.trim().slice(0, 100) || `Tabline on ${options.hostname}`;
  const configuredKey = (): string | null => cloudPublicKeyOf(env, readAccountFile(home));

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    token?: string,
  ): Promise<CloudAnswer> => {
    const url = cloudUrl();
    if (!isSafeCloudUrl(url)) {
      throw new HttpError(400, `The cloud address ${url} must use https`);
    }
    let response: Response;
    try {
      response = await fetch(`${url}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(cloudTimeoutMs),
      });
    } catch {
      throw new CloudUnreachable();
    }
    const parsed: unknown = await response.json().catch(() => null);
    return { status: response.status, body: parsed };
  };

  const forgetSignIn = (): void => {
    signInGeneration += 1;
    const current = stored();
    writeAccountFile(home, { ...current, token: null, entitlement: null, lastMe: null });
  };

  const expect2xx = (answer: CloudAnswer, signedIn: boolean): unknown => {
    if (answer.status >= 200 && answer.status < 300) return answer.body;
    if (answer.status === 401 && signedIn) {
      forgetSignIn();
      throw new HttpError(409, signedOutByCloud);
    }
    if (answer.status >= 500) throw new HttpError(502, cloudFailed);
    const message = fieldOf(answer.body, 'error');
    throw new HttpError(
      answer.status === 429 ? 429 : 400,
      typeof message === 'string' ? message : 'The cloud refused the request',
    );
  };

  const reaching = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      const result = await work();
      offline = false;
      return result;
    } catch (error) {
      if (!(error instanceof CloudUnreachable)) throw error;
      offline = true;
      throw new HttpError(503, cloudUnreachable);
    }
  };

  const tokenOrRefuse = (): string => {
    const token = stored().token;
    if (token === null) throw new HttpError(400, 'Sign in first');
    return token;
  };

  const fetchMe = async (token: string): Promise<void> => {
    const generation = signInGeneration;
    const answer = await call('GET', '/v1/me', undefined, token);
    if (generation !== signInGeneration || stored().token !== token) return;
    const body = expect2xx(answer, true);
    const lastMe = cloudAccountOf(body);
    const entitlement = fieldOf(body, 'entitlement');
    if (lastMe === null) throw new HttpError(502, cloudFailed);
    const payload = fieldOf(entitlement, 'payload');
    const signature = fieldOf(entitlement, 'signature');
    writeAccountFile(home, {
      ...stored(),
      lastMe,
      entitlement:
        typeof payload === 'string' && typeof signature === 'string'
          ? { payload, signature }
          : null,
    });
  };

  const refresh = async (): Promise<void> => {
    const token = stored().token;
    if (token === null || !isSafeCloudUrl(cloudUrl())) {
      offline = false;
      return;
    }
    try {
      await reaching(() => fetchMe(token));
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) return;
      if (error instanceof HttpError && error.status >= 500) {
        offline = true;
        return;
      }
      throw error;
    }
  };

  const planOf = (me: CloudAccount | null): AccountPlan => {
    if (me === null || me.proUntil === null) return 'free';
    return Date.parse(me.proUntil) > now().getTime() ? me.plan : 'free';
  };

  const view = (viewer: Viewer): AccountView => {
    const account = stored();
    const me = account.lastMe;
    const key = configuredKey();
    const local = viewer === 'local';
    return {
      signedIn: account.token !== null,
      email: me?.email ?? null,
      plan: planOf(me),
      proUntil: me?.proUntil ?? null,
      plans: me?.plans ?? [],
      ...(local ? { payments: me?.payments ?? [], sessions: me?.sessions ?? [] } : {}),
      cloudUrl: cloudUrl(),
      cloudKey: key === null ? null : keyFingerprintOf(key),
      offline,
      pendingEmail: local ? pendingEmail : null,
      viewer,
    };
  };

  const requestCode = async (email: unknown): Promise<AccountView> => {
    if (typeof email !== 'string' || email.trim() === '') {
      throw new HttpError(400, 'Enter your email address');
    }
    const address = email.trim();
    await reaching(async () => {
      expect2xx(await call('POST', '/v1/sign-in', { email: address }), false);
    });
    pendingEmail = address;
    return view('local');
  };

  const verify = async (code: unknown): Promise<AccountView> => {
    const email = pendingEmail;
    if (email === null) throw new HttpError(400, 'Ask for a code first');
    if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) {
      throw new HttpError(400, 'Enter the 6-digit code from the email');
    }
    const token = await reaching(async () => {
      const body = expect2xx(
        await call('POST', '/v1/sign-in/verify', {
          email,
          code: code.trim(),
          deviceName: deviceName(),
        }),
        false,
      );
      const issued = fieldOf(body, 'token');
      if (typeof issued !== 'string') throw new HttpError(502, cloudFailed);
      return issued;
    });
    let publicKey = configuredKey();
    if (publicKey === null) {
      publicKey = await reaching(async () => {
        const key = fieldOf(expect2xx(await call('GET', '/v1/public-key'), false), 'publicKey');
        if (typeof key !== 'string') throw new HttpError(502, cloudFailed);
        return key;
      });
    }
    writeAccountFile(home, {
      cloudUrl: cloudUrl(),
      publicKey,
      token,
      entitlement: null,
      lastMe: null,
    });
    pendingEmail = null;
    await refresh();
    return view('local');
  };

  const buy = async (planId: unknown): Promise<{ readonly confirmationUrl: string }> => {
    if (typeof planId !== 'string') throw new HttpError(400, 'Choose a plan');
    const token = tokenOrRefuse();
    return reaching(async () => {
      const body = expect2xx(await call('POST', '/v1/payments', { planId }, token), true);
      const url = fieldOf(body, 'confirmationUrl');
      if (typeof url !== 'string' || !url.startsWith('https://')) {
        throw new HttpError(502, cloudFailed);
      }
      return { confirmationUrl: url };
    });
  };

  const joinWaitlist = async (
    email: unknown,
    plan: unknown,
    consent: unknown,
  ): Promise<WaitlistSignUp> => {
    const address = typeof email === 'string' ? email.trim() : '';
    if (address === '') throw new HttpError(400, 'Enter your email address');
    const wanted: WaitlistPlan | undefined =
      plan === undefined ? 'pro' : waitlistPlans.find((candidate) => candidate === plan);
    if (wanted === undefined) throw new HttpError(400, 'Choose the pro or the team plan');
    if (consent !== true) {
      throw new HttpError(400, 'Agree to the consent text to join the waitlist');
    }
    return reaching(async () => {
      const body = expect2xx(
        await call('POST', '/v1/waitlist', {
          email: address,
          plan: wanted,
          source: 'board',
          consent: true,
        }),
        false,
      );
      const joined = fieldOf(body, 'email');
      if (typeof joined !== 'string') throw new HttpError(502, cloudFailed);
      return { joined: true, email: joined, plan: wanted };
    });
  };

  const revokeSession = async (sessionId: number): Promise<AccountView> => {
    const token = tokenOrRefuse();
    await reaching(async () => {
      expect2xx(await call('DELETE', `/v1/sessions/${String(sessionId)}`, undefined, token), true);
    });
    await refresh();
    return view('local');
  };

  const signOut = async (): Promise<AccountView> => {
    const token = stored().token;
    if (token !== null) {
      await call('POST', '/v1/sign-out', undefined, token).catch(() => null);
    }
    forgetSignIn();
    offline = false;
    return view('local');
  };

  const timer = setInterval(() => {
    void refresh().catch(() => undefined);
  }, options.refreshMs ?? accountRefreshMs);
  timer.unref();
  void refresh().catch(() => undefined);

  return {
    view,
    refresh,
    requestCode,
    verify,
    buy,
    joinWaitlist,
    revokeSession,
    signOut,
    stop: () => {
      clearInterval(timer);
    },
  };
}
