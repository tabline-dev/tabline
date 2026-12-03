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

function localClock(iso: string): string {
  const time = new Date(iso);
  return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
}

export function usagePauseReason(limit: UsageLimit): string {
  return (
    `Usage is at ${wholePercent(limit.usedPercent)} of the ${windowLengths[limit.window]} limit ` +
    `(pause at ${String(limit.pauseAtPercent)}%). Stop working now and wait; ` +
    `the board resumes you after the reset at ${localClock(limit.resetsAt)}.`
  );
}
