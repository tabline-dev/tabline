import type { PlanItem, PlanList } from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';

export interface PlanListMenuProps {
  readonly lists: readonly PlanList[];
  readonly items: readonly PlanItem[];
  readonly shownListId: number;
  readonly onShow: (listId: number) => void;
  readonly onAdd: (name: string) => Promise<void>;
  readonly onRename: (listId: number, name: string) => void;
  readonly onMakeWorking: (listId: number) => void;
  readonly onMove: (listId: number, to: number) => void;
  readonly onDelete: (listId: number, withSteps: boolean) => void;
}

type Popup =
  | { readonly kind: 'closed' }
  | { readonly kind: 'menu' }
  | { readonly kind: 'confirm-delete'; readonly stepCount: number };

type Naming = 'none' | 'new' | 'rename';

const workingListTitle = 'Working list: the session works from it';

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

interface MenuActionProps {
  readonly label: string;
  readonly onChoose: () => void;
}

function MenuAction({ label, onChoose }: MenuActionProps) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} onClick={onChoose}>
      {label}
    </button>
  );
}

function stepWord(count: number): string {
  return count === 1 ? 'step' : 'steps';
}

function WorkingMark() {
  return <span className="plan-list-working" aria-hidden="true" />;
}

function Caret() {
  return (
    <svg className="plan-list-caret" viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
      <path
        d="M4 6l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckMark() {
  return (
    <svg className="plan-list-check" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path
        d="M3 8.5l3.2 3L13 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PlanListMenu({
  lists,
  items,
  shownListId,
  onShow,
  onAdd,
  onRename,
  onMakeWorking,
  onMove,
  onDelete,
}: PlanListMenuProps) {
  const [popup, setPopup] = useState<Popup>({ kind: 'closed' });
  const [naming, setNaming] = useState<Naming>('none');
  const root = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusButtonWhenShown = useRef(false);
  useEffect(() => {
    if (popup.kind === 'menu') {
      const checked = menu.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      (checked ?? menu.current?.querySelector<HTMLElement>('[role^="menuitem"]'))?.focus();
    }
    if (popup.kind === 'confirm-delete')
      menu.current?.querySelector<HTMLElement>('button')?.focus();
  }, [popup]);
  useEffect(() => {
    if (naming !== 'none' || !focusButtonWhenShown.current) return;
    focusButtonWhenShown.current = false;
    menuButton.current?.focus();
  }, [naming]);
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
  const shown = lists.find((list) => list.id === shownListId) ?? lists[0];
  if (shown === undefined) return null;
  const closeAndRefocus = () => {
    setPopup({ kind: 'closed' });
    menuButton.current?.focus();
  };
  const closeThen = (action: () => void) => {
    closeAndRefocus();
    action();
  };
  const startNaming = (kind: Exclude<Naming, 'none'>) => {
    setPopup({ kind: 'closed' });
    setNaming(kind);
  };
  const stopNaming = () => {
    focusButtonWhenShown.current = true;
    setNaming('none');
  };
  const askToDelete = () => {
    const stepCount = items.filter((item) => item.listId === shown.id).length;
    if (stepCount > 0) {
      setPopup({ kind: 'confirm-delete', stepCount });
      return;
    }
    closeThen(() => {
      onDelete(shown.id, false);
    });
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAndRefocus();
      return;
    }
    if (event.key === 'Tab') {
      setPopup({ kind: 'closed' });
      return;
    }
    if (menu.current !== null && moveFocusWithin(menu.current, event.key)) event.preventDefault();
  };
  const nameField =
    naming === 'rename' ? (
      <NameField
        label={`Name of list ${shown.name}`}
        initial={shown.name}
        onSave={(name) => {
          stopNaming();
          onRename(shown.id, name);
        }}
        onCancel={stopNaming}
      />
    ) : (
      <NameField
        label="New list name"
        initial=""
        onSave={(name) => {
          stopNaming();
          onAdd(name).catch(() => undefined);
        }}
        onCancel={stopNaming}
      />
    );
  return (
    <div className="plan-lists" ref={root}>
      {naming === 'none' ? (
        <button
          ref={menuButton}
          type="button"
          className="plan-list-button"
          data-single={lists.length === 1}
          aria-label={`Plan list: ${shown.name}`}
          title={shown.working ? workingListTitle : 'Plan list'}
          aria-haspopup="menu"
          aria-expanded={popup.kind === 'menu'}
          onClick={() => {
            setPopup(popup.kind === 'closed' ? { kind: 'menu' } : { kind: 'closed' });
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return;
            event.preventDefault();
            setPopup({ kind: 'menu' });
          }}
        >
          {shown.working && <WorkingMark />}
          <span className="plan-list-button-name">{shown.name}</span>
          <Caret />
        </button>
      ) : (
        nameField
      )}
      {popup.kind === 'menu' && (
        <div
          ref={menu}
          role="menu"
          aria-label="Plan lists"
          className="pane-menu-popup plan-list-popup"
          tabIndex={-1}
          onKeyDown={onMenuKey}
        >
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              className="plan-list-choice"
              aria-checked={list.id === shown.id}
              aria-label={list.working ? `${list.name}, working list` : list.name}
              title={list.working ? workingListTitle : undefined}
              onClick={() => {
                closeThen(() => {
                  onShow(list.id);
                });
              }}
            >
              <span className="plan-list-check-slot">{list.id === shown.id && <CheckMark />}</span>
              <span className="plan-list-choice-name">{list.name}</span>
              {list.working && (
                <span className="plan-list-choice-hint">
                  <WorkingMark />
                  Working list
                </span>
              )}
            </button>
          ))}
          <hr className="plan-list-separator" />
          <MenuAction
            label="New list…"
            onChoose={() => {
              startNaming('new');
            }}
          />
          <MenuAction
            label="Rename…"
            onChoose={() => {
              startNaming('rename');
            }}
          />
          {!shown.working && (
            <MenuAction
              label="Make working list"
              onChoose={() => {
                closeThen(() => {
                  onMakeWorking(shown.id);
                });
              }}
            />
          )}
          {shown.position > 1 && (
            <MenuAction
              label="Move up"
              onChoose={() => {
                closeThen(() => {
                  onMove(shown.id, shown.position - 1);
                });
              }}
            />
          )}
          {shown.position < lists.length && (
            <MenuAction
              label="Move down"
              onChoose={() => {
                closeThen(() => {
                  onMove(shown.id, shown.position + 1);
                });
              }}
            />
          )}
          {lists.length > 1 && <MenuAction label="Delete list…" onChoose={askToDelete} />}
        </div>
      )}
      {popup.kind === 'confirm-delete' && (
        <div
          ref={menu}
          role="alertdialog"
          aria-label={`Delete ${shown.name} and its ${String(popup.stepCount)} ${stepWord(popup.stepCount)}?`}
          className="pane-menu-popup plan-list-popup plan-list-confirm"
          onKeyDown={onMenuKey}
        >
          <p>
            Delete {shown.name} and its {popup.stepCount} {stepWord(popup.stepCount)}?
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
                  onDelete(shown.id, true);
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
