import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { canonicalJson } from '@tracker/cloud/entitlement';
import { onTestFinished } from 'vitest';

export interface CloudRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

export interface FakeCloud {
  url: string;
  readonly publicKey: string;
  readonly requests: CloudRequest[];
  readonly token: string;
  plan: 'free' | 'trial' | 'pro';
  proUntil: string | null;
  unreachable: boolean;
  failing: boolean;
  revokedToken: boolean;
  waitlistLimited: boolean;
  readonly sessionIds: number[];
  meGate: Promise<void> | null;
  readonly meArrived: () => Promise<void>;
}

const token = 'c'.repeat(43);

export async function startFakeCloud(): Promise<FakeCloud> {
  const keys = generateKeyPairSync('ed25519');
  const meWaiters: (() => void)[] = [];
  const cloud: FakeCloud = {
    url: '',
    publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    requests: [],
    token,
    plan: 'trial',
    proUntil: '2099-01-24T12:00:00.000Z',
    unreachable: false,
    failing: false,
    revokedToken: false,
    waitlistLimited: false,
    sessionIds: [1, 2],
    meGate: null,
    meArrived: () =>
      new Promise<void>((resolve) => {
        meWaiters.push(resolve);
      }),
  };
  const me = () => {
    const payload = canonicalJson({
      accountId: 1,
      plan: cloud.plan,
      proUntil: cloud.proUntil,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    return {
      email: 'ann@example.com',
      plan: cloud.plan,
      proUntil: cloud.proUntil,
      payments: [
        {
          id: 1,
          createdAt: '2027-01-10T12:00:00.000Z',
          planId: 'pro-1m',
          months: 1,
          amount: '290.00',
          status: 'succeeded',
          receiptUrl: 'https://lknpd.nalog.ru/api/v1/receipt/7700/abc/print',
        },
      ],
      plans: [
        { id: 'pro-1m', months: 1, price: '290.00' },
        { id: 'pro-3m', months: 3, price: '790.00' },
        { id: 'pro-12m', months: 12, price: '2900.00' },
      ],
      sessions: cloud.sessionIds.map((id) => ({
        id,
        name: id === 1 ? 'Tabline on laptop' : 'Tabline on desktop',
        createdAt: '2027-01-10T12:00:00.000Z',
        lastSeenAt: '2027-01-10T12:00:00.000Z',
        current: id === 1,
      })),
      entitlement: {
        payload,
        signature: sign(null, Buffer.from(payload), keys.privateKey).toString('base64url'),
      },
    };
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      if (cloud.unreachable) {
        request.socket.destroy();
        return;
      }
      const text = Buffer.concat(chunks).toString('utf8');
      const body: unknown = text === '' ? null : JSON.parse(text);
      const path = request.url ?? '/';
      const method = request.method ?? 'GET';
      const authorization = request.headers.authorization;
      cloud.requests.push({ method, path, authorization, body });
      const send = (status: number, answer: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(answer));
      };
      if (cloud.failing) {
        send(500, { error: 'Something went wrong' });
        return;
      }
      const signedIn = authorization === `Bearer ${token}` && !cloud.revokedToken;
      const fields = (body ?? {}) as Record<string, unknown>;
      if (method === 'POST' && path === '/v1/sign-in') {
        if (typeof fields['email'] !== 'string' || !fields['email'].includes('@')) {
          send(400, { error: 'Enter a valid email address' });
        } else send(200, { sent: true });
      } else if (method === 'POST' && path === '/v1/sign-in/verify') {
        if (fields['code'] === '123456') send(200, { token });
        else send(400, { error: 'The code is wrong or has expired' });
      } else if (method === 'POST' && path === '/v1/waitlist') {
        const email = fields['email'];
        if (cloud.waitlistLimited) {
          send(429, { error: 'Too many sign-ups from this network; try later' });
        } else if (typeof email !== 'string' || !email.includes('@')) {
          send(400, { error: 'Enter a valid email address' });
        } else if (fields['consent'] !== true) {
          send(400, { error: 'Agree to the consent text to join the waitlist' });
        } else send(200, { joined: true, email: email.toLowerCase(), plan: fields['plan'] });
      } else if (method === 'GET' && path === '/v1/public-key') {
        send(200, { publicKey: cloud.publicKey });
      } else if (!signedIn) {
        send(401, { error: 'Sign in again' });
      } else if (method === 'GET' && path === '/v1/me') {
        for (const waiter of meWaiters.splice(0)) waiter();
        if (cloud.meGate === null) send(200, me());
        else
          void cloud.meGate.then(() => {
            send(200, me());
          });
      } else if (method === 'POST' && path === '/v1/payments') {
        if (fields['planId'] === 'pro-1m') {
          send(200, {
            confirmationUrl: 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=x',
          });
        } else send(400, { error: 'Unknown plan' });
      } else if (method === 'DELETE' && path.startsWith('/v1/sessions/')) {
        const id = Number(path.slice('/v1/sessions/'.length));
        if (!cloud.sessionIds.includes(id)) send(404, { error: 'No such session' });
        else {
          cloud.sessionIds.splice(cloud.sessionIds.indexOf(id), 1);
          send(200, { revoked: true });
        }
      } else if (method === 'POST' && path === '/v1/sign-out') {
        cloud.revokedToken = true;
        send(200, { signedOut: true });
      } else send(404, { error: 'Not found' });
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port');
  cloud.url = `http://127.0.0.1:${String(address.port)}`;
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  );
  return cloud;
}
