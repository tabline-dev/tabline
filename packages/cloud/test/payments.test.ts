import { describe, expect, it, onTestFinished } from 'vitest';
import { addMonths } from '../src/accounts.ts';
import type { CloudServerOptions } from '../src/cloud.ts';
import { createYooKassaClient } from '../src/yookassa.ts';
import {
  type Answer,
  call,
  day,
  minute,
  signedIn,
  start,
  startTestCloud,
  type TestCloud,
} from './cloud-harness.ts';
import { type FakeYooKassa, startFakeYooKassa } from './fake-yookassa.ts';

const yookassaAddress = '185.71.76.10';

interface PayingCloud {
  readonly test: TestCloud;
  readonly kassa: FakeYooKassa;
  readonly token: string;
}

async function payingCloud(overrides: Partial<CloudServerOptions> = {}): Promise<PayingCloud> {
  const kassa = await startFakeYooKassa();
  onTestFinished(() => kassa.close());
  const test = await startTestCloud({
    trialDays: 0,
    yookassa: createYooKassaClient({ shopId: '1', secretKey: 'test_secret', baseUrl: kassa.url }),
    yookassaTest: true,
    ...overrides,
  });
  const token = await signedIn(test);
  return { test, kassa, token };
}

function buy(paying: PayingCloud, planId = 'pro-1m', token = paying.token): Promise<Answer> {
  return call(paying.test, 'POST', '/v1/payments', { body: { planId }, token });
}

function notify(
  paying: PayingCloud,
  event: string,
  id: string,
  realIp: string | null = yookassaAddress,
): Promise<Answer> {
  return call(paying.test, 'POST', '/v1/yookassa/notifications', {
    body: { type: 'notification', event, object: { id, status: 'succeeded' } },
    ...(realIp === null ? {} : { realIp }),
  });
}

async function account(paying: PayingCloud): Promise<Record<string, unknown>> {
  return (await call(paying.test, 'GET', '/v1/me', { token: paying.token })).body;
}

async function boughtAndPaid(paying: PayingCloud, planId = 'pro-1m'): Promise<string> {
  await buy(paying, planId);
  const payment = [...paying.kassa.payments.values()].at(-1);
  if (payment === undefined) throw new Error('No payment was created');
  paying.kassa.succeed(payment.id);
  expect(await notify(paying, 'payment.succeeded', payment.id)).toEqual({ status: 200, body: {} });
  return payment.id;
}

function mailsWith(paying: PayingCloud, subject: string) {
  return paying.test.mailer.sent.filter((message) => message.subject === subject);
}

describe('buying Pro', () => {
  it('creates a YooKassa payment for the plan and answers where to pay', async () => {
    const paying = await payingCloud();
    const { status, body } = await buy(paying, 'pro-3m');
    const payment = paying.kassa.onlyPayment();
    expect(status).toBe(200);
    expect(body).toEqual({ confirmationUrl: payment.confirmation.confirmation_url });
    const created = paying.kassa.requests[0];
    expect(created?.body).toEqual({
      amount: { value: '790.00', currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: 'https://cloud.example/paid' },
      description: 'Tracker Pro, 3 мес.',
      metadata: { accountId: '1', planId: 'pro-3m', orderId: '1' },
    });
    expect(created?.idempotenceKey).toMatch(/^[0-9a-f-]{36}$/);
    const me = await account(paying);
    expect(me['payments']).toEqual([
      {
        id: 1,
        createdAt: start.toISOString(),
        planId: 'pro-3m',
        months: 3,
        amount: '790.00',
        status: 'pending',
        receiptUrl: null,
      },
    ]);
    expect(me['plans']).toEqual([
      { id: 'pro-1m', months: 1, price: '290.00' },
      { id: 'pro-3m', months: 3, price: '790.00' },
      { id: 'pro-12m', months: 12, price: '2900.00' },
    ]);
  });

  it('refuses an unknown plan and a caller without a token', async () => {
    const paying = await payingCloud();
    expect(await buy(paying, 'pro-2m')).toEqual({ status: 400, body: { error: 'Unknown plan' } });
    expect(
      (await call(paying.test, 'POST', '/v1/payments', { body: { planId: 'pro-1m' } })).status,
    ).toBe(401);
    expect(paying.kassa.requests).toEqual([]);
  });

  it('refuses a confirmation page outside yoomoney.ru', async () => {
    const paying = await payingCloud();
    paying.kassa.confirmationUrlOf = () => 'https://evil.example/pay';
    expect(await buy(paying)).toEqual({
      status: 502,
      body: { error: 'The payment service answered unexpectedly' },
    });
    expect((await account(paying))['payments']).toEqual([]);
  });

  it('says so when YooKassa cannot be reached', async () => {
    const paying = await payingCloud();
    paying.kassa.failing = true;
    expect(await buy(paying)).toEqual({
      status: 502,
      body: { error: 'The payment service is unavailable' },
    });
  });

  it('says so when payments are not set up', async () => {
    const paying = await payingCloud({ yookassa: null });
    expect(await buy(paying)).toEqual({ status: 503, body: { error: 'Payments are not set up' } });
  });

  it('allows at most five unpaid orders an hour per account', async () => {
    const paying = await payingCloud();
    for (let index = 0; index < 5; index += 1) expect((await buy(paying)).status).toBe(200);
    expect(await buy(paying)).toEqual({
      status: 429,
      body: { error: 'Too many unpaid orders; try again in an hour' },
    });
    paying.test.advance(60 * minute);
    expect((await buy(paying)).status).toBe(200);
  });

  it('serves a page to return to after paying, without account data', async () => {
    const paying = await payingCloud();
    const response = await fetch(`${paying.test.cloud.url}/paid`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const page = await response.text();
    expect(page).toContain('Оплата принята, вернитесь в Tracker');
    expect(page).not.toContain('ann@example.com');
  });
});

describe('a payment notification from YooKassa', () => {
  it('extends Pro by the plan, marks the order paid and emails the buyer', async () => {
    const paying = await payingCloud();
    await boughtAndPaid(paying, 'pro-3m');
    const me = await account(paying);
    const proUntil = new Date(addMonths(start.getTime(), 3)).toISOString();
    expect(me).toMatchObject({ plan: 'pro', proUntil });
    expect(me['payments']).toMatchObject([{ status: 'succeeded' }]);
    const [mail] = mailsWith(paying, 'Оплата Tracker Pro получена');
    expect(mail?.to).toBe('ann@example.com');
    expect(mail?.text).toBe(
      'Оплата получена: Tracker Pro, 3 мес.\nPro действует до 10 апреля 2027 г.',
    );
  });

  it('stacks a payment on Pro that is still running', async () => {
    const paying = await payingCloud();
    await boughtAndPaid(paying, 'pro-1m');
    paying.test.advance(5 * day);
    await boughtAndPaid(paying, 'pro-3m');
    expect((await account(paying))['proUntil']).toBe(
      new Date(addMonths(addMonths(start.getTime(), 1), 3)).toISOString(),
    );
  });

  it('applies a payment once however often YooKassa repeats the notification', async () => {
    const paying = await payingCloud();
    const paymentId = await boughtAndPaid(paying);
    expect(await notify(paying, 'payment.succeeded', paymentId)).toEqual({ status: 200, body: {} });
    expect((await account(paying))['proUntil']).toBe(
      new Date(addMonths(start.getTime(), 1)).toISOString(),
    );
    expect(mailsWith(paying, 'Оплата Tracker Pro получена')).toHaveLength(1);
  });

  it('acts on the payment it fetches, not on the body it was sent', async () => {
    const paying = await payingCloud();
    await buy(paying);
    const payment = paying.kassa.onlyPayment();
    expect(await notify(paying, 'payment.succeeded', payment.id)).toEqual({
      status: 200,
      body: {},
    });
    const me = await account(paying);
    expect(me).toMatchObject({ plan: 'free', proUntil: null });
    expect(me['payments']).toMatchObject([{ status: 'pending' }]);
  });

  it('refuses a notification from outside YooKassa addresses without fetching anything', async () => {
    const paying = await payingCloud();
    await buy(paying);
    const payment = paying.kassa.onlyPayment();
    paying.kassa.succeed(payment.id);
    for (const realIp of ['203.0.113.7', null]) {
      expect(await notify(paying, 'payment.succeeded', payment.id, realIp)).toEqual({
        status: 403,
        body: { error: 'Forbidden' },
      });
    }
    expect(paying.kassa.requests).toHaveLength(1);
    expect((await account(paying))['plan']).toBe('free');
  });

  it('ignores a payment whose amount, currency, metadata or test mode differ from the order', async () => {
    const tamperings: ((payment: ReturnType<FakeYooKassa['onlyPayment']>) => void)[] = [
      (payment) => {
        payment.amount = { value: '1.00', currency: 'RUB' };
      },
      (payment) => {
        payment.amount = { value: '290.00', currency: 'USD' };
      },
      (payment) => {
        payment.metadata = { ...payment.metadata, accountId: '2' };
      },
      (payment) => {
        payment.metadata = { ...payment.metadata, planId: 'pro-12m' };
      },
      (payment) => {
        payment.metadata = { ...payment.metadata, orderId: '9' };
      },
      (payment) => {
        payment.test = false;
      },
    ];
    for (const tamper of tamperings) {
      const paying = await payingCloud();
      await buy(paying);
      const payment = paying.kassa.onlyPayment();
      paying.kassa.succeed(payment.id);
      tamper(payment);
      expect(await notify(paying, 'payment.succeeded', payment.id)).toEqual({
        status: 200,
        body: {},
      });
      expect((await account(paying))['plan']).toBe('free');
      expect(paying.test.logged.join('\n')).toContain(`payment ${payment.id} does not match`);
    }
  });

  it('marks the order cancelled when the payment was cancelled', async () => {
    const paying = await payingCloud();
    await buy(paying);
    const payment = paying.kassa.onlyPayment();
    paying.kassa.cancel(payment.id);
    await notify(paying, 'payment.canceled', payment.id);
    expect((await account(paying))['payments']).toMatchObject([{ status: 'canceled' }]);
  });

  it('asks YooKassa to retry when the payment cannot be fetched', async () => {
    const paying = await payingCloud();
    await buy(paying);
    const payment = paying.kassa.onlyPayment();
    paying.kassa.succeed(payment.id);
    paying.kassa.failing = true;
    expect(await notify(paying, 'payment.succeeded', payment.id)).toEqual({
      status: 503,
      body: { error: 'Try again later' },
    });
    paying.kassa.failing = false;
    expect((await notify(paying, 'payment.succeeded', payment.id)).status).toBe(200);
    expect((await account(paying))['plan']).toBe('pro');
  });

  it('answers 200 to an event or a payment it does not know', async () => {
    const paying = await payingCloud();
    expect(
      await notify(paying, 'payout.succeeded', '2f6a9c1e-000f-5000-9000-1b2c3d4e5f60'),
    ).toEqual({
      status: 200,
      body: {},
    });
    expect(
      await notify(paying, 'payment.succeeded', '2f6a9c1e-000f-5000-9000-1b2c3d4e5f60'),
    ).toEqual({ status: 200, body: {} });
  });

  it('refuses a notification without a YooKassa id', async () => {
    const paying = await payingCloud();
    expect(await notify(paying, 'payment.succeeded', '../me')).toEqual({
      status: 400,
      body: { error: 'Not a YooKassa notification' },
    });
  });
});

describe('reconciling unpaid orders', () => {
  it('applies a payment whose notification was lost', async () => {
    const paying = await payingCloud();
    await buy(paying);
    paying.kassa.succeed(paying.kassa.onlyPayment().id);
    paying.test.advance(5 * minute);
    await paying.test.cloud.reconcilePayments();
    expect((await account(paying))['plan']).toBe('pro');
    expect(mailsWith(paying, 'Оплата Tracker Pro получена')).toHaveLength(1);
  });

  it('marks a cancelled payment and leaves orders older than a day alone', async () => {
    const paying = await payingCloud();
    await buy(paying);
    const old = paying.kassa.onlyPayment();
    paying.test.advance(25 * 60 * minute);
    await buy(paying);
    const fresh = [...paying.kassa.payments.values()].at(-1);
    if (fresh === undefined) throw new Error('No second payment');
    paying.kassa.succeed(old.id);
    paying.kassa.cancel(fresh.id);
    await paying.test.cloud.reconcilePayments();
    const statuses = ((await account(paying))['payments'] as { status: string }[]).map(
      (payment) => payment.status,
    );
    expect(statuses).toEqual(['canceled', 'pending']);
  });

  it('keeps going when YooKassa fails for one order', async () => {
    const paying = await payingCloud();
    await buy(paying);
    paying.kassa.failing = true;
    await paying.test.cloud.reconcilePayments();
    expect(paying.test.logged.join('\n')).toContain('could not be checked');
  });
});

describe('a refund', () => {
  it('shortens Pro by the refunded share of the period, rounded down to days', async () => {
    const paying = await payingCloud();
    const paymentId = await boughtAndPaid(paying, 'pro-1m');
    const refund = paying.kassa.refund(paymentId, '145.00');
    expect(await notify(paying, 'refund.succeeded', refund.id)).toEqual({ status: 200, body: {} });
    const paidUntil = addMonths(start.getTime(), 1);
    const shortened = new Date(paidUntil - 15 * day).toISOString();
    const me = await account(paying);
    expect(me).toMatchObject({ proUntil: shortened });
    expect(me['payments']).toMatchObject([{ status: 'refunded' }]);
    await notify(paying, 'refund.succeeded', refund.id);
    expect((await account(paying))['proUntil']).toBe(shortened);
  });

  it('ends paid Pro on a full refund', async () => {
    const paying = await payingCloud();
    const paymentId = await boughtAndPaid(paying, 'pro-1m');
    paying.test.advance(day);
    const refund = paying.kassa.refund(paymentId, '290.00');
    await notify(paying, 'refund.succeeded', refund.id);
    expect((await account(paying))['plan']).toBe('free');
  });

  it('ignores a refund larger than what is left of the payment', async () => {
    const paying = await payingCloud();
    const paymentId = await boughtAndPaid(paying, 'pro-1m');
    await notify(paying, 'refund.succeeded', paying.kassa.refund(paymentId, '200.00').id);
    const before = (await account(paying))['proUntil'];
    await notify(paying, 'refund.succeeded', paying.kassa.refund(paymentId, '100.00').id);
    expect((await account(paying))['proUntil']).toBe(before);
    expect(paying.test.logged.join('\n')).toContain('does not match');
  });
});
