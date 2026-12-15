import {
  type ItemPlacement,
  type PlanItem,
  type Substep,
  substepNumber,
} from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type AuthorNames, authorName, useAuthors } from '../authors.ts';
import { requestIdFor, type SentDraft } from '../compose-request.ts';
import { singleLine } from '../single-line.ts';
import { clockTime } from '../time.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import { useRowDrag } from '../workbench/use-row-drag.ts';
import { DeviceSignature } from './DeviceSignature.tsx';
import { EditableText } from './EditableText.tsx';
import { linkedText } from './ReferenceText.tsx';

export interface SubstepActions {
  readonly onAdd: (stepId: number, text: string, requestId: string) => Promise<void>;
  readonly onToggle: (substepId: number, done: boolean) => void;
  readonly onRename: (substepId: number, text: string) => void;
  readonly onMove: (substepId: number, placement: ItemPlacement) => void;
  readonly onDelete: (substepId: number, returnFocus: () => void) => void;
}

const primaryButton = 0;

export function SubstepCount({
  step,
  shown,
  onShow,
}: {
  readonly step: PlanItem;
  readonly shown: boolean;
  readonly onShow: (shown: boolean) => void;
}) {
  const doneCount = step.substeps.filter((substep) => substep.done).length;
  const total = step.substeps.length;
  const leftOpen = step.done && doneCount < total;
  const counted = `${String(doneCount)} of ${String(total)} sub-steps done`;
  return (
    <button
      type="button"
      className={`substep-count${leftOpen ? ' substep-count-left-open' : ''}`}
      aria-expanded={shown}
      aria-label={`${counted}, step ${step.text}`}
      title={`${counted}. ${shown ? 'Hide them' : 'Show them'}`}
      onClick={() => {
        onShow(!shown);
      }}
    >
      {`${String(doneCount)}/${String(total)}`}
    </button>
  );
}

function NewSubstepField({
  step,
  onAdd,
  onClose,
}: {
  readonly step: PlanItem;
  readonly onAdd: SubstepActions['onAdd'];
  readonly onClose: () => void;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const failedDraft = useRef<SentDraft | null>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  const add = () => {
    const cleaned = singleLine(text);
    if (cleaned === '') return;
    const requestId = requestIdFor(cleaned, [], failedDraft.current);
    setText('');
    onAdd(step.id, cleaned, requestId).then(
      () => {
        failedDraft.current = null;
      },
      () => {
        failedDraft.current = { text: cleaned, attachmentIds: [], requestId };
        setText((current) => (current === '' ? cleaned : `${cleaned} ${current}`));
      },
    );
  };
  return (
    <input
      ref={field}
      type="text"
      className="substep-new"
      aria-label={`New sub-step of ${step.text}`}
      placeholder="Add a sub-step"
      enterKeyHint="done"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          add();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      onBlur={() => {
        if (singleLine(text) === '') onClose();
      }}
    />
  );
}

function signatureOf(substep: Substep, authors: AuthorNames): string | undefined {
  return substep.doneBy === null || substep.doneAt === null
    ? undefined
    : `${authorName(substep.doneBy, authors)}, ${clockTime(substep.doneAt)}`;
}

export interface SubstepListProps {
  readonly step: PlanItem;
  readonly touch: boolean;
  readonly toolsShown: boolean;
  readonly adding: boolean;
  readonly actions: SubstepActions;
  readonly links: ReferenceLinks | undefined;
  readonly onCloseAdding: () => void;
}

export function SubstepList({
  step,
  touch,
  toolsShown,
  adding,
  actions,
  links,
  onCloseAdding,
}: SubstepListProps) {
  const list = useRef<HTMLOListElement>(null);
  const authors = useAuthors();
  const { substeps } = step;
  const { draggedId, markedGap, press, rowHandlers } = useRowDrag({
    rows: substeps,
    rowSelector: '.substep',
    onMove: actions.onMove,
  });
  const moveByKey = (event: KeyboardEvent, substep: Substep, index: number) => {
    event.stopPropagation();
    if (event.target instanceof HTMLTextAreaElement) return;
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const up = event.key === 'ArrowUp';
    const neighbour = substeps[up ? index - 1 : index + 1];
    if (neighbour === undefined) return;
    actions.onMove(substep.id, up ? { before: neighbour.id } : { after: neighbour.id });
  };
  const focusAfterDeleting = (nextId: number | undefined) => () => {
    list.current
      ?.querySelector<HTMLElement>(`[data-substep-id="${String(nextId)}"] .delete-button`)
      ?.focus();
  };
  return (
    <div className="substeps">
      {substeps.length > 0 && (
        <ol ref={list} aria-label={`Sub-steps of ${step.text}`}>
          {substeps.map((substep, index) => {
            const number = substepNumber(step, substep);
            return (
              <li
                key={substep.id}
                data-substep-id={substep.id}
                className={`substep${substep.done ? ' substep-done' : ''}${draggedId === substep.id ? ' dragging' : ''}${markedGap === index ? ' step-gap-before' : ''}${markedGap === index + 1 && index === substeps.length - 1 ? ' step-gap-after' : ''}`}
                title={signatureOf(substep, authors)}
                aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
                onPointerDown={(event) => {
                  if (event.button !== primaryButton || !(event.target instanceof Element)) return;
                  if (event.target.closest('input, textarea, .delete-button') !== null) return;
                  const byFinger = event.pointerType === 'touch' || event.pointerType === 'pen';
                  if (byFinger && event.target.closest('.step-grip') === null) return;
                  press(event, substep.id, index);
                }}
                {...rowHandlers}
                onKeyDown={(event) => {
                  moveByKey(event, substep, index);
                }}
              >
                {toolsShown && (
                  <span className="step-grip substep-grip" aria-hidden="true">
                    ⋮⋮
                  </span>
                )}
                <label className="step-check">
                  <input
                    type="checkbox"
                    aria-label={`Done: ${substep.text}`}
                    checked={substep.done}
                    onChange={(event) => {
                      actions.onToggle(substep.id, event.target.checked);
                    }}
                  />
                </label>
                <span className="step-number">{number}</span>
                <div className="substep-body">
                  <EditableText
                    wraps
                    value={substep.text}
                    linkedValue={
                      linkedText(substep.text, links) ?? (touch ? substep.text : undefined)
                    }
                    label={`sub-step ${number}`}
                    onSave={(text) => {
                      actions.onRename(substep.id, text);
                    }}
                  />
                  <DeviceSignature signed={substep} />
                </div>
                {toolsShown && (
                  <button
                    type="button"
                    className="delete-button substep-delete"
                    aria-label={`Delete sub-step ${substep.text}`}
                    onClick={() => {
                      actions.onDelete(
                        substep.id,
                        focusAfterDeleting((substeps[index + 1] ?? substeps[index - 1])?.id),
                      );
                    }}
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {adding && <NewSubstepField step={step} onAdd={actions.onAdd} onClose={onCloseAdding} />}
    </div>
  );
}
