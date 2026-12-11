import type { CardSummary, DoneStep, OpenStep } from '@tracker/core/types';
import { singleLine } from '../single-line.ts';
import { compareNewestFirst, type GroupName, groupOf } from './groups.ts';
import { createStoredSetting } from './stored-setting.ts';

export const dashboardPeriods = ['today', 'yesterday', 'week', 'all'] as const;
export type DashboardPeriod = (typeof dashboardPeriods)[number];

export const dashboardPeriodLabels: Readonly<Record<DashboardPeriod, string>> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This week',
  all: 'All',
};

export const nothingDoneTexts: Readonly<Record<DashboardPeriod, string>> = {
  today: 'Nothing finished today.',
  yesterday: 'Nothing finished yesterday.',
  week: 'Nothing finished this week.',
  all: 'Nothing finished yet.',
};

export const nothingWorkedTexts: Readonly<Record<DashboardPeriod, string>> = {
  today: 'No card was worked on today.',
  yesterday: 'No card was worked on yesterday.',
  week: 'No card was worked on this week.',
  all: 'No active cards.',
};

export const nothingCheckedTexts: Readonly<Record<DashboardPeriod, string>> = {
  today: 'Nothing checked off today',
  yesterday: 'Nothing checked off yesterday',
  week: 'Nothing checked off this week',
  all: 'Nothing checked off yet',
};

export function parseDashboardPeriod(raw: string | null): DashboardPeriod {
  return dashboardPeriods.find((period) => period === raw) ?? 'today';
}

export interface PeriodBounds {
  readonly start: number;
  readonly end: number;
}

function localMidnight(now: Date, daysFromToday: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromToday).getTime();
}

function daysSinceMonday(now: Date): number {
  return (now.getDay() + 6) % 7;
}

export function periodBoundsOf(period: DashboardPeriod, now: Date): PeriodBounds {
  switch (period) {
    case 'today':
      return { start: localMidnight(now, 0), end: localMidnight(now, 1) };
    case 'yesterday':
      return { start: localMidnight(now, -1), end: localMidnight(now, 0) };
    case 'week':
      return { start: localMidnight(now, -daysSinceMonday(now)), end: localMidnight(now, 1) };
    case 'all':
      return { start: -Infinity, end: Infinity };
  }
}

function isWithin(bounds: PeriodBounds, time: number): boolean {
  return time >= bounds.start && time < bounds.end;
}

function activityTimesOf(summary: CardSummary): readonly string[] {
  return [
    summary.card.updatedAt,
    ...(summary.latestSession === null ? [] : [summary.latestSession.lastActivityAt]),
    ...(summary.currentSession === null ? [] : [summary.currentSession.lastActivityAt]),
    ...(summary.lastNote === null ? [] : [summary.lastNote.createdAt]),
    ...summary.recentDoneSteps.map((step) => step.doneAt),
  ];
}

export function workedInPeriod(summary: CardSummary, period: DashboardPeriod, now: Date): boolean {
  if (period === 'all') return true;
  const bounds = periodBoundsOf(period, now);
  return activityTimesOf(summary).some((time) => isWithin(bounds, Date.parse(time)));
}

function newestFirst(steps: readonly DoneStep[]): readonly DoneStep[] {
  return steps.toSorted(
    (left, right) => Date.parse(right.doneAt) - Date.parse(left.doneAt) || right.id - left.id,
  );
}

function knownDoneStepsOf(summary: CardSummary): readonly DoneStep[] {
  const recentIds = new Set(summary.recentDoneSteps.map((step) => step.id));
  return [
    ...summary.recentDoneSteps,
    ...summary.latestDoneSteps.filter((step) => !recentIds.has(step.id)),
  ];
}

function doneStepsInPeriod(
  summary: CardSummary,
  period: DashboardPeriod,
  now: Date,
): readonly DoneStep[] {
  if (period === 'all') return knownDoneStepsOf(summary);
  const bounds = periodBoundsOf(period, now);
  return summary.recentDoneSteps.filter((step) => isWithin(bounds, Date.parse(step.doneAt)));
}

const cardStepLimit = 3;

export interface CardSteps {
  readonly done: readonly DoneStep[];
  readonly moreDoneCount: number;
  readonly next: readonly OpenStep[];
}

export function cardStepsOf(summary: CardSummary, period: DashboardPeriod, now: Date): CardSteps {
  const doneInPeriodSteps = doneStepsInPeriod(summary, period, now);
  const done = newestFirst(doneInPeriodSteps).slice(0, cardStepLimit);
  const doneTotal = period === 'all' ? summary.doneCount : doneInPeriodSteps.length;
  return {
    done,
    moreDoneCount: Math.max(0, doneTotal - done.length),
    next: summary.nextSteps.slice(0, cardStepLimit),
  };
}

export interface DoneCard {
  readonly summary: CardSummary;
  readonly steps: readonly DoneStep[];
  readonly latestDoneAt: number;
  readonly cardFinished: boolean;
}

function latestDoneTimeOf(steps: readonly DoneStep[]): number {
  return Math.max(...steps.map((step) => Date.parse(step.doneAt)));
}

function finishedWithin(summary: CardSummary, bounds: PeriodBounds): boolean {
  const { card, doneCount, itemCount } = summary;
  const doneSteps = knownDoneStepsOf(summary);
  if (card.status !== 'done' || itemCount === 0 || doneCount < itemCount) return false;
  return doneSteps.length > 0 && isWithin(bounds, latestDoneTimeOf(doneSteps));
}

export function doneInPeriod(
  summaries: readonly CardSummary[],
  period: DashboardPeriod,
  now: Date,
): readonly DoneCard[] {
  const bounds = periodBoundsOf(period, now);
  return summaries
    .map((summary) => {
      const steps = doneStepsInPeriod(summary, period, now);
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

export function dashboardGroupOf(summary: CardSummary): GroupName {
  const group = groupOf(summary);
  if (inactiveGroups.has(group)) return group;
  const stepNeedsYou = summary.nextSteps.some((step) => step.status === 'needs-you');
  return stepNeedsYou ? 'needs-you' : group;
}

function urgencyOf(summary: CardSummary): number {
  const group = dashboardGroupOf(summary);
  if (group === 'needs-you') return 0;
  if (group === 'working') return 1;
  return 2;
}

function hasWorkingListOpenWork(summary: CardSummary): boolean {
  return summary.itemCount === 0 || summary.nextSteps.length > 0;
}

export interface DashboardSections {
  readonly needsYou: readonly CardSummary[];
  readonly upNext: readonly CardSummary[];
}

export function dashboardSectionsOf(
  summaries: readonly CardSummary[],
  period: DashboardPeriod,
  now: Date,
): DashboardSections {
  const active = summaries
    .filter((summary) => !inactiveGroups.has(dashboardGroupOf(summary)))
    .toSorted(
      (left, right) => urgencyOf(left) - urgencyOf(right) || compareNewestFirst(left, right),
    );
  return {
    needsYou: active.filter((summary) => dashboardGroupOf(summary) === 'needs-you'),
    upNext: active.filter(
      (summary) =>
        dashboardGroupOf(summary) !== 'needs-you' &&
        hasWorkingListOpenWork(summary) &&
        workedInPeriod(summary, period, now),
    ),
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

export const dashboardRowLimit = 5;

export interface LimitedRows<Row> {
  readonly shown: readonly Row[];
  readonly hiddenCount: number;
}

export function rowsWithinLimit<Row>(rows: readonly Row[], showAll: boolean): LimitedRows<Row> {
  const shown = showAll ? rows : rows.slice(0, dashboardRowLimit);
  return { shown, hiddenCount: rows.length - shown.length };
}

function stepsText(count: number): string {
  return `${String(count)} ${count === 1 ? 'step' : 'steps'}`;
}

export function doneHeadlineOf(stepCount: number): string {
  return `${stepsText(stepCount)} done`;
}

export interface Headline {
  readonly text: string;
  readonly tail: string | null;
}

export function headlineTextOf(headline: Headline): string {
  return headline.tail === null ? headline.text : `${headline.text}, ${headline.tail}`;
}

export function upNextHeadlineOf(summary: CardSummary): Headline {
  const next = summary.nextSteps.find((step) => step.status !== 'paused');
  if (next !== undefined) {
    const moreCount = summary.openStepCount - 1;
    return {
      text: `next: ${next.text.trim()}`,
      tail: moreCount > 0 ? `${String(moreCount)} more` : null,
    };
  }
  if (summary.nextSteps.length > 0)
    return { text: `${stepsText(summary.pausedStepCount)} paused`, tail: null };
  return {
    text: summary.lastNote === null ? 'No plan yet' : singleLine(summary.lastNote.body),
    tail: null,
  };
}

export const dashboardPeriodSetting = createStoredSetting(
  'tracker.dashboardPeriod',
  parseDashboardPeriod,
  (period) => period,
);
