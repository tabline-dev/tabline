import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export interface NpdRequest {
  readonly path: string;
  readonly authorization: string | undefined;
  readonly body: Record<string, unknown>;
}

export interface FakeNpd {
  url: string;
  readonly requests: NpdRequest[];
  readonly inn: string;
  failures: number;
  unauthorizedIncomes: number;
  swallowedIncomes: number;
  incomeGate: Promise<void> | null;
  readonly incomeArrived: () => Promise<void>;
  readonly receipts: string[];
  readonly cancelled: string[];
  close: () => Promise<void>;
}

export async function startFakeNpd(): Promise<FakeNpd> {
  const fake: FakeNpd = {
    url: '',
    requests: [],
    inn: '770000000000',
    failures: 0,
    unauthorizedIncomes: 0,
    swallowedIncomes: 0,
    incomeGate: null,
    incomeArrived: () =>
      new Promise<void>((resolve) => {
        incomeWaiters.push(resolve);
      }),
    receipts: [],
    cancelled: [],
    close: () => Promise.resolve(),
  };
  let tokens = 0;
  const incomeWaiters: (() => void)[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
      const path = request.url ?? '/';
      const authorization = request.headers.authorization;
      fake.requests.push({ path, authorization, body });
      const send = (status: number, answer: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(answer));
      };
      const session = () => {
        tokens += 1;
        return {
          token: `access-${String(tokens)}`,
          tokenExpireIn: '2099-01-01T00:00:00.000Z',
          refreshToken: `refresh-${String(tokens)}`,
          profile: { inn: fake.inn },
        };
      };
      if (fake.failures > 0 && (path === '/income' || path === '/cancel')) {
        fake.failures -= 1;
        send(500, { code: 'internal', message: 'down' });
        return;
      }
      if (path === '/auth/challenge/sms/start') send(200, { challengeToken: 'challenge-1' });
      else if (path === '/auth/challenge/sms/verify') {
        if (body['code'] === '1234') send(200, session());
        else send(400, { code: 'wrong.code' });
      } else if (path === '/auth/token') send(200, session());
      else if (path === '/income') {
        if (fake.unauthorizedIncomes > 0) {
          fake.unauthorizedIncomes -= 1;
          send(401, { code: 'unauthorized' });
          return;
        }
        for (const waiter of incomeWaiters.splice(0)) waiter();
        const answer = () => {
          const uuid = randomUUID().replaceAll('-', '').slice(0, 10);
          fake.receipts.push(uuid);
          if (fake.swallowedIncomes > 0) {
            fake.swallowedIncomes -= 1;
            request.socket.destroy();
            return;
          }
          send(200, { approvedReceiptUuid: uuid });
        };
        if (fake.incomeGate === null) answer();
        else void fake.incomeGate.then(answer);
      } else if (path === '/cancel') {
        fake.cancelled.push(String(body['receiptUuid']));
        send(200, { incomeInfo: {} });
      } else send(404, { code: 'not.found' });
    });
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
