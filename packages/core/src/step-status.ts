import type { CardView, Session, SessionQuestion, SessionState } from './types.ts';

export const stepStatuses = ['waiting', 'in-progress', 'needs-you', 'paused', 'done'] as const;
export type StepStatus = (typeof stepStatuses)[number];

export const settableStepStatuses = ['waiting', 'in-progress', 'paused', 'done'] as const;
export type SettableStepStatus = (typeof settableStepStatuses)[number];

export const stepStatusLabels: Readonly<Record<StepStatus, string>> = {
  waiting: 'Waiting',
  'in-progress': 'In progress',
  'needs-you': 'Needs you',
  paused: 'Paused',
  done: 'Done',
};

export function stepStatusChoicesOf(status: StepStatus): readonly SettableStepStatus[] {
  return status === 'done'
    ? settableStepStatuses.filter((choice) => choice !== 'paused')
    : settableStepStatuses;
}

export function isSettableStepStatus(value: unknown): value is SettableStepStatus {
  return settableStepStatuses.some((status) => status === value);
}

export interface StepFacts {
  readonly done: boolean;
  readonly startedAt: string | null;
  readonly pausedAt: string | null;
}

export interface CardSessionFacts {
  readonly state: SessionState | null;
  readonly openQuestion: boolean;
}

export function stepStatusOf(step: StepFacts, session: CardSessionFacts): StepStatus {
  if (step.done) return 'done';
  if ((step.pausedAt ?? null) !== null) return 'paused';
  if (step.startedAt === null) return 'waiting';
  if (session.state === 'paused') return 'paused';
  if (session.state === 'asking' || session.openQuestion) return 'needs-you';
  return 'in-progress';
}

export function currentSessionOf(sessions: readonly Session[]): Session | null {
  return sessions.find((session) => session.state !== 'ended') ?? null;
}

export function sessionFactsOf(
  currentSession: Pick<Session, 'state'> | null,
  question: SessionQuestion | null,
): CardSessionFacts {
  return { state: currentSession?.state ?? null, openQuestion: question !== null };
}

export function cardSessionFactsOf(
  view: Pick<CardView, 'sessions' | 'question'>,
): CardSessionFacts {
  return sessionFactsOf(currentSessionOf(view.sessions), view.question);
}

export type SeesSession = (sessionId: string) => boolean;

export function seenSessionFactsOf(
  sessions: readonly Session[],
  question: SessionQuestion | null,
  sees: SeesSession,
): CardSessionFacts {
  return cardSessionFactsOf({
    sessions: sessions.filter((session) => sees(session.id)),
    question: question !== null && sees(question.sessionId) ? question : null,
  });
}

export function stepStatusesOfView(
  view: Pick<CardView, 'items' | 'sessions' | 'question'>,
): ReadonlyMap<number, StepStatus> {
  const session = cardSessionFactsOf(view);
  return new Map(view.items.map((item) => [item.id, stepStatusOf(item, session)]));
}
