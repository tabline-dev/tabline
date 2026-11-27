import type { PlanItem } from '@tracker/core/types';
import { useState } from 'react';
import { authorName } from '../authors.ts';
import { clockTime } from '../time.ts';
import { EditableText } from './EditableText.tsx';

export interface PlanChecklistProps {
  readonly items: readonly PlanItem[];
  readonly onToggle: (itemId: number, done: boolean) => void;
  readonly onAdd: (text: string) => Promise<void>;
  readonly onRename: (itemId: number, text: string) => void;
  readonly onMove: (itemId: number, to: number) => void;
}

export function PlanChecklist({ items, onToggle, onAdd, onRename, onMove }: PlanChecklistProps) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [newStep, setNewStep] = useState('');
  return (
    <div className="checklist">
      <ol>
        {items.map((item) => (
          <li
            key={item.id}
            className={`step${item.done ? ' step-done' : ''}${dragged === item.id ? ' dragging' : ''}`}
            draggable
            onDragStart={() => {
              setDragged(item.id);
            }}
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDrop={() => {
              if (dragged !== null && dragged !== item.id) onMove(dragged, item.position);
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
              {item.position > 1 && (
                <button
                  type="button"
                  aria-label={`Move ${item.text} up`}
                  onClick={() => {
                    onMove(item.id, item.position - 1);
                  }}
                >
                  ↑
                </button>
              )}
              {item.position < items.length && (
                <button
                  type="button"
                  aria-label={`Move ${item.text} down`}
                  onClick={() => {
                    onMove(item.id, item.position + 1);
                  }}
                >
                  ↓
                </button>
              )}
            </span>
            {item.done && item.doneBy !== null && item.doneAt !== null && (
              <span className="checked-by">{`${authorName(item.doneBy)}, ${clockTime(item.doneAt)}`}</span>
            )}
          </li>
        ))}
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
