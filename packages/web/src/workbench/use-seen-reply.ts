import type { SessionState } from '@tracker/core/types';
import { useEffect } from 'react';
import { markReplySeen } from '../api/client.ts';
import { usePageVisible } from './use-page-visible.ts';

export function useSeenReply(sessionId: string | null, state: SessionState | null): void {
  const pageVisible = usePageVisible();
  const unseenReplyOf = state === 'done' && pageVisible ? sessionId : null;
  useEffect(() => {
    if (unseenReplyOf === null) return;
    markReplySeen(unseenReplyOf).catch(() => undefined);
  }, [unseenReplyOf]);
}
