import type { TelegramStatus } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { getTelegramStatus } from '../api/client.ts';

export function botsUnavailableReasonOf(status: TelegramStatus): string | null {
  if (status.state !== 'signed-in') return 'Sign in to Telegram on the Remote tab first.';
  if (!status.enabled) return 'Telegram is off on the Remote tab.';
  const { plugin, bun } = status.prerequisites;
  if (!plugin) return 'The Telegram plugin for Claude Code is not installed.';
  return bun ? null : 'Bun, which the Telegram plugin runs on, is not installed.';
}

export function useBotsUnavailableReason(asks: boolean): string | null {
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    if (!asks) return;
    let current = true;
    getTelegramStatus()
      .then((status) => {
        if (current) setReason(botsUnavailableReasonOf(status));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [asks]);
  return reason;
}
