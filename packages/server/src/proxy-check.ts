import type { ClientRequest, IncomingMessage } from 'node:http';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type Socket } from 'node:net';
import { type ConnectionOptions, connect as tlsConnect } from 'node:tls';
import type { ProxyCheck } from '@tracker/core/types';

export interface ProxyCheckTarget {
  readonly host: string;
  readonly port: number;
  readonly upstreamTls: ConnectionOptions;
  readonly proxyTls: ConnectionOptions;
  readonly timeoutMs: number;
}

export const anthropicCheckTarget: ProxyCheckTarget = {
  host: 'api.anthropic.com',
  port: 443,
  upstreamTls: {},
  proxyTls: {},
  timeoutMs: 10_000,
};

const reachable: ProxyCheck = {
  outcome: 'reachable',
  message: 'Anthropic reachable through this proxy',
};

const networkRefused: ProxyCheck = {
  outcome: 'network-refused',
  message: 'Anthropic refuses this network (403). Use a proxy that exits in a supported country',
};

const needsCredentials: ProxyCheck = {
  outcome: 'needs-credentials',
  message: 'Proxy needs a user name and password',
};

const noAnswerInTime = 'no answer in time';

const anthropicTimeout: ProxyCheck = {
  outcome: 'unreachable',
  message: 'Proxy answered, but Anthropic did not answer in time',
};

function tlsFailed(reason: string): ProxyCheck {
  return {
    outcome: 'unreachable',
    message: `Proxy answered, but TLS to Anthropic failed: ${reason}`,
  };
}

function unreachable(reason: string): ProxyCheck {
  return { outcome: 'unreachable', message: `Proxy unreachable: ${reason}` };
}

const reasonsByCode: Readonly<Record<string, string>> = {
  ECONNREFUSED: 'connection refused',
  ENOTFOUND: 'host not found',
  EAI_AGAIN: 'host not found',
  ECONNRESET: 'connection reset',
  ETIMEDOUT: noAnswerInTime,
};

export function unreachableReasonOf(error: unknown): string {
  const code =
    error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : null;
  if (code === null) return 'connection failed';
  return reasonsByCode[code] ?? code;
}

function decodedOrRaw(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function proxyAuthorizationOf(proxy: URL): Record<string, string> {
  if (proxy.username === '') return {};
  const credentials = `${decodedOrRaw(proxy.username)}:${decodedOrRaw(proxy.password)}`;
  return { 'proxy-authorization': `Basic ${Buffer.from(credentials).toString('base64')}` };
}

function defaultPortOf(proxy: URL): number {
  return proxy.protocol === 'https:' ? 443 : 80;
}

function hostOf(proxy: URL): string {
  return proxy.hostname.replace(/^\[(.*)\]$/, '$1');
}

export function tunnelRequest(
  proxy: URL,
  target: Pick<ProxyCheckTarget, 'host' | 'port' | 'proxyTls'>,
): ClientRequest {
  const authority = `${target.host}:${String(target.port)}`;
  const options = {
    host: hostOf(proxy),
    port: proxy.port === '' ? defaultPortOf(proxy) : Number(proxy.port),
    method: 'CONNECT',
    path: authority,
    headers: { host: authority, ...proxyAuthorizationOf(proxy) },
    agent: false,
  } as const;
  return proxy.protocol === 'https:'
    ? httpsRequest({ ...options, ...target.proxyTls })
    : httpRequest(options);
}

function modelsRequestOf(host: string): string {
  return [
    'GET /v1/models HTTP/1.1',
    `Host: ${host}`,
    'User-Agent: tracker-proxy-check',
    'Accept: application/json',
    'Connection: close',
    '',
    '',
  ].join('\r\n');
}

function statusOfHead(head: string): number | null {
  const match = /^HTTP\/\d(?:\.\d)? (\d{3})/.exec(head);
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function checkProxy(
  proxyUrl: string,
  target: ProxyCheckTarget = anthropicCheckTarget,
): Promise<ProxyCheck> {
  const proxy = new URL(proxyUrl);
  return new Promise((resolve) => {
    const sockets: Socket[] = [];
    let settled = false;
    let tunnelOpen = false;
    const request = tunnelRequest(proxy, target);
    const finish = (check: ProxyCheck) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.destroy();
      for (const socket of sockets) socket.destroy();
      resolve(check);
    };
    const timer = setTimeout(() => {
      finish(tunnelOpen ? anthropicTimeout : unreachable(noAnswerInTime));
    }, target.timeoutMs);
    const askAnthropic = (socket: Socket) => {
      const secure = tlsConnect({
        socket,
        host: target.host,
        ...(isIP(target.host) === 0 ? { servername: target.host } : {}),
        ...target.upstreamTls,
      });
      sockets.push(secure);
      let head = '';
      secure.on('error', (error) => {
        finish(tlsFailed(unreachableReasonOf(error)));
      });
      secure.on('secureConnect', () => {
        secure.write(modelsRequestOf(target.host));
      });
      secure.on('data', (chunk: Buffer) => {
        head += chunk.toString('latin1');
        const status = statusOfHead(head);
        if (status !== null) finish(status === 403 ? networkRefused : reachable);
        else if (head.includes('\r\n')) finish(unreachable('Anthropic did not answer over HTTP'));
      });
      secure.on('end', () => {
        finish(unreachable('the connection closed early'));
      });
    };
    const tunnelAnswered = (response: IncomingMessage, socket: Socket) => {
      sockets.push(socket);
      if (response.statusCode === 407) finish(needsCredentials);
      else if (response.statusCode !== 200) {
        finish(unreachable(`the proxy answered ${String(response.statusCode)}`));
      } else {
        tunnelOpen = true;
        askAnthropic(socket);
      }
    };
    request.on('connect', tunnelAnswered);
    request.on('response', (response: IncomingMessage) => {
      tunnelAnswered(response, response.socket);
    });
    request.on('error', (error) => {
      finish(unreachable(unreachableReasonOf(error)));
    });
    request.end();
  });
}
