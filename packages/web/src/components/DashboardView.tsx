import type { CardSummary, SessionSummary, UsageSnapshot } from '@tracker/core/types';
import { useId, useState } from 'react';
import { useAction } from '../api/use-action.ts';
import { singleLine } from '../single-line.ts';
import { questionOf, waitingSessionsWithoutCard } from '../workbench/attention.ts';
import {
  type DoneCard,
  type DoneRange,
  dashboardSectionsOf,
  daySummaryOf,
  doneInRange,
  doneRangeLabels,
  doneRanges,
  needsYouCountOf,
  nothingDoneTexts,
  type StepProgress,
  stepLineOf,
  stepProgressOf,
} from '../workbench/dashboard.ts';
import { type GroupName, groupOf, groupTitles } from '../workbench/groups.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { ensureCardOfSession, sessionTitleOf } from '../workbench/session-list.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { EmptyLine, Page, Panel } from './Page.tsx';
import { PhoneUsageLine } from './PhoneUsageLine.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';

const shownStepLimit = 3;

interface WorkItem {
  readonly key: string;
  readonly title: string;
  readonly icon: string | null;
  readonly context: string;
  readonly group: GroupName;
  readonly progress: StepProgress | null;
  readonly stepLine: string | null;
  readonly message: string | null;
  readonly open: () => void;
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
          {item.stepLine !== null && <span className="work-card-step">{item.stepLine}</span>}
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

function NeedsYouPanel({
  items,
  pending,
  error,
}: {
  readonly items: readonly WorkItem[];
  readonly pending: boolean;
  readonly error: string | null;
}) {
  return (
    <Panel id="dashboard-needs-you" title="Needs you">
      <WorkGrid items={items} disabled={pending} />
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </Panel>
  );
}

function RangeSwitch({
  range,
  onChange,
}: {
  readonly range: DoneRange;
  readonly onChange: (range: DoneRange) => void;
}) {
  return (
    <div className="segmented dashboard-range" role="radiogroup" aria-label="Done in">
      {doneRanges.map((option) => (
        <label key={option} className="segment">
          <input
            type="radio"
            name="dashboard-done-range"
            value={option}
            checked={option === range}
            onChange={() => {
              onChange(option);
            }}
          />
          <span>{doneRangeLabels[option]}</span>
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

function DonePanel({
  cards,
  now,
  onOpenCard,
}: {
  readonly cards: readonly CardSummary[];
  readonly now: Date;
  readonly onOpenCard: (cardId: number) => void;
}) {
  const [range, setRange] = useState<DoneRange>('today');
  const doneCards = doneInRange(cards, range, now);
  return (
    <Panel
      id="dashboard-done"
      title="Done"
      actions={<RangeSwitch range={range} onChange={setRange} />}
    >
      {doneCards.length === 0 ? (
        <EmptyLine>{nothingDoneTexts[range]}</EmptyLine>
      ) : (
        <ul className="dashboard-done-grid">
          {doneCards.map((done) => (
            <DoneCardItem
              key={`${range}-${String(done.summary.card.id)}`}
              done={done}
              onOpenCard={onOpenCard}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function workItemOfCard(summary: CardSummary, open: (cardId: number) => void): WorkItem {
  const group = groupOf(summary);
  return {
    key: `card-${String(summary.card.id)}`,
    title: summary.card.title,
    icon: iconOfSessions(summary.currentSession, summary.latestSession),
    context: summary.projectName,
    group,
    progress: stepProgressOf(summary),
    stepLine: stepLineOf(summary.nextStep),
    message:
      group === 'needs-you' && summary.latestSession !== null
        ? questionOf(summary.latestSession)
        : null,
    open: () => {
      open(summary.card.id);
    },
  };
}

function UpNextPanel({
  items,
  othersNeedYou,
}: {
  readonly items: readonly WorkItem[];
  readonly othersNeedYou: boolean;
}) {
  return (
    <Panel id="dashboard-up-next" title="Up next">
      {items.length === 0 ? (
        <EmptyLine>{othersNeedYou ? 'Nothing else is open.' : 'No active cards.'}</EmptyLine>
      ) : (
        <WorkGrid items={items} />
      )}
    </Panel>
  );
}

export interface DashboardViewProps {
  readonly cards: readonly CardSummary[] | null;
  readonly sessions: readonly SessionSummary[] | null;
  readonly usage: UsageSnapshot | null;
  readonly onOpenCard: (cardId: number) => void;
}

export function DashboardView({ cards, sessions, usage, onOpenCard }: DashboardViewProps) {
  const now = new Date(useMinuteClock());
  const openingSession = useAction();
  if (cards === null) {
    return (
      <Page title="Dashboard" className="dashboard" width="full">
        <p role="status" className="page-subtitle">
          Loading…
        </p>
      </Page>
    );
  }
  const knownSessions = sessions ?? [];
  const sections = dashboardSectionsOf(cards);
  const waitingItems: readonly WorkItem[] = [
    ...sections.needsYou.map((summary) => workItemOfCard(summary, onOpenCard)),
    ...waitingSessionsWithoutCard(knownSessions).map((summary) => ({
      key: `session-${summary.session.id}`,
      title: sessionTitleOf(summary),
      icon: summary.session.icon,
      context: summary.projectName,
      group: 'needs-you' as const,
      progress: null,
      stepLine: null,
      message: questionOf(summary.session),
      open: () => {
        openingSession.perform(async () => {
          onOpenCard(await ensureCardOfSession(summary));
        });
      },
    })),
  ];
  const upNextItems = sections.upNext.map((summary) => workItemOfCard(summary, onOpenCard));
  const subtitle = daySummaryOf(
    doneInRange(cards, 'today', now),
    needsYouCountOf(cards, knownSessions),
  );
  return (
    <Page title="Dashboard" subtitle={subtitle} className="dashboard" width="full">
      {waitingItems.length > 0 && (
        <NeedsYouPanel
          items={waitingItems}
          pending={openingSession.pending}
          error={openingSession.error}
        />
      )}
      <UpNextPanel items={upNextItems} othersNeedYou={waitingItems.length > 0} />
      <DonePanel cards={cards} now={now} onOpenCard={onOpenCard} />
      <PhoneUsageLine usage={usage} />
    </Page>
  );
}
