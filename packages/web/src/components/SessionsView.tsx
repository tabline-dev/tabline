import { type Ref, useEffect, useRef, useState } from 'react';
import { iconOfSessions } from '../workbench/session-icon.ts';
import type { ShownTabs } from '../workbench/tabs.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { CardEditor } from './CardEditor.tsx';
import { type EditorTab, EditorTabs, editorTabId } from './EditorTabs.tsx';
import { SessionSwitchButton } from './SessionSwitchButton.tsx';
import { SessionSwitcher } from './SessionSwitcher.tsx';
import { ShortcutList } from './ShortcutList.tsx';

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
        icon={
          summary === null ? null : iconOfSessions(summary.currentSession, summary.latestSession)
        }
        onOpen={onOpen}
      />
    </div>
  );
}

export interface SessionsViewProps {
  readonly hidden: boolean;
  readonly tabs: ShownTabs;
  readonly openedByUser: ReadonlySet<number>;
  readonly editorTabOf: (cardId: number) => EditorTab;
  readonly editorTakesFocus: boolean;
  readonly tabFocusRequest: number;
  readonly someoneWaits: boolean;
  readonly onOpenWaiting: () => void;
  readonly onActivate: (cardId: number) => void;
  readonly onClose: (cardId: number) => void;
  readonly onMissing: (cardId: number) => void;
  readonly onAddSession: () => void;
  readonly onOpenCardPicker: () => void;
  readonly onMove: (cardId: number, toIndex: number) => void;
  readonly onSessionRefusal: (message: string) => void;
}

export function SessionsView({
  hidden,
  tabs,
  openedByUser,
  editorTabOf,
  editorTakesFocus,
  tabFocusRequest,
  someoneWaits,
  onOpenWaiting,
  onActivate,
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
  const { active } = tabs;
  useEffect(() => {
    if (tabFocusRequest === 0) return;
    focusActiveTabOrEditor(tabStrip.current, emptyEditor.current);
  }, [tabFocusRequest]);
  return (
    <main className="editor view" hidden={hidden}>
      <h1 className="visually-hidden">tracker</h1>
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
  );
}
