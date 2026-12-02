import type { ItemPlacement, PlanItem } from '@tracker/core/types';
import { useState } from 'react';
import { authorName } from '../authors.ts';
import { clockTime } from '../time.ts';
import { EditableText } from './EditableText.tsx';

export interface PlanChecklistProps {
  readonly items: readonly PlanItem[];
  readonly onToggle: (itemId: number, done: boolean) => void;
  readonly onAdd: (text: string) => Promise<void>;
  readonly onRename: (itemId: number, text: string) => void;
  readonly onMove: (itemId: number, placement: ItemPlacement) => void;
}

export function PlanChecklist({ items, onToggle, onAdd, onRename, onMove }: PlanChecklistProps) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [newStep, setNewStep] = useState('');
  return (
    <div className="checklist">
      <ol>
        {items.map((item, index) => {
          const previous = items[index - 1];
          const next = items[index + 1];
          return (
            <li
              key={item.id}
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
              <input
                type="checkbox"
                aria-label={`Done: ${item.text}`}
                checked={item.done}
                onChange={(event) => {
                  onToggle(item.id, event.target.checked);
                }}
              />
              <EditableText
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
              </span>
            </li>
          );
        })}
      </ol>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = newStep.trim();
          if (text === '') return;
          onAdd(text).then(
            () => {
              setNewStep('');
            },
            () => undefined,
          );
        }}
      >
        <input
          aria-label="New step"
          placeholder="Add a step"
          value={newStep}
          onChange={(event) => {
            setNewStep(event.target.value);
          }}
        />
      </form>
    </div>
  );
}
