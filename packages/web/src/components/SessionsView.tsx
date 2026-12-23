import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import { type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  defaultExplorerWidth,
  explorerShownSetting,
  explorerWidthLimit,
  explorerWidthSetting,
  fitExplorerWidth,
  minExplorerWidth,
} from '../workbench/explorer.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import type { ShownTabs } from '../workbench/tabs.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { useSeenReply } from '../workbench/use-seen-reply.ts';
import { useSharedList } from '../workbench/use-shared-list.ts';
import { CardEditor } from './CardEditor.tsx';
import { type EditorTab, EditorTabs, editorTabId } from './EditorTabs.tsx';
import { SessionExplorer } from './SessionExplorer.tsx';
import { SessionSwitchButton } from './SessionSwitchButton.tsx';
import { SessionSwitcher } from './SessionSwitcher.tsx';
import { ShortcutList } from './ShortcutList.tsx';
import { Splitter } from './Splitter.tsx';

const editorPanelId = 'card-editor';

interface EmptyEditorProps {
  readonly phone: boolean;
  readonly someoneWaits: boolean;
  readonly onOpenWaiting: () => void;
  readonly ref: Ref<HTMLElement>;
}

function EmptyEditor({ phone, someoneWaits, onOpenWaiting, ref }: EmptyEditorProps) {
  return (
    <section className="editor-empty" aria-label="No card open" tabIndex={-1} ref={ref}>
      {phone ? (
        <p className="editor-empty-hint">
          Tap No session to add a session or open a card. Cards whose sessions start or need you
          open by themselves.
        </p>
      ) : (
        <>
          <p className="editor-empty-hint">
            Add a session with <kbd>+</kbd> or open a card with <kbd>Ctrl+K</kbd>. Cards whose
            sessions start or need you open by themselves.
          </p>
          <ShortcutList />
        </>
      )}
      {someoneWaits && (
        <button type="button" onClick={onOpenWaiting}>
          Open next that needs you
        </button>
      )}
    </section>
  );
}

function focusActiveTabOrEditor(tabStrip: HTMLElement | null, emptyEditor: HTMLElement | null) {
  const activeTab = tabStrip?.querySelector<HTMLElement>('[aria-selected="true"]');
  (activeTab ?? emptyEditor)?.focus();
}

function PendingPhoneHeader({
  tab,
  onOpen,
}: {
  readonly tab: EditorTab;
  readonly onOpen: () => void;
}) {
  const { summary } = tab;
  return (
    <div className="phone-header">
      <SessionSwitchButton
        title={tab.title ?? `#${String(tab.cardId)}`}
        group={tab.group}
        agents={tab.agents ?? 0}
        icon={
          summary === null ? null : iconOfSessions(summary.currentSession, summary.latestSession)
        }
        onOpen={onOpen}
      />
    </div>
  );
}

function ExplorerToggle({ shown }: { readonly shown: boolean }) {
  return (
    <button
      type="button"
      className="tab-bar-explorer"
      aria-label="Explorer"
      aria-pressed={shown}
      title="Explorer (Alt+E)"
      onClick={() => {
        explorerShownSetting.write(!shown);
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <rect x="2" y="3" width="12" height="10" rx="1.5" />
        <path d="M6 3v10" />
      </svg>
    </button>
  );
}

export interface SessionsViewProps {
  readonly hidden: boolean;
  readonly tabs: ShownTabs;
  readonly sessions: readonly SessionSummary[] | null;
  readonly projects: readonly Project[];
  readonly userHome: string | null;
  readonly spaceId: number | null;
  readonly openedByUser: ReadonlySet<number>;
  readonly editorTabOf: (cardId: number) => EditorTab;
  readonly editorTakesFocus: boolean;
  readonly tabFocusRequest: number;
  readonly someoneWaits: boolean;
  readonly onOpenWaiting: () => void;
  readonly onActivate: (cardId: number) => void;
  readonly onOpenCard: (cardId: number) => void;
  readonly onClose: (cardId: number) => void;
  readonly onMissing: (cardId: number) => void;
  readonly onAddSession: () => void;
  readonly onOpenCardPicker: () => void;
  readonly onMove: (cardId: number, toIndex: number) => void;
  readonly onSessionRefusal: (message: string) => void;
}

const noSessions: readonly SessionSummary[] = [];

export function SessionsView({
  hidden,
  tabs,
  sessions,
  projects,
  userHome,
  spaceId,
  openedByUser,
  editorTabOf,
  editorTakesFocus,
  tabFocusRequest,
  someoneWaits,
  onOpenWaiting,
  onActivate,
  onOpenCard,
  onClose,
  onMissing,
  onAddSession,
  onOpenCardPicker,
  onMove,
  onSessionRefusal,
}: SessionsViewProps) {
  const phone = usePhoneScreen();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [pickedInSwitcher, setPickedInSwitcher] = useState<number | null>(null);
  const openSwitcher = () => {
    setSwitcherOpen(true);
  };
  const tabStrip = useRef<HTMLDivElement>(null);
  const emptyEditor = useRef<HTMLElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const explorerShown = useStoredSetting(explorerShownSetting) && !phone;
  const storedWidth = useStoredSetting(explorerWidthSetting);
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const explorerWidth = fitExplorerWidth(draggedWidth ?? storedWidth, containerWidth);
  const { active } = tabs;
  const shownSession =
    hidden || active === null ? null : (editorTabOf(active).summary?.latestSession ?? null);
  useSeenReply(shownSession?.id ?? null, shownSession?.state ?? null);
  useEffect(() => {
    if (tabFocusRequest === 0) return;
    focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
  }, [tabFocusRequest]);
  useLayoutEffect(() => {
    const measure = () => {
      const width = view.current?.getBoundingClientRect().width ?? 0;
      setContainerWidth(width > 0 ? width : null);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
  }, []);
  const openCards = useSharedList(
    tabs.open.flatMap((cardId) => {
      const { summary } = editorTabOf(cardId);
      return summary === null ? [] : [summary];
    }) satisfies CardSummary[],
  );
  return (
    <div className="view sessions-view" hidden={hidden} ref={view}>
      {explorerShown && (
        <>
          <SessionExplorer
            width={explorerWidth}
            openCards={openCards}
            sessions={sessions ?? noSessions}
            projects={projects}
            activeCardId={active}
            userHome={userHome}
            spaceId={spaceId}
            onActivate={onActivate}
            onOpenCard={onOpenCard}
            onCloseTab={onClose}
            onHide={() => {
              explorerShownSetting.write(false);
              focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
            }}
          />
          <Splitter
            orientation="vertical"
            label="Resize the Explorer"
            style={{ left: `${String(explorerWidth)}px`, top: 0, height: '100%' }}
            value={explorerWidth}
            min={minExplorerWidth}
            max={explorerWidthLimit(containerWidth)}
            step={20}
            toValue={(pointer) => pointer.x - (view.current?.getBoundingClientRect().left ?? 0)}
            onChange={setDraggedWidth}
            onCommit={(width) => {
              setDraggedWidth(null);
              explorerWidthSetting.write(Math.round(width));
            }}
            onReset={() => {
              setDraggedWidth(null);
              explorerWidthSetting.write(defaultExplorerWidth);
            }}
          />
        </>
      )}
      <main className="editor">
        <h1 className="visually-hidden">Tabline</h1>
        {phone ? (
          active === null && (
            <div className="phone-header">
              <SessionSwitchButton
                title="No session"
                group={null}
                icon={null}
                onOpen={openSwitcher}
              />
            </div>
          )
        ) : (
          <EditorTabs
            ref={tabStrip}
            tabs={tabs.open.map(editorTabOf)}
            activeCardId={active}
            panelId={editorPanelId}
            onActivate={onActivate}
            onClose={onClose}
            onAddSession={onAddSession}
            onMove={onMove}
            onSessionRefusal={onSessionRefusal}
            leading={<ExplorerToggle shown={explorerShown} />}
          />
        )}
        {active === null ? (
          <EmptyEditor
            ref={emptyEditor}
            phone={phone}
            someoneWaits={someoneWaits}
            onOpenWaiting={onOpenWaiting}
          />
        ) : (
          <div
            className="editor-body"
            {...(phone
              ? {}
              : { role: 'tabpanel', id: editorPanelId, 'aria-labelledby': editorTabId(active) })}
          >
            <CardEditor
              key={active}
              cardId={active}
              focusOnLoad={editorTakesFocus}
              visible={!hidden}
              openedByUser={openedByUser.has(active)}
              onMissing={() => {
                onMissing(active);
              }}
              onOpenSessions={openSwitcher}
              pendingPhoneHeader={
                <PendingPhoneHeader tab={editorTabOf(active)} onOpen={openSwitcher} />
              }
              focusSwitchOnLoad={phone && pickedInSwitcher === active}
            />
          </div>
        )}
        {phone && switcherOpen && (
          <SessionSwitcher
            tabs={tabs.open.map(editorTabOf)}
            activeCardId={active}
            onSwitch={(cardId) => {
              setSwitcherOpen(false);
              setPickedInSwitcher(cardId);
              onActivate(cardId);
            }}
            onCloseTab={onClose}
            onOpenSessionPicker={() => {
              setSwitcherOpen(false);
              onAddSession();
            }}
            onOpenCardPicker={() => {
              setSwitcherOpen(false);
              onOpenCardPicker();
            }}
            onSessionRefusal={onSessionRefusal}
            onDismiss={() => {
              setSwitcherOpen(false);
            }}
          />
        )}
      </main>
    </div>
  );
}
