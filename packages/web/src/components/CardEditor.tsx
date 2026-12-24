import { cardSessionFactsOf, stepQueueMarksOfView, stepStatusOf } from '@tracker/core/step-status';
import { agentsAwaitedBy, cardStatuses, numberNotes } from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  addItem,
  addNote,
  addPlanList,
  addSubstep,
  answerQuestion,
  askAboutStep,
  askAboutSteps,
  askAboutSubstep,
  deleteItem,
  deleteNote,
  deletePlanList,
  deleteSubstep,
  getCard,
  moveItem,
  moveItemToList,
  moveSubstep,
  refreshPlan,
  releaseQuestion,
  restoreItem,
  restoreNote,
  restoreSubstep,
  type SentSteps,
  type SessionNotice,
  sendSteps,
  sendSubsteps,
  updateCard,
  updateItem,
  updatePlanList,
  updateSubstep,
  uploadAttachment,
  withAttachments,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { AuthorsContext, authorsOfCard } from '../authors.ts';
import { singleLine } from '../single-line.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { cardStatusLabels } from '../workbench/card-status.ts';
import { cardGroupOf } from '../workbench/groups.ts';
import { type ListCounts, listCountsOf } from '../workbench/list-counts.ts';
import {
  type Reference,
  type ReferenceLinks,
  referencedStepStateOf,
  referenceSummaryOf,
} from '../workbench/references.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { paneLayoutSetting, stepOrderSetting } from '../workbench/settings.ts';
import type { StepOrder } from '../workbench/step-order.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { useSeenDoneSteps } from '../workbench/use-seen-done-steps.ts';
import { useCardFileLinks } from './CardFileLinks.tsx';
import { CardHistory } from './CardHistory.tsx';
import { CardPanes, type CardPanesHandle } from './CardPanes.tsx';
import { ComposeField } from './ComposeField.tsx';
import { EditableText } from './EditableText.tsx';
import { AllFilesToggle, FilesPane } from './FilesPane.tsx';
import { ListIndicators } from './ListIndicators.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { noLiveSessionReason, PlanChecklist, type PlanChecklistProps } from './PlanChecklist.tsx';
import { type AllLists, allLists, PlanListMenu, WorkingMark } from './PlanListMenu.tsx';
import { SessionHistory } from './SessionHistory.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionQuestionForm } from './SessionQuestionForm.tsx';
import { SessionSwitchButton } from './SessionSwitchButton.tsx';
import { StepSearchButton, StepSearchField } from './StepSearch.tsx';
import type { SubstepActions } from './SubstepList.tsx';
import { TerminalPane } from './TerminalPane.tsx';
import { UndoToast } from './UndoToast.tsx';

const sendStatusMs = 5000;
const noListCounts: ListCounts = { inProgress: 0, queued: 0, doneUnseen: 0 };

const sessionNoticeSuffixes: Readonly<Record<SessionNotice, string>> = {
  told: '',
  none: '',
  'not-told': '; the session was not told',
  interrupted: '; the session was interrupted but not told why',
};
const noticesByWeight: readonly SessionNotice[] = ['interrupted', 'not-told', 'told', 'none'];

function stepsDeletedMessage(notices: readonly SessionNotice[]): string {
  const weightiest = noticesByWeight.find((notice) => notices.includes(notice)) ?? 'none';
  const subject = notices.length === 1 ? 'Step' : `${String(notices.length)} steps`;
  return `${subject} deleted${sessionNoticeSuffixes[weightiest]}`;
}
const pausedSessionReason = 'The session is paused; resume it first';
const stepListGoneMessage = 'Its list was deleted, so the step cannot be brought back';
const stepGoneMessage = 'The step can no longer be brought back';

async function eachInTurn<Value>(
  values: readonly Value[],
  act: (value: Value) => Promise<unknown>,
): Promise<void> {
  for (const value of values) await act(value);
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === 404;
}

const stepOrderTitles: Readonly<Record<StepOrder, string>> = {
  added: 'Steps as added; order them by state',
  state: 'Steps by state; show them as added',
};

function StepOrderToggle() {
  const order = useStoredSetting(stepOrderSetting);
  return (
    <button
      type="button"
      className="pane-button"
      aria-label="Order steps by state"
      title={stepOrderTitles[order]}
      aria-pressed={order === 'state'}
      onClick={() => {
        stepOrderSetting.write(order === 'state' ? 'added' : 'state');
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M2 4h7M2 8h5M2 12h3M12 3v10M9.5 10.5l2.5 2.5 2.5-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

interface SendOpenStepsButtonProps {
  readonly sendable: boolean;
  readonly unsendableReason: string;
  readonly onSend: () => void;
}

function SendOpenStepsButton({ sendable, unsendableReason, onSend }: SendOpenStepsButtonProps) {
  return (
    <button
      type="button"
      className="pane-button send-all-button"
      data-tour="send-open-steps"
      aria-label="Send open steps"
      aria-disabled={!sendable}
      title={sendable ? 'Send every open step to the session' : unsendableReason}
      onClick={onSend}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M2 2.5l12 5.5-12 5.5 2-5.5zM4 8h5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

interface RefreshStepsButtonProps {
  readonly refreshable: boolean;
  readonly unrefreshableReason: string;
  readonly onRefresh: () => void;
}

function RefreshStepsButton({
  refreshable,
  unrefreshableReason,
  onRefresh,
}: RefreshStepsButtonProps) {
  return (
    <button
      type="button"
      className="pane-button refresh-steps-button"
      aria-label="Refresh steps from the session"
      aria-disabled={!refreshable}
      title={refreshable ? 'Ask the session to bring the steps up to date' : unrefreshableReason}
      onClick={onRefresh}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M13 6.5A5 5 0 0 0 3.6 5M3 9.5A5 5 0 0 0 12.4 11M3.4 2.5v2.8h2.8M12.6 13.5v-2.8H9.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

type DeletionPane = 'card' | 'notes';

interface FollowedReference {
  readonly reference: Reference;
  readonly key: number;
  readonly listId: number | null;
}

function highlightOf(
  followed: FollowedReference | null,
  kind: Reference['kind'],
  listId: number | null,
) {
  return followed?.reference.kind === kind && followed.listId === listId
    ? { number: followed.reference.number, key: followed.key }
    : null;
}

interface Deletion {
  readonly key: number;
  readonly pane: DeletionPane;
  readonly message: string;
  readonly restore: () => Promise<unknown>;
  readonly returnFocus: () => void;
  readonly listId: number | null;
}

async function cardOrNull(cardId: number) {
  try {
    return await getCard(cardId);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export interface CardEditorProps {
  readonly cardId: number;
  readonly focusOnLoad: boolean;
  readonly visible: boolean;
  readonly openedByUser: boolean;
  readonly onMissing: () => void;
  readonly onOpenSessions: () => void;
  readonly pendingPhoneHeader: ReactNode;
  readonly focusSwitchOnLoad: boolean;
}

export function CardEditor({
  cardId,
  focusOnLoad,
  visible,
  openedByUser,
  onMissing,
  onOpenSessions,
  pendingPhoneHeader,
  focusSwitchOnLoad,
}: CardEditorProps) {
  const view = useLive(`card:${String(cardId)}`, () => cardOrNull(cardId));
  const { error, perform, performAndWait } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const sessionSwitch = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const reportDoneSeen = useSeenDoneSteps(cardId);
  const [terminalCanTakeFocus] = useState(() => {
    const { maximized } = paneLayoutSetting.read();
    return maximized === null || maximized === 'terminal';
  });
  const stepOrder = useStoredSetting(stepOrderSetting);
  const newStepField = useRef<HTMLTextAreaElement>(null);
  const phone = usePhoneScreen();
  const panes = useRef<CardPanesHandle>(null);
  const [followed, setFollowed] = useState<FollowedReference | null>(null);
  const [chosenListId, setChosenListId] = useState<number | AllLists | null>(null);
  const [stepQuery, setStepQuery] = useState<string | null>(null);
  const stepSearchButton = useRef<HTMLButtonElement>(null);
  const openStepSearchOnFind = useCallback((pane: HTMLDivElement | null) => {
    if (pane === null) return;
    const openOnFind = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'f') return;
      event.preventDefault();
      setStepQuery((query) => query ?? '');
    };
    pane.addEventListener('keydown', openOnFind);
    return () => {
      pane.removeEventListener('keydown', openOnFind);
    };
  }, []);
  const followCount = useRef(0);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const [sendStatus, setSendStatus] = useState<{
    readonly key: number;
    readonly text: string;
    readonly spokenOnly: boolean;
  } | null>(null);
  const sendCount = useRef(0);
  useEffect(() => {
    if (sendStatus === null) return;
    const timer = setTimeout(() => {
      setSendStatus(null);
    }, sendStatusMs);
    return () => {
      clearTimeout(timer);
    };
  }, [sendStatus]);
  const deletionCount = useRef(0);
  const dismissDeletion = useCallback(() => {
    setDeletion(null);
  }, []);
  const deleteThenOfferUndo = <Removed,>(
    pane: DeletionPane,
    messageOf: (removed: Removed) => string,
    remove: () => Promise<Removed>,
    restore: () => Promise<unknown>,
    returnFocus: () => void,
    listId: number | null = null,
  ) => {
    performAndWait(async () => {
      const removed = await remove();
      deletionCount.current += 1;
      setDeletion({
        key: deletionCount.current,
        pane,
        message: messageOf(removed),
        restore,
        returnFocus,
        listId,
      });
    }).catch(() => undefined);
  };
  const undoToastIn = (pane: DeletionPane) =>
    deletion?.pane === pane ? (
      <UndoToast
        key={deletion.key}
        message={deletion.message}
        onUndo={() => {
          const listGone =
            deletion.listId !== null &&
            loaded?.lists.some((list) => list.id === deletion.listId) === false;
          if (listGone) {
            setDeletion(null);
            perform(() => Promise.reject(new Error(stepListGoneMessage)));
            return;
          }
          perform(deletion.restore);
        }}
        onDismiss={dismissDeletion}
        onReturnFocus={deletion.returnFocus}
      />
    ) : null;
  const loaded = view.status === 'ready' ? view.value : undefined;
  const missing = loaded === null;
  const attachesByItself =
    terminalCanTakeFocus &&
    loaded !== undefined &&
    loaded !== null &&
    terminalActionOf(loaded.sessions).kind === 'open';
  const ready = loaded !== undefined && loaded !== null;
  const askedQuestionId = loaded?.question?.id ?? null;
  const questionFiles = useCardFileLinks(
    cardId,
    `question-${String(askedQuestionId)}`,
    askedQuestionId !== null,
  );
  useEffect(() => {
    if (missing) onMissing();
  }, [missing, onMissing]);
  useEffect(() => {
    if (!ready || settled.current) return;
    settled.current = true;
    if (focusSwitchOnLoad && sessionSwitch.current !== null) sessionSwitch.current.focus();
    else if (focusOnLoad && !attachesByItself) heading.current?.focus();
  }, [ready, focusOnLoad, focusSwitchOnLoad, attachesByItself]);
  if (view.status !== 'ready' || view.value === null) {
    return (
      <div className="card-editor">
        {phone && pendingPhoneHeader}
        <LiveStatus live={view} />
      </div>
    );
  }
  const {
    card,
    project,
    lists,
    items,
    notes,
    sessions,
    question,
    pastQuestions,
    liveSessionOutOfReach,
  } = view.value;
  const workingList = lists.find((list) => list.working) ?? lists[0];
  const showsAllLists = chosenListId === allLists && lists.length > 1;
  const shownList = lists.find((list) => list.id === chosenListId) ?? workingList;
  const shownListId = shownList?.id ?? 0;
  const shownSteps = items.filter((item) => item.listId === shownListId);
  const currentSession = sessions.find((session) => session.state !== 'ended') ?? null;
  const sessionIcon = iconOfSessions(currentSession, sessions[0] ?? null);
  const sessionPaused = currentSession?.state === 'paused';
  const sessionFacts = cardSessionFactsOf({ sessions, question });
  const queueMarks = stepQueueMarksOfView({
    items,
    sessions,
    ...(liveSessionOutOfReach === true ? { liveSessionOutOfReach } : {}),
  });
  const sessionLive = terminalActionOf(sessions).kind === 'open';
  const sendable = sessionLive && !sessionPaused;
  const unsendableReason = sessionPaused ? pausedSessionReason : noLiveSessionReason;
  const showSendStatus = (text: string, spokenOnly = false) => {
    sendCount.current += 1;
    setSendStatus({ key: sendCount.current, text, spokenOnly });
  };
  const askAndReport = (deliver: () => Promise<SentSteps>) =>
    performAndWait(async () => {
      const { queued } = await deliver();
      showSendStatus(queued ? 'Question queued for the session' : 'Asked the session');
    });
  const ask = (itemId: number, question: string, threadId?: number) =>
    askAndReport(() => askAboutStep(cardId, itemId, question, threadId));
  const restoreStep = async (itemId: number) => {
    try {
      return await restoreItem(cardId, itemId);
    } catch (cause) {
      if (isNotFound(cause)) throw new Error(stepGoneMessage);
      throw cause;
    }
  };
  const sendAndReport = (deliver: () => Promise<SentSteps>, markAppears: boolean) => {
    if (!sendable) return;
    perform(async () => {
      const { queued } = await deliver();
      showSendStatus(queued ? 'Queued for the session' : 'Sent to the session', markAppears);
    });
  };
  const send = (itemIds: readonly number[]) => {
    const sent =
      itemIds.length === 0
        ? shownSteps.filter((step) => !step.done && (step.pausedAt ?? null) === null)
        : items.filter((item) => itemIds.includes(item.id));
    const markAppears = sent.some(
      (step) => (step.startedAt ?? null) === null && !queueMarks.has(step.id),
    );
    sendAndReport(() => sendSteps(cardId, itemIds, shownListId), markAppears);
  };
  const refresh = () => {
    if (!sendable) return;
    perform(async () => {
      const { queued } = await refreshPlan(cardId);
      showSendStatus(
        queued ? 'Refresh queued for the session' : 'Asked the session to refresh the steps',
      );
    });
  };
  const hasOpenSteps = shownSteps.some((item) => !item.done && (item.pausedAt ?? null) === null);
  const listOfReference = (reference: Reference) => {
    const wanted = reference.list?.toLocaleLowerCase();
    return wanted === undefined
      ? workingList
      : lists.find((list) => list.name.toLocaleLowerCase() === wanted);
  };
  const stepOfReference = (reference: Reference) => {
    const list = listOfReference(reference);
    const step = items.find(
      (item) => item.listId === list?.id && item.position === reference.number,
    );
    return list === undefined || step === undefined ? null : { list, step };
  };
  const substepOfReference = (reference: Reference) =>
    stepOfReference(reference)?.step.substeps.find(
      (substep) => substep.position === reference.substep,
    ) ?? null;
  const noteOfReference = (reference: Reference) =>
    reference.substep === undefined
      ? (numberNotes(notes).find(({ number }) => number === reference.number)?.note ?? null)
      : null;
  const links: ReferenceLinks = {
    exists: (reference) => {
      if (reference.kind === 'note') return noteOfReference(reference) !== null;
      if (reference.substep !== undefined) return substepOfReference(reference) !== null;
      return stepOfReference(reference) !== null;
    },
    describe: (reference) => {
      if (reference.kind === 'note') {
        const note = noteOfReference(reference);
        return note === null ? null : referenceSummaryOf(reference, note.body);
      }
      const found = stepOfReference(reference);
      if (found === null) return null;
      const { list, step } = found;
      const named = reference.list === undefined ? reference : { ...reference, list: list.name };
      if (reference.substep !== undefined) {
        const substep = substepOfReference(reference);
        if (substep === null) return null;
        return referenceSummaryOf(named, substep.text, substep.done ? 'done' : 'open');
      }
      return referenceSummaryOf(
        named,
        step.text,
        referencedStepStateOf(stepStatusOf(step, sessionFacts), queueMarks.get(step.id)),
      );
    },
    follow: (reference) => {
      panes.current?.show(reference.kind === 'step' ? 'card' : 'notes');
      const listId = reference.kind === 'step' ? (listOfReference(reference)?.id ?? null) : null;
      if (reference.kind === 'step' && !showsAllLists) setChosenListId(listId);
      followCount.current += 1;
      setFollowed({ reference, key: followCount.current, listId });
    },
  };
  const closeStepSearch = () => {
    setStepQuery(null);
    stepSearchButton.current?.focus();
  };
  const searchingSteps = stepQuery !== null && stepQuery.trim() !== '';
  const askedStep = items
    .filter((item) => item.startedAt !== null && !item.done && item.pausedAt === null)
    .toSorted((one, other) => (other.startedAt ?? '').localeCompare(one.startedAt ?? ''))[0];
  const askedStepList =
    lists.length === 1 ? undefined : lists.find((list) => list.id === askedStep?.listId);
  const questionForm =
    question === null ? null : (
      <SessionQuestionForm
        key={question.id}
        question={question}
        files={questionFiles.links}
        about={
          askedStep === undefined
            ? null
            : `step ${String(askedStep.position)}${askedStepList === undefined ? '' : ` of list ${askedStepList.name}`}`
        }
        onAnswer={(answers) =>
          performAndWait(() => answerQuestion(question.sessionId, question.id, answers))
        }
        onRelease={() => {
          perform(() => releaseQuestion(question.sessionId, question.id));
        }}
      />
    );
  const origin = (
    <span className="card-editor-origin" title={project.path}>
      {project.name}
    </span>
  );
  const editableTitle = (
    <EditableText
      className="card-editor-title"
      label="title"
      value={card.title}
      onSave={(title) => {
        perform(() => updateCard(cardId, { title }));
      }}
    />
  );
  const titleHeading = (
    <h2 className="card-editor-heading" tabIndex={-1} ref={heading} aria-label={card.title}>
      <SessionIcon icon={sessionIcon} />
      {editableTitle}
    </h2>
  );
  const statusChoice = (
    <select
      aria-label="Status"
      value={card.status}
      onChange={(event) => {
        const status = cardStatuses.find((candidate) => candidate === event.target.value);
        if (status !== undefined) perform(() => updateCard(cardId, { status }));
      }}
    >
      {cardStatuses.map((status) => (
        <option key={status} value={status}>
          {cardStatusLabels[status]}
        </option>
      ))}
    </select>
  );
  const group = cardGroupOf(card, sessions[0] ?? null);
  const addStepTo =
    (listId: number) => (text: string, attachmentIds: readonly number[], requestId: string) =>
      performAndWait(() => addItem(cardId, text, attachmentIds, requestId, listId));
  const substepActions: SubstepActions = {
    onAsk: (stepId, substepId, question) =>
      askAndReport(() => askAboutSubstep(cardId, stepId, substepId, question)),
    onSend: (stepId, substepIds) => {
      sendAndReport(() => sendSubsteps(cardId, stepId, substepIds), false);
    },
    onAdd: (stepId, text, attachmentIds, requestId) =>
      performAndWait(() => addSubstep(cardId, stepId, text, attachmentIds, requestId)),
    onToggle: (substepId, done) => {
      perform(() => updateSubstep(cardId, substepId, { done }));
    },
    onRename: (substepId, text, attachmentIds) => {
      perform(() => updateSubstep(cardId, substepId, { text, ...withAttachments(attachmentIds) }));
    },
    onMove: (substepId, placement) => {
      perform(() => moveSubstep(cardId, substepId, placement));
    },
    onDelete: (substepId, returnFocus) => {
      deleteThenOfferUndo(
        'card',
        () => 'Sub-step deleted',
        () => deleteSubstep(cardId, substepId),
        () => restoreSubstep(cardId, substepId),
        returnFocus,
        items.find((item) => item.substeps.some((substep) => substep.id === substepId))?.listId ??
          null,
      );
    },
  };
  const checklistProps = {
    sendable,
    unsendableReason,
    session: sessionFacts,
    progress: {
      session: currentSession,
      working:
        workingList === undefined
          ? null
          : {
              name: workingList.name,
              steps: items.filter((step) => step.listId === workingList.id),
            },
    },
    queueMarks,
    pastQuestions,
    order: stepOrder,
    links,
    onSend: send,
    onAsk: ask,
    onAskSteps: (itemIds, question) => askAndReport(() => askAboutSteps(cardId, itemIds, question)),
    onToggle: (itemId, done) => {
      perform(() => updateItem(cardId, itemId, { done }));
    },
    onSetStatus: (itemId, status) => {
      perform(() => updateItem(cardId, itemId, { status }));
    },
    onDoneSeen: reportDoneSeen,
    onMoveToList: (itemId, toListId) => {
      perform(() => moveItemToList(cardId, itemId, toListId));
    },
    onUpload: (file, onProgress) => uploadAttachment(cardId, file, onProgress),
    onRename: (itemId, text, attachmentIds) => {
      perform(() => updateItem(cardId, itemId, { text, ...withAttachments(attachmentIds) }));
    },
    onMove: (itemId, placement) => {
      perform(() => moveItem(cardId, itemId, placement));
    },
    substepActions,
    onToggleSteps: (itemIds, done) => {
      perform(() => eachInTurn(itemIds, (itemId) => updateItem(cardId, itemId, { done })));
    },
    onSetStepStatuses: (changes) => {
      perform(() =>
        eachInTurn(changes, ({ itemId, status }) => updateItem(cardId, itemId, { status })),
      );
    },
    onMoveStepsToList: (itemIds, listId) => {
      perform(() => eachInTurn(itemIds, (itemId) => moveItemToList(cardId, itemId, listId)));
    },
    onDeleteSteps: (itemIds, returnFocus) => {
      deleteThenOfferUndo(
        'card',
        (notices: readonly SessionNotice[]) => stepsDeletedMessage(notices),
        async () => {
          const notices: SessionNotice[] = [];
          for (const itemId of itemIds) {
            notices.push((await deleteItem(cardId, itemId)).sessionNotice);
          }
          return notices;
        },
        () => eachInTurn(itemIds, (itemId) => restoreStep(itemId)),
        returnFocus,
        items.find((item) => itemIds.includes(item.id))?.listId ?? null,
      );
    },
    onDelete: (itemId, returnFocus) => {
      deleteThenOfferUndo(
        'card',
        ({ sessionNotice }) => stepsDeletedMessage([sessionNotice]),
        () => deleteItem(cardId, itemId),
        () => restoreStep(itemId),
        returnFocus,
        items.find((item) => item.id === itemId)?.listId ?? null,
      );
    },
  } satisfies Partial<PlanChecklistProps>;
  const checklistPropsOf = (listId: number) => ({
    items: items.filter((item) => item.listId === listId),
    highlight: highlightOf(followed, 'step', listId),
    onAdd: addStepTo(listId),
    otherLists: lists.filter((list) => list.id !== listId),
    selectionScope: `${String(cardId)}:${String(listId)}`,
  });
  const authors = authorsOfCard(view.value);
  const listCounts = new Map(
    lists.map((list) => [list.id, listCountsOf(list.id, items, queueMarks, authors.viewer)]),
  );
  const planListMenu = (
    <PlanListMenu
      lists={lists}
      items={items}
      shownListId={showsAllLists ? allLists : shownListId}
      counts={listCounts}
      onShow={setChosenListId}
      onAdd={(name) =>
        performAndWait(async () => {
          const added = await addPlanList(cardId, name);
          const newList = added.lists.find((list) => list.name === name);
          if (newList !== undefined) setChosenListId(newList.id);
        })
      }
      onRename={(listId, name) => {
        perform(() => updatePlanList(cardId, listId, { name }));
      }}
      onMakeWorking={(listId) => {
        perform(() => updatePlanList(cardId, listId, { working: true }));
      }}
      onDelete={(listId, withSteps) => {
        perform(() => deletePlanList(cardId, listId, withSteps));
      }}
    />
  );
  return (
    <AuthorsContext value={authors}>
      <div className="card-editor">
        {!phone && (
          <header className="card-editor-header">
            {origin}
            {titleHeading}
            {statusChoice}
          </header>
        )}
        <CardPanes
          ref={panes}
          cardId={card.id}
          sessionIcon={sessionIcon}
          phoneHeading={
            <div className="phone-card-heading">
              <h2
                className="card-editor-heading"
                data-tour="session-switch"
                tabIndex={-1}
                ref={heading}
                aria-label={card.title}
              >
                <SessionSwitchButton
                  ref={sessionSwitch}
                  title={card.title}
                  group={group}
                  agents={
                    group === 'working' && sessions[0] !== undefined
                      ? agentsAwaitedBy(sessions[0])
                      : 0
                  }
                  icon={sessionIcon}
                  onOpen={onOpenSessions}
                />
              </h2>
              <span className="phone-card-status">
                <span aria-hidden="true">{cardStatusLabels[card.status]}</span>
                {statusChoice}
              </span>
            </div>
          }
          phonePlanHeading={<span className="phone-plan-heading">{editableTitle}</span>}
          planTools={
            <>
              {planListMenu}
              <StepSearchButton
                ref={stepSearchButton}
                open={stepQuery !== null}
                onOpen={() => {
                  if (stepQuery === null) setStepQuery('');
                  else closeStepSearch();
                }}
              />
              <StepOrderToggle />
              <RefreshStepsButton
                refreshable={sendable}
                unrefreshableReason={unsendableReason}
                onRefresh={refresh}
              />
              {hasOpenSteps && (
                <SendOpenStepsButton
                  sendable={sendable}
                  unsendableReason={unsendableReason}
                  onSend={() => {
                    send([]);
                  }}
                />
              )}
              <span
                role="status"
                className={sendStatus?.spokenOnly === true ? 'visually-hidden' : 'send-status'}
              >
                {sendStatus?.text ?? ''}
              </span>
            </>
          }
          cardPane={
            <div className="card-pane" ref={openStepSearchOnFind}>
              {error !== null && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              {stepQuery !== null && (
                <StepSearchField
                  lists={lists}
                  items={items}
                  query={stepQuery}
                  onQueryChange={setStepQuery}
                  onClose={closeStepSearch}
                  onChoose={(result) => {
                    closeStepSearch();
                    links.follow({
                      kind: 'step',
                      number: result.step.position,
                      list: result.list.name,
                    });
                  }}
                />
              )}
              {searchingSteps ? null : showsAllLists && workingList !== undefined ? (
                <>
                  <ComposeField
                    ref={newStepField}
                    label="New step"
                    placeholder={`Add a step to ${workingList.name}`}
                    submitLabel="Add step"
                    tourTarget="add-step"
                    cleanText={singleLine}
                    onAdd={addStepTo(workingList.id)}
                    onUpload={(file, onProgress) => uploadAttachment(cardId, file, onProgress)}
                  />
                  {lists.map((list) => (
                    <section
                      key={list.id}
                      className="plan-section"
                      aria-label={`List ${list.name}`}
                    >
                      <h3 className="plan-section-heading">
                        <button
                          type="button"
                          className="plan-section-name"
                          title={`Show only ${list.name}`}
                          onClick={() => {
                            setChosenListId(list.id);
                          }}
                        >
                          {list.working && <WorkingMark />}
                          {list.name}
                        </button>
                        <ListIndicators counts={listCounts.get(list.id) ?? noListCounts} />
                      </h3>
                      {items.some((item) => item.listId === list.id) ? (
                        <PlanChecklist
                          {...checklistProps}
                          {...checklistPropsOf(list.id)}
                          offersNewStep={false}
                        />
                      ) : (
                        <p className="muted">No steps.</p>
                      )}
                    </section>
                  ))}
                </>
              ) : (
                <PlanChecklist {...checklistProps} {...checklistPropsOf(shownListId)} />
              )}
              <SessionHistory sessions={sessions} />
              <CardHistory view={view.value} viewer={authors.viewer} />
              {undoToastIn('card')}
            </div>
          }
          notesPane={
            <div className="notes-pane">
              <NotesFeed
                notes={notes}
                links={links}
                highlight={highlightOf(followed, 'note', null)}
                onAdd={(body, attachmentIds, requestId) =>
                  performAndWait(() => addNote(cardId, body, attachmentIds, requestId))
                }
                onUpload={(file, onProgress) => uploadAttachment(cardId, file, onProgress)}
                onDelete={(noteId, returnFocus) => {
                  deleteThenOfferUndo(
                    'notes',
                    () => 'Note deleted',
                    () => deleteNote(cardId, noteId),
                    () => restoreNote(cardId, noteId),
                    returnFocus,
                  );
                }}
              />
              {undoToastIn('notes')}
            </div>
          }
          filesTools={<AllFilesToggle />}
          filesPane={<FilesPane cardId={cardId} labelsSessions={sessions.length > 1} />}
          terminalPane={(shown) => (
            <TerminalPane
              cardId={cardId}
              sessions={sessions}
              takeFocus={focusOnLoad && terminalCanTakeFocus}
              visible={visible && shown}
              openedByUser={openedByUser}
              references={links}
            />
          )}
        />
        {questionForm}
        {questionFiles.preview}
      </div>
    </AuthorsContext>
  );
}
