import type { PlanItem, PlanList } from '@tracker/core/types';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';

export interface PlanListsProps {
  readonly lists: readonly PlanList[];
  readonly items: readonly PlanItem[];
  readonly shownListId: number;
  readonly onShow: (listId: number) => void;
  readonly onAdd: (name: string) => Promise<void>;
  readonly onRename: (listId: number, name: string) => void;
  readonly onMakeWorking: (listId: number) => void;
  readonly onMove: (listId: number, to: number) => void;
  readonly onDelete: (listId: number, withSteps: boolean) => void;
  readonly addingAtStart?: boolean;
  readonly withAddButton?: boolean;
  readonly onAddingEnd?: () => void;
}

type TabOverflow = 'before' | 'after' | 'both' | null;

function overflowOf(tabs: HTMLElement): TabOverflow {
  const before = tabs.scrollLeft > 1;
  const after = tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 1;
  if (before && after) return 'both';
  if (before) return 'before';
  return after ? 'after' : null;
}

function useTabOverflow(tabs: HTMLElement | null) {
  const [overflow, setOverflow] = useState<TabOverflow>(null);
  const measure = useCallback(() => {
    if (tabs !== null) setOverflow(overflowOf(tabs));
  }, [tabs]);
  useEffect(() => {
    if (tabs === null) return;
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resizes?.observe(tabs);
    const changes = new MutationObserver(measure);
    changes.observe(tabs, { childList: true, subtree: true, characterData: true });
    return () => {
      resizes?.disconnect();
      changes.disconnect();
    };
  }, [tabs, measure]);
  return { overflow, measure };
}

interface NewListButtonProps {
  readonly onClick: () => void;
}

export function NewListButton({ onClick }: NewListButtonProps) {
  return (
    <button
      type="button"
      className="pane-button plan-list-add"
      aria-label="New list"
      title="New list"
      onClick={onClick}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </button>
  );
}

type Popup =
  | { readonly kind: 'closed' }
  | { readonly kind: 'menu'; readonly listId: number }
  | { readonly kind: 'confirm-delete'; readonly listId: number; readonly stepCount: number };

interface NameFieldProps {
  readonly label: string;
  readonly initial: string;
  readonly onSave: (name: string) => void;
  readonly onCancel: () => void;
}

function NameField({ label, initial, onSave, onCancel }: NameFieldProps) {
  const [name, setName] = useState(initial);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const save = () => {
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === initial) onCancel();
    else onSave(trimmed);
  };
  return (
    <input
      ref={field}
      type="text"
      className="plan-list-name-field"
      aria-label={label}
      placeholder="List name"
      maxLength={40}
      size={Math.max(8, name.length + 1)}
      value={name}
      onChange={(event) => {
        setName(event.target.value);
      }}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          save();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    />
  );
}

function stepWord(count: number): string {
  return count === 1 ? 'step' : 'steps';
}

export function PlanLists({
  lists,
  items,
  shownListId,
  onShow,
  onAdd,
  onRename,
  onMakeWorking,
  onMove,
  onDelete,
  addingAtStart = false,
  withAddButton = true,
  onAddingEnd,
}: PlanListsProps) {
  const [popup, setPopup] = useState<Popup>({ kind: 'closed' });
  const [adding, setAdding] = useState(addingAtStart);
  const [tabs, setTabs] = useState<HTMLDivElement | null>(null);
  const { overflow, measure } = useTabOverflow(tabs);
  const tabsShown = lists.length > 1;
  const stopAdding = () => {
    setAdding(false);
    onAddingEnd?.();
  };
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (popup.kind === 'menu')
      menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    if (popup.kind === 'confirm-delete')
      menu.current?.querySelector<HTMLElement>('button')?.focus();
  }, [popup]);
  useEffect(() => {
    if (popup.kind === 'closed') return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setPopup({ kind: 'closed' });
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [popup.kind]);
  const closeAndRefocus = () => {
    setPopup({ kind: 'closed' });
    menuButton.current?.focus();
  };
  const target =
    popup.kind === 'closed' ? undefined : lists.find((list) => list.id === popup.listId);
  const closeThen = (action: () => void) => {
    closeAndRefocus();
    action();
  };
  const askToDelete = (list: PlanList) => {
    const stepCount = items.filter((item) => item.listId === list.id).length;
    if (stepCount > 0) {
      setPopup({ kind: 'confirm-delete', listId: list.id, stepCount });
      return;
    }
    closeThen(() => {
      onDelete(list.id, false);
    });
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAndRefocus();
      return;
    }
    if (menu.current !== null && moveFocusWithin(menu.current, event.key)) event.preventDefault();
  };
  const newListField = adding && (
    <NameField
      label="New list name"
      initial=""
      onSave={(name) => {
        stopAdding();
        onAdd(name).catch(() => undefined);
      }}
      onCancel={stopAdding}
    />
  );
  return (
    <div className="plan-lists" ref={root} data-overflow={overflow ?? undefined}>
      {tabsShown ? (
        <div
          ref={setTabs}
          className="plan-list-tabs"
          role="tablist"
          aria-label="Plan lists"
          onScroll={measure}
        >
          {lists.map((list) =>
            renamingId === list.id ? (
              <NameField
                key={list.id}
                label={`Name of list ${list.name}`}
                initial={list.name}
                onSave={(name) => {
                  setRenamingId(null);
                  onRename(list.id, name);
                }}
                onCancel={() => {
                  setRenamingId(null);
                }}
              />
            ) : (
              <button
                key={list.id}
                type="button"
                role="tab"
                className="plan-list-tab"
                aria-selected={list.id === shownListId}
                aria-label={list.working ? `${list.name}, working list` : list.name}
                title={list.working ? 'Working list: the session works from it' : undefined}
                onClick={() => {
                  onShow(list.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onShow(list.id);
                  setPopup({ kind: 'menu', listId: list.id });
                }}
              >
                {list.working && <span className="plan-list-working" aria-hidden="true" />}
                {list.name}
              </button>
            ),
          )}
          {newListField}
        </div>
      ) : (
        newListField
      )}
      {tabsShown && (
        <button
          ref={menuButton}
          type="button"
          className="pane-button plan-list-menu-button"
          aria-label="List actions"
          title="List actions"
          aria-haspopup="menu"
          aria-expanded={popup.kind === 'menu'}
          onClick={() => {
            setPopup(
              popup.kind === 'closed' ? { kind: 'menu', listId: shownListId } : { kind: 'closed' },
            );
          }}
        >
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      {withAddButton && !(adding && !tabsShown) && (
        <NewListButton
          onClick={() => {
            setAdding(true);
          }}
        />
      )}
      {popup.kind === 'menu' && target !== undefined && (
        <div
          ref={menu}
          role="menu"
          aria-label="List actions"
          className="pane-menu-popup plan-list-popup"
          tabIndex={-1}
          onKeyDown={onMenuKey}
        >
          {!target.working && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeThen(() => {
                  onMakeWorking(target.id);
                });
              }}
            >
              Make working
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              setPopup({ kind: 'closed' });
              setRenamingId(target.id);
            }}
          >
            Rename
          </button>
          {target.position > 1 && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeThen(() => {
                  onMove(target.id, target.position - 1);
                });
              }}
            >
              Move left
            </button>
          )}
          {target.position < lists.length && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeThen(() => {
                  onMove(target.id, target.position + 1);
                });
              }}
            >
              Move right
            </button>
          )}
          {lists.length > 1 && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                askToDelete(target);
              }}
            >
              Delete list
            </button>
          )}
        </div>
      )}
      {popup.kind === 'confirm-delete' && target !== undefined && (
        <div
          ref={menu}
          role="alertdialog"
          aria-label={`Delete ${target.name} and its ${String(popup.stepCount)} ${stepWord(popup.stepCount)}?`}
          className="pane-menu-popup plan-list-popup plan-list-confirm"
          onKeyDown={onMenuKey}
        >
          <p>
            Delete {target.name} and its {popup.stepCount} {stepWord(popup.stepCount)}?
          </p>
          <p className="plan-list-confirm-note">
            The {popup.stepCount} {stepWord(popup.stepCount)} {popup.stepCount === 1 ? 'is' : 'are'}{' '}
            deleted for good.
          </p>
          <div className="plan-list-confirm-actions">
            <button type="button" onClick={closeAndRefocus}>
              Cancel
            </button>
            <button
              type="button"
              className="button-danger"
              onClick={() => {
                closeThen(() => {
                  onDelete(target.id, true);
                });
              }}
            >
              Delete list and steps
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
