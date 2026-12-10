import { beforeAll, describe, expect, it } from 'vitest';
import { checkProxy, unreachableReasonOf } from '../src/proxy-check.ts';
import {
  closedPort,
  fakeAnthropic,
  fakeProxy,
  localTarget,
  newSeen,
  silentUpstream,
} from './fake-proxy.ts';
import {
  opensslIsInstalled,
  selfSignedCertificate,
  type TestCertificate,
} from './test-certificate.ts';

describe.skipIf(!opensslIsInstalled())('checking a proxy against Anthropic', () => {
  let certificate: TestCertificate;
  beforeAll(() => {
    certificate = selfSignedCertificate();
  });

  const targetAt = (port: number, timeoutMs?: number) => localTarget(certificate, port, timeoutMs);

  it('says Anthropic is reachable when it answers through the proxy, and sends it no credentials', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 401, seen);
    const proxy = await fakeProxy(seen);
    expect(await checkProxy(`http://127.0.0.1:${String(proxy)}`, targetAt(upstream))).toEqual({
      outcome: 'reachable',
      message: 'Anthropic reachable through this proxy',
    });
    expect(seen.requests).toEqual([{ url: 'GET /v1/models', authorization: null, apiKey: null }]);
    expect(seen.proxyAuthorizations).toEqual([null]);
  });

  it('says Anthropic refuses the network when it answers 403', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 403, seen);
    const proxy = await fakeProxy(seen);
    expect(await checkProxy(`http://127.0.0.1:${String(proxy)}`, targetAt(upstream))).toEqual({
      outcome: 'network-refused',
      message:
        'Anthropic refuses this network (403). Use a proxy that exits in a supported country',
    });
  });

  it('signs in to the proxy with the user name and password of its URL', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 404, seen);
    const proxy = await fakeProxy(seen, { credentials: 'ada:s3cr3t pass' });
    const check = await checkProxy(
      `http://ada:s3cr3t%20pass@127.0.0.1:${String(proxy)}`,
      targetAt(upstream),
    );
    expect(check.outcome).toBe('reachable');
  });

  it('signs in with a password that holds a literal percent sign', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 404, seen);
    const proxy = await fakeProxy(seen, { credentials: 'ada:50%off' });
    const check = await checkProxy(
      `http://ada:50%off@127.0.0.1:${String(proxy)}`,
      targetAt(upstream),
    );
    expect(check.outcome).toBe('reachable');
  });

  it('blames TLS to Anthropic, not the proxy, when the tunnel is open and the certificate is refused', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 200, seen);
    const proxy = await fakeProxy(seen);
    const check = await checkProxy(`http://127.0.0.1:${String(proxy)}`, {
      ...targetAt(upstream),
      upstreamTls: {},
    });
    expect(check.outcome).toBe('unreachable');
    expect(check.message).toMatch(/^Proxy answered, but TLS to Anthropic failed: \S+$/);
  });

  it('blames Anthropic, not the proxy, when the tunnel is open and nothing answers in time', async () => {
    const seen = newSeen();
    const upstream = await silentUpstream();
    const proxy = await fakeProxy(seen);
    expect(await checkProxy(`http://127.0.0.1:${String(proxy)}`, targetAt(upstream, 300))).toEqual({
      outcome: 'unreachable',
      message: 'Proxy answered, but Anthropic did not answer in time',
    });
  });

  it('says the proxy needs a user name and password when it answers 407, without showing the password', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 200, seen);
    const proxy = await fakeProxy(seen, { credentials: 'ada:right' });
    const check = await checkProxy(
      `http://ada:wrong@127.0.0.1:${String(proxy)}`,
      targetAt(upstream),
    );
    expect(check).toEqual({
      outcome: 'needs-credentials',
      message: 'Proxy needs a user name and password',
    });
    expect(JSON.stringify(check)).not.toContain('wrong');
    expect(seen.requests).toEqual([]);
  });

  it('says the proxy is unreachable when it refuses the tunnel', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 200, seen);
    const proxy = await fakeProxy(seen, { answer: 502 });
    expect(await checkProxy(`http://127.0.0.1:${String(proxy)}`, targetAt(upstream))).toEqual({
      outcome: 'unreachable',
      message: 'Proxy unreachable: the proxy answered 502',
    });
  });

  it('says the proxy is unreachable when nothing listens on its port', async () => {
    const port = await closedPort();
    const check = await checkProxy(`http://ada:secret@127.0.0.1:${String(port)}`, targetAt(1));
    expect(check).toEqual({
      outcome: 'unreachable',
      message: 'Proxy unreachable: connection refused',
    });
    expect(JSON.stringify(check)).not.toContain('secret');
  });

  it('gives up when the proxy does not answer in time', async () => {
    const seen = newSeen();
    const proxy = await fakeProxy(seen, { silent: true });
    const started = Date.now();
    expect(await checkProxy(`http://127.0.0.1:${String(proxy)}`, targetAt(1, 300))).toEqual({
      outcome: 'unreachable',
      message: 'Proxy unreachable: no answer in time',
    });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('reaches an https proxy over TLS before opening the tunnel', async () => {
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 403, seen);
    const proxy = await fakeProxy(seen, { tls: certificate });
    const check = await checkProxy(`https://127.0.0.1:${String(proxy)}`, targetAt(upstream));
    expect(check.outcome).toBe('network-refused');
  });
});

describe('the reason a proxy is unreachable', () => {
  it.each([
    ['ECONNREFUSED', 'connection refused'],
    ['ENOTFOUND', 'host not found'],
    ['EAI_AGAIN', 'host not found'],
    ['ECONNRESET', 'connection reset'],
    ['ETIMEDOUT', 'no answer in time'],
    ['EHOSTUNREACH', 'EHOSTUNREACH'],
  ])('names %s as %s', (code, reason) => {
    expect(unreachableReasonOf(Object.assign(new Error('x'), { code }))).toBe(reason);
  });

  it('says the connection failed when the error has no code', () => {
    expect(unreachableReasonOf(new Error('http://ada:secret@proxy'))).toBe('connection failed');
  });
});
