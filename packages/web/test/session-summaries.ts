import type { SessionState, SessionSummary } from '@tracker/core/types';

export interface SessionSummaryOptions {
  readonly state?: SessionState;
  readonly cardId?: number | null;
  readonly cardTitle?: string | null;
  readonly projectId?: number;
  readonly projectName?: string;
  readonly projectPath?: string;
  readonly title?: string | null;
  readonly claudePid?: number | null;
  readonly lastMessage?: string | null;
  readonly lastActivityAt?: string;
  readonly cwd?: string | null;
  readonly askingMessage?: string | null;
  readonly icon?: string | null;
}

export function sessionSummaryOf(id: string, options: SessionSummaryOptions = {}): SessionSummary {
  return {
    session: {
      id,
      projectId: options.projectId ?? 1,
      cardId: options.cardId ?? null,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      title: options.title ?? null,
      titleKind: options.title === undefined || options.title === null ? null : 'ai-title',
      claudePid: options.claudePid ?? null,
      contextCardId: null,
      pausedUntil: null,
      pauseReason: null,
      contextPercent: null,
      costUsd: null,
      cwd: options.cwd ?? null,
      state: options.state ?? 'idle',
      startedAt: '2026-12-01T10:00:00.000Z',
      runStartedAt: '2026-12-01T10:00:00.000Z',
      lastActivityAt: options.lastActivityAt ?? '2026-12-01T10:00:00.000Z',
      lastMessage: options.lastMessage ?? null,
      askingMessage: options.askingMessage ?? null,
      claudeArgs: null,
      icon: options.icon ?? null,
      runningAgents: 0,
    },
    projectName: options.projectName ?? 'alpha',
    projectPath: options.projectPath ?? `/work/${options.projectName ?? 'alpha'}`,
    cardTitle: options.cardTitle ?? null,
  };
}
