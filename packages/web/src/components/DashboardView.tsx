import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import { type ReactNode, useEffect, useState } from 'react';
import { useAction } from '../api/use-action.ts';
import { timeSince } from '../time.ts';
import { waitingSessionsWithoutCard } from '../workbench/attention.ts';
import { type GroupName, groupCards, groupOf, groupOrder } from '../workbench/groups.ts';
import { ensureCardOfSession, sessionTitleOf } from '../workbench/session-list.ts';
import { SessionIndicator } from './SessionIndicator.tsx';

const recentlyDoneLimit = 5;

const groupCountLabels: Readonly<Record<GroupName, string>> = {
  'needs-you': 'need you',
  working: 'working',
  idle: 'idle',
  backlog: 'backlog',
  done: 'done',
};
const clockTick = 60_000;

function useMinuteClock(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, clockTick);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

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

interface WaitingSessionRowsProps {
  readonly sessions: readonly SessionSummary[];
  readonly pending: boolean;
  readonly onOpen: (summary: SessionSummary) => void;
}

function WaitingSessionRows({ sessions, pending, onOpen }: WaitingSessionRowsProps) {
  return (
    <>
      {sessions.map((summary) => {
        const title = sessionTitleOf(summary);
        return (
          <li key={summary.session.id} className="dashboard-row">
            <SessionIndicator group="needs-you" />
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
            <LastMessage message={summary.session.lastMessage} />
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

export interface DashboardViewProps {
  readonly cards: readonly CardSummary[] | null;
  readonly sessions: readonly SessionSummary[] | null;
  readonly projects: readonly Project[] | null;
  readonly onOpenCard: (cardId: number) => void;
  readonly onShowProject: (projectId: number) => void;
}

export function DashboardView({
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
                  <WaitingSessionRows
                    sessions={waitingSessions}
                    pending={openingSession.pending}
                    onOpen={(summary) => {
                      openingSession.perform(async () => {
                        onOpenCard(await ensureCardOfSession(summary));
                      });
                    }}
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
              <LastMessage message={summary.latestSession?.lastMessage ?? null} />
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
          cards={cardsIn('working')}
          nothing="No session is working."
          rowOf={(summary) => (
            <>
              <SessionIndicator group="working" />
              {titleButton(summary)}
              <span className="dashboard-aside">{summary.projectName}</span>
              <span className="dashboard-aside dashboard-time">
                {timeSince(summary.latestSession?.lastActivityAt ?? summary.card.updatedAt, now)}
              </span>
            </>
          )}
        />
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
