import type { CardSummary, Project } from '@tracker/core/types';
import { type Ref, useEffect, useRef, useState } from 'react';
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
  readonly ref: Ref<HTMLElement>;
}

function EmptyEditor({ firstWaitingCardId, onOpen, ref }: EmptyEditorProps) {
  return (
    <section className="editor-empty" aria-label="No card open" tabIndex={-1} ref={ref}>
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
    </section>
  );
}

export function Workbench() {
  const [projectId, setProjectId] = useState(storedProjectId);
  const { tabs, openCard, closeCard, activateIndex } = useTabs();
  const cardsLive = useLive('cards:all', () => listCards(null));
  const projectsLive = useLive('projects', listProjects);
  const loadedCards: readonly CardSummary[] | null = useLastReady(cardsLive);
  const allCards = loadedCards ?? [];
  const projects: readonly Project[] | null = useLastReady(projectsLive);
  const waiting = waitingCards(allCards);
  const workingCount = allCards.filter((summary) => groupOf(summary) === 'working').length;
  const filterProjectId =
    projects === null || projects.some((project) => project.id === projectId) ? projectId : null;
  const shownCards =
    loadedCards === null || filterProjectId === null
      ? loadedCards
      : loadedCards.filter((summary) => summary.card.projectId === filterProjectId);
  const [editorTakesFocus, setEditorTakesFocus] = useState(true);
  const tabFocusPending = useRef(false);
  const tabStrip = useRef<HTMLElement>(null);
  const emptyEditor = useRef<HTMLElement>(null);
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
  useEffect(() => {
    if (!tabFocusPending.current) return;
    tabFocusPending.current = false;
    const activeTab = tabStrip.current?.querySelector<HTMLElement>('[aria-current="true"]');
    (activeTab ?? emptyEditor.current)?.focus();
  });
  const openInEditor = (cardId: number) => {
    setEditorTakesFocus(true);
    openCard(cardId);
  };
  const closeFromTab = (cardId: number) => {
    tabFocusPending.current = true;
    setEditorTakesFocus(false);
    closeCard(cardId);
  };
  return (
    <div className="workbench">
      <Sidebar
        cards={shownCards}
        activeCardId={active}
        showProjectNames={filterProjectId === null}
        onOpen={openInEditor}
        projects={projects}
        preferredProjectId={filterProjectId}
        onCreated={openInEditor}
      />
      <main className="editor">
        {tabs.open.length > 0 && (
          <nav className="tab-strip" aria-label="Open cards" ref={tabStrip}>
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
                    setEditorTakesFocus(false);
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
                    closeFromTab(cardId);
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </nav>
        )}
        {active === null ? (
          <EmptyEditor
            ref={emptyEditor}
            firstWaitingCardId={firstWaitingCardId}
            onOpen={openInEditor}
          />
        ) : (
          <div className="editor-body">
            <CardPanel
              key={active}
              cardId={active}
              focusOnLoad={editorTakesFocus}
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
          if (firstWaitingCardId !== null) openInEditor(firstWaitingCardId);
        }}
        connection={cardsLive.status === 'ready' ? projectsLive : cardsLive}
        projects={projects ?? []}
        projectId={filterProjectId}
        onProjectChange={chooseProject}
      />
    </div>
  );
}
