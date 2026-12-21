import type { SettableStepStatus } from '@tracker/core/step-status';
import type { PlanItem, PlanList } from '@tracker/core/types';
import { type RefObject, useLayoutEffect, useState } from 'react';
import { isPausedByHand, resumedStatusOf } from '../workbench/step-pause.ts';
import { LineIcon } from './LineIcon.tsx';
import { MoveToListMenu } from './MoveToListMenu.tsx';
import { PauseGlyph } from './PauseGlyph.tsx';
import { StepQuestion } from './StepQuestion.tsx';

export interface StepStatusChange {
  readonly itemId: number;
  readonly status: SettableStepStatus;
}

export interface SelectedStepsToolbarProps {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly steps: readonly PlanItem[];
  readonly rowOf: (itemId: number) => Element | null | undefined;
  readonly sendable: boolean;
  readonly unsendableReason: string;
  readonly otherLists: readonly PlanList[];
  readonly onSend: (itemIds: readonly number[]) => void;
  readonly onAsk: (itemIds: readonly number[], question: string) => Promise<void>;
  readonly onToggle: (itemIds: readonly number[], done: boolean) => void;
  readonly onSetStatuses: (changes: readonly StepStatusChange[]) => void;
  readonly onMoveToList: ((itemIds: readonly number[], listId: number) => void) | null;
  readonly onDelete: (itemIds: readonly number[]) => void;
  readonly onClear: () => void;
}

const toolbarGapPixels = 4;

function scrollBoxTop(element: Element): number {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') return parent.getBoundingClientRect().top;
  }
  return 0;
}

function placeAboveOrBelow(toolbar: HTMLElement, firstRow: Element, lastRow: Element): void {
  const container = toolbar.offsetParent ?? toolbar.parentElement;
  if (container === null) return;
  const box = container.getBoundingClientRect();
  const firstBox = firstRow.getBoundingClientRect();
  const height = toolbar.offsetHeight;
  const listTop = firstRow.parentElement?.getBoundingClientRect().top ?? 0;
  const roomTop = Math.max(listTop, scrollBoxTop(firstRow));
  const fitsAbove = firstBox.top - height - toolbarGapPixels >= roomTop;
  const top = fitsAbove
    ? firstBox.top - box.top - height - toolbarGapPixels
    : lastRow.getBoundingClientRect().bottom - box.top + toolbarGapPixels;
  toolbar.style.top = `${String(top)}px`;
  toolbar.dataset['side'] = fitsAbove ? 'above' : 'below';
}

function idsOf(steps: readonly PlanItem[]): number[] {
  return steps.map((step) => step.id);
}

export function SelectedStepsToolbar({
  ref: root,
  steps,
  rowOf,
  sendable,
  unsendableReason,
  otherLists,
  onSend,
  onAsk,
  onToggle,
  onSetStatuses,
  onMoveToList,
  onDelete,
  onClear,
}: SelectedStepsToolbarProps) {
  const [asking, setAsking] = useState(false);
  useLayoutEffect(() => {
    const first = steps[0];
    const last = steps.at(-1);
    if (root.current === null || first === undefined || last === undefined) return;
    const firstRow = rowOf(first.id);
    const lastRow = rowOf(last.id);
    if (firstRow !== null && firstRow !== undefined && lastRow !== null && lastRow !== undefined) {
      placeAboveOrBelow(root.current, firstRow, lastRow);
    }
  });
  const openSteps = steps.filter((step) => !step.done);
  const doneSteps = steps.filter((step) => step.done);
  const sendableSteps = openSteps.filter((step) => !isPausedByHand(step));
  const allOpenPaused = openSteps.length > 0 && sendableSteps.length === 0;
  return (
    <div ref={root} role="toolbar" aria-label="Selected steps" className="selected-steps-toolbar">
      <span className="selected-steps-count">
        {`${String(steps.length)} selected`}
        <button
          type="button"
          className="selected-steps-clear"
          aria-label="Clear selection"
          title="Clear selection (Esc)"
          onClick={onClear}
        >
          <LineIcon className="selected-steps-clear-icon" size={12}>
            <path d="M7 7l10 10M17 7L7 17" />
          </LineIcon>
        </button>
      </span>
      <span className="selected-steps-actions">
        {sendableSteps.length > 0 && (
          <button
            type="button"
            className="send-button"
            aria-label="Send selected steps to the session"
            aria-disabled={!sendable}
            title={sendable ? 'Send to the session' : unsendableReason}
            onClick={() => {
              if (!sendable) return;
              onSend(idsOf(sendableSteps));
              onClear();
            }}
          >
            ➤
          </button>
        )}
        <button
          type="button"
          className="ask-steps-button"
          aria-label="Ask about selected steps"
          aria-disabled={!sendable}
          aria-expanded={asking}
          title={sendable ? 'Ask about these steps' : unsendableReason}
          onClick={() => {
            if (sendable) setAsking(!asking);
          }}
        >
          <LineIcon className="selected-steps-icon" size={14}>
            <path d="M4 5h16v11H10l-5 4v-4H4Z" />
          </LineIcon>
        </button>
        {openSteps.length > 0 && (
          <button
            type="button"
            aria-label="Mark selected steps done"
            title="Mark done"
            onClick={() => {
              onToggle(idsOf(openSteps), true);
              onClear();
            }}
          >
            <LineIcon className="selected-steps-icon" size={14}>
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </LineIcon>
          </button>
        )}
        {doneSteps.length > 0 && (
          <button
            type="button"
            aria-label="Mark selected steps not done"
            title="Mark not done"
            onClick={() => {
              onToggle(idsOf(doneSteps), false);
              onClear();
            }}
          >
            <LineIcon className="selected-steps-icon" size={14}>
              <rect x="5" y="5" width="14" height="14" rx="3" />
            </LineIcon>
          </button>
        )}
        {openSteps.length > 0 && (
          <button
            type="button"
            className="pause-step-button"
            aria-label={allOpenPaused ? 'Resume selected steps' : 'Pause selected steps'}
            title={
              allOpenPaused
                ? 'Resume these steps'
                : 'Pause: Send open steps and auto-send skip these steps'
            }
            onClick={() => {
              onSetStatuses(
                allOpenPaused
                  ? openSteps.map((step) => ({ itemId: step.id, status: resumedStatusOf(step) }))
                  : sendableSteps.map((step) => ({ itemId: step.id, status: 'paused' })),
              );
              onClear();
            }}
          >
            <PauseGlyph paused={allOpenPaused} />
          </button>
        )}
        {onMoveToList !== null && otherLists.length > 0 && (
          <MoveToListMenu
            buttonLabel="Move selected steps to another list"
            menuLabel="Move selected steps to"
            lists={otherLists}
            onMove={(listId) => {
              onMoveToList(idsOf(steps), listId);
              onClear();
            }}
          />
        )}
        <button
          type="button"
          className="delete-button"
          aria-label="Delete selected steps"
          title="Delete"
          onClick={() => {
            onDelete(idsOf(steps));
            onClear();
          }}
        >
          ×
        </button>
      </span>
      {asking && (
        <StepQuestion
          label="Question about selected steps"
          placeholder="Ask the session about these steps"
          onAsk={(question) => onAsk(idsOf(steps), question).then(onClear)}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}
