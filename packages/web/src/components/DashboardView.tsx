import type { CardSummary, SessionSummary } from '@tracker/core/types';
import { useState } from 'react';
import { useAction } from '../api/use-action.ts';
import { singleLine } from '../single-line.ts';
import { questionOf, waitingCards, waitingSessionsWithoutCard } from '../workbench/attention.ts';
import {
  type DoneCard,
  type DoneRange,
  daySummaryOf,
  doneInRange,
  doneRangeLabels,
  doneRanges,
  needsYouCountOf,
  nothingDoneTexts,
  upNextOf,
} from '../workbench/dashboard.ts';
import { ensureCardOfSession, sessionTitleOf } from '../workbench/session-list.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { EmptyLine, Page, Panel } from './Page.tsx';
import { SessionIndicator } from './SessionIndicator.tsx';

const shownStepLimit = 3;

interface WaitingItem {
  readonly key: string;
  readonly title: string;
  readonly reason: string | null;
  readonly open: () => void;
}

function NeedsYouPanel({
  items,
  pending,
  error,
}: {
  readonly items: readonly WaitingItem[];
  readonly pending: boolean;
  readonly error: string | null;
}) {
  return (
    <Panel id="dashboard-needs-you" title="Needs you">
      <ul className="dashboard-list">
        {items.map((item) => (
          <li key={item.key} className="dashboard-item">
            <SessionIndicator group="needs-you" />
            <div className="dashboard-item-text">
              <span className="dashboard-item-title">{item.title}</span>
              {item.reason !== null && (
                <span className="dashboard-item-reason">{singleLine(item.reason)}</span>
              )}
            </div>
            <button
              type="button"
              className="dashboard-open"
              aria-label={`Open ${item.title}`}
              disabled={pending}
              onClick={item.open}
            >
              Open
            </button>
          </li>
        ))}
      </ul>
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
        <ul className="dashboard-list">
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

function UpNextPanel({
  cards,
  onOpenCard,
}: {
  readonly cards: readonly CardSummary[];
  readonly onOpenCard: (cardId: number) => void;
}) {
  const upNext = upNextOf(cards);
  return (
    <Panel id="dashboard-up-next" title="Up next">
      {upNext.length === 0 ? (
        <EmptyLine>No open steps.</EmptyLine>
      ) : (
        <ul className="dashboard-list">
          {upNext.map(({ summary, step }) => (
            <li key={summary.card.id}>
              <button
                type="button"
                className="dashboard-next"
                onClick={() => {
                  onOpenCard(summary.card.id);
                }}
              >
                <span className="dashboard-next-card">{summary.card.title}</span>
                <span className="dashboard-next-step">{step.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export interface DashboardViewProps {
  readonly cards: readonly CardSummary[] | null;
  readonly sessions: readonly SessionSummary[] | null;
  readonly onOpenCard: (cardId: number) => void;
}

export function DashboardView({ cards, sessions, onOpenCard }: DashboardViewProps) {
  const now = new Date(useMinuteClock());
  const openingSession = useAction();
  if (cards === null) {
    return (
      <Page title="Dashboard" className="dashboard">
        <p role="status" className="page-subtitle">
          Loading…
        </p>
      </Page>
    );
  }
  const knownSessions = sessions ?? [];
  const waitingItems: readonly WaitingItem[] = [
    ...waitingCards(cards).map((summary) => ({
      key: `card-${String(summary.card.id)}`,
      title: summary.card.title,
      reason: summary.latestSession === null ? null : questionOf(summary.latestSession),
      open: () => {
        onOpenCard(summary.card.id);
      },
    })),
    ...waitingSessionsWithoutCard(knownSessions).map((summary) => ({
      key: `session-${summary.session.id}`,
      title: sessionTitleOf(summary),
      reason: questionOf(summary.session),
      open: () => {
        openingSession.perform(async () => {
          onOpenCard(await ensureCardOfSession(summary));
        });
      },
    })),
  ];
  const subtitle = daySummaryOf(
    doneInRange(cards, 'today', now),
    needsYouCountOf(cards, knownSessions),
  );
  return (
    <Page title="Dashboard" subtitle={subtitle} className="dashboard">
      {waitingItems.length > 0 && (
        <NeedsYouPanel
          items={waitingItems}
          pending={openingSession.pending}
          error={openingSession.error}
        />
      )}
      <DonePanel cards={cards} now={now} onOpenCard={onOpenCard} />
      <UpNextPanel cards={cards} onOpenCard={onOpenCard} />
    </Page>
  );
}
