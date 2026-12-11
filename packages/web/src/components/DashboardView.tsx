import type { StepStatus } from '@tracker/core/step-status';
import type { CardSummary, SessionSummary, UsageSnapshot } from '@tracker/core/types';
import { type ReactNode, useId, useState } from 'react';
import { useAction } from '../api/use-action.ts';
import { singleLine } from '../single-line.ts';
import { questionOf, waitingSessionsWithoutCard } from '../workbench/attention.ts';
import {
  type CardSteps,
  cardStepsOf,
  type DashboardPeriod,
  type DoneCard,
  dashboardGroupOf,
  dashboardPeriodLabels,
  dashboardPeriodSetting,
  dashboardPeriods,
  dashboardSectionsOf,
  doneInPeriod,
  nothingCheckedTexts,
  nothingDoneTexts,
  nothingWorkedTexts,
  type StepProgress,
  stepProgressOf,
} from '../workbench/dashboard.ts';
import type { DashboardWidgetId } from '../workbench/dashboard-order.ts';
import { type GroupName, groupTitles } from '../workbench/groups.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { ensureCardOfSession, sessionTitleOf } from '../workbench/session-list.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import {
  DashboardWidgets,
  ResetLayoutButton,
  type WidgetFrame,
  type WidgetRenderer,
} from './DashboardLayout.tsx';
import { LineIcon } from './LineIcon.tsx';
import { EmptyLine, Page } from './Page.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';
import { UsageBars } from './UsageBars.tsx';

const shownStepLimit = 3;

interface PlanStory {
  readonly steps: CardSteps;
  readonly nothingCheckedText: string;
}

type CardStory =
  | { readonly kind: 'plan'; readonly plan: PlanStory }
  | { readonly kind: 'note'; readonly text: string };

interface WorkItem {
  readonly key: string;
  readonly title: string;
  readonly icon: string | null;
  readonly context: string;
  readonly group: GroupName;
  readonly progress: StepProgress | null;
  readonly story: CardStory | null;
  readonly message: string | null;
  readonly open: () => void;
}

function WidgetIcon({ children }: { readonly children: ReactNode }) {
  return (
    <LineIcon className="widget-icon" size={16}>
      {children}
    </LineIcon>
  );
}

const needsYouIcon = (
  <WidgetIcon>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
    <path d="M10 21h4" />
  </WidgetIcon>
);

const upNextIcon = (
  <WidgetIcon>
    <path d="M4 12h14" />
    <path d="m13 6 6 6-6 6" />
  </WidgetIcon>
);

const doneIcon = (
  <WidgetIcon>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5" />
  </WidgetIcon>
);

const usageIcon = (
  <WidgetIcon>
    <path d="M4 18a8 8 0 1 1 16 0" />
    <path d="m12 18 4-5" />
  </WidgetIcon>
);

function Widget({
  frame,
  title,
  icon,
  children,
}: {
  readonly frame: WidgetFrame;
  readonly title: string;
  readonly icon: ReactNode;
  readonly children: ReactNode;
}) {
  const id = `dashboard-${frame.widget}`;
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      data-widget-id={frame.widget}
      className={`widget${frame.dragged ? ' widget-dragged' : ''}`}
      aria-labelledby={headingId}
    >
      <div className="widget-header">
        {icon}
        <h2 id={headingId} className="widget-title">
          {title}
        </h2>
        {frame.grip}
      </div>
      <div className="widget-body">{children}</div>
    </section>
  );
}

function StatePill({ group }: { readonly group: GroupName }) {
  return (
    <span className={`state-pill state-pill-${group}`}>
      <SessionIndicator group={group} />
      {groupTitles[group]}
    </span>
  );
}

function ProgressLine({ progress }: { readonly progress: StepProgress }) {
  return (
    <span className="work-card-progress">
      <span className="work-card-bar" aria-hidden="true">
        <span className="work-card-bar-fill" style={{ width: `${String(progress.percent)}%` }} />
      </span>
      <span className="work-card-count">{progress.text}</span>
    </span>
  );
}

function StepBlock({
  className,
  label,
  children,
}: {
  readonly className: string;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <span className={`work-card-block ${className}`}>
      <span className="work-card-block-label">{label}</span>
      {children}
    </span>
  );
}

const nextStepPrefixes: Readonly<Record<StepStatus, string>> = {
  waiting: '',
  'in-progress': 'Now: ',
  'needs-you': 'Needs you: ',
  paused: 'Paused: ',
  done: '',
};

function PlanBlocks({ plan }: { readonly plan: PlanStory }) {
  const { done, moreDoneCount, next } = plan.steps;
  return (
    <>
      <StepBlock className="work-card-done" label="Done">
        {done.length === 0 ? (
          <span className="work-card-empty">{plan.nothingCheckedText}</span>
        ) : (
          done.map((step) => (
            <span key={step.id} className="work-card-line">
              {step.text}
            </span>
          ))
        )}
        {moreDoneCount > 0 && (
          <span className="work-card-more">{`+${String(moreDoneCount)} more`}</span>
        )}
      </StepBlock>
      {next.length > 0 && (
        <StepBlock className="work-card-next" label="Next">
          {next.map((step) => (
            <span
              key={step.id}
              className={`work-card-line${step.status === 'in-progress' ? ' work-card-line-started' : ''}`}
              data-status={step.status}
            >
              {`${nextStepPrefixes[step.status]}${step.text}`}
            </span>
          ))}
        </StepBlock>
      )}
    </>
  );
}

function StoryOf({ story }: { readonly story: CardStory }) {
  if (story.kind === 'note') return <span className="work-card-note">{story.text}</span>;
  return <PlanBlocks plan={story.plan} />;
}

function WorkCard({ item, disabled }: { readonly item: WorkItem; readonly disabled: boolean }) {
  const id = useId();
  const contextId = `${id}-context`;
  const detailsId = `${id}-details`;
  const waits = item.group === 'needs-you';
  return (
    <li className={`work-card work-card-${item.group}`}>
      <button
        type="button"
        className="work-card-button"
        aria-label={`${item.title}, ${groupStateNames[item.group]}`}
        aria-describedby={`${contextId} ${detailsId}`}
        disabled={disabled}
        onClick={item.open}
      >
        <span className="work-card-head">
          <span id={contextId} className="work-card-context">
            {item.context}
          </span>
          <StatePill group={item.group} />
        </span>
        <span className="work-card-title">
          <SessionIcon icon={item.icon} />
          {item.title}
        </span>
        <span id={detailsId} className="work-card-details">
          {item.message !== null && (
            <span className="work-card-message">{singleLine(item.message)}</span>
          )}
          {item.story !== null && <StoryOf story={item.story} />}
          {(item.progress !== null || waits) && (
            <span className="work-card-foot">
              {item.progress === null ? (
                <span className="work-card-progress" />
              ) : (
                <ProgressLine progress={item.progress} />
              )}
              {waits && (
                <span className="work-card-open" aria-hidden="true">
                  Open
                </span>
              )}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function WorkGrid({
  items,
  disabled = false,
}: {
  readonly items: readonly WorkItem[];
  readonly disabled?: boolean;
}) {
  return (
    <ul className="work-grid">
      {items.map((item) => (
        <WorkCard key={item.key} item={item} disabled={disabled} />
      ))}
    </ul>
  );
}

function NeedsYouWidget({
  frame,
  items,
  pending,
  error,
}: {
  readonly frame: WidgetFrame;
  readonly items: readonly WorkItem[];
  readonly pending: boolean;
  readonly error: string | null;
}) {
  return (
    <Widget frame={frame} title="Needs you" icon={needsYouIcon}>
      <WorkGrid items={items} disabled={pending} />
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </Widget>
  );
}

function PeriodFilter({
  period,
  onChange,
}: {
  readonly period: DashboardPeriod;
  readonly onChange: (period: DashboardPeriod) => void;
}) {
  return (
    <div className="segmented dashboard-period" role="radiogroup" aria-label="Period">
      {dashboardPeriods.map((option) => (
        <label key={option} className="segment">
          <input
            type="radio"
            name="dashboard-period"
            value={option}
            checked={option === period}
            onChange={() => {
              onChange(option);
            }}
          />
          <span>{dashboardPeriodLabels[option]}</span>
        </label>
      ))}
    </div>
  );
}

function stepCountText(count: number): string {
  return `${String(count)} ${count === 1 ? 'step' : 'steps'}`;
}

function DoneCardItem({
  done,
  onOpenCard,
}: {
  readonly done: DoneCard;
  readonly onOpenCard: (cardId: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { card } = done.summary;
  const shownSteps = expanded ? done.steps : done.steps.slice(0, shownStepLimit);
  const hiddenCount = done.steps.length - shownSteps.length;
  return (
    <li className="dashboard-done">
      <div className="dashboard-done-header">
        <button
          type="button"
          className="dashboard-done-title"
          onClick={() => {
            onOpenCard(card.id);
          }}
        >
          {card.title}
        </button>
        <span className="dashboard-done-count">{stepCountText(done.steps.length)}</span>
        {done.cardFinished && <span className="dashboard-finished">Card finished</span>}
      </div>
      <ul className="dashboard-steps">
        {shownSteps.map((step) => (
          <li key={step.id} className="dashboard-step">
            {step.text}
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          className="dashboard-more"
          onClick={() => {
            setExpanded(true);
          }}
        >
          {`and ${String(hiddenCount)} more`}
        </button>
      )}
    </li>
  );
}

function DoneWidget({
  frame,
  cards,
  period,
  now,
  onOpenCard,
}: {
  readonly frame: WidgetFrame;
  readonly cards: readonly CardSummary[];
  readonly period: DashboardPeriod;
  readonly now: Date;
  readonly onOpenCard: (cardId: number) => void;
}) {
  const doneCards = doneInPeriod(cards, period, now);
  return (
    <Widget frame={frame} title="Done" icon={doneIcon}>
      {doneCards.length === 0 ? (
        <EmptyLine>{nothingDoneTexts[period]}</EmptyLine>
      ) : (
        <ul className="dashboard-done-list">
          {doneCards.map((done) => (
            <DoneCardItem
              key={`${period}-${String(done.summary.card.id)}`}
              done={done}
              onOpenCard={onOpenCard}
            />
          ))}
        </ul>
      )}
    </Widget>
  );
}

function UsageWidget({
  frame,
  usage,
  now,
}: {
  readonly frame: WidgetFrame;
  readonly usage: UsageSnapshot | null;
  readonly now: number;
}) {
  return (
    <Widget frame={frame} title="Usage" icon={usageIcon}>
      <UsageBars usage={usage} now={now} />
    </Widget>
  );
}

function storyOfCard(summary: CardSummary, period: DashboardPeriod, now: Date): CardStory {
  if (summary.itemCount > 0) {
    return {
      kind: 'plan',
      plan: {
        steps: cardStepsOf(summary, period, now),
        nothingCheckedText: nothingCheckedTexts[period],
      },
    };
  }
  return {
    kind: 'note',
    text: summary.lastNote === null ? 'No plan yet' : singleLine(summary.lastNote.body),
  };
}

function workItemOfCard(
  summary: CardSummary,
  story: CardStory | null,
  open: (cardId: number) => void,
): WorkItem {
  const group = dashboardGroupOf(summary);
  return {
    key: `card-${String(summary.card.id)}`,
    title: summary.card.title,
    icon: iconOfSessions(summary.currentSession, summary.latestSession),
    context: summary.projectName,
    group,
    progress: stepProgressOf(summary),
    story,
    message:
      group === 'needs-you' && summary.latestSession !== null
        ? questionOf(summary.latestSession)
        : null,
    open: () => {
      open(summary.card.id);
    },
  };
}

function upNextEmptyText(
  period: DashboardPeriod,
  activeCount: number,
  othersNeedYou: boolean,
): string {
  if (activeCount > 0) return nothingWorkedTexts[period];
  return othersNeedYou ? 'Nothing else is open.' : 'No active cards.';
}

function UpNextWidget({
  frame,
  items,
  emptyText,
}: {
  readonly frame: WidgetFrame;
  readonly items: readonly WorkItem[];
  readonly emptyText: string;
}) {
  return (
    <Widget frame={frame} title="Up next" icon={upNextIcon}>
      {items.length === 0 ? <EmptyLine>{emptyText}</EmptyLine> : <WorkGrid items={items} />}
    </Widget>
  );
}

export interface DashboardViewProps {
  readonly cards: readonly CardSummary[] | null;
  readonly sessions: readonly SessionSummary[] | null;
  readonly usage: UsageSnapshot | null;
  readonly onOpenCard: (cardId: number) => void;
}

export function DashboardView({ cards, sessions, usage, onOpenCard }: DashboardViewProps) {
  const clock = useMinuteClock();
  const now = new Date(clock);
  const period = useStoredSetting(dashboardPeriodSetting);
  const openingSession = useAction();
  const filter = (
    <div className="dashboard-actions">
      <ResetLayoutButton />
      <PeriodFilter period={period} onChange={dashboardPeriodSetting.write} />
    </div>
  );
  if (cards === null) {
    return (
      <Page title="Dashboard" className="dashboard" width="full" actions={filter}>
        <p role="status" className="page-subtitle">
          Loading…
        </p>
      </Page>
    );
  }
  const knownSessions = sessions ?? [];
  const sections = dashboardSectionsOf(cards, period, now);
  const activeCount = dashboardSectionsOf(cards, 'all', now).upNext.length;
  const waitingItems: readonly WorkItem[] = [
    ...sections.needsYou.map((summary) => workItemOfCard(summary, null, onOpenCard)),
    ...waitingSessionsWithoutCard(knownSessions).map((summary) => ({
      key: `session-${summary.session.id}`,
      title: sessionTitleOf(summary),
      icon: summary.session.icon,
      context: summary.projectName,
      group: 'needs-you' as const,
      progress: null,
      story: null,
      message: questionOf(summary.session),
      open: () => {
        openingSession.perform(async () => {
          onOpenCard(await ensureCardOfSession(summary));
        });
      },
    })),
  ];
  const upNextItems = sections.upNext.map((summary) =>
    workItemOfCard(summary, storyOfCard(summary, period, now), onOpenCard),
  );
  const renderers: (readonly [DashboardWidgetId, WidgetRenderer])[] = [
    [
      'up-next',
      (frame) => (
        <UpNextWidget
          frame={frame}
          items={upNextItems}
          emptyText={upNextEmptyText(period, activeCount, waitingItems.length > 0)}
        />
      ),
    ],
    ['usage', (frame) => <UsageWidget frame={frame} usage={usage} now={clock} />],
    [
      'done',
      (frame) => (
        <DoneWidget frame={frame} cards={cards} period={period} now={now} onOpenCard={onOpenCard} />
      ),
    ],
  ];
  if (waitingItems.length > 0) {
    renderers.push([
      'needs-you',
      (frame) => (
        <NeedsYouWidget
          frame={frame}
          items={waitingItems}
          pending={openingSession.pending}
          error={openingSession.error}
        />
      ),
    ]);
  }
  return (
    <Page title="Dashboard" className="dashboard" width="full" actions={filter}>
      <DashboardWidgets widgets={new Map(renderers)} />
    </Page>
  );
}
