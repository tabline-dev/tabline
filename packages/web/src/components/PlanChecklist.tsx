import { type ItemPlacement, type PlanItem, userAuthor } from '@tracker/core/types';
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { authorName } from '../authors.ts';
import { singleLine } from '../single-line.ts';
import { clockTime } from '../time.ts';
import { type ReferenceLinks, referenceSegments } from '../workbench/references.ts';
import { type StepOrder, stepGroupOf, stepsInOrder } from '../workbench/step-order.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import { useEscapeCancelsDrag } from '../workbench/use-escape-cancels-drag.ts';
import {
  type ReferenceHighlight,
  useReferenceHighlight,
} from '../workbench/use-reference-highlight.ts';
import { useRevealedRow } from '../workbench/use-revealed-row.ts';
import { useCoarsePointer } from '../workbench/use-screen.ts';
import {
  AttachButton,
  AttachmentList,
  attachableFieldProps,
  PendingUploadList,
} from './Attachments.tsx';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  stopDictationOnEscape,
} from './Dictation.tsx';
import { EditableText } from './EditableText.tsx';
import { ReferenceFlash, ReferenceText } from './ReferenceText.tsx';

export const noLiveSessionReason = 'Start or open the session first';

const primaryButton = 0;
const dragThresholdPixels = 4;

interface StepPress {
  readonly itemId: number;
  readonly fromIndex: number;
  readonly startX: number;
  readonly startY: number;
}

interface StepDrag {
  readonly itemId: number;
  readonly fromIndex: number;
  readonly gap: number;
}

function gapAt(list: Element | null, y: number): number {
  if (list === null) return 0;
  const rows = [...list.querySelectorAll(':scope > .step')];
  return rows.filter((row) => {
    const box = row.getBoundingClientRect();
    return box.top + box.height / 2 < y;
  }).length;
}

function movesStep(drag: StepDrag | null): drag is StepDrag {
  return drag !== null && drag.gap !== drag.fromIndex && drag.gap !== drag.fromIndex + 1;
}

function placementOf(drag: StepDrag, items: readonly PlanItem[]): ItemPlacement | null {
  if (drag.gap < drag.fromIndex) {
    const target = items[drag.gap];
    return target === undefined ? null : { before: target.id };
  }
  const target = items[drag.gap - 1];
  return target === undefined ? null : { after: target.id };
}

function startsOnControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, .step-tools, .step-question, .session-question, .reference-link, .attachments',
    ) !== null
  );
}

interface StepQuestionProps {
  readonly stepText: string;
  readonly onAsk: (question: string) => Promise<void>;
  readonly onClose: () => void;
}

function StepQuestion({ stepText, onAsk, onClose }: StepQuestionProps) {
  const [question, setQuestion] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  const ask = () => {
    const text = singleLine(question);
    if (text === '') return;
    onAsk(text).then(onClose, () => undefined);
  };
  return (
    <form
      className="step-question"
      onSubmit={(event) => {
        event.preventDefault();
        ask();
      }}
    >
      <input
        ref={field}
        type="text"
        className="step-question-field"
        aria-label={`Question about step ${stepText}`}
        placeholder="Ask the session about this step"
        value={question}
        onChange={(event) => {
          setQuestion(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      <button type="submit" className="compose-button" disabled={question.trim() === ''}>
        Ask
      </button>
    </form>
  );
}

export interface PlanChecklistProps {
  readonly items: readonly PlanItem[];
  readonly sendable: boolean;
  readonly unsendableReason?: string;
  readonly sessionPaused?: boolean;
  readonly order?: StepOrder;
  readonly question?: ReactNode;
  readonly onSend: (itemIds: readonly number[]) => void;
  readonly onAsk: (itemId: number, question: string) => Promise<void>;
  readonly onToggle: (itemId: number, done: boolean) => void;
  readonly onAdd: (text: string, attachmentIds: readonly number[]) => Promise<void>;
  readonly onUpload?: UploadFile;
  readonly onRename: (itemId: number, text: string) => void;
  readonly onMove: (itemId: number, placement: ItemPlacement) => void;
  readonly onDelete: (itemId: number, returnFocus: () => void) => void;
  readonly links?: ReferenceLinks;
  readonly highlight?: ReferenceHighlight | null;
}

function SessionRewordMark({ item }: { readonly item: PlanItem }) {
  if (item.editedBy === null || item.editedBy === userAuthor || item.editedAt === null) {
    return null;
  }
  return (
    <span className="step-edited" title={`Reworded by the session at ${clockTime(item.editedAt)}`}>
      edited
    </span>
  );
}

function linkedTextOf(text: string, links: ReferenceLinks | undefined): ReactNode {
  if (links === undefined) return undefined;
  const segments = referenceSegments(text, links.exists);
  if (segments.every(({ reference }) => reference === null)) return undefined;
  return <ReferenceText segments={segments} onFollow={links.follow} />;
}

export function PlanChecklist({
  items,
  sendable,
  unsendableReason = noLiveSessionReason,
  sessionPaused = false,
  order = 'added',
  question = null,
  onSend,
  onAsk,
  onToggle,
  onAdd,
  onUpload,
  onRename,
  onMove,
  onDelete,
  links,
  highlight = null,
}: PlanChecklistProps) {
  const shown = stepsInOrder(items, order, sessionPaused);
  const groupOf = (item: PlanItem) => stepGroupOf(item, order, sessionPaused);
  const sameGroup = (index: number, other: PlanItem | undefined) => {
    const moving = shown[index];
    return moving !== undefined && other !== undefined && groupOf(other) === groupOf(moving);
  };
  const gapWithinGroup = (fromIndex: number, gap: number) => {
    let low = fromIndex;
    while (sameGroup(fromIndex, shown[low - 1])) low -= 1;
    let high = fromIndex + 1;
    while (sameGroup(fromIndex, shown[high])) high += 1;
    return Math.min(Math.max(gap, low), high);
  };
  const stepInProgress = shown.find((item) => item.startedAt !== null && !item.done);
  const press = useRef<StepPress | null>(null);
  const [drag, setDrag] = useState<StepDrag | null>(null);
  const endDrag = () => {
    press.current = null;
    setDrag(null);
  };
  useEscapeCancelsDrag(drag !== null, endDrag);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    const forgetPress = () => {
      press.current = null;
    };
    window.addEventListener('pointerup', forgetPress);
    window.addEventListener('pointercancel', forgetPress);
    return () => {
      window.removeEventListener('pointerup', forgetPress);
      window.removeEventListener('pointercancel', forgetPress);
    };
  }, []);
  const dragAt = (event: PointerEvent<HTMLElement>): StepDrag | null => {
    const pressed = press.current;
    if (pressed === null) return null;
    const moved = Math.hypot(event.clientX - pressed.startX, event.clientY - pressed.startY);
    if (drag === null && moved < dragThresholdPixels) return null;
    const gap = gapWithinGroup(
      pressed.fromIndex,
      gapAt(event.currentTarget.parentElement, event.clientY),
    );
    if (drag?.gap === gap) return drag;
    return { itemId: pressed.itemId, fromIndex: pressed.fromIndex, gap };
  };
  const moveByKey = (event: KeyboardEvent<HTMLElement>, item: PlanItem, index: number) => {
    if (event.target instanceof HTMLTextAreaElement) return;
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const up = event.key === 'ArrowUp';
    const neighbour = shown[up ? index - 1 : index + 1];
    if (neighbour === undefined || !sameGroup(index, neighbour)) return;
    onMove(item.id, up ? { before: neighbour.id } : { after: neighbour.id });
    setAnnouncement(`Step moved to ${String(neighbour.position)} of ${String(items.length)}`);
  };
  const markedGap = movesStep(drag) ? drag.gap : null;
  const touch = useCoarsePointer();
  const { revealedId: revealedStepId, reveal: revealStep } = useRevealedRow('data-step-id');
  const [newStep, setNewStep] = useState('');
  const [askedStepId, setAskedStepId] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const newStepField = useRef<HTMLTextAreaElement>(null);
  const flash = useReferenceHighlight(highlight, (number) => {
    const target = items.find((candidate) => candidate.position === number);
    return target === undefined
      ? null
      : list.current?.querySelector(`[data-step-id="${String(target.id)}"]`);
  });
  const focusAfterDeleting = (nextId: number | undefined) => () => {
    const nextDelete =
      nextId === undefined
        ? null
        : list.current?.querySelector<HTMLElement>(
            `[data-step-id="${String(nextId)}"] .delete-button`,
          );
    (nextDelete ?? newStepField.current)?.focus();
  };
  const files = usePendingUploads(onUpload);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(newStep, setNewStep);
  const dictated = dictatedField(dictation, newStep);
  const toolCount = Number(attachable) + Number(dictation.available);
  const offersAdd = dictated.value.trim() !== '' || files.uploads.length > 0;
  const addNewStep = () => {
    const text = singleLine(dictated.value);
    if (!files.canSave(text)) return;
    dictation.commitInterim();
    onAdd(text, files.attachmentIds).then(
      () => {
        setNewStep('');
        files.clear();
      },
      () => undefined,
    );
  };
  return (
    <div className="checklist">
      {stepInProgress === undefined && question}
      <form
        className="compose"
        onSubmit={(event) => {
          event.preventDefault();
          addNewStep();
        }}
      >
        <div className="compose-input" data-tools={toolCount}>
          <AutoGrowTextArea
            ref={newStepField}
            aria-label="New step"
            placeholder="Add a step"
            className={`compose-field${offersAdd ? ' compose-field-with-button' : ''}${dictated.className}`}
            value={dictated.value}
            onEnter={addNewStep}
            onChange={(event) => {
              dictation.interrupt();
              setNewStep(event.target.value);
            }}
            onKeyDown={stopDictationOnEscape(dictation)}
            {...(attachable ? attachableFieldProps(files.add) : {})}
          />
          {offersAdd && (
            <button
              type="submit"
              className="compose-button"
              disabled={!files.canSave(singleLine(dictated.value))}
              title={files.blockedReason ?? undefined}
            >
              Add step
            </button>
          )}
          <span className="compose-tools">
            {dictation.available && <DictateButton dictation={dictation} />}
            {attachable && <AttachButton onFiles={files.add} />}
          </span>
        </div>
        {dictation.available && <DictationNotice dictation={dictation} />}
        <PendingUploadList uploads={files.uploads} notice={files.notice} onRemove={files.remove} />
      </form>
      <ol ref={list} className={drag === null ? undefined : 'reordering'}>
        {shown.map((item, index) => {
          const next = shown[index + 1];
          const started = item.startedAt !== null && !item.done;
          const grip = (
            <span className="step-grip" aria-hidden="true">
              ⋮⋮
            </span>
          );
          const tools = (
            <span className="step-tools">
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
              {!item.done && (
                <button
                  type="button"
                  className="ask-button"
                  aria-label={`Ask about step ${item.text}`}
                  aria-disabled={!sendable}
                  aria-expanded={askedStepId === item.id}
                  title={sendable ? 'Ask the session about this step' : unsendableReason}
                  onClick={() => {
                    if (sendable) setAskedStepId(askedStepId === item.id ? null : item.id);
                  }}
                >
                  ?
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
          );
          return (
            <li
              key={item.id}
              data-step-id={item.id}
              className={`step${touch ? ' step-touch' : ''}${item.done ? ' step-done' : ''}${drag?.itemId === item.id ? ' dragging' : ''}${markedGap === index ? ' step-gap-before' : ''}${markedGap === index + 1 && index === shown.length - 1 ? ' step-gap-after' : ''}`}
              title={
                item.done && item.doneBy !== null && item.doneAt !== null
                  ? `${authorName(item.doneBy)}, ${clockTime(item.doneAt)}`
                  : undefined
              }
              onPointerDown={(event) => {
                if (event.button !== primaryButton) return;
                if (startsOnControl(event.target)) return;
                press.current = {
                  itemId: item.id,
                  fromIndex: index,
                  startX: event.clientX,
                  startY: event.clientY,
                };
              }}
              onPointerMove={(event) => {
                const nextDrag = dragAt(event);
                if (nextDrag === null || nextDrag === drag) return;
                if (drag === null) event.currentTarget.setPointerCapture(event.pointerId);
                setDrag(nextDrag);
              }}
              onPointerUp={(event) => {
                const dropped = drag === null ? null : dragAt(event);
                endDrag();
                const placement = movesStep(dropped) ? placementOf(dropped, shown) : null;
                if (dropped !== null && placement !== null) onMove(dropped.itemId, placement);
              }}
              onPointerCancel={endDrag}
              onLostPointerCapture={endDrag}
              onClickCapture={(event) => {
                if (!touch || revealedStepId === item.id) return;
                revealStep(item.id);
                if (event.target instanceof Element && event.target.closest('.editable') !== null) {
                  event.stopPropagation();
                }
              }}
              aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
              onKeyDown={(event) => {
                moveByKey(event, item, index);
              }}
            >
              {!touch && grip}
              <label className={`step-check${started ? ' step-check-started' : ''}`}>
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
              </label>
              <EditableText
                wraps
                value={item.text}
                linkedValue={linkedTextOf(item.text, links)}
                label={`step ${String(item.position)}`}
                onSave={(text) => {
                  onRename(item.id, text);
                }}
              />
              <SessionRewordMark item={item} />
              {!touch && tools}
              {touch && revealedStepId === item.id && (
                <span className="step-overlay">
                  {grip}
                  {tools}
                </span>
              )}
              <AttachmentList attachments={item.attachments} className="step-attachments" />
              {askedStepId === item.id && !item.done && (
                <StepQuestion
                  stepText={item.text}
                  onAsk={(question) => onAsk(item.id, question)}
                  onClose={() => {
                    setAskedStepId(null);
                  }}
                />
              )}
              {stepInProgress?.id === item.id && question}
              {flash?.number === item.position && <ReferenceFlash key={flash.key} />}
            </li>
          );
        })}
      </ol>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>
    </div>
  );
}
