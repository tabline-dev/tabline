import { describe, expect, it } from 'vitest';
import { createEnrollThrottle } from '../src/enroll-throttle.ts';

const limits = { enrollAttemptsPerAddress: 2, enrollAttemptsTotal: 3, enrollWindowMs: 1000 };

describe('the enrollment throttle', () => {
  it('admits a few failures per address and then refuses until the window passes', () => {
    const throttle = createEnrollThrottle(limits);
    throttle.recordFailure('a', 0);
    expect(throttle.admits('a', 5)).toBe(true);
    throttle.recordFailure('a', 10);
    expect(throttle.admits('a', 20)).toBe(false);
    expect(throttle.admits('b', 20)).toBe(true);
    expect(throttle.admits('a', 1011)).toBe(true);
  });

  it('caps failures from all addresses together', () => {
    const throttle = createEnrollThrottle(limits);
    for (const address of ['a', 'b', 'c']) throttle.recordFailure(address, 0);
    expect(throttle.admits('d', 1)).toBe(false);
  });

  it('does not count admitted attempts that succeed', () => {
    const throttle = createEnrollThrottle(limits);
    for (let attempt = 0; attempt < 10; attempt += 1)
      expect(throttle.admits('a', attempt)).toBe(true);
  });
});
