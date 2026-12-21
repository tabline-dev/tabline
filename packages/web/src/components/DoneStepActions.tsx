import type { PlanItem, PlanList } from '@tracker/core/types';
import { AskIcon } from './AskIcon.tsx';
import { DeleteIcon } from './DeleteIcon.tsx';
import { MoveToListMenu } from './MoveToListMenu.tsx';

export interface DoneStepActionsProps {
  readonly item: PlanItem;
  readonly sendable: boolean;
  readonly unsendableReason: string;
  readonly otherLists: readonly PlanList[];
  readonly onAsk: () => void;
  readonly onMoveToList: (listId: number) => void;
  readonly onDelete: () => void;
}

export function DoneStepActions({
  item,
  sendable,
  unsendableReason,
  otherLists,
  onAsk,
  onMoveToList,
  onDelete,
}: DoneStepActionsProps) {
  return (
    <>
      <button
        type="button"
        className="done-step-action done-step-ask"
        aria-label={`Ask about step ${item.text}`}
        aria-disabled={!sendable}
        title={sendable ? 'Ask the session about this step' : unsendableReason}
        onClick={() => {
          if (sendable) onAsk();
        }}
      >
        <AskIcon className="done-step-icon" size={15} />
      </button>
      {otherLists.length > 0 && (
        <MoveToListMenu
          buttonLabel={`Move step ${item.text} to another list`}
          menuLabel={`Move ${item.text} to`}
          lists={otherLists}
          onMove={onMoveToList}
        />
      )}
      <button
        type="button"
        className="done-step-action done-step-delete"
        aria-label={`Delete step ${item.text}`}
        title="Delete"
        onClick={onDelete}
      >
        <DeleteIcon className="done-step-icon" size={15} />
      </button>
    </>
  );
}
