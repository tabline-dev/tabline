import type { CardSummary, DoneStep, OpenStep, SessionSummary } from '@tracker/core/types';
import { waitingSessionsWithoutCard } from './attention.ts';
import { compareNewestFirst, type GroupName, groupOf } from './groups.ts';

export const doneRanges = ['today', 'yesterday', 'week'] as const;
export type DoneRange = (typeof doneRanges)[number];

export const doneRangeLabels: Readonly<Record<DoneRange, string>> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: '7 days',
};

export const nothingDoneTexts: Readonly<Record<DoneRange, string>> = {
  today: 'Nothing finished today.',
  yesterday: 'Nothing finished yesterday.',
  week: 'Nothing finished in the last 7 days.',
};

export interface RangeBounds {
  readonly start: number;
  readonly end: number;
}

function localMidnight(now: Date, daysFromToday: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromToday).getTime();
}

const firstDayOf: Readonly<Record<DoneRange, number>> = { today: 0, yesterday: -1, week: -6 };
const lastDayOf: Readonly<Record<DoneRange, number>> = { today: 0, yesterday: -1, week: 0 };

export function rangeBoundsOf(range: DoneRange, now: Date): RangeBounds {
  return {
    start: localMidnight(now, firstDayOf[range]),
    end: localMidnight(now, lastDayOf[range] + 1),
  };
}

export interface DoneCard {
  readonly summary: CardSummary;
  readonly steps: readonly DoneStep[];
  readonly latestDoneAt: number;
  readonly cardFinished: boolean;
}

function isWithin(bounds: RangeBounds, time: number): boolean {
  return time >= bounds.start && time < bounds.end;
}

function latestDoneTimeOf(steps: readonly DoneStep[]): number {
  return Math.max(...steps.map((step) => Date.parse(step.doneAt)));
}

function finishedWithin(summary: CardSummary, bounds: RangeBounds): boolean {
  const { card, doneCount, itemCount, recentDoneSteps } = summary;
  if (card.status !== 'done' || itemCount === 0 || doneCount < itemCount) return false;
  return recentDoneSteps.length > 0 && isWithin(bounds, latestDoneTimeOf(recentDoneSteps));
}

export function doneInRange(
  summaries: readonly CardSummary[],
  range: DoneRange,
  now: Date,
): readonly DoneCard[] {
  const bounds = rangeBoundsOf(range, now);
  return summaries
    .map((summary) => {
      const steps = summary.recentDoneSteps.filter((step) =>
        isWithin(bounds, Date.parse(step.doneAt)),
      );
      return {
        summary,
        steps,
        latestDoneAt: steps.length === 0 ? 0 : latestDoneTimeOf(steps),
        cardFinished: finishedWithin(summary, bounds),
      };
    })
    .filter((done) => done.steps.length > 0)
    .sort((left, right) => right.latestDoneAt - left.latestDoneAt);
}

const inactiveGroups: ReadonlySet<GroupName> = new Set(['done', 'backlog']);

function urgencyOf(summary: CardSummary): number {
  const group = groupOf(summary);
  if (group === 'needs-you') return 0;
  if (group === 'working') return 1;
  return 2;
}

export interface DashboardSections {
  readonly needsYou: readonly CardSummary[];
  readonly upNext: readonly CardSummary[];
}

export function dashboardSectionsOf(summaries: readonly CardSummary[]): DashboardSections {
  const active = summaries
    .filter((summary) => !inactiveGroups.has(groupOf(summary)))
    .toSorted(
      (left, right) => urgencyOf(left) - urgencyOf(right) || compareNewestFirst(left, right),
    );
  return {
    needsYou: active.filter((summary) => groupOf(summary) === 'needs-you'),
    upNext: active.filter((summary) => groupOf(summary) !== 'needs-you'),
  };
}

export interface StepProgress {
  readonly doneCount: number;
  readonly totalCount: number;
  readonly percent: number;
  readonly text: string;
}

export function stepProgressOf(summary: CardSummary): StepProgress | null {
  const { doneCount, itemCount } = summary;
  if (itemCount === 0) return null;
  return {
    doneCount,
    totalCount: itemCount,
    percent: Math.round((doneCount / itemCount) * 100),
    text: `${String(doneCount)} / ${String(itemCount)} ${itemCount === 1 ? 'step' : 'steps'}`,
  };
}

export function stepLineOf(step: OpenStep | null): string | null {
  if (step === null) return null;
  return `${step.started ? 'Now' : 'Next'}: ${step.text}`;
}

export function needsYouCountOf(
  summaries: readonly CardSummary[],
  sessions: readonly SessionSummary[],
): number {
  return (
    summaries.filter((summary) => groupOf(summary) === 'needs-you').length +
    waitingSessionsWithoutCard(sessions).length
  );
}

function counted(count: number, singular: string, plural: string): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

export function daySummaryOf(doneToday: readonly DoneCard[], needsYouCount: number): string {
  const stepCount = doneToday.reduce((total, done) => total + done.steps.length, 0);
  const done =
    stepCount === 0
      ? 'Nothing done yet today.'
      : `${counted(stepCount, 'step', 'steps')} done on ${counted(doneToday.length, 'card', 'cards')} today.`;
  const waiting =
    needsYouCount === 0
      ? 'Nothing needs you.'
      : `${counted(needsYouCount, 'thing needs', 'things need')} you.`;
  return `${done} ${waiting}`;
}
