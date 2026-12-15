import type { PlanItem, PlanList } from '@tracker/core/types';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ListCounts } from '../workbench/list-counts.ts';
import { LineIcon } from './LineIcon.tsx';
import { ListIndicators, listCountsText } from './ListIndicators.tsx';
import { NewItemTab } from './NewItemTab.tsx';

export const allLists = 'all';
export type AllLists = typeof allLists;

export interface PlanListMenuProps {
  readonly lists: readonly PlanList[];
  readonly items: readonly PlanItem[];
  readonly shownListId: number | AllLists;
  readonly counts?: ReadonlyMap<number, ListCounts>;
  readonly onShow: (listId: number | AllLists) => void;
  readonly onAdd: (name: string) => Promise<void>;
  readonly onRename: (listId: number, name: string) => void;
  readonly onMakeWorking: (listId: number) => void;
  readonly onDelete: (listId: number, withSteps: boolean) => void;
}

type Popup =
  | { readonly kind: 'closed' }
  | { readonly kind: 'menu'; readonly focusListId: number | null }
  | { readonly kind: 'confirm-delete'; readonly list: PlanList; readonly stepCount: number };

const noCounts: ReadonlyMap<number, ListCounts> = new Map();
const workingListTitle = 'Working list: the session works from it';
const rowSelector = '.plan-list-choice, .plan-list-new';
const windowMargin = 8;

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

export function WorkingMark() {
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

function PencilIcon() {
  return (
    <LineIcon className="plan-list-row-icon" size={14}>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" />
    </LineIcon>
  );
}

function TrashIcon() {
  return (
    <LineIcon className="plan-list-row-icon" size={14}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
    </LineIcon>
  );
}

function WorkingIcon() {
  return (
    <LineIcon className="plan-list-row-icon" size={14}>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
    </LineIcon>
  );
}

interface RowActionProps {
  readonly label: string;
  readonly danger?: boolean;
  readonly onChoose: () => void;
  readonly children: ReactNode;
}

function RowAction({ label, danger = false, onChoose, children }: RowActionProps) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={danger ? 'plan-list-row-action plan-list-row-danger' : 'plan-list-row-action'}
      aria-label={label}
      title={label}
      onClick={onChoose}
    >
      {children}
    </button>
  );
}

function focusRowOf(menu: HTMLElement | null, listId: number) {
  menu?.querySelector<HTMLElement>(`[data-list-id="${String(listId)}"] .plan-list-choice`)?.focus();
}

function moveAlongRows(menu: HTMLElement, key: string): boolean {
  const rows = [...menu.querySelectorAll<HTMLElement>(rowSelector)];
  const active = document.activeElement;
  const activeRow = active instanceof HTMLElement ? active.closest('.plan-list-row') : null;
  const current = rows.findIndex((row) => row === active || activeRow?.contains(row) === true);
  const targets: Readonly<Record<string, number>> = {
    ArrowDown: (current + 1) % rows.length,
    ArrowUp: (current - 1 + rows.length) % rows.length,
    Home: 0,
    End: rows.length - 1,
  };
  const target = targets[key];
  if (target === undefined) return false;
  rows[target]?.focus();
  return true;
}

function moveWithinRow(key: string, backwards: boolean): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  const row = active.closest('.plan-list-row');
  if (row === null) return false;
  const stops = [...row.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  const index = stops.indexOf(active);
  const next = stops[backwards ? index - 1 : index + 1];
  if (next === undefined) return key !== 'Tab';
  next.focus();
  return true;
}

export function PlanListMenu({
  lists,
  items,
  shownListId,
  counts = noCounts,
  onShow,
  onAdd,
  onRename,
  onMakeWorking,
  onDelete,
}: PlanListMenuProps) {
  const [popup, setPopup] = useState<Popup>({ kind: 'closed' });
  const [addingList, setAddingList] = useState(false);
  const [renamedListId, setRenamedListId] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusButtonWhenShown = useRef(false);
  useLayoutEffect(() => {
    const opened = menu.current;
    if (popup.kind === 'closed' || opened === null) return;
    opened.style.left = '';
    const overflow = opened.getBoundingClientRect().right - (window.innerWidth - windowMargin);
    if (overflow > 0) opened.style.left = `${String(-Math.round(overflow))}px`;
  }, [popup.kind]);
  useEffect(() => {
    if (popup.kind === 'menu') {
      if (popup.focusListId !== null) {
        focusRowOf(menu.current, popup.focusListId);
        return;
      }
      const checked = menu.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      (checked ?? menu.current?.querySelector<HTMLElement>(rowSelector))?.focus();
    }
    if (popup.kind === 'confirm-delete')
      menu.current?.querySelector<HTMLElement>('button')?.focus();
  }, [popup]);
  useEffect(() => {
    if (addingList || !focusButtonWhenShown.current) return;
    focusButtonWhenShown.current = false;
    menuButton.current?.focus();
  }, [addingList]);
  useEffect(() => {
    if (popup.kind === 'closed') return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setRenamedListId(null);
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
  const showsAll = shownListId === allLists && lists.length > 1;
  const isShown = (list: PlanList) => !showsAll && list.id === shown.id;
  const buttonName = showsAll ? 'All lists' : shown.name;
  const newsElsewhere = lists.some(
    (list) => !showsAll && !isShown(list) && (counts.get(list.id)?.doneUnseen ?? 0) > 0,
  );
  const deletable = lists.length > 1;
  const closeAndRefocus = () => {
    setRenamedListId(null);
    setPopup({ kind: 'closed' });
    menuButton.current?.focus();
  };
  const closeThen = (action: () => void) => {
    closeAndRefocus();
    action();
  };
  const startAddingList = () => {
    setPopup({ kind: 'closed' });
    setAddingList(true);
  };
  const stopAddingList = () => {
    focusButtonWhenShown.current = true;
    setAddingList(false);
  };
  const stopRenaming = (listId: number) => {
    setRenamedListId(null);
    setPopup((current) =>
      current.kind === 'menu' ? { kind: 'menu', focusListId: listId } : current,
    );
  };
  const stopDeleting = (listId: number) => {
    setPopup({ kind: 'menu', focusListId: listId });
  };
  const askToDelete = (list: PlanList) => {
    if (!deletable) return;
    setRenamedListId(null);
    const stepCount = items.filter((item) => item.listId === list.id).length;
    setPopup({ kind: 'confirm-delete', list, stepCount });
  };
  const listOfRow = (target: EventTarget) => {
    if (!(target instanceof HTMLElement) || !target.classList.contains('plan-list-choice')) {
      return undefined;
    }
    const id = Number(target.closest<HTMLElement>('[data-list-id]')?.dataset['listId']);
    return lists.find((list) => list.id === id);
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (popup.kind === 'confirm-delete') stopDeleting(popup.list.id);
      else closeAndRefocus();
      return;
    }
    if (popup.kind === 'confirm-delete') {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Tab') {
        const buttons = [...(menu.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const backwards = event.key === 'ArrowLeft' || (event.key === 'Tab' && event.shiftKey);
        const index = buttons.indexOf(document.activeElement as HTMLElement);
        const step = backwards ? -1 : 1;
        buttons[(index + step + buttons.length) % buttons.length]?.focus();
        event.preventDefault();
      }
      return;
    }
    const focusedList = listOfRow(event.target);
    if (event.key === 'F2' && focusedList !== undefined) {
      event.preventDefault();
      setRenamedListId(focusedList.id);
      return;
    }
    if (event.key === 'Delete' && focusedList !== undefined) {
      event.preventDefault();
      askToDelete(focusedList);
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Tab') {
      const backwards = event.key === 'ArrowLeft' || (event.key === 'Tab' && event.shiftKey);
      if (moveWithinRow(event.key, backwards)) {
        event.preventDefault();
        return;
      }
      if (event.key === 'Tab') closeAndRefocus();
      return;
    }
    if (menu.current !== null && moveAlongRows(menu.current, event.key)) event.preventDefault();
  };
  const allListsRow = (
    <div className="plan-list-row" data-list-id={allLists} data-current={showsAll}>
      <button
        type="button"
        role="menuitemradio"
        tabIndex={-1}
        className="plan-list-choice"
        aria-label="All lists"
        aria-checked={showsAll}
        onClick={() => {
          closeThen(() => {
            onShow(allLists);
          });
        }}
      >
        <span className="plan-list-check-slot">{showsAll && <CheckMark />}</span>
        <span className="plan-list-choice-name">All lists</span>
      </button>
    </div>
  );
  const labelOf = (list: PlanList) => {
    const listCounts = counts.get(list.id);
    return [
      list.name,
      ...(list.working ? ['working list'] : []),
      ...(listCounts === undefined ? [] : [listCountsText(listCounts)]),
    ]
      .filter((part) => part !== '')
      .join(', ');
  };
  const countsOf = (list: PlanList) => {
    const listCounts = counts.get(list.id);
    return listCounts === undefined ? null : <ListIndicators counts={listCounts} />;
  };
  const rowOf = (list: PlanList) => (
    <fieldset
      key={list.id}
      aria-label={list.name}
      className="plan-list-row"
      data-list-id={list.id}
      data-current={isShown(list)}
    >
      {renamedListId === list.id ? (
        <NameField
          label={`Name of list ${list.name}`}
          initial={list.name}
          onSave={(name) => {
            stopRenaming(list.id);
            onRename(list.id, name);
          }}
          onCancel={() => {
            stopRenaming(list.id);
          }}
        />
      ) : (
        <button
          type="button"
          role="menuitemradio"
          tabIndex={-1}
          className="plan-list-choice"
          aria-checked={isShown(list)}
          aria-label={labelOf(list)}
          aria-keyshortcuts={deletable ? 'F2 Delete' : 'F2'}
          title={list.working ? workingListTitle : undefined}
          onClick={() => {
            closeThen(() => {
              onShow(list.id);
            });
          }}
        >
          <span className="plan-list-check-slot">{isShown(list) && <CheckMark />}</span>
          <span className="plan-list-choice-name">{list.name}</span>
          {countsOf(list)}
          {list.working && (
            <span className="plan-list-choice-hint">
              <WorkingMark />
              Working list
            </span>
          )}
        </button>
      )}
      <span className="plan-list-row-actions">
        {!list.working && (
          <RowAction
            label={`Make ${list.name} the working list`}
            onChoose={() => {
              closeThen(() => {
                onMakeWorking(list.id);
              });
            }}
          >
            <WorkingIcon />
          </RowAction>
        )}
        <RowAction
          label={`Rename list ${list.name}`}
          onChoose={() => {
            setRenamedListId(list.id);
          }}
        >
          <PencilIcon />
        </RowAction>
        {deletable && (
          <RowAction
            label={`Delete list ${list.name}`}
            danger
            onChoose={() => {
              askToDelete(list);
            }}
          >
            <TrashIcon />
          </RowAction>
        )}
      </span>
    </fieldset>
  );
  const confirmQuestion = (list: PlanList, stepCount: number) =>
    stepCount === 0
      ? `Delete ${list.name}?`
      : `Delete ${list.name} and its ${String(stepCount)} ${stepWord(stepCount)}?`;
  return (
    <div className="plan-lists" ref={root}>
      {addingList ? (
        <NameField
          label="New list name"
          initial=""
          onSave={(name) => {
            stopAddingList();
            onAdd(name).catch(() => undefined);
          }}
          onCancel={stopAddingList}
        />
      ) : (
        <button
          ref={menuButton}
          type="button"
          className="plan-list-button"
          data-single={lists.length === 1}
          aria-label={`Plan list: ${buttonName}${newsElsewhere ? ', steps done in other lists' : ''}`}
          title={
            newsElsewhere
              ? 'Steps were done in other lists since you looked'
              : shown.working && !showsAll
                ? workingListTitle
                : 'Plan list'
          }
          aria-haspopup="menu"
          aria-expanded={popup.kind === 'menu'}
          onClick={() => {
            setPopup(
              popup.kind === 'closed' ? { kind: 'menu', focusListId: null } : { kind: 'closed' },
            );
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return;
            event.preventDefault();
            setPopup({ kind: 'menu', focusListId: null });
          }}
        >
          {shown.working && !showsAll && <WorkingMark />}
          <span className="plan-list-button-name">{buttonName}</span>
          {newsElsewhere && <span className="plan-list-news" aria-hidden="true" />}
          <Caret />
        </button>
      )}
      {popup.kind === 'menu' && (
        <div
          ref={menu}
          role="menu"
          aria-label="Plan lists"
          className="plan-list-popup-frame"
          tabIndex={-1}
          onKeyDown={onMenuKey}
        >
          <NewItemTab label="New list" onChoose={startAddingList} />
          <div className="pane-menu-popup plan-list-popup">
            {lists.length > 1 && allListsRow}
            {lists.map(rowOf)}
          </div>
        </div>
      )}
      {popup.kind === 'confirm-delete' && (
        <div
          ref={menu}
          role="alertdialog"
          aria-label={confirmQuestion(popup.list, popup.stepCount)}
          className="pane-menu-popup plan-list-popup plan-list-confirm"
          onKeyDown={onMenuKey}
        >
          <p>{confirmQuestion(popup.list, popup.stepCount)}</p>
          {popup.stepCount > 0 && (
            <p className="plan-list-confirm-note">
              The {popup.stepCount} {stepWord(popup.stepCount)}{' '}
              {popup.stepCount === 1 ? 'is' : 'are'} deleted for good.
            </p>
          )}
          <div className="plan-list-confirm-actions">
            <button type="button" onClick={closeAndRefocus}>
              Cancel
            </button>
            <button
              type="button"
              className="button-danger"
              onClick={() => {
                const { list, stepCount } = popup;
                closeThen(() => {
                  onDelete(list.id, stepCount > 0);
                });
              }}
            >
              {popup.stepCount === 0 ? 'Delete list' : 'Delete list and steps'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
