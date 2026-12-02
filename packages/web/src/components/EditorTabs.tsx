import { type KeyboardEvent, type Ref, useEffect } from 'react';
import type { GroupName } from '../workbench/groups.ts';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';

export interface EditorTab {
  readonly cardId: number;
  readonly title: string | null;
  readonly projectName: string | null;
  readonly group: GroupName | null;
}

export interface EditorTabsProps {
  readonly tabs: readonly EditorTab[];
  readonly activeCardId: number | null;
  readonly panelId: string;
  readonly onActivate: (cardId: number) => void;
  readonly onClose: (cardId: number) => void;
  readonly onOpenPicker: () => void;
  readonly ref?: Ref<HTMLDivElement>;
}

const middleButton = 1;

export function editorTabId(cardId: number): string {
  return `editor-tab-${String(cardId)}`;
}

function indexAfterKey(index: number, count: number, key: string): number | null {
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % count;
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

export function EditorTabs({
  tabs,
  activeCardId,
  panelId,
  onActivate,
  onClose,
  onOpenPicker,
  ref,
}: EditorTabsProps) {
  useEffect(() => {
    if (activeCardId === null) return;
    const tab = document.getElementById(editorTabId(activeCardId));
    if (tab !== null && 'scrollIntoView' in tab) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeCardId]);
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = indexAfterKey(index, tabs.length, event.key);
    const target = next === null ? undefined : tabs[next];
    if (target === undefined) return;
    event.preventDefault();
    onActivate(target.cardId);
    const tablist = event.currentTarget.closest('[role="tablist"]');
    tablist?.querySelector<HTMLElement>(`#${editorTabId(target.cardId)}`)?.focus();
  };
  return (
    <div className="tab-bar">
      {tabs.length > 0 && (
        <div className="tab-strip" role="tablist" aria-label="Open cards" ref={ref}>
          {tabs.map((tab, index) => {
            const active = tab.cardId === activeCardId;
            const name = tab.title ?? `#${String(tab.cardId)}`;
            return (
              <span
                key={tab.cardId}
                role="presentation"
                className={active ? 'editor-tab editor-tab-active' : 'editor-tab'}
              >
                <button
                  type="button"
                  role="tab"
                  id={editorTabId(tab.cardId)}
                  className="editor-tab-title"
                  aria-selected={active}
                  aria-controls={active ? panelId : undefined}
                  aria-label={tab.title === null ? name : undefined}
                  tabIndex={active ? 0 : -1}
                  title={tab.projectName ?? undefined}
                  onClick={() => {
                    onActivate(tab.cardId);
                  }}
                  onKeyDown={(event) => {
                    moveFocus(event, index);
                  }}
                  onAuxClick={(event) => {
                    if (event.button === middleButton) onClose(tab.cardId);
                  }}
                  onMouseDown={(event) => {
                    if (event.button === middleButton) event.preventDefault();
                  }}
                >
                  {tab.group !== null && <SessionIndicator group={tab.group} />}
                  <span className="editor-tab-label">{tab.title ?? '…'}</span>
                  {tab.group !== null && tab.title !== null && (
                    <span className="visually-hidden">{`, ${groupStateNames[tab.group]}`}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="editor-tab-close"
                  aria-label={`Close ${name}`}
                  tabIndex={-1}
                  onClick={() => {
                    onClose(tab.cardId);
                  }}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="tab-bar-open"
        aria-label="Open a card"
        aria-keyshortcuts="Control+K"
        title="Open a card (Ctrl+K)"
        onClick={onOpenPicker}
      >
        +
      </button>
    </div>
  );
}
