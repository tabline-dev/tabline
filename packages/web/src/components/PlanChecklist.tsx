import {
  type CardSessionFacts,
  type SettableStepStatus,
  type StepQueueMark,
  stepStatusOf,
} from '@tracker/core/step-status';
import {
  type ItemPlacement,
  isSessionAuthor,
  type PastQuestion,
  type PlanItem,
  type PlanList,
  type Session,
} from '@tracker/core/types';
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { UploadFile } from '../attachment-uploads.ts';
import { authorName, useAuthors } from '../authors.ts';
import { singleLine } from '../single-line.ts';
import { clockTime, dateTime, momentText, timeSinceOrDate } from '../time.ts';
import { type DoneHighlights, doneHighlights } from '../workbench/done-highlights.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import { type StepOrder, stepGroupOf, stepsInOrder } from '../workbench/step-order.ts';
import { isPausedByHand, resumedStatusOf } from '../workbench/step-pause.ts';
import { stepProgressLines, type WorkingStepList } from '../workbench/step-progress.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import {
  type ReferenceHighlight,
  useReferenceHighlight,
} from '../workbench/use-reference-highlight.ts';
import { tapKeepsRowHidden, useRevealedRow } from '../workbench/use-revealed-row.ts';
import { useRowDrag } from '../workbench/use-row-drag.ts';
import { useTouchLayout } from '../workbench/use-screen.ts';
import { useStepSelection } from '../workbench/use-step-selection.ts';
import { AttachmentList } from './Attachments.tsx';
import { ComposeField } from './ComposeField.tsx';
import { DeviceSignature } from './DeviceSignature.tsx';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  stopDictationOnEscape,
} from './Dictation.tsx';
import { EditableText } from './EditableText.tsx';
import { JustDoneHighlight } from './JustDoneHighlight.tsx';
import { LineIcon } from './LineIcon.tsx';
import { MoveToListMenu } from './MoveToListMenu.tsx';
import { PastQuestionCount, PastQuestionList } from './PastQuestions.tsx';
import { PauseGlyph } from './PauseGlyph.tsx';
import { linkedText, ReferenceFlash } from './ReferenceText.tsx';
import { SelectedStepsToolbar, type StepStatusChange } from './SelectedStepsToolbar.tsx';
import { SendButton } from './SendButton.tsx';
import { StepCheck } from './StepCheck.tsx';
import { type SubstepActions, SubstepCount, SubstepList } from './SubstepList.tsx';

export const noLiveSessionReason = 'Start or open the session first';

const noSession: CardSessionFacts = { state: null, openQuestion: false };

const noQueueMarks: ReadonlyMap<number, StepQueueMark> = new Map();

const queueMarkTitles: Readonly<Record<StepQueueMark['kind'], string>> = {
  queued: 'Sent to the session, waiting for its turn',
  'up-next': 'Auto-send will hand this to the session when it is free',
  'not-taken': 'Sent to the session, which finished without taking it. Click to clear the mark',
};

function queueMarkLabel(mark: StepQueueMark): string {
  if (mark.kind === 'queued') {
    return mark.place === null ? 'Queued' : `Queued, number ${String(mark.place)}`;
  }
  return mark.kind === 'up-next' ? 'Up next' : 'Sent, not taken';
}

function QueueGlyph({ kind }: { readonly kind: StepQueueMark['kind'] | 'paused' }) {
  return (
    <LineIcon className="step-mark-icon" size={13}>
      {kind === 'queued' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </>
      )}
      {kind === 'up-next' && <path d="M5 12h12M13 7l5 5-5 5" />}
      {kind === 'not-taken' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5v5.5M12 16.5v.01" />
        </>
      )}
      {kind === 'paused' && <path d="M9 6.5v11M15 6.5v11" />}
    </LineIcon>
  );
}

function StepMark({
  item,
  queueMark,
  now,
  substepCount,
  questionCount,
  onClearSend,
}: {
  readonly item: PlanItem;
  readonly queueMark: StepQueueMark | undefined;
  readonly now: number;
  readonly substepCount: ReactNode;
  readonly questionCount: ReactNode;
  readonly onClearSend: () => void;
}) {
  const pausedByHand = isPausedByHand(item);
  return (
    <span className="step-mark">
      {questionCount}
      {substepCount}
      {item.done && item.doneAt !== null && (
        <time
          className="step-done-time"
          dateTime={item.doneAt}
          title={`Done ${dateTime(item.doneAt)}`}
        >
          {timeSinceOrDate(item.doneAt, now)}
        </time>
      )}
      {pausedByHand && (
        <span
          className="step-mark-label"
          data-queue="paused"
          role="img"
          aria-label="Paused"
          title="Paused: Send open steps and auto-send skip this step"
        >
          <QueueGlyph kind="paused" />
        </span>
      )}
      {!pausedByHand && queueMark?.kind === 'not-taken' && (
        <button
          type="button"
          className="step-mark-label step-mark-clear"
          data-queue={queueMark.kind}
          aria-label={`${queueMarkLabel(queueMark)}, clear the mark`}
          title={queueMarkTitles[queueMark.kind]}
          onClick={onClearSend}
        >
          <QueueGlyph kind={queueMark.kind} />
        </button>
      )}
      {!pausedByHand && queueMark !== undefined && queueMark.kind !== 'not-taken' && (
        <span
          className="step-mark-label"
          data-queue={queueMark.kind}
          role="img"
          aria-label={queueMarkLabel(queueMark)}
          title={queueMarkTitles[queueMark.kind]}
        >
          <QueueGlyph kind={queueMark.kind} />
          {queueMark.kind === 'queued' && queueMark.place !== null && String(queueMark.place)}
        </span>
      )}
    </span>
  );
}

const primaryButton = 0;
function pressesWithoutGrip(event: PointerEvent<HTMLElement>): boolean {
  if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return false;
  return !(event.target instanceof Element && event.target.closest('.step-grip') !== null);
}

function startsOnSelectionlessPart(target: EventTarget): boolean {
  return (
    startsOnControl(target) ||
    (target instanceof Element && target.closest('.step-grip, .step-check-anchor') !== null)
  );
}

function selectionClickOf(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  return { range: event.shiftKey, toggle: !event.shiftKey && (event.ctrlKey || event.metaKey) };
}

function startsOnControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, .step-tools, .move-to-list-popup, .step-question, .reference-link, .web-link, .attachments, .substeps, .substep-count, .past-questions',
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
  const dictation = useDictation(question, setQuestion);
  const dictated = dictatedField(dictation, question);
  const ask = () => {
    const text = singleLine(dictated.value);
    if (text === '') return;
    dictation.commitInterim();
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
        className={`step-question-field${dictated.className}`}
        aria-label={`Question about step ${stepText}`}
        placeholder="Ask the session about this step"
        value={dictated.value}
        onChange={(event) => {
          dictation.interrupt();
          setQuestion(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          stopDictationOnEscape(dictation)(event);
          if (event.isPropagationStopped()) return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      <span className="step-question-tools">
        {dictation.available && <DictateButton dictation={dictation} keepsFieldFocused />}
        {dictated.value.trim() !== '' && <SendButton label="Ask" />}
      </span>
      {dictation.available && <DictationNotice dictation={dictation} />}
    </form>
  );
}

export interface PlanChecklistProps {
  readonly items: readonly PlanItem[];
  readonly sendable: boolean;
  readonly unsendableReason?: string;
  readonly session?: CardSessionFacts;
  readonly queueMarks?: ReadonlyMap<number, StepQueueMark>;
  readonly pastQuestions?: readonly PastQuestion[];
  readonly order?: StepOrder;
  readonly offersNewStep?: boolean;
  readonly onSend: (itemIds: readonly number[]) => void;
  readonly onAsk: (itemId: number, question: string) => Promise<void>;
  readonly onToggle: (itemId: number, done: boolean) => void;
  readonly onSetStatus: (itemId: number, status: SettableStepStatus) => void;
  readonly onAdd: (
    text: string,
    attachmentIds: readonly number[],
    requestId: string,
  ) => Promise<void>;
  readonly onUpload?: UploadFile;
  readonly onRename: (itemId: number, text: string, attachmentIds: readonly number[]) => void;
  readonly onMove: (itemId: number, placement: ItemPlacement) => void;
  readonly onDelete: (itemId: number, returnFocus: () => void) => void;
  readonly substepActions: SubstepActions;
  readonly onToggleSteps: (itemIds: readonly number[], done: boolean) => void;
  readonly onSetStepStatuses: (changes: readonly StepStatusChange[]) => void;
  readonly onDeleteSteps: (itemIds: readonly number[], returnFocus: () => void) => void;
  readonly otherLists?: readonly PlanList[];
  readonly onMoveToList?: (itemId: number, listId: number) => void;
  readonly onMoveStepsToList?: (itemIds: readonly number[], listId: number) => void;
  readonly selectionScope?: string;
  readonly links?: ReferenceLinks;
  readonly highlight?: ReferenceHighlight | null;
  readonly doneHighlights?: DoneHighlights;
  readonly onDoneSeen?: (itemId: number) => void;
  readonly progress?: StepProgressContext | null;
}

export interface StepProgressContext {
  readonly session: Session | null;
  readonly working: WorkingStepList | null;
}

function PauseStepButton({
  item,
  onSetStatus,
}: {
  readonly item: PlanItem;
  readonly onSetStatus: (status: SettableStepStatus) => void;
}) {
  const paused = (item.pausedAt ?? null) !== null;
  const resumedStatus = resumedStatusOf(item);
  return (
    <button
      type="button"
      className="pause-step-button"
      aria-label={`${paused ? 'Resume' : 'Pause'} step ${item.text}`}
      title={paused ? 'Resume this step' : 'Pause: Send open steps and auto-send skip this step'}
      onClick={() => {
        onSetStatus(paused ? resumedStatus : 'paused');
      }}
    >
      <PauseGlyph paused={paused} />
    </button>
  );
}

function SessionRewordMark({ item }: { readonly item: PlanItem }) {
  if (item.editedBy === null || !isSessionAuthor(item.editedBy) || item.editedAt === null) {
    return null;
  }
  const description = `Reworded by the session ${momentText(item.editedAt, new Date())}`;
  return (
    <span className="step-edited" role="img" aria-label={description} title={description}>
      edited
    </span>
  );
}

const noPastQuestions: readonly PastQuestion[] = [];

export function PlanChecklist({
  items,
  sendable,
  unsendableReason = noLiveSessionReason,
  session = noSession,
  queueMarks = noQueueMarks,
  pastQuestions = noPastQuestions,
  order = 'added',
  offersNewStep = true,
  onSend,
  onAsk,
  onToggle,
  onSetStatus,
  onAdd,
  onUpload,
  onRename,
  onMove,
  onDelete,
  substepActions,
  onToggleSteps,
  onSetStepStatuses,
  onDeleteSteps,
  otherLists = [],
  onMoveToList,
  onMoveStepsToList,
  selectionScope = '',
  links,
  highlight = null,
  doneHighlights: highlights = doneHighlights,
  onDoneSeen = () => undefined,
  progress = null,
}: PlanChecklistProps) {
  const now = useMinuteClock();
  const movesToLists = otherLists.length > 0 && onMoveToList !== undefined;
  const statusOf = (item: PlanItem) => stepStatusOf(item, session);
  const shown = stepsInOrder(items, order, statusOf);
  const firstWaitingStepId =
    items.find((item) => !item.done && item.startedAt === null)?.id ?? null;
  const groupOf = (item: PlanItem) => stepGroupOf(item, order, statusOf);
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
  const { draggedId, markedGap, press, rowHandlers } = useRowDrag({
    rows: shown,
    rowSelector: '.step',
    gapWithin: gapWithinGroup,
    onMove,
  });
  const [announcement, setAnnouncement] = useState('');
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
  const touch = useTouchLayout();
  const authors = useAuthors();
  const { revealedId: revealedStepId, reveal: revealStep } = useRevealedRow('data-step-id');
  const [askedStepId, setAskedStepId] = useState<number | null>(null);
  const [addingUnderId, setAddingUnderId] = useState<number | null>(null);
  const [answersShownFor, setAnswersShownFor] = useState<ReadonlySet<number>>(new Set());
  const [substepsShown, setSubstepsShown] = useState<ReadonlyMap<number, boolean>>(new Map());
  const list = useRef<HTMLOListElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const selectionRegions = useMemo(() => [list, toolbar], []);
  const selection = useStepSelection(
    shown.map((step) => step.id),
    selectionScope,
    !touch,
    selectionRegions,
  );
  const selectedSteps = shown.filter((step) => selection.selectedIds.includes(step.id));
  const selectionAnnouncement =
    selectedSteps.length >= 2 ? `${String(selectedSteps.length)} steps selected` : '';
  const newStepField = useRef<HTMLTextAreaElement>(null);
  const rowOf = (itemId: number) =>
    list.current?.querySelector<HTMLElement>(`[data-step-id="${String(itemId)}"]`);
  const extendByKey = (event: KeyboardEvent<HTMLElement>, item: PlanItem, index: number) => {
    if (touch || event.target instanceof HTMLTextAreaElement) return;
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
    if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const neighbour = shown[event.key === 'ArrowUp' ? index - 1 : index + 1];
    if (neighbour === undefined) return;
    event.preventDefault();
    selection.extend(item.id, neighbour.id);
    rowOf(neighbour.id)?.querySelector<HTMLElement>('.editable')?.focus();
  };
  const flash = useReferenceHighlight(highlight, (number) => {
    const target = items.find((candidate) => candidate.position === number);
    return target === undefined ? null : rowOf(target.id);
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
  return (
    <div className="checklist">
      {offersNewStep && (
        <ComposeField
          ref={newStepField}
          label="New step"
          placeholder="Add a step"
          submitLabel="Add step"
          tourTarget="add-step"
          cleanText={singleLine}
          onAdd={onAdd}
          onUpload={onUpload}
        />
      )}
      <ol ref={list} className={draggedId === null ? undefined : 'reordering'}>
        {shown.map((item, index) => {
          const next = shown[index + 1];
          const status = statusOf(item);
          const revealed = touch && revealedStepId === item.id;
          const selected = selection.selectedIds.includes(item.id);
          const adding = addingUnderId === item.id;
          const asked = pastQuestions.filter((question) => question.itemId === item.id);
          const showsAnswers = asked.length > 0 && answersShownFor.has(item.id);
          const showsSubsteps = adding || (substepsShown.get(item.id) ?? !item.done);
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
                  data-tour={item.id === firstWaitingStepId ? 'send-step' : undefined}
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
              {!item.done && (
                <PauseStepButton
                  item={item}
                  onSetStatus={(chosen) => {
                    onSetStatus(item.id, chosen);
                  }}
                />
              )}
              {!item.done && (
                <button
                  type="button"
                  className="add-substep-button"
                  aria-label={`Add a sub-step to ${item.text}`}
                  aria-expanded={adding}
                  title="Add a sub-step"
                  onClick={() => {
                    setAddingUnderId(adding ? null : item.id);
                  }}
                >
                  <LineIcon className="add-substep-icon" size={15}>
                    <path d="M5 5v9a3 3 0 0 0 3 3h3M17 13v8M13 17h8M10 6h10" />
                  </LineIcon>
                </button>
              )}
              {movesToLists && (
                <MoveToListMenu
                  buttonLabel={`Move step ${item.text} to another list`}
                  menuLabel={`Move ${item.text} to`}
                  lists={otherLists}
                  onMove={(listId) => {
                    onMoveToList(item.id, listId);
                  }}
                />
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
              className={`step${touch ? ' step-touch' : ''}${item.done ? ' step-done' : ''}${draggedId === item.id ? ' dragging' : ''}${markedGap === index ? ' step-gap-before' : ''}${markedGap === index + 1 && index === shown.length - 1 ? ' step-gap-after' : ''}${selected ? ' step-selected' : ''}`}
              title={
                item.done && item.doneBy !== null && item.doneAt !== null
                  ? `${authorName(item.doneBy, authors)}, ${clockTime(item.doneAt)}`
                  : undefined
              }
              onPointerDown={(event) => {
                if (event.button !== primaryButton) return;
                if (startsOnControl(event.target) || pressesWithoutGrip(event)) return;
                press(event, item.id, index);
              }}
              {...rowHandlers}
              onMouseDown={(event) => {
                if (touch || startsOnSelectionlessPart(event.target)) return;
                const how = selectionClickOf(event);
                if (how.range || how.toggle) event.preventDefault();
              }}
              onClickCapture={(event) => {
                if (!touch) {
                  if (startsOnSelectionlessPart(event.target)) return;
                  const how = selectionClickOf(event);
                  if (how.range || how.toggle) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                  selection.click(item.id, how);
                  return;
                }
                if (revealedStepId === item.id) return;
                if (tapKeepsRowHidden(event.target)) return;
                revealStep(item.id);
                if (event.target instanceof Element && event.target.closest('.editable') !== null) {
                  event.stopPropagation();
                }
              }}
              aria-keyshortcuts={
                touch
                  ? 'Alt+Shift+ArrowUp Alt+Shift+ArrowDown'
                  : 'Alt+Shift+ArrowUp Alt+Shift+ArrowDown Shift+ArrowUp Shift+ArrowDown'
              }
              onKeyDown={(event) => {
                moveByKey(event, item, index);
                extendByKey(event, item, index);
              }}
              onKeyUp={(event) => {
                if (touch && event.key === 'Tab' && revealedStepId !== item.id) revealStep(item.id);
              }}
            >
              {!touch && grip}
              {selected && <span className="visually-hidden">Selected</span>}
              <StepCheck
                item={item}
                status={status}
                touch={touch}
                progressLinesOf={
                  progress === null
                    ? null
                    : () =>
                        stepProgressLines({
                          step: item,
                          session: progress.session,
                          openQuestion: session.openQuestion,
                          working: progress.working,
                          queueMarks,
                          now,
                        })
                }
                onToggle={(done) => {
                  onToggle(item.id, done);
                }}
              />
              <span className="step-number">{item.position}</span>
              <div className="step-body">
                <EditableText
                  wraps
                  value={item.text}
                  linkedValue={linkedText(item.text, links) ?? (touch ? item.text : undefined)}
                  label={`step ${String(item.position)}`}
                  onUpload={onUpload}
                  heldFileCount={item.attachments.length}
                  onSave={(text, attachmentIds) => {
                    onRename(item.id, text, attachmentIds);
                  }}
                />
                <DeviceSignature signed={item} />
              </div>
              <SessionRewordMark item={item} />
              {!touch && tools}
              <StepMark
                item={item}
                queueMark={queueMarks.get(item.id)}
                now={now}
                questionCount={
                  asked.length > 0 && (
                    <PastQuestionCount
                      stepText={item.text}
                      count={asked.flatMap(({ exchanges }) => exchanges).length}
                      shown={showsAnswers}
                      onShow={(show) => {
                        const others = [...answersShownFor].filter((id) => id !== item.id);
                        setAnswersShownFor(new Set(show ? [...others, item.id] : others));
                      }}
                    />
                  )
                }
                substepCount={
                  item.substeps.length > 0 && (
                    <SubstepCount
                      step={item}
                      shown={showsSubsteps}
                      onShow={(show) => {
                        setAddingUnderId(null);
                        setSubstepsShown(new Map(substepsShown).set(item.id, show));
                      }}
                    />
                  )
                }
                onClearSend={() => {
                  onSetStatus(item.id, 'waiting');
                }}
              />
              {item.done && (
                <JustDoneHighlight
                  key={item.doneAt}
                  step={item}
                  highlights={highlights}
                  onPlayed={onDoneSeen}
                />
              )}
              <AttachmentList attachments={item.attachments} className="step-attachments" />
              {revealed && (
                <div className="step-actions">
                  {grip}
                  {tools}
                </div>
              )}
              {showsSubsteps && (adding || item.substeps.length > 0) && (
                <SubstepList
                  onUpload={onUpload}
                  step={item}
                  touch={touch}
                  toolsShown={!touch || revealed}
                  adding={adding}
                  sendable={sendable}
                  unsendableReason={unsendableReason}
                  actions={substepActions}
                  links={links}
                  onCloseAdding={() => {
                    setAddingUnderId((current) => (current === item.id ? null : current));
                  }}
                />
              )}
              {showsAnswers && <PastQuestionList questions={asked} />}
              {askedStepId === item.id && (
                <StepQuestion
                  stepText={item.text}
                  onAsk={(question) => onAsk(item.id, question)}
                  onClose={() => {
                    setAskedStepId(null);
                  }}
                />
              )}
              {flash?.number === item.position && <ReferenceFlash key={flash.key} />}
            </li>
          );
        })}
      </ol>
      {selectedSteps.length >= 2 && (
        <SelectedStepsToolbar
          ref={toolbar}
          steps={selectedSteps}
          rowOf={rowOf}
          sendable={sendable}
          unsendableReason={unsendableReason}
          otherLists={otherLists}
          onSend={onSend}
          onToggle={onToggleSteps}
          onSetStatuses={onSetStepStatuses}
          onMoveToList={movesToLists && onMoveStepsToList !== undefined ? onMoveStepsToList : null}
          onDelete={(itemIds) => {
            const lastIndex = shown.findLastIndex((step) => itemIds.includes(step.id));
            const nextKept = shown.slice(lastIndex + 1).find((step) => !itemIds.includes(step.id));
            onDeleteSteps(itemIds, focusAfterDeleting(nextKept?.id));
          }}
          onClear={selection.clear}
        />
      )}
      <p role="status" className="visually-hidden">
        {[announcement, selectionAnnouncement].filter((text) => text !== '').join('. ')}
      </p>
    </div>
  );
}
