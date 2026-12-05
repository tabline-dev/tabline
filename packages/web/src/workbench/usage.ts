import type { UsageSnapshot, UsageWindows } from '@tracker/core/types';
import { clockTime, dateTime } from '../time.ts';

const staleAfterMs = 10 * 60_000;

export function wholePercent(usedPercent: number): string {
  return `${String(Math.floor(usedPercent))}%`;
}

export function usageText(usage: UsageWindows): string {
  return [
    ...(usage.fiveHour === null ? [] : [`5h ${wholePercent(usage.fiveHour.usedPercent)}`]),
    ...(usage.sevenDay === null ? [] : [`7d ${wholePercent(usage.sevenDay.usedPercent)}`]),
  ].join(' · ');
}

export function usageResetsText(usage: UsageWindows): string {
  return [
    ...(usage.fiveHour === null
      ? []
      : [`5-hour window resets at ${clockTime(usage.fiveHour.resetsAt)}`]),
    ...(usage.sevenDay === null
      ? []
      : [`7-day window resets ${dateTime(usage.sevenDay.resetsAt)}`]),
  ].join('\n');
}

export function usageIsStale(usage: UsageSnapshot, now: number): boolean {
  return now - Date.parse(usage.observedAt) > staleAfterMs;
}

export function usageLineOf(usage: UsageSnapshot, now: number): string {
  const text = usageText(usage);
  return usageIsStale(usage, now) ? `${text} · as of ${clockTime(usage.observedAt)}` : text;
}
