export const npdApi = 'https://lknpd.nalog.ru/api/v1';
export const refundComment = 'Возврат средств';

const userAgent =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const moscowOffsetMs = 3 * 60 * 60 * 1000;

export class NpdFailed extends Error {
  readonly status: number | null;

  constructor(status: number | null, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
  }
}

export interface NpdSession {
  readonly token: string;
  readonly expiresAt: number;
  readonly refreshToken: string | null;
  readonly inn: string | null;
}

export interface Npd {
  readonly startSms: (phone: string) => Promise<string>;
  readonly verifySms: (
    phone: string,
    challengeToken: string,
    code: string,
    deviceId: string,
  ) => Promise<NpdSession>;
  readonly refresh: (refreshToken: string, deviceId: string) => Promise<NpdSession>;
  readonly income: (
    token: string,
    service: string,
    kopecks: number,
    operationTime: Date,
    now: Date,
  ) => Promise<string>;
  readonly cancel: (
    token: string,
    receiptUuid: string,
    comment: string,
    now: Date,
  ) => Promise<void>;
}

export interface NpdSettings {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
}

export function receiptUrlOf(inn: string, receiptUuid: string): string {
  return `${npdApi}/receipt/${encodeURIComponent(inn)}/${encodeURIComponent(receiptUuid)}/print`;
}

export function moscowTimeOf(time: Date): string {
  const shifted = new Date(Math.floor(time.getTime() / 1000) * 1000 + moscowOffsetMs);
  return `${shifted.toISOString().slice(0, 19)}+03:00`;
}

export function createNpdClient(settings: NpdSettings = {}): Npd {
  const baseUrl = settings.baseUrl ?? npdApi;
  const post = async (path: string, body: unknown, token?: string): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/plain, */*',
          'accept-language': 'ru-RU,ru;q=0.9',
          'user-agent': userAgent,
          referer: 'https://lknpd.nalog.ru/sales/create',
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(settings.timeoutMs ?? 20_000),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new NpdFailed(null, `Мой налог could not be reached: ${reason}`);
    }
    const text = await response.text().catch(() => '');
    let parsed: unknown = {};
    try {
      parsed = text.trim() === '' ? {} : JSON.parse(text);
    } catch {
      parsed = {};
    }
    if (!response.ok) {
      const code = fieldOf(parsed, 'code');
      throw new NpdFailed(
        response.status,
        `Мой налог answered HTTP ${String(response.status)}${typeof code === 'string' ? ` ${code}` : ''}`,
      );
    }
    return parsed;
  };
  const deviceInfo = (deviceId: string) => ({
    sourceDeviceId: deviceId,
    sourceType: 'WEB',
    appVersion: '1.0.0',
    metaDetails: { userAgent },
  });
  return {
    startSms: async (phone) => {
      const answer = await post('/auth/challenge/sms/start', { phone, requireTpToBeActive: true });
      const challenge = fieldOf(answer, 'challengeToken');
      if (typeof challenge !== 'string' || challenge === '') {
        throw new NpdFailed(null, 'Мой налог sent no challenge token');
      }
      return challenge;
    },
    verifySms: async (phone, challengeToken, code, deviceId) =>
      sessionOf(
        await post('/auth/challenge/sms/verify', {
          phone,
          challengeToken,
          code,
          deviceInfo: deviceInfo(deviceId),
        }),
        null,
      ),
    refresh: async (refreshToken, deviceId) =>
      sessionOf(
        await post('/auth/token', { refreshToken, deviceInfo: deviceInfo(deviceId) }),
        refreshToken,
      ),
    income: async (token, service, kopecks, operationTime, now) => {
      const answer = await post(
        '/income',
        {
          paymentType: 'CASH',
          ignoreMaxTotalIncomeRestriction: false,
          client: {
            contactPhone: null,
            displayName: null,
            incomeType: 'FROM_INDIVIDUAL',
            inn: null,
          },
          requestTime: moscowTimeOf(now),
          operationTime: moscowTimeOf(operationTime),
          services: [{ name: service, amount: kopecks / 100, quantity: 1 }],
          totalAmount: (kopecks / 100).toFixed(2),
        },
        token,
      );
      const uuid = fieldOf(answer, 'approvedReceiptUuid');
      if (typeof uuid !== 'string' || uuid === '') {
        throw new NpdFailed(null, 'Мой налог answered without a receipt id');
      }
      return uuid;
    },
    cancel: async (token, receiptUuid, comment, now) => {
      const at = moscowTimeOf(now);
      await post(
        '/cancel',
        { operationTime: at, requestTime: at, comment, receiptUuid, partnerCode: null },
        token,
      );
    },
  };
}

function fieldOf(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return (value as Readonly<Record<string, unknown>>)[name];
}

function sessionOf(answer: unknown, previousRefresh: string | null): NpdSession {
  const token = fieldOf(answer, 'token');
  if (typeof token !== 'string' || token === '') {
    throw new NpdFailed(null, 'Мой налог answered without a token');
  }
  const expires = fieldOf(answer, 'tokenExpireIn');
  const refresh = fieldOf(answer, 'refreshToken');
  const inn = fieldOf(fieldOf(answer, 'profile'), 'inn');
  const expiresAt = typeof expires === 'string' ? Date.parse(expires) : Number.NaN;
  return {
    token,
    expiresAt: Number.isNaN(expiresAt) ? Date.now() + 10 * 60 * 1000 : expiresAt,
    refreshToken: typeof refresh === 'string' && refresh !== '' ? refresh : previousRefresh,
    inn: typeof inn === 'string' && inn !== '' ? inn : null,
  };
}
