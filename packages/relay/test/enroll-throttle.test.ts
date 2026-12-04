import { describe, expect, it } from 'vitest';
import { createEnrollThrottle } from '../src/enroll-throttle.ts';

const limits = { enrollAttemptsPerAddress: 2, enrollAttemptsTotal: 3, enrollWindowMs: 1000 };

describe('the enrollment throttle', () => {
  it('admits a few attempts per address and then refuses until the window passes', () => {
    const throttle = createEnrollThrottle(limits);
    expect(throttle.admits('a', 0)).toBe(true);
    expect(throttle.admits('a', 10)).toBe(true);
    expect(throttle.admits('a', 20)).toBe(false);
    expect(throttle.admits('a', 1011)).toBe(true);
  });

  it('caps attempts from all addresses together', () => {
    const throttle = createEnrollThrottle(limits);
    expect(['a', 'b', 'c', 'd'].map((address) => throttle.admits(address, 0))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
});
