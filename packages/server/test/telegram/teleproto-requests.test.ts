import { TelegramRequestFailed } from '@tracker/core';
import { Api } from 'teleproto';
import { RPCError } from 'teleproto/errors';
import { describe, expect, it } from 'vitest';
import { failureOf, translatingFailures } from '../../src/telegram/teleproto-requests.ts';

function systemError(code: string, message: string): NodeJS.ErrnoException {
  return Object.assign(new Error(message), { code });
}

describe('Teleproto request failures', () => {
  it('keeps the code Telegram refused with', () => {
    const failure = failureOf(new RPCError('PHONE_CODE_INVALID', new Api.help.GetConfig(), 400));
    expect(failure).toEqual(new TelegramRequestFailed('PHONE_CODE_INVALID'));
  });

  it('calls a refused socket out of reach and keeps the socket error as the cause', () => {
    const refused = systemError('ECONNREFUSED', 'connect ECONNREFUSED 149.154.167.50:443');
    const failure = failureOf(refused);
    expect(failure).toEqual(new TelegramRequestFailed('UNREACHABLE'));
    expect((failure as Error).cause).toBe(refused);
  });

  it('calls a teleproto connection timeout out of reach', () => {
    const timeout = new Error('Connection to 149.154.167.50:443/TCPFull timed out after 15s');
    expect((failureOf(timeout) as Error).cause).toBe(timeout);
  });

  it('passes on a programming error as it is, even when its message mentions a connection', () => {
    const bug = new TypeError('connection.invoke is not a function');
    expect(failureOf(bug)).toBe(bug);
  });

  it('passes on a teleproto error that is not about the network', () => {
    const unset = new Error('Auth key unset');
    expect(failureOf(unset)).toBe(unset);
  });

  it('passes on a missing file as it is', async () => {
    const missing = systemError('ENOENT', "ENOENT: no such file or directory, open 'avatar.png'");
    await expect(translatingFailures(() => Promise.reject(missing))).rejects.toBe(missing);
  });

  it('says how long it waited when Telegram never answers', async () => {
    const waited = translatingFailures(() => new Promise<never>(() => undefined), 10);
    await expect(waited).rejects.toEqual(new TelegramRequestFailed('UNREACHABLE'));
    await expect(waited.catch((error: unknown) => (error as Error).cause)).resolves.toEqual(
      new Error('Telegram did not answer within 10 ms'),
    );
  });
});
