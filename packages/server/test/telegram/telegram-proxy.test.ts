import { describe, expect, it } from 'vitest';
import {
  bypassesProxy,
  shownProxyUrl,
  telegramProxyOf,
  telegramUnreachableMessage,
} from '../../src/telegram/telegram-proxy.ts';

const host = 'api.telegram.org';

function urlOf(proxy: URL | null): string | null {
  return proxy === null ? null : proxy.href;
}

describe('choosing the proxy for Telegram', () => {
  it('goes direct when neither the board nor the environment names a proxy', () => {
    expect(telegramProxyOf(null, {}, host)).toBeNull();
  });

  it('uses the board proxy before the environment', () => {
    const proxy = telegramProxyOf(
      { url: 'http://board.example:3128', noProxy: '' },
      { HTTPS_PROXY: 'http://env.example:8080' },
      host,
    );
    expect(urlOf(proxy)).toBe('http://board.example:3128/');
  });

  it('goes direct when the board proxy skips the Telegram host, without falling back to the environment', () => {
    const proxy = telegramProxyOf(
      { url: 'http://board.example:3128', noProxy: 'localhost,.telegram.org' },
      { HTTPS_PROXY: 'http://env.example:8080' },
      host,
    );
    expect(proxy).toBeNull();
  });

  it('takes the https proxy of the environment, then the all proxy', () => {
    expect(urlOf(telegramProxyOf(null, { https_proxy: 'http://127.0.0.1:10808' }, host))).toBe(
      'http://127.0.0.1:10808/',
    );
    expect(urlOf(telegramProxyOf(null, { HTTPS_PROXY: 'http://127.0.0.1:10808' }, host))).toBe(
      'http://127.0.0.1:10808/',
    );
    expect(urlOf(telegramProxyOf(null, { ALL_PROXY: 'socks5://127.0.0.1:1080' }, host))).toBe(
      'socks5://127.0.0.1:1080',
    );
  });

  it('reads a proxy written without a scheme as an http proxy', () => {
    expect(urlOf(telegramProxyOf(null, { HTTPS_PROXY: '127.0.0.1:10808' }, host))).toBe(
      'http://127.0.0.1:10808/',
    );
  });

  it('ignores an empty or unusable proxy in the environment', () => {
    expect(telegramProxyOf(null, { HTTPS_PROXY: '' }, host)).toBeNull();
    expect(telegramProxyOf(null, { HTTPS_PROXY: 'ftp://proxy.example:21' }, host)).toBeNull();
  });

  it('honours NO_PROXY of the environment for the Telegram host', () => {
    const env = {
      HTTPS_PROXY: 'http://127.0.0.1:10808',
      NO_PROXY: 'localhost,127.0.0.0/8,::1,172.16.0.0/16,*.flashphoner.com,hh.ru,*.hh.ru',
    };
    expect(urlOf(telegramProxyOf(null, env, host))).toBe('http://127.0.0.1:10808/');
    expect(urlOf(telegramProxyOf(null, env, '149.154.167.50'))).toBe('http://127.0.0.1:10808/');
    expect(telegramProxyOf(null, env, '127.0.0.1')).toBeNull();
    expect(telegramProxyOf(null, { ...env, no_proxy: 'api.telegram.org' }, host)).toBeNull();
  });
});

describe('matching a host against a no-proxy list', () => {
  it('matches every host with a star', () => {
    expect(bypassesProxy('*', host)).toBe(true);
  });

  it('matches a domain and its subdomains, with or without a leading dot or star', () => {
    expect(bypassesProxy('telegram.org', host)).toBe(true);
    expect(bypassesProxy('.telegram.org', host)).toBe(true);
    expect(bypassesProxy('*.telegram.org', host)).toBe(true);
    expect(bypassesProxy('*.telegram.org', 'telegram.org')).toBe(true);
    expect(bypassesProxy('gram.org', host)).toBe(false);
    expect(bypassesProxy('*.hh.ru', host)).toBe(false);
  });

  it('matches a host exactly, ignoring case, spaces and a port', () => {
    expect(bypassesProxy(' API.Telegram.org:443 , hh.ru', host)).toBe(true);
    expect(bypassesProxy('149.154.167.50', '149.154.167.50')).toBe(true);
    expect(bypassesProxy('149.154.167.5', '149.154.167.50')).toBe(false);
    expect(bypassesProxy('::1', '[::1]')).toBe(true);
  });

  it('matches an IPv4 address inside a CIDR range and never a host name', () => {
    expect(bypassesProxy('149.154.160.0/20', '149.154.167.50')).toBe(true);
    expect(bypassesProxy('172.16.0.0/16', '149.154.167.50')).toBe(false);
    expect(bypassesProxy('0.0.0.0/0', host)).toBe(false);
  });

  it('matches nothing when the list is empty', () => {
    expect(bypassesProxy('', host)).toBe(false);
    expect(bypassesProxy(' , ', host)).toBe(false);
  });
});

describe('telling the user Telegram is out of reach', () => {
  it('says the board went direct and points to the proxy setting', () => {
    expect(telegramUnreachableMessage(null)).toBe(
      'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.',
    );
  });

  it('names the proxy it went through without its credentials', () => {
    expect(telegramUnreachableMessage(new URL('http://ann:secret@proxy.example:3128'))).toBe(
      'Could not reach Telegram through the proxy http://proxy.example:3128.',
    );
    expect(shownProxyUrl(new URL('socks5://ann:secret@127.0.0.1:1080'))).toBe(
      'socks5://127.0.0.1:1080',
    );
  });
});
