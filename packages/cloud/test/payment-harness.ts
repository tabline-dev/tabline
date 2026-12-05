import { expect, onTestFinished } from 'vitest';
import type { CloudServerOptions } from '../src/cloud.ts';
import { createYooKassaClient } from '../src/yookassa.ts';
import { type Answer, call, signedIn, startTestCloud, type TestCloud } from './cloud-harness.ts';
import { type FakeYooKassa, startFakeYooKassa } from './fake-yookassa.ts';

export const yookassaAddress = '185.71.76.10';

export interface PayingCloud {
  readonly test: TestCloud;
  readonly kassa: FakeYooKassa;
  readonly token: string;
}

export async function payingCloud(
  overrides: Partial<CloudServerOptions> = {},
): Promise<PayingCloud> {
  const kassa = await startFakeYooKassa();
  kassa.testMode = overrides.yookassaTest ?? true;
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

export function buy(paying: PayingCloud, planId = 'pro-1m', token = paying.token): Promise<Answer> {
  return call(paying.test, 'POST', '/v1/payments', { body: { planId }, token });
}

export function notify(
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

export async function account(paying: PayingCloud): Promise<Record<string, unknown>> {
  return (await call(paying.test, 'GET', '/v1/me', { token: paying.token })).body;
}

export async function boughtAndPaid(paying: PayingCloud, planId = 'pro-1m'): Promise<string> {
  await buy(paying, planId);
  const payment = [...paying.kassa.payments.values()].at(-1);
  if (payment === undefined) throw new Error('No payment was created');
  paying.kassa.succeed(payment.id);
  expect(await notify(paying, 'payment.succeeded', payment.id)).toEqual({ status: 200, body: {} });
  return payment.id;
}

export function mailsWith(paying: PayingCloud, subject: string) {
  return paying.test.mailer.sent.filter((message) => message.subject === subject);
}
