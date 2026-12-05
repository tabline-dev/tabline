import { describe, expect, it } from 'vitest';
import { isYooKassaAddress } from '../src/yookassa-addresses.ts';

describe('addresses YooKassa sends notifications from', () => {
  it('are the published ranges', () => {
    for (const address of [
      '185.71.76.0',
      '185.71.76.31',
      '185.71.77.5',
      '77.75.153.0',
      '77.75.153.127',
      '77.75.156.11',
      '77.75.156.35',
      '77.75.154.128',
      '77.75.154.255',
      '2a02:5180::1',
      '2a02:5180:ffff::abcd',
      '::ffff:185.71.76.10',
    ]) {
      expect(isYooKassaAddress(address), address).toBe(true);
    }
  });

  it('are nothing outside them', () => {
    for (const address of [
      '185.71.76.32',
      '185.71.78.1',
      '77.75.153.128',
      '77.75.156.12',
      '77.75.154.127',
      '127.0.0.1',
      '2a02:5181::1',
      '::1',
      '::ffff:127.0.0.1',
      'not an address',
      '',
    ]) {
      expect(isYooKassaAddress(address), address).toBe(false);
    }
  });
});
