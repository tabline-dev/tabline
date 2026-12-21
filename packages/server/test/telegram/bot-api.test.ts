import { writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { BotApiRefused, botApiOf } from '../../src/telegram/bot-api.ts';
import { fetchThroughProxy } from '../../src/telegram/proxied-fetch.ts';
import { closedPort, fakeProxy, newSeen, silentUpstream } from '../fake-proxy.ts';
import { tempFolder } from '../temp-folder.ts';
import {
  opensslIsInstalled,
  selfSignedCertificate,
  type TestCertificate,
} from '../test-certificate.ts';

interface BotApiCall {
  readonly path: string;
  readonly contentType: string;
  readonly body: string;
}

function collected(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

async function fakeBotApi(
  calls: BotApiCall[],
  certificate: TestCertificate | null = null,
  result: unknown = {},
): Promise<number> {
  const handle = (request: IncomingMessage, response: import('node:http').ServerResponse) => {
    void collected(request).then((body) => {
      calls.push({
        path: request.url ?? '',
        contentType: request.headers['content-type'] ?? '',
        body,
      });
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, result }));
    });
  };
  const server =
    certificate === null ? createHttpServer(handle) : createHttpsServer(certificate, handle);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  );
  return (server.address() as AddressInfo).port;
}

describe('the Bot API through a proxy', () => {
  it('sends a message straight to the Bot API when no proxy applies', async () => {
    const calls: BotApiCall[] = [];
    const port = await fakeBotApi(calls);
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}` },
      null,
    );
    await api.sendMessage('123:token', '42', 'hello');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toBe('/bot123:token/sendMessage');
  });

  it('sends a message and a file through the board proxy with its credentials', async () => {
    const calls: BotApiCall[] = [];
    const seen = newSeen();
    const port = await fakeBotApi(calls);
    const proxy = await fakeProxy(seen, { credentials: 'ann:secret' });
    const file = join(tempFolder('tabline-bot-api-'), 'notes.txt');
    writeFileSync(file, 'file body');
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}` },
      { url: `http://ann:secret@127.0.0.1:${String(proxy)}`, noProxy: '' },
    );
    await api.sendMessage('123:token', '42', 'hello');
    await api.sendDocument('123:token', '42', file, 'Notes');
    expect(seen.tunnels).toEqual([`127.0.0.1:${String(port)}`, `127.0.0.1:${String(port)}`]);
    expect(calls.map((call) => call.path)).toEqual([
      '/bot123:token/sendMessage',
      '/bot123:token/sendDocument',
    ]);
    expect(calls[0]?.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(calls[0]?.body).toContain('hello');
    expect(calls[1]?.body).toContain('file body');
    expect(calls[1]?.body).toContain('filename="notes.txt"');
  });

  it('takes the proxy from the environment and skips it for a host NO_PROXY lists', async () => {
    const calls: BotApiCall[] = [];
    const seen = newSeen();
    const port = await fakeBotApi(calls);
    const proxy = await fakeProxy(seen);
    const env = {
      TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}`,
      HTTPS_PROXY: `http://127.0.0.1:${String(proxy)}`,
    };
    await botApiOf(env, null).sendMessage('123:token', '42', 'through');
    await botApiOf({ ...env, NO_PROXY: '127.0.0.0/8' }, null).sendMessage(
      '123:token',
      '42',
      'direct',
    );
    expect(seen.tunnels).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it('says it went direct when Telegram cannot be reached without a proxy', async () => {
    const port = await closedPort();
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}` },
      null,
    );
    await expect(api.sendMessage('123:token', '42', 'hello')).rejects.toThrow(
      new BotApiRefused(
        'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.',
      ),
    );
  });

  it('names the proxy without its credentials when Telegram cannot be reached through it', async () => {
    const seen = newSeen();
    const proxy = await fakeProxy(seen, { answer: 502 });
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: 'https://api.telegram.org' },
      { url: `http://ann:secret@127.0.0.1:${String(proxy)}`, noProxy: '' },
    );
    await expect(api.sendMessage('123:token', '42', 'hello')).rejects.toThrow(
      new BotApiRefused(
        `Could not reach Telegram through the proxy http://127.0.0.1:${String(proxy)}.`,
      ),
    );
    expect(seen.tunnels).toEqual(['api.telegram.org:443']);
  });

  it('says the proxy refused the credentials on a 407 without printing them', async () => {
    const seen = newSeen();
    const proxy = await fakeProxy(seen, { credentials: 'ann:right' });
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: 'https://api.telegram.org' },
      { url: `http://ann:wrong@127.0.0.1:${String(proxy)}`, noProxy: '' },
    );
    await expect(api.sendMessage('123:token', '42', 'hello')).rejects.toThrow(
      new BotApiRefused(`The proxy http://127.0.0.1:${String(proxy)} refused the credentials.`),
    );
  });

  it('sends directly when the environment names only a SOCKS proxy', async () => {
    const calls: BotApiCall[] = [];
    const port = await fakeBotApi(calls);
    const api = botApiOf(
      {
        TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}`,
        ALL_PROXY: 'socks5://127.0.0.1:1',
      },
      null,
    );
    await api.sendMessage('123:token', '42', 'hello');
    expect(calls).toHaveLength(1);
  });

  it('refuses a SOCKS proxy set on the board', async () => {
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: 'https://api.telegram.org' },
      { url: 'socks5://127.0.0.1:1', noProxy: '' },
    );
    await expect(api.sendMessage('123:token', '42', 'hello')).rejects.toThrow(BotApiRefused);
  });
});

describe('a proxied fetch that stalls', () => {
  it('rejects promptly when the proxy opens the tunnel and then stays silent inside TLS', async () => {
    const proxy = await silentUpstream('HTTP/1.1 200 Connection established\r\n\r\n');
    const post = fetchThroughProxy(new URL(`http://127.0.0.1:${String(proxy)}`));
    const form = new FormData();
    form.append('text', 'x');
    const started = Date.now();
    await expect(
      post('https://api.example.invalid/botX/sendMessage', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(300),
      }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const post = fetchThroughProxy(new URL('http://127.0.0.1:1'));
    await expect(
      post('https://api.example.invalid/botX/sendMessage', {
        method: 'POST',
        body: new FormData(),
        signal: AbortSignal.abort(),
      }),
    ).rejects.toThrow();
  });
});

describe.skipIf(!opensslIsInstalled())('a proxied fetch to an HTTPS host', () => {
  let certificate: TestCertificate;
  beforeAll(() => {
    certificate = selfSignedCertificate();
  });

  it('speaks TLS to the host inside the tunnel', async () => {
    const calls: BotApiCall[] = [];
    const seen = newSeen();
    const port = await fakeBotApi(calls, certificate);
    const proxy = await fakeProxy(seen);
    const form = new FormData();
    form.append('text', 'secure');
    const post = fetchThroughProxy(new URL(`http://127.0.0.1:${String(proxy)}`), {
      ca: certificate.cert,
    });
    const response = await post(`https://127.0.0.1:${String(port)}/botX/sendMessage`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, result: {} });
    expect(seen.tunnels).toEqual([`127.0.0.1:${String(port)}`]);
    expect(calls[0]?.body).toContain('secure');
  });
});

describe('reading the updates of a bot', () => {
  it('asks from an offset with a wait and reads each update id and message text', async () => {
    const calls: BotApiCall[] = [];
    const port = await fakeBotApi(calls, null, [
      { update_id: 41, message: { text: '/start board' } },
      { update_id: 42, edited_message: { text: 'edited' } },
    ]);
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}` },
      null,
    );
    expect(await api.getUpdates('123:token', 40, 2)).toEqual([
      { updateId: 41, text: '/start board' },
      { updateId: 42, text: null },
    ]);
    expect(calls[0]?.path).toBe('/bot123:token/getUpdates');
    expect(calls[0]?.body).toContain('name="offset"\r\n\r\n40\r\n');
    expect(calls[0]?.body).toContain('name="timeout"\r\n\r\n2\r\n');
  });

  it('asks from the oldest waiting update when there is no offset yet', async () => {
    const calls: BotApiCall[] = [];
    const port = await fakeBotApi(calls, null, []);
    const api = botApiOf(
      { TABLINE_TELEGRAM_BOT_API_URL: `http://127.0.0.1:${String(port)}` },
      null,
    );
    expect(await api.getUpdates('123:token', null, 0)).toEqual([]);
    expect(calls[0]?.body).not.toContain('name="offset"');
  });
});
