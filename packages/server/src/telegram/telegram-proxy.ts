import { isIPv4 } from 'node:net';
import type { ProxySetting } from '@tracker/core';

export const mtprotoHost = '149.154.167.50';

const proxyVariables = ['https_proxy', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY'] as const;
const noProxyVariables = ['no_proxy', 'NO_PROXY'] as const;
const supportedProtocols = new Set([
  'http:',
  'https:',
  'socks5:',
  'socks5h:',
  'socks4:',
  'socks4a:',
]);

export function telegramProxyOf(
  board: ProxySetting | null,
  env: NodeJS.ProcessEnv,
  host: string,
): URL | null {
  if (board !== null) return bypassesProxy(board.noProxy, host) ? null : new URL(board.url);
  const named = firstSet(env, proxyVariables);
  if (named === null) return null;
  const proxy = supportedProxyUrl(named);
  if (proxy === null) return null;
  return bypassesProxy(firstSet(env, noProxyVariables) ?? '', host) ? null : proxy;
}

function firstSet(env: NodeJS.ProcessEnv, names: readonly string[]): string | null {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return null;
}

function supportedProxyUrl(text: string): URL | null {
  try {
    const proxy = new URL(text.includes('://') ? text : `http://${text}`);
    return supportedProtocols.has(proxy.protocol) && proxy.hostname !== '' ? proxy : null;
  } catch {
    return null;
  }
}

export function bypassesProxy(noProxy: string, host: string): boolean {
  const target = bareHost(host);
  return noProxy
    .split(/[,\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== '')
    .some((entry) => entryMatches(entry, target));
}

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^\[(.*)\]$/, '$1');
}

function entryMatches(entry: string, host: string): boolean {
  if (entry === '*') return true;
  if (entry.includes('/')) return isIPv4(host) && insideRange(entry, host);
  const name = withoutPort(entry).replace(/^\*?\./, '');
  return host === name || host.endsWith(`.${name}`);
}

function withoutPort(entry: string): string {
  const bracketed = /^\[(.*)\](?::\d+)?$/.exec(entry);
  if (bracketed?.[1] !== undefined) return bracketed[1];
  return entry.split(':').length === 2 ? entry.replace(/:\d+$/, '') : entry;
}

function insideRange(range: string, address: string): boolean {
  const [base = '', bitsText = ''] = range.split('/');
  const bits = Number(bitsText);
  if (!isIPv4(base) || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (numberOf(base) & mask) >>> 0 === (numberOf(address) & mask) >>> 0;
}

function numberOf(address: string): number {
  return address.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

export function shownProxyUrl(proxy: URL): string {
  return `${proxy.protocol}//${proxy.host}`;
}

export function telegramUnreachableMessage(proxy: URL | null): string {
  return proxy === null
    ? 'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.'
    : `Could not reach Telegram through the proxy ${shownProxyUrl(proxy)}.`;
}

export function proxyRefusedCredentialsMessage(proxy: URL): string {
  return `The proxy ${shownProxyUrl(proxy)} refused the credentials.`;
}
