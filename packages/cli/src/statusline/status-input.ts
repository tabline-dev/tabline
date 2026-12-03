import type { SessionReadings, UsageWindow, UsageWindows } from '@tracker/core';

export interface StatusInput {
  readonly sessionId: string | null;
  readonly readings: SessionReadings;
  readonly usage: UsageWindows | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function numberAt(data: Record<string, unknown>, group: string, field: string): number | null {
  const inner = data[group];
  return isRecord(inner) ? finiteNumber(inner[field]) : null;
}

function usageWindowOf(value: unknown): UsageWindow | null {
  if (!isRecord(value)) return null;
  const usedPercent = finiteNumber(value['used_percentage']);
  const resetsAtSeconds = finiteNumber(value['resets_at']);
  if (usedPercent === null || resetsAtSeconds === null) return null;
  if (usedPercent < 0 || usedPercent > 100) return null;
  const resetsAt = new Date(resetsAtSeconds * 1000);
  if (Number.isNaN(resetsAt.getTime())) return null;
  return { usedPercent, resetsAt: resetsAt.toISOString() };
}

function usageOf(value: unknown): UsageWindows | null {
  if (!isRecord(value)) return null;
  const fiveHour = usageWindowOf(value['five_hour']);
  const sevenDay = usageWindowOf(value['seven_day']);
  return fiveHour === null && sevenDay === null ? null : { fiveHour, sevenDay };
}

export function parseStatusInput(raw: string): StatusInput | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const sessionId = data['session_id'];
  return {
    sessionId: typeof sessionId === 'string' && sessionId !== '' ? sessionId : null,
    readings: {
      contextPercent: numberAt(data, 'context_window', 'used_percentage'),
      costUsd: numberAt(data, 'cost', 'total_cost_usd'),
    },
    usage: usageOf(data['rate_limits']),
  };
}
