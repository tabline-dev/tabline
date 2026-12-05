export const yookassaApi = 'https://api.yookassa.ru/v3';

export class YooKassaFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export interface Money {
  readonly value: string;
  readonly currency: string;
}

export interface YooKassaPayment {
  readonly id: string;
  readonly status: string;
  readonly paid: boolean;
  readonly amount: Money;
  readonly confirmationUrl: string | null;
  readonly metadata: Readonly<Record<string, string>>;
  readonly test: boolean;
}

export interface YooKassaRefund {
  readonly id: string;
  readonly paymentId: string;
  readonly status: string;
  readonly amount: Money;
}

export interface PaymentRequest {
  readonly amount: string;
  readonly description: string;
  readonly returnUrl: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly idempotenceKey: string;
}

export interface YooKassa {
  readonly createPayment: (request: PaymentRequest) => Promise<YooKassaPayment>;
  readonly payment: (id: string) => Promise<YooKassaPayment>;
  readonly refund: (id: string) => Promise<YooKassaRefund>;
  readonly refundsOf: (paymentId: string) => Promise<YooKassaRefund[]>;
}

export interface YooKassaSettings {
  readonly shopId: string;
  readonly secretKey: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
}

export const yookassaIdPattern = /^[0-9a-f-]{20,64}$/;

export function createYooKassaClient(settings: YooKassaSettings): YooKassa {
  const baseUrl = settings.baseUrl ?? yookassaApi;
  const authorization = `Basic ${Buffer.from(`${settings.shopId}:${settings.secretKey}`, 'utf8').toString('base64')}`;
  const call = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: { authorization, ...(init.headers as Record<string, string> | undefined) },
        signal: AbortSignal.timeout(settings.timeoutMs ?? 20_000),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new YooKassaFailed(`YooKassa could not be reached: ${reason}`);
    }
    const text = await response.text().catch(() => '');
    let body: unknown = null;
    try {
      body = text === '' ? null : JSON.parse(text);
    } catch {
      body = null;
    }
    if (!response.ok) {
      const code = fieldOf(body, 'code');
      throw new YooKassaFailed(
        `YooKassa answered HTTP ${String(response.status)}${typeof code === 'string' ? ` ${code}` : ''}`,
      );
    }
    return body;
  };
  const checkedId = (id: string) => {
    if (!yookassaIdPattern.test(id)) throw new YooKassaFailed(`Not a YooKassa id: ${id}`);
    return id;
  };
  return {
    createPayment: async (request) =>
      paymentOf(
        await call('/payments', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotence-key': request.idempotenceKey,
          },
          body: JSON.stringify({
            amount: { value: request.amount, currency: 'RUB' },
            capture: true,
            confirmation: { type: 'redirect', return_url: request.returnUrl },
            description: request.description,
            metadata: request.metadata,
          }),
        }),
      ),
    payment: async (id) => paymentOf(await call(`/payments/${checkedId(id)}`)),
    refund: async (id) => refundOf(await call(`/refunds/${checkedId(id)}`)),
    refundsOf: async (paymentId) => {
      const answer = await call(`/refunds?payment_id=${checkedId(paymentId)}`);
      const items = fieldOf(answer, 'items');
      if (!Array.isArray(items)) throw new YooKassaFailed('YooKassa sent no refund list');
      return items.map(refundOf);
    },
  };
}

function fieldOf(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return (value as Readonly<Record<string, unknown>>)[name];
}

function textField(value: unknown, name: string): string {
  const field = fieldOf(value, name);
  if (typeof field !== 'string') throw new YooKassaFailed(`YooKassa sent no ${name}`);
  return field;
}

function moneyOf(value: unknown): Money {
  const amount = fieldOf(value, 'amount');
  return { value: textField(amount, 'value'), currency: textField(amount, 'currency') };
}

function paymentOf(body: unknown): YooKassaPayment {
  const confirmationUrl = fieldOf(fieldOf(body, 'confirmation'), 'confirmation_url');
  const metadata = fieldOf(body, 'metadata');
  const textMetadata: Record<string, string> = {};
  if (typeof metadata === 'object' && metadata !== null) {
    for (const [key, entry] of Object.entries(metadata)) {
      if (typeof entry === 'string') textMetadata[key] = entry;
    }
  }
  return {
    id: textField(body, 'id'),
    status: textField(body, 'status'),
    paid: fieldOf(body, 'paid') === true,
    amount: moneyOf(body),
    confirmationUrl: typeof confirmationUrl === 'string' ? confirmationUrl : null,
    metadata: textMetadata,
    test: fieldOf(body, 'test') === true,
  };
}

function refundOf(body: unknown): YooKassaRefund {
  return {
    id: textField(body, 'id'),
    paymentId: textField(body, 'payment_id'),
    status: textField(body, 'status'),
    amount: moneyOf(body),
  };
}
