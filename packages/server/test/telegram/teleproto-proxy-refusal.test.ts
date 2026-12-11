import { TelegramRequestFailed } from '@tracker/core';
import { ProxyRejectedError } from 'teleproto/errors';
import { describe, expect, it } from 'vitest';
import { failureOf } from '../../src/telegram/teleproto-requests.ts';

describe('a proxy refusal from teleproto', () => {
  it('becomes a proxy refusal for a 407', () => {
    const failure = failureOf(new ProxyRejectedError('HTTP proxy refused CONNECT to x:443: 407'));
    expect(failure).toBeInstanceOf(TelegramRequestFailed);
    expect((failure as TelegramRequestFailed).code).toBe('PROXY_REFUSED');
  });

  it('becomes a proxy refusal for rejected SOCKS credentials', () => {
    const failure = failureOf(new ProxyRejectedError('SOCKS5 proxy h:1 rejected the credentials'));
    expect((failure as TelegramRequestFailed).code).toBe('PROXY_REFUSED');
  });
});
