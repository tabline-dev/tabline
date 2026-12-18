import type { PlanList } from '@tracker/core/types';
import { usePopupMenu } from '../workbench/use-popup-menu.ts';

export interface MoveToListMenuProps {
  readonly buttonLabel: string;
  readonly menuLabel: string;
  readonly lists: readonly PlanList[];
  readonly onMove: (listId: number) => void;
}

export function MoveToListMenu({ buttonLabel, menuLabel, lists, onMove }: MoveToListMenuProps) {
  const { open, toggle, closeAndRefocus, root, button, menu, onMenuKeyDown } = usePopupMenu();
  return (
    <span className="move-to-list" ref={root}>
      <button
        ref={button}
        type="button"
        className="move-to-list-button"
        aria-label={buttonLabel}
        title="Move to list"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        ⇄
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={menuLabel}
          className="pane-menu-popup move-to-list-popup"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
        >
          <span className="pane-menu-heading" aria-hidden="true">
            Move to list
          </span>
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeAndRefocus();
                onMove(list.id);
              }}
            >
              {list.name}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
