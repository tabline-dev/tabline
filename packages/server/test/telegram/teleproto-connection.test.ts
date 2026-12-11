import { TelegramRequestFailed } from '@tracker/core';
import { HttpProxyTransport, SocksTransport, type Transport } from 'teleproto';
import { describe, expect, it } from 'vitest';
import {
  openTeleprotoClient,
  teleprotoTransportOf,
} from '../../src/telegram/teleproto-connection.ts';
import { fakeProxy, newSeen } from '../fake-proxy.ts';

function httpProxyOptionsOf(transport: Transport): HttpProxyTransport['options'] {
  if (!(transport instanceof HttpProxyTransport))
    throw new Error('Expected an HTTP proxy transport');
  return transport.options;
}

function socksOptionsOf(transport: Transport): SocksTransport['options'] {
  if (!(transport instanceof SocksTransport)) throw new Error('Expected a SOCKS transport');
  return transport.options;
}

describe('the teleproto transport', () => {
  it('connects through an HTTP proxy with its credentials', () => {
    const transport = teleprotoTransportOf(new URL('http://ann:se%20cret@127.0.0.1:3128'));
    expect(transport).toBeInstanceOf(HttpProxyTransport);
    expect(httpProxyOptionsOf(transport)).toMatchObject({
      host: '127.0.0.1',
      port: 3128,
      username: 'ann',
      password: 'se cret',
      tls: false,
    });
  });

  it('speaks TLS to an HTTPS proxy and takes its default port', () => {
    const transport = teleprotoTransportOf(new URL('https://proxy.example'));
    expect(httpProxyOptionsOf(transport)).toMatchObject({
      host: 'proxy.example',
      port: 443,
      tls: true,
    });
    expect(httpProxyOptionsOf(transport).username).toBeUndefined();
  });

  it('connects through a SOCKS5 proxy', () => {
    const transport = teleprotoTransportOf(new URL('socks5://127.0.0.1:1080'));
    expect(transport).toBeInstanceOf(SocksTransport);
    expect(socksOptionsOf(transport)).toMatchObject({
      host: '127.0.0.1',
      port: 1080,
      version: 5,
    });
  });

  it('asks the proxy for a tunnel to a Telegram data center and reports a refusal as out of reach', async () => {
    const seen = newSeen();
    const proxy = await fakeProxy(seen, { answer: 502 });
    const opening = openTeleprotoClient(
      { apiId: 1, apiHash: 'not-a-real-hash' },
      '',
      new URL(`http://127.0.0.1:${String(proxy)}`),
    );
    await expect(opening).rejects.toBeInstanceOf(TelegramRequestFailed);
    await expect(opening).rejects.toMatchObject({ code: 'UNREACHABLE' });
    expect(seen.tunnels.length).toBeGreaterThan(0);
    expect(seen.tunnels[0]).toMatch(/^149\.154\.\d+\.\d+:443$/);
  }, 20_000);
});
