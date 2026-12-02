import type { CardSummary, Project } from '@tracker/core/types';
import { type CSSProperties, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { listCards, listProjects } from '../api/client.ts';
import { type Live, useLive } from '../api/use-live.ts';
import { nextWaitingCardId, pageTitle, waitingCards } from '../workbench/attention.ts';
import { groupOf } from '../workbench/groups.ts';
import { focusContextOf, type Shortcut, shortcutOf } from '../workbench/shortcuts.ts';
import { readStored, writeStored } from '../workbench/stored.ts';
import { sidebarWidths, useSidebar } from '../workbench/use-sidebar.ts';
import { useTabs } from '../workbench/use-tabs.ts';
import { CardEditor } from './CardEditor.tsx';
import { type EditorTab, EditorTabs, editorTabId } from './EditorTabs.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Splitter } from './Splitter.tsx';
import { StatusBar } from './StatusBar.tsx';

const projectKey = 'tracker.project';
const editorPanelId = 'card-editor';
const sidebarId = 'sidebar';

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

function focusActiveTabOrEditor(tabStrip: HTMLElement | null, emptyEditor: HTMLElement | null) {
  const activeTab = tabStrip?.querySelector<HTMLElement>('[aria-selected="true"]');
  (activeTab ?? emptyEditor)?.focus();
}

function useShortcuts(run: (shortcut: Shortcut) => boolean): void {
  const runner = useRef(run);
  useLayoutEffect(() => {
    runner.current = run;
  });
  useEffect(() => {
    const runRecognised = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const shortcut = shortcutOf(event, focusContextOf(target));
      if (shortcut === null || !runner.current(shortcut)) return;
      event.preventDefault();
    };
    window.addEventListener('keydown', runRecognised, true);
    return () => {
      window.removeEventListener('keydown', runRecognised, true);
    };
  }, []);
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
  const { tabs, openCard, closeCard } = useTabs();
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
  const tabStrip = useRef<HTMLDivElement>(null);
  const emptyEditor = useRef<HTMLElement>(null);
  const workbench = useRef<HTMLDivElement>(null);
  const sidebarElement = useRef<HTMLElement>(null);
  const sidebar = useSidebar();
  const cardsButton = useRef<HTMLButtonElement>(null);
  const sidebarFocusPending = useRef<'first-row' | 'cards-button' | null>(null);
  const editorTabOf = (cardId: number): EditorTab => {
    const summary = allCards.find((candidate) => candidate.card.id === cardId);
    if (summary === undefined) {
      return {
        cardId,
        title: loadedCards === null ? null : `#${String(cardId)}`,
        projectName: null,
        group: null,
      };
    }
    return {
      cardId,
      title: summary.card.title,
      projectName: summary.projectName,
      group: groupOf(summary),
    };
  };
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
    focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
  });
  useEffect(() => {
    const target = sidebarFocusPending.current;
    if (target === null) return;
    sidebarFocusPending.current = null;
    if (target === 'cards-button') {
      cardsButton.current?.focus();
      return;
    }
    const sidebarRoot = sidebarElement.current;
    const firstRow =
      sidebarRoot?.querySelector<HTMLElement>('.row') ??
      sidebarRoot?.querySelector<HTMLElement>('button');
    firstRow?.focus();
  });
  const sidebarWasNarrow = useRef(sidebar.narrow);
  useEffect(() => {
    if (sidebarWasNarrow.current === sidebar.narrow) return;
    sidebarWasNarrow.current = sidebar.narrow;
    const sidebarRoot = sidebarElement.current;
    const focused = document.activeElement;
    if (sidebarRoot?.hidden !== true) return;
    if (focused !== null && focused !== document.body && !sidebarRoot.contains(focused)) return;
    focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
  }, [sidebar.narrow]);
  const openInEditor = (cardId: number) => {
    setEditorTakesFocus(true);
    sidebar.closeOverlay();
    openCard(cardId);
  };
  const closeFromTab = (cardId: number) => {
    tabFocusPending.current = true;
    setEditorTakesFocus(false);
    closeCard(cardId);
  };
  const toggleSidebar = () => {
    if (sidebar.narrow) {
      sidebarFocusPending.current = sidebar.placement === 'overlay' ? 'cards-button' : 'first-row';
    } else if (sidebarElement.current?.contains(document.activeElement) === true) {
      tabFocusPending.current = true;
    }
    sidebar.toggle();
  };
  const dismissOverlay = () => {
    sidebarFocusPending.current = 'cards-button';
    sidebar.closeOverlay();
  };
  const openPalette = () => undefined;
  useShortcuts((shortcut) => {
    switch (shortcut.kind) {
      case 'palette':
        openPalette();
        return true;
      case 'toggle-sidebar':
        toggleSidebar();
        return true;
      case 'close-tab':
        if (active === null) return false;
        closeFromTab(active);
        return true;
      case 'tab': {
        const cardId = tabs.open[shortcut.index];
        if (cardId === undefined) return false;
        openInEditor(cardId);
        return true;
      }
      case 'next-waiting': {
        const cardId = nextWaitingCardId(waiting, active);
        if (cardId === null) return false;
        openInEditor(cardId);
        return true;
      }
    }
  });
  const sidebarWidth = { '--sidebar-width': `${String(sidebar.width)}px` } as CSSProperties;
  return (
    <div
      ref={workbench}
      className={`workbench workbench-sidebar-${sidebar.placement}`}
      style={sidebarWidth}
    >
      <Sidebar
        id={sidebarId}
        hidden={sidebar.placement === 'hidden'}
        ref={sidebarElement}
        onDismiss={sidebar.placement === 'overlay' ? dismissOverlay : null}
        cards={shownCards}
        activeCardId={active}
        showProjectNames={filterProjectId === null}
        onOpen={openInEditor}
        projects={projects}
        preferredProjectId={filterProjectId}
        onCreated={openInEditor}
      />
      {sidebar.placement === 'overlay' && (
        <div className="sidebar-backdrop" aria-hidden="true" onClick={dismissOverlay} />
      )}
      {sidebar.placement === 'docked' && (
        <Splitter
          orientation="vertical"
          label="Resize sidebar"
          value={sidebar.width}
          min={sidebarWidths.min}
          max={sidebarWidths.max}
          step={sidebarWidths.step}
          toValue={(pointer) => pointer.x - (workbench.current?.getBoundingClientRect().left ?? 0)}
          onChange={sidebar.resize}
          onCommit={sidebar.commitWidth}
          onReset={() => {
            sidebar.commitWidth(sidebarWidths.initial);
          }}
        />
      )}
      <main className="editor" inert={sidebar.placement === 'overlay'}>
        <h1 className="visually-hidden">tracker</h1>
        {tabs.open.length > 0 && (
          <EditorTabs
            ref={tabStrip}
            tabs={tabs.open.map(editorTabOf)}
            activeCardId={active}
            panelId={editorPanelId}
            onActivate={(cardId) => {
              setEditorTakesFocus(false);
              openCard(cardId);
            }}
            onClose={closeFromTab}
          />
        )}
        {active === null ? (
          <EmptyEditor
            ref={emptyEditor}
            firstWaitingCardId={firstWaitingCardId}
            onOpen={openInEditor}
          />
        ) : (
          <div
            className="editor-body"
            role="tabpanel"
            id={editorPanelId}
            aria-labelledby={editorTabId(active)}
          >
            <CardEditor
              key={active}
              cardId={active}
              focusOnLoad={editorTakesFocus}
              onMissing={() => {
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
        onOpenPalette={openPalette}
        sidebarToggleRef={cardsButton}
        sidebarToggle={
          sidebar.narrow
            ? {
                expanded: sidebar.placement === 'overlay',
                controls: sidebarId,
                onToggle: toggleSidebar,
              }
            : null
        }
      />
    </div>
  );
}
