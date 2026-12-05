import type { UsageSnapshot } from '@tracker/core/types';
import { type Ref, useEffect, useRef } from 'react';
import type { TabsState } from '../workbench/tabs.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { CardEditor } from './CardEditor.tsx';
import { type EditorTab, EditorTabs, editorTabId } from './EditorTabs.tsx';
import { Panel } from './Page.tsx';
import { ShortcutList } from './ShortcutList.tsx';
import { UsageBars } from './UsageBars.tsx';

const editorPanelId = 'card-editor';

interface EmptyEditorProps {
  readonly someoneWaits: boolean;
  readonly onOpenWaiting: () => void;
  readonly ref: Ref<HTMLElement>;
}

function EmptyEditor({ someoneWaits, onOpenWaiting, ref }: EmptyEditorProps) {
  return (
    <section className="editor-empty" aria-label="No card open" tabIndex={-1} ref={ref}>
      <p className="editor-empty-hint">
        Add a session with <kbd>+</kbd> or open a card with <kbd>Ctrl+K</kbd>. Cards whose sessions
        start or need you open by themselves.
      </p>
      <ShortcutList />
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

export interface SessionsViewProps {
  readonly hidden: boolean;
  readonly tabs: TabsState;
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
  readonly onMove: (cardId: number, toIndex: number) => void;
  readonly onSessionRefusal: (message: string) => void;
  readonly usage: UsageSnapshot | null;
}

function PhoneUsagePanel({ usage }: { readonly usage: UsageSnapshot | null }) {
  const phone = usePhoneScreen();
  const now = useMinuteClock();
  if (!phone || usage === null) return null;
  return (
    <div className="phone-usage">
      <Panel id="phone-usage" title="Claude usage">
        <UsageBars usage={usage} now={now} />
      </Panel>
    </div>
  );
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
  onMove,
  onSessionRefusal,
  usage,
}: SessionsViewProps) {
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
      <PhoneUsagePanel usage={usage} />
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
      {active === null ? (
        <EmptyEditor ref={emptyEditor} someoneWaits={someoneWaits} onOpenWaiting={onOpenWaiting} />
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
            visible={!hidden}
            openedByUser={openedByUser.has(active)}
            onMissing={() => {
              onMissing(active);
            }}
          />
        </div>
      )}
    </main>
  );
}
