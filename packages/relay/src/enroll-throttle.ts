export interface EnrollThrottleLimits {
  readonly enrollAttemptsPerAddress: number;
  readonly enrollAttemptsTotal: number;
  readonly enrollWindowMs: number;
}

export interface EnrollThrottle {
  readonly admits: (address: string, now?: number) => boolean;
  readonly recordFailure: (address: string, now?: number) => void;
}

export function createEnrollThrottle(limits: EnrollThrottleLimits): EnrollThrottle {
  const failuresByAddress = new Map<string, number[]>();
  let allFailures: number[] = [];
  const forgetOld = (now: number) => {
    const since = now - limits.enrollWindowMs;
    allFailures = allFailures.filter((at) => at > since);
    for (const [known, times] of failuresByAddress) {
      const recent = times.filter((at) => at > since);
      if (recent.length === 0) failuresByAddress.delete(known);
      else failuresByAddress.set(known, recent);
    }
  };
  return {
    admits: (address, now = Date.now()) => {
      forgetOld(now);
      return (
        (failuresByAddress.get(address)?.length ?? 0) < limits.enrollAttemptsPerAddress &&
        allFailures.length < limits.enrollAttemptsTotal
      );
    },
    recordFailure: (address, now = Date.now()) => {
      failuresByAddress.set(address, [...(failuresByAddress.get(address) ?? []), now]);
      allFailures.push(now);
    },
  };
}
