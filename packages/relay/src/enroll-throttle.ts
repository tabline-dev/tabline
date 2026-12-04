export interface EnrollThrottleLimits {
  readonly enrollAttemptsPerAddress: number;
  readonly enrollAttemptsTotal: number;
  readonly enrollWindowMs: number;
}

export interface EnrollThrottle {
  readonly admits: (address: string, now?: number) => boolean;
}

export function createEnrollThrottle(limits: EnrollThrottleLimits): EnrollThrottle {
  const attemptsByAddress = new Map<string, number[]>();
  let allAttempts: number[] = [];
  return {
    admits: (address, now = Date.now()) => {
      const since = now - limits.enrollWindowMs;
      allAttempts = allAttempts.filter((at) => at > since);
      for (const [known, times] of attemptsByAddress) {
        const recent = times.filter((at) => at > since);
        if (recent.length === 0) attemptsByAddress.delete(known);
        else attemptsByAddress.set(known, recent);
      }
      const mine = attemptsByAddress.get(address) ?? [];
      if (
        mine.length >= limits.enrollAttemptsPerAddress ||
        allAttempts.length >= limits.enrollAttemptsTotal
      ) {
        return false;
      }
      attemptsByAddress.set(address, [...mine, now]);
      allAttempts.push(now);
      return true;
    },
  };
}
