import type { ItemPlacement, PlanItem } from '@tracker/core/types';
import { useRef, useState } from 'react';
import { authorName } from '../authors.ts';
import { singleLine } from '../single-line.ts';
import { clockTime } from '../time.ts';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';
import { EditableText } from './EditableText.tsx';

export const noLiveSessionReason = 'Start or open the session first';

export interface PlanChecklistProps {
  readonly items: readonly PlanItem[];
  readonly sendable: boolean;
  readonly unsendableReason?: string;
  readonly sessionPaused?: boolean;
  readonly onSend: (itemIds: readonly number[]) => void;
  readonly onToggle: (itemId: number, done: boolean) => void;
  readonly onAdd: (text: string) => Promise<void>;
  readonly onRename: (itemId: number, text: string) => void;
  readonly onMove: (itemId: number, placement: ItemPlacement) => void;
  readonly onDelete: (itemId: number, returnFocus: () => void) => void;
}

export function PlanChecklist({
  items,
  sendable,
  unsendableReason = noLiveSessionReason,
  sessionPaused = false,
  onSend,
  onToggle,
  onAdd,
  onRename,
  onMove,
  onDelete,
}: PlanChecklistProps) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [newStep, setNewStep] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const newStepField = useRef<HTMLTextAreaElement>(null);
  const focusAfterDeleting = (nextId: number | undefined) => () => {
    const nextDelete =
      nextId === undefined
        ? null
        : list.current?.querySelector<HTMLElement>(
            `[data-step-id="${String(nextId)}"] .delete-button`,
          );
    (nextDelete ?? newStepField.current)?.focus();
  };
  const addNewStep = () => {
    const text = singleLine(newStep);
    if (text === '') return;
    onAdd(text).then(
      () => {
        setNewStep('');
      },
      () => undefined,
    );
  };
  return (
    <div className="checklist">
      <ol ref={list}>
        {items.map((item, index) => {
          const previous = items[index - 1];
          const next = items[index + 1];
          const started = item.startedAt !== null && !item.done;
          return (
            <li
              key={item.id}
              data-step-id={item.id}
              className={`step${item.done ? ' step-done' : ''}${dragged === item.id ? ' dragging' : ''}`}
              title={
                item.done && item.doneBy !== null && item.doneAt !== null
                  ? `${authorName(item.doneBy)}, ${clockTime(item.doneAt)}`
                  : undefined
              }
              draggable
              onDragStart={() => {
                setDragged(item.id);
              }}
              onDragOver={(event) => {
                event.preventDefault();
              }}
              onDrop={() => {
                const draggedItem = items.find((candidate) => candidate.id === dragged);
                if (draggedItem !== undefined && draggedItem.id !== item.id) {
                  onMove(
                    draggedItem.id,
                    draggedItem.position < item.position ? { after: item.id } : { before: item.id },
                  );
                }
                setDragged(null);
              }}
              onDragEnd={() => {
                setDragged(null);
              }}
            >
              <span className={`step-check${started ? ' step-check-started' : ''}`}>
                <input
                  type="checkbox"
                  aria-label={`Done: ${item.text}`}
                  checked={item.done}
                  onChange={(event) => {
                    onToggle(item.id, event.target.checked);
                  }}
                />
                {started && sessionPaused && (
                  <>
                    <span className="indicator indicator-paused" aria-hidden="true" />
                    <span className="visually-hidden">Paused on this step</span>
                  </>
                )}
                {started && !sessionPaused && (
                  <>
                    <span className="indicator indicator-spinner" aria-hidden="true" />
                    <span className="visually-hidden">Working on this step</span>
                  </>
                )}
              </span>
              <EditableText
                wraps
                value={item.text}
                label={`step ${String(item.position)}`}
                onSave={(text) => {
                  onRename(item.id, text);
                }}
              />
              <span className="step-tools">
                {previous !== undefined && (
                  <button
                    type="button"
                    aria-label={`Move ${item.text} up`}
                    onClick={() => {
                      onMove(item.id, { before: previous.id });
                    }}
                  >
                    ↑
                  </button>
                )}
                {next !== undefined && (
                  <button
                    type="button"
                    aria-label={`Move ${item.text} down`}
                    onClick={() => {
                      onMove(item.id, { after: next.id });
                    }}
                  >
                    ↓
                  </button>
                )}
                {!item.done && (
                  <button
                    type="button"
                    className="send-button"
                    aria-label={`Send step ${item.text} to the session`}
                    aria-disabled={!sendable}
                    title={sendable ? 'Send to the session' : unsendableReason}
                    onClick={() => {
                      if (sendable) onSend([item.id]);
                    }}
                  >
                    ➤
                  </button>
                )}
                <button
                  type="button"
                  className="delete-button"
                  aria-label={`Delete step ${item.text}`}
                  onClick={() => {
                    onDelete(item.id, focusAfterDeleting(next?.id));
                  }}
                >
                  ×
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <form
        className="compose"
        onSubmit={(event) => {
          event.preventDefault();
          addNewStep();
        }}
      >
        <AutoGrowTextArea
          ref={newStepField}
          aria-label="New step"
          placeholder="Add a step"
          className={`compose-field${newStep.trim() === '' ? '' : ' compose-field-with-button'}`}
          value={newStep}
          onEnter={addNewStep}
          onChange={(event) => {
            setNewStep(event.target.value);
          }}
        />
        {newStep.trim() !== '' && (
          <button type="submit" className="compose-button">
            Add step
          </button>
        )}
      </form>
    </div>
  );
}
