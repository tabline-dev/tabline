import { describe, expect, it } from 'vitest';
import { clockTime, dateTime } from '../src/time.ts';

describe('time formatting', () => {
  it('shows a clock time as hours and minutes', () => {
    expect(clockTime('2026-11-27T12:21:05.000Z')).toMatch(/^\d{2}:\d{2}$/);
  });

  it('shows midnight as 00:00 on a 24-hour clock', () => {
    const midnight = new Date(2026, 10, 27, 0, 5).toISOString();
    expect(clockTime(midnight)).toBe('00:05');
  });

  it('shows a date with its clock time', () => {
    expect(dateTime('2026-11-27T12:21:05.000Z')).toMatch(/Nov.*\d{2}:\d{2}$/);
  });
});
