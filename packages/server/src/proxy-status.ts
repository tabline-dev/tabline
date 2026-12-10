import type { LaunchProxy, ProxyStatus } from '@tracker/core/types';

const proxyVariables = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'] as const;

type Environment = readonly string[] | NodeJS.ProcessEnv;

function valueIn(environment: Environment, name: string): string | undefined {
  if (!Array.isArray(environment)) return (environment as NodeJS.ProcessEnv)[name];
  const prefix = `${name}=`;
  return (environment as readonly string[])
    .find((entry) => entry.startsWith(prefix))
    ?.slice(prefix.length);
}

export function proxyInEnvironment(environment: Environment): string | null {
  for (const name of proxyVariables) {
    const value = valueIn(environment, name)?.trim() ?? '';
    if (value !== '') return value;
  }
  return null;
}

function parsedProxy(value: string): URL | null {
  try {
    return new URL(value.includes('://') ? value : `http://${value}`);
  } catch {
    return null;
  }
}

export function shownProxyUrl(value: string): string {
  const parsed = parsedProxy(value);
  if (parsed === null) return value.slice(value.lastIndexOf('@') + 1);
  const user = parsed.username === '' ? '' : `${parsed.username}@`;
  return `${parsed.protocol}//${user}${parsed.host}`;
}

function comparableProxy(value: string): string {
  const parsed = parsedProxy(value);
  if (parsed === null) return value;
  return `${parsed.protocol}//${parsed.username}:${parsed.password}@${parsed.host}`;
}

export function expectedProxyOf(launch: LaunchProxy, boardEnvironment: Environment): string | null {
  switch (launch.kind) {
    case 'through':
      return launch.proxy.url;
    case 'off':
      return null;
    case 'inherit':
      return proxyInEnvironment(boardEnvironment);
  }
}

export function proxyStatusOf(
  processEnvironment: readonly string[],
  expected: string | null,
): ProxyStatus {
  const effective = proxyInEnvironment(processEnvironment);
  return {
    effective: effective === null ? null : { url: shownProxyUrl(effective) },
    matchesSaved:
      effective === null || expected === null
        ? effective === expected
        : comparableProxy(effective) === comparableProxy(expected),
  };
}
