import {
  type ItemPlacement,
  type PastQuestion,
  type PlanItem,
  type Substep,
  substepNumber,
} from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type { UploadFile } from '../attachment-uploads.ts';
import { type AuthorNames, authorName, useAuthors } from '../authors.ts';
import { singleLine } from '../single-line.ts';
import { clockTime } from '../time.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import { useRowDrag } from '../workbench/use-row-drag.ts';
import { AskIcon } from './AskIcon.tsx';
import { AttachmentList } from './Attachments.tsx';
import { ComposeField } from './ComposeField.tsx';
import { DeviceSignature } from './DeviceSignature.tsx';
import { EditableText } from './EditableText.tsx';
import { PastQuestionCount, PastQuestionList } from './PastQuestions.tsx';
import { linkedText } from './ReferenceText.tsx';
import { StepQuestion } from './StepQuestion.tsx';

export interface SubstepActions {
  readonly onAsk: (stepId: number, substepId: number, question: string) => Promise<void>;
  readonly onSend: (stepId: number, substepIds: readonly number[]) => void;
  readonly onAdd: (
    stepId: number,
    text: string,
    attachmentIds: readonly number[],
    requestId: string,
  ) => Promise<void>;
  readonly onToggle: (substepId: number, done: boolean) => void;
  readonly onRename: (substepId: number, text: string, attachmentIds: readonly number[]) => void;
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
  onUpload,
  onClose,
}: {
  readonly step: PlanItem;
  readonly onAdd: SubstepActions['onAdd'];
  readonly onUpload: UploadFile | undefined;
  readonly onClose: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  return (
    <div className="substep-new">
      <ComposeField
        ref={field}
        label={`New sub-step of ${step.text}`}
        placeholder="Add a sub-step"
        submitLabel="Add sub-step"
        cleanText={singleLine}
        onAdd={(text, attachmentIds, requestId) => onAdd(step.id, text, attachmentIds, requestId)}
        onUpload={onUpload}
        onDismiss={onClose}
      />
    </div>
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
  readonly sendable: boolean;
  readonly unsendableReason: string;
  readonly actions: SubstepActions;
  readonly pastQuestions: readonly PastQuestion[];
  readonly onReply: (threadId: number, question: string) => Promise<void>;
  readonly links: ReferenceLinks | undefined;
  readonly onUpload: UploadFile | undefined;
  readonly onCloseAdding: () => void;
}

export function SubstepList({
  step,
  touch,
  toolsShown,
  adding,
  sendable,
  unsendableReason,
  actions,
  pastQuestions,
  onReply,
  links,
  onUpload,
  onCloseAdding,
}: SubstepListProps) {
  const list = useRef<HTMLOListElement>(null);
  const authors = useAuthors();
  const { substeps } = step;
  const [askedId, setAskedId] = useState<number | null>(null);
  const [answersShownFor, setAnswersShownFor] = useState<number | null>(null);
  const openCount = step.done ? 0 : substeps.filter((substep) => !substep.done).length;
  const { draggedId, markedGap, press, rowHandlers } = useRowDrag({
    rows: substeps,
    rowSelector: '.substep',
    onMove: actions.onMove,
  });
  const moveByKey = (event: KeyboardEvent, substep: Substep, index: number) => {
    event.stopPropagation();
    if (event.target instanceof HTMLTextAreaElement) return;
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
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
            const asked = pastQuestions.filter((question) => question.substepId === substep.id);
            const showsAnswers = asked.length > 0 && answersShownFor === substep.id;
            return (
              <li
                key={substep.id}
                data-substep-id={substep.id}
                className={`substep${substep.done ? ' substep-done' : ''}${draggedId === substep.id ? ' dragging' : ''}${markedGap === index ? ' step-gap-before' : ''}${markedGap === index + 1 && index === substeps.length - 1 ? ' step-gap-after' : ''}`}
                title={signatureOf(substep, authors)}
                aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
                onPointerDown={(event) => {
                  if (event.button !== primaryButton || !(event.target instanceof Element)) return;
                  if (
                    event.target.closest(
                      'input, textarea, .substep-tool, .substep-count, .step-question, .past-questions, .step-editor, .attachments, .web-link',
                    ) !== null
                  )
                    return;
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
                    onUpload={onUpload}
                    heldFileCount={substep.attachments.length}
                    onSave={(text, attachmentIds) => {
                      actions.onRename(substep.id, text, attachmentIds);
                    }}
                  />
                  <DeviceSignature signed={substep} />
                  <AttachmentList
                    attachments={substep.attachments}
                    className="substep-attachments"
                  />
                </div>
                {toolsShown && !substep.done && !step.done && (
                  <button
                    type="button"
                    className="send-button substep-tool"
                    aria-label={`Send sub-step ${substep.text} to the session`}
                    aria-disabled={!sendable}
                    title={sendable ? 'Send to the session' : unsendableReason}
                    onClick={() => {
                      if (sendable) actions.onSend(step.id, [substep.id]);
                    }}
                  >
                    ➤
                  </button>
                )}
                {toolsShown && (
                  <button
                    type="button"
                    className="ask-button substep-tool"
                    aria-label={`Ask about sub-step ${substep.text}`}
                    aria-disabled={!sendable}
                    aria-expanded={askedId === substep.id}
                    title={sendable ? 'Ask the session about this sub-step' : unsendableReason}
                    onClick={() => {
                      if (sendable) setAskedId(askedId === substep.id ? null : substep.id);
                    }}
                  >
                    <AskIcon className="substep-tool-icon" size={14} />
                  </button>
                )}
                {toolsShown && (
                  <button
                    type="button"
                    className="delete-button substep-tool"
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
                {asked.length > 0 && (
                  <PastQuestionCount
                    about={`sub-step ${substep.text}`}
                    count={asked.flatMap(({ exchanges }) => exchanges).length}
                    shown={showsAnswers}
                    onShow={(show) => {
                      setAnswersShownFor(show ? substep.id : null);
                    }}
                  />
                )}
                {showsAnswers && <PastQuestionList questions={asked} onReply={onReply} />}
                {askedId === substep.id && (
                  <StepQuestion
                    label={`Question about sub-step ${substep.text}`}
                    placeholder="Ask the session about this sub-step"
                    onAsk={(question) =>
                      actions.onAsk(step.id, substep.id, question).then(() => {
                        setAnswersShownFor(substep.id);
                      })
                    }
                    onClose={() => {
                      setAskedId(null);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
      {toolsShown && openCount >= 2 && (
        <button
          type="button"
          className="send-button substeps-send"
          aria-label={`Send open sub-steps of ${step.text} to the session`}
          aria-disabled={!sendable}
          title={sendable ? 'Send the open sub-steps to the session, in order' : unsendableReason}
          onClick={() => {
            if (sendable) actions.onSend(step.id, []);
          }}
        >
          {`➤ Send ${String(openCount)} open`}
        </button>
      )}
      {adding && (
        <NewSubstepField
          step={step}
          onAdd={actions.onAdd}
          onUpload={onUpload}
          onClose={onCloseAdding}
        />
      )}
    </div>
  );
}
