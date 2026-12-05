import type { RemoteView, TelegramState, TunnelState } from '@tracker/core/types';

export interface RemoteSummaryInput {
  readonly remote: RemoteView | null;
  readonly deviceCount: number | null;
  readonly telegram: TelegramState | null;
}

const relayLines: Readonly<Record<TunnelState, string>> = {
  off: 'Relay off',
  connecting: 'Relay connecting',
  connected: 'Relay connected',
  reconnecting: 'Relay reconnecting',
};

const telegramLines: Readonly<Record<TelegramState, string | null>> = {
  'signed-out': null,
  'awaiting-code': 'Telegram signing in',
  'awaiting-password': 'Telegram signing in',
  'signed-in': 'Telegram on',
  'session-expired': 'Telegram signed out',
};

export const nothingSetUp = 'Nothing is set up yet.';

function devicesLine(count: number | null): string | null {
  if (count === null || count === 0) return null;
  return `${String(count)} ${count === 1 ? 'device' : 'devices'}`;
}

export function remoteSummaryOf({
  remote,
  deviceCount,
  telegram,
}: RemoteSummaryInput): string | null {
  const relayParts =
    remote?.configured === true ? [relayLines[remote.tunnel], devicesLine(deviceCount)] : [];
  const telegramPart = telegram === null ? null : telegramLines[telegram];
  const parts = [...relayParts, telegramPart].filter((part) => part !== null);
  if (parts.length > 0) return parts.join(' · ');
  return remote !== null && telegram !== null ? nothingSetUp : null;
}
