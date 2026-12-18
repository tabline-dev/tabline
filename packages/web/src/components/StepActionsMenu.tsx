import type { SettableStepStatus } from '@tracker/core/step-status';
import type { PlanItem, PlanList } from '@tracker/core/types';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { resumedStatusOf } from '../workbench/step-pause.ts';
import { usePopupMenu } from '../workbench/use-popup-menu.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { LineIcon } from './LineIcon.tsx';
import { PauseGlyph } from './PauseGlyph.tsx';

export interface StepActionsMenuProps {
  readonly item: PlanItem;
  readonly sendable: boolean;
  readonly unsendableReason: string;
  readonly otherLists: readonly PlanList[];
  readonly onAsk: () => void;
  readonly onSetStatus: (status: SettableStepStatus) => void;
  readonly onMoveToList: (listId: number) => void;
  readonly onDelete: () => void;
}

type ListsOpening = 'pointer' | 'choice';

const flyoutCloseMs = 200;
const flyoutGap = 2;
const flyoutRaise = 5;

function flyoutPlaceOf(anchor: DOMRect, width: number): CSSProperties {
  const right = anchor.right + flyoutGap;
  const left = right + width <= window.innerWidth ? right : anchor.left - flyoutGap - width;
  return { left: Math.max(0, left), top: anchor.top - flyoutRaise };
}

function MenuIcon({ children }: { readonly children: ReactNode }) {
  return (
    <LineIcon className="step-menu-icon" size={15}>
      {children}
    </LineIcon>
  );
}

export function StepActionsMenu({
  item,
  sendable,
  unsendableReason,
  otherLists,
  onAsk,
  onSetStatus,
  onMoveToList,
  onDelete,
}: StepActionsMenuProps) {
  const { open, toggle, closeAndRefocus, root, button, menu, onMenuKeyDown } = usePopupMenu();
  const paused = (item.pausedAt ?? null) !== null;
  const phone = usePhoneScreen();
  const [opening, setOpening] = useState<ListsOpening | null>(null);
  const listsOpen = opening !== null;
  const setListsOpen = (shown: boolean) => {
    setOpening(shown ? 'choice' : null);
  };
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const moveTo = useRef<HTMLButtonElement>(null);
  const lists = useRef<HTMLDivElement>(null);
  const closing = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (opening === 'choice')
      lists.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [opening]);
  useEffect(
    () => () => {
      window.clearTimeout(closing.current);
    },
    [],
  );
  useLayoutEffect(() => {
    const anchor = moveTo.current?.getBoundingClientRect();
    const width = lists.current?.offsetWidth;
    if (!listsOpen || phone || anchor === undefined || width === undefined) return;
    setPlace(flyoutPlaceOf(anchor, width));
  }, [listsOpen, phone]);
  const keepLists = () => {
    window.clearTimeout(closing.current);
  };
  const hoverLists = (pointerType: string) => {
    if (phone || pointerType !== 'mouse') return;
    keepLists();
    if (opening === null) setOpening('pointer');
  };
  const leaveLists = (pointerType: string) => {
    if (phone || pointerType !== 'mouse') return;
    keepLists();
    closing.current = window.setTimeout(() => {
      setOpening(null);
    }, flyoutCloseMs);
  };
  const choose = (action: () => void) => () => {
    closeAndRefocus();
    action();
  };
  return (
    <span className="step-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className="step-menu-button"
        aria-label={`More actions for step ${item.text}`}
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setListsOpen(false);
          toggle();
        }}
      >
        <LineIcon className="step-menu-button-icon" size={15}>
          <circle cx="5" cy="12" r="1.3" fill="currentColor" />
          <circle cx="12" cy="12" r="1.3" fill="currentColor" />
          <circle cx="19" cy="12" r="1.3" fill="currentColor" />
        </LineIcon>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={`Actions for ${item.text}`}
          className="pane-menu-popup step-menu-popup"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="step-menu-item"
            aria-label={`Ask about step ${item.text}`}
            aria-disabled={!sendable}
            title={sendable ? 'Ask the session about this step' : unsendableReason}
            onClick={() => {
              if (sendable) choose(onAsk)();
            }}
          >
            <MenuIcon>
              <circle cx="12" cy="12" r="9" />
              <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01" />
            </MenuIcon>
            Ask
          </button>
          {!item.done && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="step-menu-item"
              aria-label={`${paused ? 'Resume' : 'Pause'} step ${item.text}`}
              title={
                paused ? 'Resume this step' : 'Pause: Send open steps and auto-send skip this step'
              }
              onClick={choose(() => {
                onSetStatus(paused ? resumedStatusOf(item) : 'paused');
              })}
            >
              <span className="step-menu-icon">
                <PauseGlyph paused={paused} />
              </span>
              {paused ? 'Resume' : 'Pause'}
            </button>
          )}
          {otherLists.length > 0 && (
            <div
              className="step-menu-submenu"
              onPointerEnter={(event) => {
                hoverLists(event.pointerType);
              }}
              onPointerLeave={(event) => {
                leaveLists(event.pointerType);
              }}
            >
              <button
                ref={moveTo}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`step-menu-item step-menu-move-to${phone ? ' step-menu-move-to-inline' : ''}`}
                aria-haspopup="menu"
                aria-expanded={listsOpen}
                onClick={() => {
                  setListsOpen(opening !== 'choice');
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  setListsOpen(true);
                }}
              >
                <MenuIcon>
                  <path d="M5 12h13M13 7l5 5-5 5" />
                </MenuIcon>
                Move to
                <LineIcon className="step-menu-chevron" size={13}>
                  <path d="m9 6 6 6-6 6" />
                </LineIcon>
              </button>
              {listsOpen && (
                <div
                  ref={lists}
                  role="menu"
                  aria-label={`Move ${item.text} to`}
                  className={phone ? 'step-menu-lists' : 'step-menu-lists step-menu-flyout'}
                  style={phone ? undefined : (place ?? { visibility: 'hidden' })}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft') return;
                    event.preventDefault();
                    event.stopPropagation();
                    setListsOpen(false);
                    moveTo.current?.focus();
                  }}
                >
                  {otherLists.map((list) => (
                    <button
                      key={list.id}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className="step-menu-item"
                      onClick={choose(() => {
                        onMoveToList(list.id);
                      })}
                    >
                      {list.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <hr className="pane-menu-separator" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="step-menu-item step-menu-delete"
            aria-label={`Delete step ${item.text}`}
            onClick={choose(onDelete)}
          >
            <MenuIcon>
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </MenuIcon>
            Delete
          </button>
        </div>
      )}
    </span>
  );
}
