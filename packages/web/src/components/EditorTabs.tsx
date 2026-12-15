import type { CardSummary } from '@tracker/core/types';
import {
  Fragment,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { GroupName } from '../workbench/groups.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { useEscapeCancelsDrag } from '../workbench/use-escape-cancels-drag.ts';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionIndicator, stateNameOf } from './SessionIndicator.tsx';
import { TabSessionSettings } from './TabSessionSettings.tsx';

export interface EditorTab {
  readonly cardId: number;
  readonly title: string | null;
  readonly projectName: string | null;
  readonly group: GroupName | null;
  readonly agents?: number;
  readonly summary: CardSummary | null;
}

export interface EditorTabsProps {
  readonly tabs: readonly EditorTab[];
  readonly activeCardId: number | null;
  readonly panelId: string;
  readonly onActivate: (cardId: number) => void;
  readonly onClose: (cardId: number) => void;
  readonly onAddSession: () => void;
  readonly onMove: (cardId: number, toIndex: number) => void;
  readonly onSessionRefusal: (message: string) => void;
  readonly leading?: ReactNode;
  readonly ref?: Ref<HTMLDivElement>;
}

const primaryButton = 0;
const middleButton = 1;
const dragThresholdPixels = 4;

interface TabPress {
  readonly cardId: number;
  readonly fromIndex: number;
  readonly startX: number;
  readonly startY: number;
}

interface TabDrag {
  readonly cardId: number;
  readonly fromIndex: number;
  readonly gap: number;
}

function gapAt(strip: Element | null, x: number): number {
  if (strip === null) return 0;
  const tabs = [...strip.querySelectorAll(':scope > .editor-tab')];
  return tabs.filter((tab) => {
    const box = tab.getBoundingClientRect();
    return box.left + box.width / 2 < x;
  }).length;
}

function indexAfterDrop(drag: TabDrag): number {
  return drag.gap > drag.fromIndex ? drag.gap - 1 : drag.gap;
}

function movesTab(drag: TabDrag | null): drag is TabDrag {
  return drag !== null && indexAfterDrop(drag) !== drag.fromIndex;
}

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
  onAddSession,
  onMove,
  onSessionRefusal,
  leading,
  ref,
}: EditorTabsProps) {
  const press = useRef<TabPress | null>(null);
  const [drag, setDrag] = useState<TabDrag | null>(null);
  const endDrag = () => {
    press.current = null;
    setDrag(null);
  };
  useEscapeCancelsDrag(drag !== null, endDrag);
  const dragAt = (event: PointerEvent<HTMLElement>): TabDrag | null => {
    const pressed = press.current;
    if (pressed === null) return null;
    const moved = Math.hypot(event.clientX - pressed.startX, event.clientY - pressed.startY);
    if (drag === null && moved < dragThresholdPixels) return null;
    const gap = gapAt(event.currentTarget.parentElement, event.clientX);
    if (drag?.gap === gap) return drag;
    return { cardId: pressed.cardId, fromIndex: pressed.fromIndex, gap };
  };
  const markedGap = movesTab(drag) ? drag.gap : null;
  const insertionMarker = <span className="tab-insertion-marker" aria-hidden="true" />;
  useEffect(() => {
    if (activeCardId === null) return;
    const tab = document.getElementById(editorTabId(activeCardId));
    if (tab !== null) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeCardId]);
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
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
      {leading}
      {tabs.length > 0 && (
        <div className="tab-strip" role="tablist" aria-label="Open cards" ref={ref}>
          {tabs.map((tab, index) => {
            const active = tab.cardId === activeCardId;
            const name = tab.title ?? `#${String(tab.cardId)}`;
            return (
              <Fragment key={tab.cardId}>
                {markedGap === index && insertionMarker}
                <span
                  role="presentation"
                  data-tour={active ? 'session-tab' : undefined}
                  className={`editor-tab${active ? ' editor-tab-active' : ''}${drag?.cardId === tab.cardId ? ' editor-tab-dragged' : ''}`}
                  onPointerDown={(event) => {
                    if (event.button !== primaryButton) return;
                    if (
                      event.target instanceof Element &&
                      event.target.closest('.editor-tab-close, .session-settings')
                    ) {
                      return;
                    }
                    press.current = {
                      cardId: tab.cardId,
                      fromIndex: index,
                      startX: event.clientX,
                      startY: event.clientY,
                    };
                  }}
                  onPointerMove={(event) => {
                    const next = dragAt(event);
                    if (next === null || next === drag) return;
                    if (drag === null) event.currentTarget.setPointerCapture(event.pointerId);
                    setDrag(next);
                  }}
                  onPointerUp={(event) => {
                    const dropped = drag === null ? null : dragAt(event);
                    endDrag();
                    if (movesTab(dropped)) onMove(dropped.cardId, indexAfterDrop(dropped));
                  }}
                  onPointerCancel={endDrag}
                  onLostPointerCapture={endDrag}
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
                    {tab.group !== null && (
                      <SessionIndicator group={tab.group} agents={tab.agents ?? 0} />
                    )}
                    <SessionIcon
                      icon={
                        tab.summary === null
                          ? null
                          : iconOfSessions(tab.summary.currentSession, tab.summary.latestSession)
                      }
                    />
                    <span className="editor-tab-label">{tab.title ?? '…'}</span>
                    {tab.group !== null && tab.title !== null && (
                      <span className="visually-hidden">{`, ${stateNameOf(tab.group, tab.agents)}`}</span>
                    )}
                  </button>
                  {tab.summary !== null && (
                    <TabSessionSettings
                      summary={tab.summary}
                      onRefusal={onSessionRefusal}
                      tourTarget={active ? 'session-settings' : null}
                    />
                  )}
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
              </Fragment>
            );
          })}
          {markedGap === tabs.length && insertionMarker}
        </div>
      )}
      <button
        type="button"
        className="tab-bar-open"
        aria-label="Add a session"
        title="Add a session"
        onClick={onAddSession}
      >
        +
      </button>
    </div>
  );
}
