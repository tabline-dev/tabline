import type { CardSummary, Project } from '@tracker/core/types';
import { type Ref, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { listCards, listProjects } from '../api/client.ts';
import { type Live, useLive } from '../api/use-live.ts';
import { nextWaitingCardId, pageTitle, waitingCards } from '../workbench/attention.ts';
import { cardsToAutoOpen } from '../workbench/auto-tabs.ts';
import { groupOf } from '../workbench/groups.ts';
import { focusContextOf, type Shortcut, shortcutOf } from '../workbench/shortcuts.ts';
import { readStored, writeStored } from '../workbench/stored.ts';
import { useTabs } from '../workbench/use-tabs.ts';
import { CardEditor } from './CardEditor.tsx';
import { CardPicker } from './CardPicker.tsx';
import { type EditorTab, EditorTabs, editorTabId } from './EditorTabs.tsx';
import { StatusBar } from './StatusBar.tsx';

const projectKey = 'tracker.project';
const editorPanelId = 'card-editor';

const shortcuts: readonly { readonly keys: string; readonly action: string }[] = [
  { keys: 'Ctrl+K', action: 'Open a card' },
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
      <p className="editor-empty-hint">
        Open a card with <kbd>+</kbd> or <kbd>Ctrl+K</kbd>. Cards whose sessions start or need you
        open by themselves.
      </p>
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

function useTabsFollowingSessions(
  allCards: readonly CardSummary[] | null,
  projectId: number | null,
  hadStoredTabs: boolean,
  openTabs: (cardIds: readonly number[]) => void,
): void {
  const previousCards = useRef<readonly CardSummary[] | null>(null);
  const openTabsOnce = useEffectEvent(openTabs);
  useEffect(() => {
    if (allCards === null || allCards === previousCards.current) return;
    const cardIds = cardsToAutoOpen(previousCards.current, allCards, projectId, hadStoredTabs);
    previousCards.current = allCards;
    if (cardIds.length > 0) openTabsOnce(cardIds);
  }, [allCards, projectId, hadStoredTabs]);
}

export function Workbench() {
  const [projectId, setProjectId] = useState(storedProjectId);
  const { tabs, hadStoredTabs, openCard, addCard, closeCard } = useTabs();
  const cardsLive = useLive('cards:all', () => listCards(null));
  const projectsLive = useLive('projects', listProjects);
  const loadedCards: readonly CardSummary[] | null = useLastReady(cardsLive);
  const allCards = loadedCards ?? [];
  const projects: readonly Project[] | null = useLastReady(projectsLive);
  const waiting = waitingCards(allCards);
  const workingCount = allCards.filter((summary) => groupOf(summary) === 'working').length;
  const filterProjectId =
    projects === null || projects.some((project) => project.id === projectId) ? projectId : null;
  const [editorTakesFocus, setEditorTakesFocus] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const tabFocusPending = useRef(false);
  const tabStrip = useRef<HTMLDivElement>(null);
  const emptyEditor = useRef<HTMLElement>(null);
  const { active } = tabs;
  useTabsFollowingSessions(loadedCards, filterProjectId, hadStoredTabs, (cardIds) => {
    if (active === null) setEditorTakesFocus(false);
    for (const cardId of cardIds) addCard(cardId);
  });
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
  useEffect(() => {
    if (!tabFocusPending.current) return;
    tabFocusPending.current = false;
    focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
  });
  const openInEditor = (cardId: number) => {
    setEditorTakesFocus(true);
    setPickerOpen(false);
    openCard(cardId);
  };
  const closeFromTab = (cardId: number) => {
    tabFocusPending.current = true;
    setEditorTakesFocus(false);
    closeCard(cardId);
  };
  const openPicker = () => {
    setPickerOpen(true);
  };
  useShortcuts((shortcut) => {
    switch (shortcut.kind) {
      case 'card-picker':
        openPicker();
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
  return (
    <div className="workbench">
      <main className="editor">
        <h1 className="visually-hidden">tracker</h1>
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
          onOpenPicker={openPicker}
        />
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
        onOpenPicker={openPicker}
      />
      {pickerOpen && (
        <CardPicker
          cards={loadedCards}
          projects={projects}
          projectId={filterProjectId}
          onOpenCard={openInEditor}
          onProjectChange={chooseProject}
          onClose={() => {
            setPickerOpen(false);
          }}
        />
      )}
    </div>
  );
}
