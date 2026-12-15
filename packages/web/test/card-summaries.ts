import type {
  CardStatus,
  CardSummary,
  DoneStep,
  NotePreview,
  OpenStep,
  SessionState,
} from '@tracker/core/types';

export interface SummaryOptions {
  readonly title?: string;
  readonly status?: CardStatus;
  readonly sessionState?: SessionState | null;
  readonly lastMessage?: string | null;
  readonly projectId?: number;
  readonly projectName?: string;
  readonly doneCount?: number;
  readonly itemCount?: number;
  readonly lastActivityAt?: string;
  readonly sessionId?: string;
  readonly pausedUntil?: string | null;
  readonly askingMessage?: string | null;
  readonly icon?: string | null;
  readonly recentDoneSteps?: readonly DoneStep[];
  readonly latestDoneSteps?: readonly DoneStep[];
  readonly nextSteps?: readonly OpenStep[];
  readonly openStepCount?: number;
  readonly pausedStepCount?: number;
  readonly lastNote?: NotePreview | null;
  readonly updatedAt?: string;
  readonly cwd?: string | null;
}

export function summaryOf(id: number, options: SummaryOptions = {}): CardSummary {
  const sessionState = options.sessionState ?? null;
  const projectId = options.projectId ?? 1;
  const summary: Omit<CardSummary, 'currentSession'> = {
    card: {
      id,
      projectId,
      title: options.title ?? `card ${String(id)}`,
      description: '',
      status: options.status ?? 'in_progress',
      createdBy: 'user',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: options.updatedAt ?? '2026-12-01T10:00:00.000Z',
      autoSend: false,
      pauseAtPercent: null,
    },
    projectName: options.projectName ?? 'alpha',
    doneCount: options.doneCount ?? 0,
    itemCount: options.itemCount ?? 0,
    recentDoneSteps: options.recentDoneSteps ?? [],
    latestDoneSteps: options.latestDoneSteps ?? [],
    nextSteps: options.nextSteps ?? [],
    openStepCount:
      options.openStepCount ??
      (options.nextSteps ?? []).filter((step) => step.status !== 'paused').length,
    pausedStepCount:
      options.pausedStepCount ??
      (options.nextSteps ?? []).filter((step) => step.status === 'paused').length,
    lastNote: options.lastNote ?? null,
    latestSession:
      sessionState === null
        ? null
        : {
            id: options.sessionId ?? `session-${String(id)}`,
            projectId,
            cardId: id,
            tmuxTarget: null,
            tmuxSocket: null,
            tmuxServerPid: null,
            title: null,
            titleKind: null,
            claudePid: null,
            contextCardId: null,
            pausedUntil: options.pausedUntil ?? null,
            pauseReason: sessionState === 'paused' ? 'usage' : null,
            contextPercent: null,
            costUsd: null,
            cwd: options.cwd ?? null,
            state: sessionState,
            startedAt: '2026-12-01T10:00:00.000Z',
            runStartedAt: '2026-12-01T10:00:00.000Z',
            lastActivityAt: options.lastActivityAt ?? '2026-12-01T10:00:00.000Z',
            lastMessage: options.lastMessage ?? null,
            askingMessage: options.askingMessage ?? null,
            claudeArgs: null,
            icon: options.icon ?? null,
            runningAgents: 0,
          },
  };
  const { latestSession } = summary;
  return { ...summary, currentSession: latestSession?.state === 'ended' ? null : latestSession };
}
