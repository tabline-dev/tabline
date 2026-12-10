import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/http-json.ts';
import { proxySettingFrom, proxyViewOf } from '../src/proxy.ts';

function refusalOf(body: Readonly<Record<string, unknown>>): string {
  try {
    proxySettingFrom(body, null);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    return (error as HttpError).message;
  }
  throw new Error('expected a refusal');
}

describe('proxySettingFrom', () => {
  it('takes an HTTP or HTTPS proxy with its port and no proxy hosts trimmed', () => {
    expect(
      proxySettingFrom(
        { url: ' http://proxy.lan:3128 ', noProxy: ' localhost , 127.0.0.1,, ' },
        null,
      ),
    ).toEqual({ url: 'http://proxy.lan:3128', noProxy: 'localhost,127.0.0.1' });
    expect(proxySettingFrom({ url: 'https://proxy.lan' }, null)).toEqual({
      url: 'https://proxy.lan',
      noProxy: '',
    });
  });

  it('keeps the user and password of the proxy', () => {
    expect(proxySettingFrom({ url: 'http://ada:s%40cret@proxy.lan:3128/' }, null)).toEqual({
      url: 'http://ada:s%40cret@proxy.lan:3128',
      noProxy: '',
    });
  });

  it('refuses a SOCKS proxy and says to use an HTTP one', () => {
    expect(refusalOf({ url: 'socks5://proxy.lan:1080' })).toBe(
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    );
    expect(refusalOf({ url: 'socks://proxy.lan:1080' })).toBe(
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    );
  });

  it.each([
    ['no url', {}, 'url must be a string'],
    ['an empty url', { url: '  ' }, 'Enter the proxy URL, like http://proxy.example:3128'],
    ['text that is no URL', { url: 'proxy.lan 3128' }, 'The proxy URL is not a valid URL'],
    [
      'another protocol',
      { url: 'ftp://proxy.lan' },
      'The proxy URL must start with http:// or https://',
    ],
    [
      'a host without a protocol',
      { url: 'proxy.lan:3128' },
      'The proxy URL must start with http:// or https://',
    ],
    [
      'a path',
      { url: 'http://proxy.lan:3128/path?x=1' },
      'The proxy URL must be only a protocol, host and port',
    ],
    [
      'no proxy hosts that are not text',
      { url: 'http://proxy.lan', noProxy: 5 },
      'noProxy must be a string',
    ],
    [
      'no proxy hosts with spaces inside',
      { url: 'http://proxy.lan', noProxy: 'local host' },
      'No proxy for must list host names separated by commas',
    ],
  ])('refuses %s', (_name, body, message) => {
    expect(refusalOf(body)).toBe(message);
  });

  it('never repeats the password of a refused URL', () => {
    expect(refusalOf({ url: 'ftp://ada:secret@proxy.lan' })).not.toContain('secret');
  });

  it('keeps the stored password when asked and the URL comes without one for the same user', () => {
    const stored = { url: 'http://ada:secret@proxy.lan:3128', noProxy: '' };
    expect(
      proxySettingFrom({ url: 'http://ada@other.lan:8080', keepPassword: true }, stored),
    ).toEqual({ url: 'http://ada:secret@other.lan:8080', noProxy: '' });
    expect(proxySettingFrom({ url: 'http://ada@proxy.lan:3128' }, stored)).toEqual({
      url: 'http://ada@proxy.lan:3128',
      noProxy: '',
    });
    expect(
      proxySettingFrom({ url: 'http://bob@proxy.lan:3128', keepPassword: true }, stored),
    ).toEqual({ url: 'http://bob@proxy.lan:3128', noProxy: '' });
    expect(
      proxySettingFrom({ url: 'http://ada:fresh@proxy.lan:3128', keepPassword: true }, stored),
    ).toEqual({ url: 'http://ada:fresh@proxy.lan:3128', noProxy: '' });
  });
});

describe('a proxy password without a user name', () => {
  it('is refused', () => {
    expect(() => proxySettingFrom({ url: 'http://:pw@proxy.lan:3128' }, null)).toThrow(
      'A proxy password needs a user name',
    );
  });
});

describe('proxyViewOf', () => {
  it('shows the URL without its password and says whether it has one', () => {
    expect(proxyViewOf({ url: 'http://ada:secret@proxy.lan:3128', noProxy: 'localhost' })).toEqual({
      url: 'http://ada@proxy.lan:3128',
      noProxy: 'localhost',
      hasPassword: true,
    });
    expect(proxyViewOf({ url: 'https://proxy.lan', noProxy: '' })).toEqual({
      url: 'https://proxy.lan',
      noProxy: '',
      hasPassword: false,
    });
  });
});
