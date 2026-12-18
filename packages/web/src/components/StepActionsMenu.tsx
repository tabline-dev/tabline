import type { SettableStepStatus } from '@tracker/core/step-status';
import type { PlanItem, PlanList } from '@tracker/core/types';
import type { ReactNode } from 'react';
import { resumedStatusOf } from '../workbench/step-pause.ts';
import { usePopupMenu } from '../workbench/use-popup-menu.ts';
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
        onClick={toggle}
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
            <span className="pane-menu-heading" aria-hidden="true">
              Move to
            </span>
          )}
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
              <MenuIcon>
                <path d="M5 12h13M13 7l5 5-5 5" />
              </MenuIcon>
              {list.name}
            </button>
          ))}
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
