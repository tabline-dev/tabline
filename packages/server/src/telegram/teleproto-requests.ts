import { TelegramRequestFailed } from '@tracker/core';
import type { TelegramClient } from 'teleproto';
import { FloodWaitError, RPCError } from 'teleproto/errors';

const requestDeadlineMs = 30_000;
const destroyDeadlineMs = 3000;

export async function translatingFailures<T>(
  request: () => Promise<T>,
  deadlineMs = requestDeadlineMs,
): Promise<T> {
  try {
    return await withinDeadline(request(), deadlineMs);
  } catch (error) {
    if (error instanceof RPCError) throw requestFailureOf(error);
    if (error instanceof TelegramRequestFailed) throw error;
    throw new TelegramRequestFailed('UNREACHABLE');
  }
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
      reject(new TelegramRequestFailed('UNREACHABLE'));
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
