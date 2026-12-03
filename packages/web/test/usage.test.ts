import type { UsageSnapshot } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { clockTime, dateTime } from '../src/time.ts';
import { usageIsStale, usageResetsText, usageText } from '../src/workbench/usage.ts';

const observedAt = '2026-12-03T12:00:00.000Z';
const snapshot: UsageSnapshot = {
  fiveHour: { usedPercent: 23.7, resetsAt: '2026-12-03T15:00:00.000Z' },
  sevenDay: { usedPercent: 41, resetsAt: '2026-12-08T09:00:00.000Z' },
  observedAt,
};

describe('usage text', () => {
  it('shows both windows in whole percents', () => {
    expect(usageText(snapshot)).toBe('5h 23% · 7d 41%');
  });

  it('leaves out a window that was not reported', () => {
    expect(usageText({ ...snapshot, fiveHour: null })).toBe('7d 41%');
  });

  it('names when each window resets on the local clock', () => {
    expect(usageResetsText(snapshot)).toBe(
      `5-hour window resets at ${clockTime('2026-12-03T15:00:00.000Z')}\n7-day window resets ${dateTime('2026-12-08T09:00:00.000Z')}`,
    );
  });

  it('counts usage older than ten minutes as stale', () => {
    const observed = Date.parse(observedAt);
    expect(usageIsStale(snapshot, observed + 10 * 60_000)).toBe(false);
    expect(usageIsStale(snapshot, observed + 10 * 60_000 + 1)).toBe(true);
  });
});
