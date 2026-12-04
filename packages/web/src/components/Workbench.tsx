import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { getUsage, listCards, listProjects, listSessions } from '../api/client.ts';
import { type Live, useLive } from '../api/use-live.ts';
import {
  nextWaitingCardId,
  pageTitle,
  waitingCards,
  waitingSessionsWithoutCard,
} from '../workbench/attention.ts';
import { cardsToAutoOpen } from '../workbench/auto-tabs.ts';
import { groupOf } from '../workbench/groups.ts';
import { defaultFolderOf } from '../workbench/new-session.ts';
import { type PaneName, withEntryPane } from '../workbench/pane-layout.ts';
import { phonePanesSetting } from '../workbench/settings.ts';
import { focusContextOf, type Shortcut, shortcutOf } from '../workbench/shortcuts.ts';
import { readStored, writeStored } from '../workbench/stored.ts';
import { useNotifications } from '../workbench/use-notifications.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { startLoadingSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { useTabs } from '../workbench/use-tabs.ts';
import { useUserHome } from '../workbench/use-user-home.ts';
import { useView } from '../workbench/use-view.ts';
import { ActivityBar } from './ActivityBar.tsx';
import { CardPicker } from './CardPicker.tsx';
import { DashboardView } from './DashboardView.tsx';
import { type EditorTab, editorTabId } from './EditorTabs.tsx';
import { RefusalToast } from './RefusalToast.tsx';
import { SessionPicker } from './SessionPicker.tsx';
import { SessionsView } from './SessionsView.tsx';
import { SettingsView } from './SettingsView.tsx';
import { StatusBar } from './StatusBar.tsx';

const projectKey = 'tracker.project';

function openSessionSettingsOfTab(cardId: number): boolean {
  const gear = document
    .getElementById(editorTabId(cardId))
    ?.parentElement?.querySelector<HTMLButtonElement>('.session-settings-toggle');
  if (gear === null || gear === undefined) return false;
  gear.click();
  return true;
}

interface SessionListRequest {
  readonly highlightedSessionId: string | null;
}

function storedProjectId(): number | null {
  const stored = Number(readStored(projectKey) ?? '');
  return Number.isInteger(stored) && stored > 0 ? stored : null;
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
  useEffect(startLoadingSystemTerminalTheme, []);
  const [projectId, setProjectId] = useState(storedProjectId);
  const [view, setView] = useView();
  const phone = usePhoneScreen();
  const { tabs, hadStoredTabs, openedByUser, openCard, addCard, closeCard, moveCard } =
    useTabs(view);
  const cardsLive = useLive('cards:all', () => listCards(null));
  const projectsLive = useLive('projects', listProjects);
  const sessionsLive = useLive('sessions', listSessions);
  const userHome = useUserHome();
  const usage = useLastReady(useLive('usage', getUsage));
  const loadedCards: readonly CardSummary[] | null = useLastReady(cardsLive);
  const allCards = loadedCards ?? [];
  const projects: readonly Project[] | null = useLastReady(projectsLive);
  const loadedSessions: readonly SessionSummary[] | null = useLastReady(sessionsLive);
  const waiting = waitingCards(allCards);
  const waitingWithoutCard = waitingSessionsWithoutCard(loadedSessions ?? []);
  const needYouCount = waiting.length + waitingWithoutCard.length;
  const workingCount = allCards.filter((summary) => groupOf(summary) === 'working').length;
  const pausedCount = allCards.filter((summary) => groupOf(summary) === 'paused').length;
  const filterProjectId =
    projects === null || projects.some((project) => project.id === projectId) ? projectId : null;
  const [editorTakesFocus, setEditorTakesFocus] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sessionListRequest, setSessionListRequest] = useState<SessionListRequest | null>(null);
  const [tabFocusRequest, setTabFocusRequest] = useState(0);
  const [sessionRefusal, setSessionRefusal] = useState<string | null>(null);
  const dismissSessionRefusal = useCallback(() => {
    setSessionRefusal(null);
  }, []);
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
        summary: null,
      };
    }
    return {
      cardId,
      title: summary.card.title,
      projectName: summary.projectName,
      group: groupOf(summary),
      summary,
    };
  };
  useEffect(() => {
    document.title = pageTitle(needYouCount);
  }, [needYouCount]);
  const chooseProject = (next: number | null) => {
    setProjectId(next);
    writeStored(projectKey, next === null ? '' : String(next));
  };
  const firstWaitingCardId = waiting[0]?.card.id ?? null;
  const openInEditor = (cardId: number, firstPaneOnPhone: PaneName | null = null) => {
    if (view !== 'sessions' && cardId === active) {
      setTabFocusRequest((request) => request + 1);
    }
    setView('sessions');
    setEditorTakesFocus(true);
    setPickerOpen(false);
    setSessionListRequest(null);
    if (phone && firstPaneOnPhone !== null) {
      phonePanesSetting.write(withEntryPane(phonePanesSetting.read(), cardId, firstPaneOnPhone));
    }
    openCard(cardId);
  };
  const openSessionList = (highlightedSessionId: string | null) => {
    setPickerOpen(false);
    setSessionListRequest({ highlightedSessionId });
  };
  const firstWaitingSessionId = waitingWithoutCard[0]?.session.id ?? null;
  const openWaiting = (cardId: number | null): boolean => {
    if (cardId !== null) {
      openInEditor(cardId, 'terminal');
      return true;
    }
    if (firstWaitingSessionId === null) return false;
    openSessionList(firstWaitingSessionId);
    return true;
  };
  const notifications = useNotifications(loadedCards, loadedSessions, {
    view,
    activeCardId: active,
    onOpenCard: (cardId) => {
      openInEditor(cardId, 'terminal');
    },
    onOpenSession: openSessionList,
  });
  const closeFromTab = (cardId: number) => {
    setTabFocusRequest((request) => request + 1);
    setEditorTakesFocus(false);
    closeCard(cardId);
  };
  const openPicker = () => {
    setSessionListRequest(null);
    setPickerOpen(true);
  };
  useShortcuts((shortcut) => {
    switch (shortcut.kind) {
      case 'card-picker':
        openPicker();
        return true;
      case 'close-tab':
        if (active === null || view !== 'sessions') return false;
        closeFromTab(active);
        return true;
      case 'session-settings':
        if (active === null || view !== 'sessions') return false;
        return openSessionSettingsOfTab(active);
      case 'tab': {
        const cardId = tabs.open[shortcut.index];
        if (cardId === undefined) return false;
        openInEditor(cardId);
        return true;
      }
      case 'next-waiting':
        return openWaiting(nextWaitingCardId(waiting, active));
      case 'move-tab': {
        if (active === null || view !== 'sessions') return false;
        const toIndex = tabs.open.indexOf(active) + shortcut.offset;
        if (toIndex < 0 || toIndex >= tabs.open.length) return false;
        moveCard(active, toIndex);
        return true;
      }
    }
  });
  return (
    <div className="workbench">
      <ActivityBar
        view={view}
        waitingCount={needYouCount}
        onSelect={setView}
        onOpenPicker={openPicker}
      />
      <SessionsView
        hidden={view !== 'sessions'}
        tabs={tabs}
        openedByUser={openedByUser}
        editorTabOf={editorTabOf}
        editorTakesFocus={editorTakesFocus}
        tabFocusRequest={tabFocusRequest}
        someoneWaits={needYouCount > 0}
        onOpenWaiting={() => {
          openWaiting(firstWaitingCardId);
        }}
        onActivate={(cardId) => {
          setEditorTakesFocus(false);
          openCard(cardId);
        }}
        onClose={closeFromTab}
        onMissing={closeCard}
        onAddSession={() => {
          openSessionList(null);
        }}
        onMove={moveCard}
        onSessionRefusal={setSessionRefusal}
      />
      {view === 'dashboard' && (
        <main className="view view-scroll">
          <DashboardView
            usage={usage}
            cards={loadedCards}
            sessions={loadedSessions}
            projects={projects}
            onOpenCard={(cardId) => {
              openInEditor(cardId, 'terminal');
            }}
            onShowProject={(shownProjectId) => {
              chooseProject(shownProjectId);
              setView('sessions');
            }}
          />
        </main>
      )}
      {view === 'settings' && (
        <main className="view view-scroll">
          <SettingsView
            projects={projects}
            notifications={{
              enabled: notifications.enabled,
              onToggle: notifications.toggle,
              unavailableReason: notifications.unavailableReason,
            }}
          />
        </main>
      )}
      <StatusBar
        waitingCount={needYouCount}
        workingCount={workingCount}
        pausedCount={pausedCount}
        usage={usage}
        onShowUsage={() => {
          setView('dashboard');
        }}
        onOpenWaiting={() => {
          openWaiting(firstWaitingCardId);
        }}
        connection={cardsLive.status === 'ready' ? projectsLive : cardsLive}
        projects={projects ?? []}
        projectId={filterProjectId}
        onProjectChange={chooseProject}
        onOpenPicker={openPicker}
        notifications={{
          enabled: notifications.enabled,
          unavailableReason: notifications.unavailableReason,
          onToggle: notifications.toggle,
        }}
      />
      {sessionListRequest !== null && (
        <SessionPicker
          sessions={loadedSessions}
          openCardIds={tabs.open}
          highlightedSessionId={sessionListRequest.highlightedSessionId}
          failure={sessionsLive.status === 'failed' ? sessionsLive.message : null}
          projects={projects}
          defaultFolder={defaultFolderOf(projects ?? [], filterProjectId, allCards)}
          userHome={userHome}
          onOpenCard={(cardId) => {
            openInEditor(cardId, 'terminal');
          }}
          onClose={() => {
            setSessionListRequest(null);
          }}
        />
      )}
      {pickerOpen && (
        <CardPicker
          cards={loadedCards}
          projects={projects}
          projectId={filterProjectId}
          onOpenCard={(cardId) => {
            openInEditor(cardId, 'card');
          }}
          onProjectChange={chooseProject}
          {...(notifications.unavailableReason === null
            ? { notifications: { enabled: notifications.enabled, onToggle: notifications.toggle } }
            : {})}
          onClose={() => {
            setPickerOpen(false);
          }}
        />
      )}
      {sessionRefusal !== null && (
        <RefusalToast message={sessionRefusal} onDismiss={dismissSessionRefusal} />
      )}
    </div>
  );
}
