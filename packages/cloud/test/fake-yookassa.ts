import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';

export interface FakePayment {
  id: string;
  status: string;
  paid: boolean;
  amount: { value: string; currency: string };
  confirmation: { type: string; confirmation_url: string };
  description: string;
  metadata: Record<string, string>;
  test: boolean;
}

export interface FakeRefund {
  id: string;
  payment_id: string;
  status: string;
  amount: { value: string; currency: string };
}

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  readonly idempotenceKey: string | undefined;
  readonly body: unknown;
}

export interface FakeYooKassa {
  url: string;
  readonly payments: Map<string, FakePayment>;
  readonly refunds: Map<string, FakeRefund>;
  readonly requests: RecordedRequest[];
  failing: boolean;
  testMode: boolean;
  confirmationUrlOf: (id: string) => string;
  readonly succeed: (id: string) => void;
  readonly cancel: (id: string) => void;
  readonly refund: (paymentId: string, value: string) => FakeRefund;
  readonly onlyPayment: () => FakePayment;
  close: () => Promise<void>;
}

function fakeId(): string {
  return randomUUID();
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? null : (JSON.parse(text) as unknown);
}

export async function startFakeYooKassa(): Promise<FakeYooKassa> {
  const payments = new Map<string, FakePayment>();
  const refunds = new Map<string, FakeRefund>();
  const requests: RecordedRequest[] = [];
  const fake: FakeYooKassa = {
    url: '',
    payments,
    refunds,
    requests,
    failing: false,
    testMode: true,
    confirmationUrlOf: (id) =>
      `https://yoomoney.ru/checkout/payments/v2/contract?orderId=${encodeURIComponent(id)}`,
    succeed: (id) => {
      const payment = payments.get(id);
      if (payment === undefined) throw new Error(`No fake payment ${id}`);
      payment.status = 'succeeded';
      payment.paid = true;
    },
    cancel: (id) => {
      const payment = payments.get(id);
      if (payment === undefined) throw new Error(`No fake payment ${id}`);
      payment.status = 'canceled';
    },
    refund: (paymentId, value) => {
      const refund: FakeRefund = {
        id: fakeId(),
        payment_id: paymentId,
        status: 'succeeded',
        amount: { value, currency: 'RUB' },
      };
      refunds.set(refund.id, refund);
      return refund;
    },
    onlyPayment: () => {
      const [payment, ...others] = [...payments.values()];
      if (payment === undefined || others.length > 0) throw new Error('Not exactly one payment');
      return payment;
    },
    close: () => Promise.resolve(),
  };
  const server = createServer((request, response) => {
    void (async () => {
      const body = await bodyOf(request);
      const path = request.url ?? '/';
      const header = (name: string) => {
        const value = request.headers[name];
        return typeof value === 'string' ? value : undefined;
      };
      requests.push({
        method: request.method ?? 'GET',
        path,
        authorization: header('authorization'),
        idempotenceKey: header('idempotence-key'),
        body,
      });
      const send = (status: number, answer: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(answer));
      };
      if (fake.failing) {
        send(500, { type: 'error', code: 'internal_server_error' });
        return;
      }
      if (request.method === 'POST' && path === '/payments') {
        const asked = body as {
          amount: { value: string; currency: string };
          description: string;
          metadata: Record<string, string>;
        };
        const id = fakeId();
        const payment: FakePayment = {
          id,
          status: 'pending',
          paid: false,
          amount: asked.amount,
          confirmation: { type: 'redirect', confirmation_url: fake.confirmationUrlOf(id) },
          description: asked.description,
          metadata: asked.metadata,
          test: fake.testMode,
        };
        payments.set(id, payment);
        send(200, payment);
        return;
      }
      const paymentId = /^\/payments\/([^/]+)$/.exec(path)?.[1];
      if (request.method === 'GET' && paymentId !== undefined) {
        const payment = payments.get(paymentId);
        if (payment === undefined) send(404, { type: 'error', code: 'not_found' });
        else send(200, payment);
        return;
      }
      const refundsOf = /^\/refunds\?payment_id=([^&]+)$/.exec(path)?.[1];
      if (request.method === 'GET' && refundsOf !== undefined) {
        send(200, {
          type: 'list',
          items: [...refunds.values()].filter((refund) => refund.payment_id === refundsOf),
        });
        return;
      }
      const refundId = /^\/refunds\/([^/]+)$/.exec(path)?.[1];
      if (request.method === 'GET' && refundId !== undefined) {
        const refund = refunds.get(refundId);
        if (refund === undefined) send(404, { type: 'error', code: 'not_found' });
        else send(200, refund);
        return;
      }
      send(404, { type: 'error', code: 'not_found' });
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port');
  fake.url = `http://127.0.0.1:${String(address.port)}`;
  fake.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => {
        resolve();
      });
    });
  return fake;
}
