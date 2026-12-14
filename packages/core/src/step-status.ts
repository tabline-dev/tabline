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

export interface QueueStep extends StepFacts {
  readonly id: number;
  readonly sentAt: string | null;
  readonly takenAt: string | null;
  readonly awaitingSend: boolean;
}

export type StepQueueMark =
  | { readonly kind: 'queued'; readonly place: number | null }
  | { readonly kind: 'up-next' }
  | { readonly kind: 'not-taken' };

function waitsForTheSession(step: QueueStep): boolean {
  return !step.done && step.startedAt === null && (step.pausedAt ?? null) === null;
}

function untakenSendOf(step: QueueStep): string | null {
  if (step.sentAt === null) return null;
  return step.takenAt === null || step.sentAt > step.takenAt ? step.sentAt : null;
}

export function stepQueueMarksOf(
  stepsInPlanOrder: readonly QueueStep[],
  runStartedAt: string | null,
  liveSessionOutOfReach = false,
  turnEndedAt: string | null = null,
): ReadonlyMap<number, StepQueueMark> {
  const marks = new Map<number, StepQueueMark>();
  const waiting = stepsInPlanOrder.filter(waitsForTheSession);
  const stillAhead = (sentAt: string) =>
    runStartedAt !== null &&
    sentAt >= runStartedAt &&
    (turnEndedAt === null || sentAt >= turnEndedAt);
  const queued = waiting
    .map((step, planIndex) => ({ step, planIndex, sentAt: untakenSendOf(step) }))
    .filter(
      (entry): entry is { step: QueueStep; planIndex: number; sentAt: string } =>
        entry.sentAt !== null && stillAhead(entry.sentAt),
    )
    .toSorted(
      (left, right) => left.sentAt.localeCompare(right.sentAt) || left.planIndex - right.planIndex,
    );
  queued.forEach(({ step }, index) => {
    marks.set(step.id, { kind: 'queued', place: index + 1 });
  });
  const unplacedSend: StepQueueMark =
    runStartedAt === null && liveSessionOutOfReach
      ? { kind: 'queued', place: null }
      : { kind: 'not-taken' };
  for (const step of waiting) {
    if (marks.has(step.id)) continue;
    if (untakenSendOf(step) !== null) marks.set(step.id, unplacedSend);
    else if (step.awaitingSend) marks.set(step.id, { kind: 'up-next' });
  }
  return marks;
}

export function runStartedAtOf(sessions: readonly Session[]): string | null {
  return currentSessionOf(sessions)?.runStartedAt ?? null;
}

const turnOverStates: ReadonlySet<Session['state']> = new Set(['done', 'idle']);

export function turnEndedAtOf(sessions: readonly Session[]): string | null {
  const session = currentSessionOf(sessions);
  return session !== null && turnOverStates.has(session.state) ? session.lastActivityAt : null;
}

export function stepQueueMarksOfView(
  view: Pick<CardView, 'items' | 'sessions' | 'liveSessionOutOfReach'>,
): ReadonlyMap<number, StepQueueMark> {
  return stepQueueMarksOf(
    view.items,
    runStartedAtOf(view.sessions),
    view.liveSessionOutOfReach === true,
    turnEndedAtOf(view.sessions),
  );
}
