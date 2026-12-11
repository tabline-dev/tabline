import { createServer } from 'node:http';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createYooKassaClient, type YooKassa } from '../src/yookassa.ts';
import { type FakeYooKassa, startFakeYooKassa } from './fake-yookassa.ts';

async function fakeKassa(): Promise<FakeYooKassa> {
  const kassa = await startFakeYooKassa();
  onTestFinished(() => kassa.close());
  return kassa;
}

function clientOf(kassa: FakeYooKassa, timeoutMs?: number): YooKassa {
  return createYooKassaClient({
    shopId: '123456',
    secretKey: 'test_secret',
    baseUrl: kassa.url,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}

const request = {
  amount: '290.00',
  description: 'Tabline Pro, 1 мес.',
  returnUrl: 'https://cloud.example/paid',
  metadata: { accountId: '1', planId: 'pro-1m', orderId: '7' },
  idempotenceKey: 'order-7-key',
};

describe('the YooKassa client', () => {
  it('creates a captured redirect payment in roubles with the shop credentials', async () => {
    const kassa = await fakeKassa();
    const payment = await clientOf(kassa).createPayment(request);
    const [sent] = kassa.requests;
    expect(sent?.authorization).toBe(
      `Basic ${Buffer.from('123456:test_secret').toString('base64')}`,
    );
    expect(sent?.idempotenceKey).toBe('order-7-key');
    expect(sent?.body).toEqual({
      amount: { value: '290.00', currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: 'https://cloud.example/paid' },
      description: 'Tabline Pro, 1 мес.',
      metadata: { accountId: '1', planId: 'pro-1m', orderId: '7' },
    });
    expect(payment).toMatchObject({
      status: 'pending',
      paid: false,
      amount: { value: '290.00', currency: 'RUB' },
      metadata: request.metadata,
      test: true,
    });
    expect(payment.confirmationUrl).toMatch(/^https:\/\/yoomoney\.ru\//);
  });

  it('fetches a payment and a refund by id', async () => {
    const kassa = await fakeKassa();
    const client = clientOf(kassa);
    const created = await client.createPayment(request);
    kassa.succeed(created.id);
    expect(await client.payment(created.id)).toMatchObject({ status: 'succeeded', paid: true });
    const refund = kassa.refund(created.id, '100.00');
    expect(await client.refund(refund.id)).toEqual({
      id: refund.id,
      paymentId: created.id,
      status: 'succeeded',
      amount: { value: '100.00', currency: 'RUB' },
    });
  });

  it('fails without the secret in the message when YooKassa answers an error', async () => {
    const kassa = await fakeKassa();
    kassa.failing = true;
    const failure = await clientOf(kassa)
      .createPayment(request)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    const message = failure instanceof Error ? failure.message : '';
    expect(message).toBe('YooKassa answered HTTP 500 internal_server_error');
  });

  it('refuses to ask for an id that is not a YooKassa id', async () => {
    const kassa = await fakeKassa();
    await expect(clientOf(kassa).payment('../refunds/x')).rejects.toThrow(/Not a YooKassa id/);
    expect(kassa.requests).toEqual([]);
  });

  it('gives up on a YooKassa that does not answer in time', async () => {
    const silent = createServer(() => undefined);
    await new Promise<void>((resolve) => {
      silent.listen(0, '127.0.0.1', resolve);
    });
    onTestFinished(
      () =>
        new Promise<void>((resolve) => {
          silent.closeAllConnections();
          silent.close(() => {
            resolve();
          });
        }),
    );
    const address = silent.address();
    if (address === null || typeof address === 'string') throw new Error('No port');
    const client = createYooKassaClient({
      shopId: '1',
      secretKey: 's',
      baseUrl: `http://127.0.0.1:${String(address.port)}`,
      timeoutMs: 100,
    });
    await expect(client.payment('2f6a9c1e-000f-5000-9000-1b2c3d4e5f60')).rejects.toThrow(
      /could not be reached/,
    );
  });
});
