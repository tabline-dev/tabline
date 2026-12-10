import type { ProxySetting, ProxyView } from '@tracker/core';
import { HttpError, type JsonObject } from './http-json.ts';

const socksRefusal = 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy';

function parsedUrl(text: string): URL {
  try {
    return new URL(text);
  } catch {
    throw new HttpError(400, 'The proxy URL is not a valid URL');
  }
}

function urlOf(parsed: URL, password: string): string {
  const credentials =
    parsed.username === '' && password === ''
      ? ''
      : `${parsed.username}${password === '' ? '' : `:${password}`}@`;
  return `${parsed.protocol}//${credentials}${parsed.host}`;
}

function checkedProxyUrl(body: JsonObject): URL {
  const value = body['url'];
  if (typeof value !== 'string') throw new HttpError(400, 'url must be a string');
  const text = value.trim();
  if (text === '') throw new HttpError(400, 'Enter the proxy URL, like http://proxy.example:3128');
  const parsed = parsedUrl(text);
  if (parsed.protocol.startsWith('socks')) throw new HttpError(400, socksRefusal);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'The proxy URL must start with http:// or https://');
  }
  if (parsed.username === '' && parsed.password !== '') {
    throw new HttpError(400, 'A proxy password needs a user name');
  }
  if (parsed.hostname === '') throw new HttpError(400, 'The proxy URL has no host');
  if (
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new HttpError(400, 'The proxy URL must be only a protocol, host and port');
  }
  return parsed;
}

function noProxyOf(body: JsonObject): string {
  const value = body['noProxy'];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, 'noProxy must be a string');
  const hosts = value
    .split(',')
    .map((host) => host.trim())
    .filter((host) => host !== '');
  if (hosts.some((host) => /\s/.test(host))) {
    throw new HttpError(400, 'No proxy for must list host names separated by commas');
  }
  return hosts.join(',');
}

function keptPassword(parsed: URL, body: JsonObject, stored: ProxySetting | null): string {
  if (parsed.password !== '' || body['keepPassword'] !== true || stored === null) {
    return parsed.password;
  }
  const previous = new URL(stored.url);
  return previous.username === parsed.username ? previous.password : '';
}

export function proxySettingFrom(body: JsonObject, stored: ProxySetting | null): ProxySetting {
  const parsed = checkedProxyUrl(body);
  return {
    url: urlOf(parsed, keptPassword(parsed, body, stored)),
    noProxy: noProxyOf(body),
  };
}

export function proxyViewOf(proxy: ProxySetting): ProxyView {
  const parsed = new URL(proxy.url);
  return {
    url: urlOf(parsed, ''),
    noProxy: proxy.noProxy,
    hasPassword: parsed.password !== '',
  };
}
