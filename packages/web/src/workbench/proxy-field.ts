import type { ProxyView } from '@tracker/core/types';

const hiddenPassword = ':••••@';

export interface ProxyRequest {
  readonly url: string;
  readonly noProxy: string;
  readonly keepPassword: boolean;
}

export function proxyFieldText(proxy: ProxyView): string {
  if (!proxy.hasPassword) return proxy.url;
  const hostStart = proxy.url.indexOf('//') + 2;
  const at = proxy.url.indexOf('@', hostStart);
  if (at === -1) return proxy.url;
  return `${proxy.url.slice(0, at)}${hiddenPassword}${proxy.url.slice(at + 1)}`;
}

export function proxyRequestOf(fieldText: string, noProxy: string): ProxyRequest {
  const url = fieldText.trim();
  const keepPassword = url.includes(hiddenPassword);
  return {
    url: keepPassword ? url.replace(hiddenPassword, '@') : url,
    noProxy,
    keepPassword,
  };
}
