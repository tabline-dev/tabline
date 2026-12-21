import type { UsageLimit, UsageWindowName, UsageWindows } from '@tracker/core';

const windowLengths: Readonly<Record<UsageWindowName, string>> = {
  'five-hour': '5-hour',
  'seven-day': '7-day',
};

export function wholePercent(usedPercent: number): string {
  return `${String(Math.floor(usedPercent))}%`;
}

export function statusLineOf(usage: UsageWindows | null, paused: boolean): string {
  const parts = [
    ...(usage?.fiveHour == null ? [] : [`5h ${wholePercent(usage.fiveHour.usedPercent)}`]),
    ...(usage?.sevenDay == null ? [] : [`7d ${wholePercent(usage.sevenDay.usedPercent)}`]),
    ...(paused ? ['paused'] : []),
  ];
  return parts.join(' · ');
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function localDate(time: Date): string {
  return `${String(time.getFullYear())}-${twoDigits(time.getMonth() + 1)}-${twoDigits(time.getDate())}`;
}

function localClock(iso: string, now: Date): string {
  const time = new Date(iso);
  const clock = `${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`;
  return localDate(time) === localDate(now) ? clock : `${clock} on ${localDate(time)}`;
}

export const manualPauseReason =
  'This session is paused from the Tabline board. Stop working now and wait; ' +
  'the user resumes you from the board or with their next prompt.';

function usageAt(limit: UsageLimit): string {
  return (
    `Usage is at ${wholePercent(limit.usedPercent)} of the ${windowLengths[limit.window]} limit ` +
    `(pause at ${String(limit.pauseAtPercent)}%).`
  );
}

export function usagePauseReason(limit: UsageLimit, now = new Date()): string {
  return `${usageAt(limit)} Stop working now and wait; the board resumes you after the reset at ${localClock(limit.pausedUntil, now)}.`;
}

export function usagePromptBlockReason(limit: UsageLimit, now = new Date()): string {
  return (
    `${usageAt(limit)} The board resumes the session after ${localClock(limit.pausedUntil, now)}. ` +
    'To go on now, raise the pause threshold on the board or run: tabline session resume --force'
  );
}
