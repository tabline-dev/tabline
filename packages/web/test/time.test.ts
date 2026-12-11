import { describe, expect, it } from 'vitest';
import { clockTime, dateTime, momentText, timeSince, timeSinceOrDate } from '../src/time.ts';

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

describe('momentText', () => {
  it('gives only the clock time for a moment earlier today', () => {
    const morning = new Date(2026, 11, 5, 9, 30);
    expect(momentText(morning.toISOString(), new Date(2026, 11, 5, 18, 0))).toBe('at 09:30');
  });

  it('gives the date too for a moment on another day', () => {
    const yesterday = new Date(2026, 11, 4, 23, 50);
    expect(momentText(yesterday.toISOString(), new Date(2026, 11, 5, 0, 10))).toBe(
      'on 4 Dec, 23:50',
    );
  });
});

describe('timeSince', () => {
  const now = Date.parse('2026-12-02T12:00:00.000Z');

  it('says just now within the first minute', () => {
    expect(timeSince('2026-12-02T11:59:30.000Z', now)).toBe('just now');
  });

  it('counts minutes within the first hour', () => {
    expect(timeSince('2026-12-02T11:55:00.000Z', now)).toBe('5 min ago');
  });

  it('counts hours within the first day', () => {
    expect(timeSince('2026-12-02T09:10:00.000Z', now)).toBe('2 h ago');
  });

  it('counts days after that', () => {
    expect(timeSince('2026-11-29T12:00:00.000Z', now)).toBe('3 d ago');
  });

  it('says just now for a time slightly ahead of the clock', () => {
    expect(timeSince('2026-12-02T12:00:05.000Z', now)).toBe('just now');
  });
});

describe('timeSinceOrDate', () => {
  const now = new Date(2026, 11, 11, 12, 0).getTime();

  it('says how long ago within the last day', () => {
    expect(timeSinceOrDate(new Date(2026, 11, 11, 9, 30).toISOString(), now)).toBe('2 h ago');
  });

  it('gives the day and month for an older date this year', () => {
    expect(timeSinceOrDate(new Date(2026, 10, 8, 9, 30).toISOString(), now)).toBe('8 Nov');
  });

  it('adds the year for a date in an earlier year', () => {
    expect(timeSinceOrDate(new Date(2025, 11, 30, 9, 30).toISOString(), now)).toBe('30 Dec 2025');
  });
});
