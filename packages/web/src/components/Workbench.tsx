import type { CardSummary, Project } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { listCards, listProjects } from '../api/client.ts';
import { type Live, useLive } from '../api/use-live.ts';
import { pageTitle, waitingCards } from '../workbench/attention.ts';
import { groupOf } from '../workbench/groups.ts';
import { readStored, writeStored } from '../workbench/stored.ts';
import { useTabs } from '../workbench/use-tabs.ts';
import { CardPanel } from './CardPanel.tsx';
import { Sidebar } from './Sidebar.tsx';
import { StatusBar } from './StatusBar.tsx';

const projectKey = 'tracker.project';

const shortcuts: readonly { readonly keys: string; readonly action: string }[] = [
  { keys: 'Ctrl+K', action: 'Command palette' },
  { keys: 'Ctrl+B', action: 'Toggle sidebar' },
  { keys: 'Alt+W', action: 'Close tab' },
  { keys: 'Alt+1…9', action: 'Go to tab' },
  { keys: 'Alt+N', action: 'Next card that needs you' },
];

function storedProjectId(): number | null {
  const stored = Number(readStored(projectKey) ?? '');
  return Number.isInteger(stored) && stored > 0 ? stored : null;
}

function useLastReady<T>(live: Live<T>): T | null {
  const [lastReady, setLastReady] = useState<T | null>(null);
  if (live.status === 'ready' && live.value !== lastReady) setLastReady(live.value);
  return live.status === 'ready' ? live.value : lastReady;
}

interface EmptyEditorProps {
  readonly firstWaitingCardId: number | null;
  readonly onOpen: (cardId: number) => void;
}

function EmptyEditor({ firstWaitingCardId, onOpen }: EmptyEditorProps) {
  return (
    <div className="editor-empty">
      <dl className="shortcut-list">
        {shortcuts.map((shortcut) => (
          <div key={shortcut.keys}>
            <dt>
              <kbd>{shortcut.keys}</kbd>
            </dt>
            <dd>{shortcut.action}</dd>
          </div>
        ))}
      </dl>
      {firstWaitingCardId !== null && (
        <button
          type="button"
          onClick={() => {
            onOpen(firstWaitingCardId);
          }}
        >
          Open next that needs you
        </button>
      )}
    </div>
  );
}

export function Workbench() {
  const [projectId, setProjectId] = useState(storedProjectId);
  const { tabs, openCard, closeCard, activateIndex } = useTabs();
  const cardsLive = useLive('cards:all', () => listCards(null));
  const projectsLive = useLive('projects', listProjects);
  const allCards: readonly CardSummary[] = useLastReady(cardsLive) ?? [];
  const projects: readonly Project[] | null = useLastReady(projectsLive);
  const waiting = waitingCards(allCards);
  const workingCount = allCards.filter((summary) => groupOf(summary) === 'working').length;
  const filterProjectId =
    projects === null || projects.some((project) => project.id === projectId) ? projectId : null;
  const shownCards =
    filterProjectId === null
      ? allCards
      : allCards.filter((summary) => summary.card.projectId === filterProjectId);
  const titleOf = (cardId: number) =>
    allCards.find((summary) => summary.card.id === cardId)?.card.title ?? `#${String(cardId)}`;
  useEffect(() => {
    document.title = pageTitle(waiting.length);
  }, [waiting.length]);
  const chooseProject = (next: number | null) => {
    setProjectId(next);
    writeStored(projectKey, next === null ? '' : String(next));
  };
  const firstWaitingCardId = waiting[0]?.card.id ?? null;
  const { active } = tabs;
  return (
    <div className="workbench">
      <Sidebar
        cards={shownCards}
        activeCardId={active}
        showProjectNames={filterProjectId === null}
        onOpen={openCard}
        projects={projects}
        preferredProjectId={filterProjectId}
        onCreated={openCard}
      />
      <main className="editor">
        {tabs.open.length > 0 && (
          <nav className="tab-strip" aria-label="Open cards">
            {tabs.open.map((cardId, index) => (
              <span
                key={cardId}
                className={cardId === active ? 'editor-tab editor-tab-active' : 'editor-tab'}
              >
                <button
                  type="button"
                  className="editor-tab-title"
                  aria-current={cardId === active ? 'true' : undefined}
                  onClick={() => {
                    activateIndex(index);
                  }}
                >
                  {titleOf(cardId)}
                </button>
                <button
                  type="button"
                  className="editor-tab-close"
                  aria-label={`Close ${titleOf(cardId)}`}
                  onClick={() => {
                    closeCard(cardId);
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </nav>
        )}
        {active === null ? (
          <EmptyEditor firstWaitingCardId={firstWaitingCardId} onOpen={openCard} />
        ) : (
          <div className="editor-body">
            <CardPanel
              key={active}
              cardId={active}
              onClose={() => {
                closeCard(active);
              }}
            />
          </div>
        )}
      </main>
      <StatusBar
        waitingCount={waiting.length}
        workingCount={workingCount}
        onOpenWaiting={() => {
          if (firstWaitingCardId !== null) openCard(firstWaitingCardId);
        }}
        connection={cardsLive.status === 'ready' ? projectsLive : cardsLive}
        projects={projects ?? []}
        projectId={filterProjectId}
        onProjectChange={chooseProject}
      />
    </div>
  );
}
