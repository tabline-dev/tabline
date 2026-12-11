import { TelegramRequestFailed } from '@tracker/core';
import type { TelegramClient } from 'teleproto';
import { FloodWaitError, ProxyRejectedError, RPCError } from 'teleproto/errors';

const requestDeadlineMs = 30_000;
const destroyDeadlineMs = 3000;

const networkErrorCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'EPIPE',
]);

const credentialsWording = /\b407\b|credentials/i;
const networkFailureWording =
  /timed out|timeout|connection|connect\b|disconnected|not connected|network|socket|reconnect/i;

export async function translatingFailures<T>(
  request: () => Promise<T>,
  deadlineMs = requestDeadlineMs,
): Promise<T> {
  try {
    return await withinDeadline(request(), deadlineMs);
  } catch (error) {
    throw failureOf(error);
  }
}

export function failureOf(error: unknown): unknown {
  if (error instanceof RPCError) return requestFailureOf(error);
  if (error instanceof TelegramRequestFailed) return error;
  if (error instanceof ProxyRejectedError && credentialsWording.test(error.message)) {
    return new TelegramRequestFailed('PROXY_REFUSED', null, { cause: error });
  }
  if (isNetworkFailure(error))
    return new TelegramRequestFailed('UNREACHABLE', null, { cause: error });
  return error;
}

export function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code: unknown = (error as NodeJS.ErrnoException).code;
  if (typeof code === 'string' && networkErrorCodes.has(code)) return true;
  return error.constructor === Error && networkFailureWording.test(error.message);
}

export function requestFailureOf(error: RPCError): TelegramRequestFailed {
  return new TelegramRequestFailed(
    error.errorMessage,
    error instanceof FloodWaitError ? error.seconds : null,
  );
}

export async function withinDeadline<T>(work: Promise<T>, deadlineMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new TelegramRequestFailed('UNREACHABLE', null, {
          cause: new Error(`Telegram did not answer within ${String(deadlineMs)} ms`),
        }),
      );
    }, deadlineMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function destroyQuietly(client: TelegramClient): Promise<void> {
  try {
    await withinDeadline(client.destroy(), destroyDeadlineMs);
  } catch {
    return;
  }
}
