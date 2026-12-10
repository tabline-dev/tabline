import { describe, expect, it } from 'vitest';
import {
  expectedProxyOf,
  proxyInEnvironment,
  proxyStatusOf,
  shownProxyUrl,
} from '../src/proxy-status.ts';

describe('the proxy a process environment uses', () => {
  it('prefers HTTPS_PROXY, then https_proxy, HTTP_PROXY and http_proxy', () => {
    expect(
      proxyInEnvironment([
        'http_proxy=http://d.lan:1',
        'HTTP_PROXY=http://c.lan:1',
        'https_proxy=http://b.lan:1',
        'HTTPS_PROXY=http://a.lan:1',
      ]),
    ).toBe('http://a.lan:1');
    expect(proxyInEnvironment(['HTTP_PROXY=http://c.lan:1', 'https_proxy=http://b.lan:1'])).toBe(
      'http://b.lan:1',
    );
    expect(proxyInEnvironment(['PATH=/bin', 'http_proxy=http://d.lan:1'])).toBe('http://d.lan:1');
  });

  it('has none when the variables are absent or empty', () => {
    expect(proxyInEnvironment(['PATH=/bin'])).toBeNull();
    expect(
      proxyInEnvironment(['HTTPS_PROXY=', 'https_proxy=', 'HTTP_PROXY=', 'http_proxy=']),
    ).toBeNull();
  });

  it('reads the board environment the same way', () => {
    expect(proxyInEnvironment({ https_proxy: 'http://b.lan:1', PATH: '/bin' })).toBe(
      'http://b.lan:1',
    );
    expect(proxyInEnvironment({ HTTPS_PROXY: undefined })).toBeNull();
  });
});

describe('showing a proxy url', () => {
  it('drops the password and keeps the user name', () => {
    expect(shownProxyUrl('http://ada:secret@Proxy.LAN:3128')).toBe('http://ada@proxy.lan:3128');
  });

  it('reads a url without a protocol as http', () => {
    expect(shownProxyUrl('ada:secret@proxy.lan:3128')).toBe('http://ada@proxy.lan:3128');
  });

  it('never shows the password of a value it cannot read as a url', () => {
    expect(shownProxyUrl('ada:secret@[bad')).not.toContain('secret');
  });
});

describe('the proxy a saved choice expects', () => {
  it('is the url of a set proxy, none when off, and the board environment when inherited', () => {
    const proxy = { url: 'http://proxy.lan:3128', noProxy: '' };
    expect(expectedProxyOf({ kind: 'through', proxy }, {})).toBe('http://proxy.lan:3128');
    expect(expectedProxyOf({ kind: 'off' }, { HTTPS_PROXY: 'http://corp.lan:8080' })).toBeNull();
    expect(expectedProxyOf({ kind: 'inherit' }, { HTTPS_PROXY: 'http://corp.lan:8080' })).toBe(
      'http://corp.lan:8080',
    );
  });
});

describe('the proxy status of a running session', () => {
  it('matches when the process uses the expected proxy written another way', () => {
    expect(
      proxyStatusOf(['HTTPS_PROXY=http://ada:secret@PROXY.lan:80'], 'http://ada:secret@proxy.lan'),
    ).toEqual({ effective: { url: 'http://ada@proxy.lan' }, matchesSaved: true });
  });

  it('does not match when the password or host differs', () => {
    expect(
      proxyStatusOf(['HTTPS_PROXY=http://ada:old@proxy.lan:3128'], 'http://ada:new@proxy.lan:3128')
        .matchesSaved,
    ).toBe(false);
    expect(proxyStatusOf(['HTTPS_PROXY=http://a.lan:1'], 'http://b.lan:1').matchesSaved).toBe(
      false,
    );
  });

  it('matches none with none and not a proxy with none', () => {
    expect(proxyStatusOf(['HTTPS_PROXY='], null)).toEqual({ effective: null, matchesSaved: true });
    expect(proxyStatusOf([], 'http://proxy.lan:3128')).toEqual({
      effective: null,
      matchesSaved: false,
    });
  });
});
