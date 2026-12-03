import type {
  CardSummary,
  Project,
  SessionSummary,
  UsageSnapshot,
  UsageWindow,
} from '@tracker/core/types';
import type { ReactNode } from 'react';
import { useAction } from '../api/use-action.ts';
import { clockTime, dateTime, timeSince } from '../time.ts';
import {
  questionOf,
  readySessionsWithoutCard,
  waitingSessionsWithoutCard,
} from '../workbench/attention.ts';
import { type GroupName, groupCards, groupOf, groupOrder } from '../workbench/groups.ts';
import { ensureCardOfSession, sessionTitleOf } from '../workbench/session-list.ts';
import { usageIsStale, wholePercent } from '../workbench/usage.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { pausedTextOf } from './PausedSessionNotice.tsx';
import { SessionIndicator } from './SessionIndicator.tsx';

const recentlyDoneLimit = 5;

const groupCountLabels: Readonly<Record<GroupName, string>> = {
  'needs-you': 'need you',
  working: 'working',
  paused: 'paused',
  ready: 'ready',
  idle: 'idle',
  backlog: 'backlog',
  done: 'done',
};
interface DashboardSectionProps {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}

function DashboardSection({ id, title, children }: DashboardSectionProps) {
  const headingId = `dashboard-${id}`;
  return (
    <section className="dashboard-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="view-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

function CardsOrNothing({
  cards,
  nothing,
  rowOf,
  extraRows,
}: {
  readonly cards: readonly CardSummary[];
  readonly nothing: string;
  readonly rowOf: (summary: CardSummary) => ReactNode;
  readonly extraRows?: ReactNode;
}) {
  if (cards.length === 0 && extraRows === undefined) {
    return <p className="muted dashboard-nothing">{nothing}</p>;
  }
  return (
    <ul className="dashboard-list">
      {cards.map((summary) => (
        <li key={summary.card.id} className="dashboard-row">
          {rowOf(summary)}
        </li>
      ))}
      {extraRows}
    </ul>
  );
}

function LastMessage({ message }: { readonly message: string | null }) {
  return message === null ? null : <p className="dashboard-message">{message}</p>;
}

interface SessionWithoutCardRowsProps {
  readonly group: GroupName;
  readonly sessions: readonly SessionSummary[];
  readonly pending: boolean;
  readonly onOpen: (summary: SessionSummary) => void;
}

function SessionWithoutCardRows({ group, sessions, pending, onOpen }: SessionWithoutCardRowsProps) {
  return (
    <>
      {sessions.map((summary) => {
        const title = sessionTitleOf(summary);
        return (
          <li key={summary.session.id} className="dashboard-row">
            <SessionIndicator group={group} />
            <span className="dashboard-card-title">{title}</span>
            <span className="dashboard-aside">{summary.projectName}</span>
            <button
              type="button"
              className="dashboard-open"
              aria-label={`Open ${title}`}
              disabled={pending}
              onClick={() => {
                onOpen(summary);
              }}
            >
              Open
            </button>
            <LastMessage
              message={
                group === 'needs-you' ? questionOf(summary.session) : summary.session.lastMessage
              }
            />
          </li>
        );
      })}
    </>
  );
}

interface ProjectTileProps {
  readonly project: Project;
  readonly cards: readonly CardSummary[];
  readonly waitingSessionCount: number;
  readonly onShow: () => void;
}

function groupCountsOf(
  cards: readonly CardSummary[],
  waitingSessionCount: number,
): readonly string[] {
  return groupOrder
    .map((name): readonly [GroupName, number] => [
      name,
      cards.filter((summary) => groupOf(summary) === name).length +
        (name === 'needs-you' ? waitingSessionCount : 0),
    ])
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${String(count)} ${groupCountLabels[name]}`);
}

function ProjectTile({ project, cards, waitingSessionCount, onShow }: ProjectTileProps) {
  const counts = groupCountsOf(cards, waitingSessionCount);
  const doneSteps = cards.reduce((total, summary) => total + summary.doneCount, 0);
  const allSteps = cards.reduce((total, summary) => total + summary.itemCount, 0);
  return (
    <button type="button" className="project-tile" title={project.path} onClick={onShow}>
      <span className="project-tile-name">{project.name}</span>
      <span className="project-tile-counts">
        {counts.length === 0 ? 'No cards' : counts.join(' · ')}
      </span>
      {allSteps > 0 && (
        <span className="project-tile-progress">{`${String(doneSteps)}/${String(allSteps)} steps`}</span>
      )}
    </button>
  );
}

const highUsagePercent = 80;

interface UsageBarProps {
  readonly label: string;
  readonly window: UsageWindow;
  readonly resetText: string;
}

function UsageBar({ label, window, resetText }: UsageBarProps) {
  return (
    <div className="usage-bar">
      <span>{label}</span>
      <meter
        className="usage-bar-meter"
        aria-label={label}
        min={0}
        max={100}
        high={highUsagePercent}
        value={window.usedPercent}
      />
      <span>{wholePercent(window.usedPercent)}</span>
      <span className="usage-bar-reset">{resetText}</span>
    </div>
  );
}

function UsageBars({ usage, now }: { readonly usage: UsageSnapshot | null; readonly now: number }) {
  if (usage === null || (usage.fiveHour === null && usage.sevenDay === null)) {
    return (
      <p className="muted dashboard-nothing">
        No usage reported yet. It appears once the status line runs `trk statusline`.
      </p>
    );
  }
  const stale = usageIsStale(usage, now);
  return (
    <div className={`usage-bars${stale ? ' usage-stale' : ''}`}>
      {usage.fiveHour !== null && (
        <UsageBar
          label="5-hour window"
          window={usage.fiveHour}
          resetText={`resets at ${clockTime(usage.fiveHour.resetsAt)}`}
        />
      )}
      {usage.sevenDay !== null && (
        <UsageBar
          label="7-day window"
          window={usage.sevenDay}
          resetText={`resets ${dateTime(usage.sevenDay.resetsAt)}`}
        />
      )}
      {stale && <p className="dashboard-nothing">{`as of ${clockTime(usage.observedAt)}`}</p>}
    </div>
  );
}

export interface DashboardViewProps {
  readonly usage: UsageSnapshot | null;
  readonly cards: readonly CardSummary[] | null;
  readonly sessions: readonly SessionSummary[] | null;
  readonly projects: readonly Project[] | null;
  readonly onOpenCard: (cardId: number) => void;
  readonly onShowProject: (projectId: number) => void;
}

export function DashboardView({
  usage,
  cards,
  sessions,
  projects,
  onOpenCard,
  onShowProject,
}: DashboardViewProps) {
  const now = useMinuteClock();
  const openingSession = useAction();
  if (cards === null) {
    return (
      <div className="view-page">
        <h1 className="view-title">Dashboard</h1>
        <p role="status" className="muted">
          Loading…
        </p>
      </div>
    );
  }
  const groups = groupCards(cards);
  const waitingSessions = waitingSessionsWithoutCard(sessions ?? []);
  const readySessions = readySessionsWithoutCard(sessions ?? []);
  const openSession = (summary: SessionSummary) => {
    openingSession.perform(async () => {
      onOpenCard(await ensureCardOfSession(summary));
    });
  };
  const cardsIn = (name: GroupName) => groups.find((group) => group.name === name)?.cards ?? [];
  const titleButton = (summary: CardSummary) => (
    <button
      type="button"
      className="dashboard-card-title"
      onClick={() => {
        onOpenCard(summary.card.id);
      }}
    >
      {summary.card.title}
    </button>
  );
  return (
    <div className="view-page dashboard">
      <h1 className="view-title">Dashboard</h1>
      <DashboardSection id="needs-you" title="Needs you">
        <CardsOrNothing
          cards={cardsIn('needs-you')}
          nothing="Nothing needs you."
          {...(waitingSessions.length === 0
            ? {}
            : {
                extraRows: (
                  <SessionWithoutCardRows
                    group="needs-you"
                    sessions={waitingSessions}
                    pending={openingSession.pending}
                    onOpen={openSession}
                  />
                ),
              })}
          rowOf={(summary) => (
            <>
              <SessionIndicator group="needs-you" />
              <span className="dashboard-card-title">{summary.card.title}</span>
              <span className="dashboard-aside">{summary.projectName}</span>
              <button
                type="button"
                className="dashboard-open"
                aria-label={`Open ${summary.card.title}`}
                onClick={() => {
                  onOpenCard(summary.card.id);
                }}
              >
                Open
              </button>
              <LastMessage
                message={summary.latestSession === null ? null : questionOf(summary.latestSession)}
              />
            </>
          )}
        />
        {openingSession.error !== null && (
          <p role="alert" className="error">
            {openingSession.error}
          </p>
        )}
      </DashboardSection>
      <DashboardSection id="working" title="Working now">
        <CardsOrNothing
          cards={[...cardsIn('working'), ...cardsIn('paused')]}
          nothing="No session is working."
          rowOf={(summary) => {
            const session = summary.latestSession;
            const paused = session?.state === 'paused';
            return (
              <>
                <SessionIndicator group={paused ? 'paused' : 'working'} />
                {titleButton(summary)}
                <span className="dashboard-aside">{summary.projectName}</span>
                <span className="dashboard-aside dashboard-time">
                  {paused
                    ? pausedTextOf(session)
                    : timeSince(session?.lastActivityAt ?? summary.card.updatedAt, now)}
                </span>
              </>
            );
          }}
        />
      </DashboardSection>
      <DashboardSection id="ready" title="Ready">
        <CardsOrNothing
          cards={cardsIn('ready')}
          nothing="No session has finished a turn."
          {...(readySessions.length === 0
            ? {}
            : {
                extraRows: (
                  <SessionWithoutCardRows
                    group="ready"
                    sessions={readySessions}
                    pending={openingSession.pending}
                    onOpen={openSession}
                  />
                ),
              })}
          rowOf={(summary) => (
            <>
              <SessionIndicator group="ready" />
              <span className="dashboard-card-title">{summary.card.title}</span>
              <span className="dashboard-aside">{summary.projectName}</span>
              <span className="dashboard-aside dashboard-time">
                {timeSince(summary.latestSession?.lastActivityAt ?? summary.card.updatedAt, now)}
              </span>
              <button
                type="button"
                className="dashboard-open"
                aria-label={`Open ${summary.card.title}`}
                onClick={() => {
                  onOpenCard(summary.card.id);
                }}
              >
                Open
              </button>
              <LastMessage message={summary.latestSession?.lastMessage ?? null} />
            </>
          )}
        />
      </DashboardSection>
      <DashboardSection id="usage" title="Usage">
        <UsageBars usage={usage} now={now} />
      </DashboardSection>
      <DashboardSection id="projects" title="Projects">
        {projects === null && (
          <p role="status" className="muted dashboard-nothing">
            Loading…
          </p>
        )}
        {projects?.length === 0 && (
          <p className="muted dashboard-nothing">No projects yet. Add one in Settings.</p>
        )}
        {projects !== null && projects.length > 0 && (
          <div className="project-tiles">
            {projects.map((project) => (
              <ProjectTile
                key={project.id}
                project={project}
                cards={cards.filter((summary) => summary.card.projectId === project.id)}
                waitingSessionCount={
                  waitingSessions.filter((summary) => summary.session.projectId === project.id)
                    .length
                }
                onShow={() => {
                  onShowProject(project.id);
                }}
              />
            ))}
          </div>
        )}
      </DashboardSection>
      <DashboardSection id="done" title="Recently done">
        <CardsOrNothing
          cards={cardsIn('done').slice(0, recentlyDoneLimit)}
          nothing="Nothing done yet."
          rowOf={(summary) => (
            <>
              <SessionIndicator group="done" />
              {titleButton(summary)}
              <span className="dashboard-aside">{summary.projectName}</span>
            </>
          )}
        />
      </DashboardSection>
    </div>
  );
}
