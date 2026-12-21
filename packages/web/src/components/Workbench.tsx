import type { CardSummary, Project, SessionSummary, Space } from '@tracker/core/types';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import {
  getAccess,
  getUsage,
  listCards,
  listProjects,
  listSessions,
  listSpaces,
} from '../api/client.ts';
import { type Live, useLive } from '../api/use-live.ts';
import { useCardReport, useScreenReport } from '../api/use-screen-report.ts';
import { listenToLaunchNotices } from '../launch-notices.ts';
import {
  nextWaitingCardId,
  pageTitle,
  waitingCards,
  waitingSessionsWithoutCard,
} from '../workbench/attention.ts';
import { cardsToAutoOpen } from '../workbench/auto-tabs.ts';
import {
  allViews,
  DeviceAccessContext,
  OpensFilesContext,
  viewsAllowedBy,
} from '../workbench/device-access.ts';
import { explorerShownSetting } from '../workbench/explorer.ts';
import { agentsOf, groupOf } from '../workbench/groups.ts';
import { defaultFolderOf } from '../workbench/new-session.ts';
import { type PaneName, withEntryPane, withPhonePane } from '../workbench/pane-layout.ts';
import { phonePanesSetting } from '../workbench/settings.ts';
import { focusContextOf, type Shortcut, shortcutOf } from '../workbench/shortcuts.ts';
import {
  cardIsInSpace,
  cardsInSpace,
  chosenSpaceOf,
  projectsInSpace,
  sessionsInSpace,
  spaceSetting,
  spaceShowingCard,
} from '../workbench/spaces.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { spaceKeyOf } from '../workbench/tabs.ts';
import { useGuidedTour } from '../workbench/use-guided-tour.ts';
import { useNotifications } from '../workbench/use-notifications.ts';
import { useRelease } from '../workbench/use-release.ts';
import { useReleaseAnnouncement } from '../workbench/use-release-announcement.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { useSharedList } from '../workbench/use-shared-list.ts';
import { startLoadingSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { cardIdFromHash, useTabs } from '../workbench/use-tabs.ts';
import { useUserHome } from '../workbench/use-user-home.ts';
import { useView } from '../workbench/use-view.ts';
import { hashAfterChange, remoteHashOf, type ViewName } from '../workbench/view.ts';
import { ActivityBar } from './ActivityBar.tsx';
import { CardPicker } from './CardPicker.tsx';
import { type EditorTab, editorTabId } from './EditorTabs.tsx';
import { ProfileView } from './ProfileView.tsx';
import { RefusalToast } from './RefusalToast.tsx';
import { ReleaseNotesDialog } from './ReleaseNotesDialog.tsx';
import { RemoteView } from './RemoteView.tsx';
import { SessionPicker } from './SessionPicker.tsx';
import { SessionsView } from './SessionsView.tsx';
import { SettingsView } from './SettingsView.tsx';
import { SignOutDialog } from './SignOutDialog.tsx';
import { StatisticsQuestion } from './Statistics.tsx';
import { StatusBar } from './StatusBar.tsx';
import { GuidedTour, WelcomeDialog } from './Tour.tsx';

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
  hadStoredTabs: boolean,
  openTabs: (cardIds: readonly number[]) => void,
): void {
  const previousCards = useRef<readonly CardSummary[] | null>(null);
  const openTabsOnce = useEffectEvent(openTabs);
  useEffect(() => {
    if (allCards === null || allCards === previousCards.current) return;
    const cardIds = cardsToAutoOpen(previousCards.current, allCards, hadStoredTabs);
    previousCards.current = allCards;
    if (cardIds.length > 0) openTabsOnce(cardIds);
  }, [allCards, hadStoredTabs]);
}

function useAddressedCardOpening(placeIsKnown: boolean, open: (cardId: number) => void): void {
  const [cardIdOnLoad] = useState(() => cardIdFromHash(window.location.hash));
  const waitingCardId = useRef(cardIdOnLoad);
  const openNow = useEffectEvent(open);
  const placeIsKnownNow = useEffectEvent(() => placeIsKnown);
  useEffect(() => {
    const cardId = waitingCardId.current;
    if (!placeIsKnown || cardId === null) return;
    waitingCardId.current = null;
    openNow(cardId);
  }, [placeIsKnown]);
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      const cardId = cardIdFromHash(hashAfterChange(event));
      if (cardId === null) return;
      if (placeIsKnownNow()) openNow(cardId);
      else waitingCardId.current = cardId;
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
}

export function Workbench() {
  useEffect(startLoadingSystemTerminalTheme, []);
  const spaceId = useStoredSetting(spaceSetting);
  const [view, setView] = useView();
  const phone = usePhoneScreen();
  const access = useLastReady(useLive('access', getAccess));
  const permissions = access?.permissions ?? null;
  const isPairedDevice = access?.viewer === 'remote';
  const [signingOut, setSigningOut] = useState(false);
  const shownViews = viewsAllowedBy(permissions);
  const mayShow = (name: ViewName) => (permissions === null ? allViews : shownViews).includes(name);
  const viewIsRefused = !mayShow(view);
  useEffect(() => {
    if (viewIsRefused) setView('sessions');
  }, [viewIsRefused, setView]);
  const cardsLive = useLive('cards:all', () => listCards(null));
  const projectsLive = useLive('projects', listProjects);
  const sessionsLive = useLive('sessions', listSessions);
  const spaces: readonly Space[] | null = useLastReady(useLive('spaces', listSpaces));
  const userHome = useUserHome();
  const usage = useLastReady(useLive('usage', getUsage));
  const loadedCards: readonly CardSummary[] | null = useLastReady(cardsLive);
  const allCards = loadedCards ?? [];
  const projects: readonly Project[] | null = useLastReady(projectsLive);
  const loadedSessions: readonly SessionSummary[] | null = useLastReady(sessionsLive);
  const space = chosenSpaceOf(spaces, spaceId);
  const chosenSpaceIsGone = spaces !== null && spaceId !== null && space === null;
  useEffect(() => {
    if (chosenSpaceIsGone) spaceSetting.write(null);
  }, [chosenSpaceIsGone]);
  const knownProjects = projects ?? [];
  const summaryOfCard = (cardId: number) =>
    allCards.find((candidate) => candidate.card.id === cardId);
  const tabIsInChosenSpace = useCallback(
    (cardId: number): boolean => {
      if (spaceId === null) return true;
      if (spaces === null || projects === null || loadedCards === null) return false;
      const summary = loadedCards.find((candidate) => candidate.card.id === cardId);
      return summary === undefined || cardIsInSpace(summary, projects, space);
    },
    [spaceId, spaces, projects, loadedCards, space],
  );
  const placeIsKnown =
    loadedCards !== null && (spaceId === null || (spaces !== null && projects !== null));
  const {
    tabs,
    openCardIds,
    hadStoredTabs,
    openedByUser,
    openCard,
    addCard,
    closeCard,
    moveCard,
    keepSpaces,
  } = useTabs(view, {
    spaceKey: spaceKeyOf(spaceId),
    isShown: tabIsInChosenSpace,
    followsAddress: false,
  });
  useEffect(() => {
    if (spaces !== null) keepSpaces(spaces.map((known) => spaceKeyOf(known.id)));
  }, [spaces, keepSpaces]);
  const spaceCards = cardsInSpace(allCards, knownProjects, space);
  const loadedSpaceCards = loadedCards === null ? null : spaceCards;
  const sharedSpaceSessions = useSharedList(sessionsInSpace(loadedSessions ?? [], space));
  const spaceSessions = loadedSessions === null ? null : sharedSpaceSessions;
  const waiting = waitingCards(spaceCards);
  const waitingWithoutCard = waitingSessionsWithoutCard(spaceSessions ?? []);
  const needYouCount = waiting.length + waitingWithoutCard.length;
  const workingCount = spaceCards.filter((summary) => groupOf(summary) === 'working').length;
  const pausedCount = spaceCards.filter((summary) => groupOf(summary) === 'paused').length;
  const [editorTakesFocus, setEditorTakesFocus] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sessionListRequest, setSessionListRequest] = useState<SessionListRequest | null>(null);
  const [tabFocusRequest, setTabFocusRequest] = useState(0);
  const [sessionRefusal, setSessionRefusal] = useState<string | null>(null);
  const dismissSessionRefusal = useCallback(() => {
    setSessionRefusal(null);
  }, []);
  useEffect(() => listenToLaunchNotices(setSessionRefusal), []);
  const { active } = tabs;
  useCardReport(view === 'sessions' ? active : null);
  useScreenReport(view === 'profile' ? 'profile' : null);
  useTabsFollowingSessions(loadedCards, hadStoredTabs, (cardIds) => {
    if (active === null) setEditorTakesFocus(false);
    for (const cardId of cardIds) addCard(cardId);
  });
  const editorTabOf = (cardId: number): EditorTab => {
    const summary = summaryOfCard(cardId);
    if (summary === undefined) {
      return {
        cardId,
        title: loadedCards === null ? null : `#${String(cardId)}`,
        projectName: null,
        group: null,
        agents: 0,
        summary: null,
      };
    }
    return {
      cardId,
      title: summary.card.title,
      projectName: summary.projectName,
      group: groupOf(summary),
      agents: agentsOf(summary),
      summary,
    };
  };
  useEffect(() => {
    document.title = pageTitle(needYouCount);
  }, [needYouCount]);
  const chooseSpace = (next: number | null) => {
    spaceSetting.write(next);
  };
  const firstWaitingCardId = waiting[0]?.card.id ?? null;
  const spaceToShowCard = (cardId: number): number | null => {
    const summary = summaryOfCard(cardId);
    if (spaces === null || projects === null || summary === undefined) return spaceId;
    return spaceShowingCard(summary, projects, spaces, space);
  };
  const openInEditor = (cardId: number, firstPaneOnPhone: PaneName | null = null) => {
    const shownInSpace = spaceToShowCard(cardId);
    if (shownInSpace !== spaceId) chooseSpace(shownInSpace);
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
    openCard(cardId, spaceKeyOf(shownInSpace));
  };
  useAddressedCardOpening(placeIsKnown, openInEditor);
  const tour = useGuidedTour(
    permissions,
    {
      openDemoCard: (cardId, pane) => {
        if (phone) phonePanesSetting.write(withPhonePane(phonePanesSetting.read(), cardId, pane));
        openInEditor(cardId);
      },
      showView: setView,
      showRemote: (category) => {
        window.location.hash = remoteHashOf(category);
      },
    },
    setSessionRefusal,
  );
  const runningTour = tour.running;
  const tourIsShown =
    runningTour !== null &&
    allCards.some((summary) => summary.card.id === runningTour.cardId) &&
    spaces?.some((known) => known.id === runningTour.spaceId) === true;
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
  const release = useRelease();
  const releaseAnnouncement = useReleaseAnnouncement(release);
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
      case 'toggle-explorer':
        if (phone || view !== 'sessions') return false;
        explorerShownSetting.write(!explorerShownSetting.read());
        return true;
    }
  });
  return (
    <DeviceAccessContext value={permissions}>
      <OpensFilesContext value={access?.opensFiles ?? false}>
        <div className="workbench">
          <ActivityBar
            views={shownViews}
            view={view}
            waitingCount={needYouCount}
            onSelect={setView}
            onSignOut={
              isPairedDevice
                ? () => {
                    setSigningOut(true);
                  }
                : null
            }
          />
          {signingOut && (
            <SignOutDialog
              onClose={() => {
                setSigningOut(false);
              }}
            />
          )}
          <SessionsView
            hidden={view !== 'sessions'}
            tabs={tabs}
            sessions={spaceSessions}
            projects={knownProjects}
            userHome={userHome}
            spaceId={space?.id ?? null}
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
            onOpenCard={(cardId) => {
              openInEditor(cardId, 'terminal');
            }}
            onClose={closeFromTab}
            onMissing={closeCard}
            onAddSession={() => {
              openSessionList(null);
            }}
            onOpenCardPicker={openPicker}
            onMove={moveCard}
            onSessionRefusal={setSessionRefusal}
          />
          {view === 'remote' && mayShow('remote') && (
            <main className="view">
              <RemoteView />
            </main>
          )}
          {view === 'profile' && mayShow('profile') && (
            <main className="view">
              <ProfileView viewer={access?.viewer ?? null} />
            </main>
          )}
          {view === 'settings' && mayShow('settings') && (
            <main className="view">
              <SettingsView spaces={spaces} onTakeTour={tour.openWelcome} />
            </main>
          )}
          <StatusBar
            waitingCount={needYouCount}
            workingCount={workingCount}
            pausedCount={pausedCount}
            usage={usage}
            onOpenWaiting={() => {
              openWaiting(firstWaitingCardId);
            }}
            connection={cardsLive.status === 'ready' ? projectsLive : cardsLive}
            spaces={spaces ?? []}
            spaceId={space?.id ?? null}
            onSpaceChange={chooseSpace}
            onOpenPicker={openPicker}
            release={release}
            onOpenRelease={releaseAnnouncement.openAvailable}
            notifications={{
              enabled: notifications.enabled,
              unavailableReason: notifications.unavailableReason,
              onToggle: notifications.toggle,
            }}
          />
          {sessionListRequest !== null && (
            <SessionPicker
              sessions={spaceSessions}
              openCardIds={openCardIds}
              highlightedSessionId={sessionListRequest.highlightedSessionId}
              failure={sessionsLive.status === 'failed' ? sessionsLive.message : null}
              projects={projects}
              space={space}
              defaultFolder={defaultFolderOf(knownProjects, space, spaceCards, active)}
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
              cards={loadedSpaceCards}
              projects={projectsInSpace(knownProjects, space)}
              spaces={spaces ?? []}
              spaceId={space?.id ?? null}
              onOpenCard={(cardId) => {
                openInEditor(cardId, 'card');
              }}
              onSpaceChange={chooseSpace}
              {...(notifications.unavailableReason === null
                ? {
                    notifications: {
                      enabled: notifications.enabled,
                      onToggle: notifications.toggle,
                    },
                  }
                : {})}
              onClose={() => {
                setPickerOpen(false);
              }}
            />
          )}
          {tour.welcomeShown && (
            <WelcomeDialog onTakeTour={tour.takeTour} onClose={tour.closeWelcome} />
          )}
          {tourIsShown && (
            <GuidedTour
              cardId={runningTour.cardId}
              layout={phone ? 'phone' : 'desktop'}
              navigation={tour.navigation}
              onEnd={tour.endTour}
            />
          )}
          {permissions?.access === 'full' &&
            releaseAnnouncement.shown === null &&
            !tour.welcomeShown &&
            !tourIsShown && <StatisticsQuestion />}
          {releaseAnnouncement.shown !== null && !tour.welcomeShown && !tourIsShown && (
            <ReleaseNotesDialog
              key={`${releaseAnnouncement.shown.kind} ${releaseAnnouncement.shown.version}`}
              announcement={releaseAnnouncement.shown}
              onClose={releaseAnnouncement.dismiss}
            />
          )}
          {sessionRefusal !== null && (
            <RefusalToast message={sessionRefusal} onDismiss={dismissSessionRefusal} />
          )}
        </div>
      </OpensFilesContext>
    </DeviceAccessContext>
  );
}
