import {
  cardSessionFactsOf,
  stepQueueMarksOfView,
  stepStatusLabels,
} from '@tracker/core/step-status';
import { cardStatuses } from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  addItem,
  addNote,
  addPlanList,
  answerQuestion,
  askAboutStep,
  deleteItem,
  deleteNote,
  deletePlanList,
  getCard,
  moveItem,
  moveItemToList,
  movePlanList,
  refreshPlan,
  releaseQuestion,
  restoreItem,
  restoreNote,
  type SessionNotice,
  sendSteps,
  updateCard,
  updateItem,
  updatePlanList,
  uploadAttachment,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { cardStatusLabels } from '../workbench/card-status.ts';
import { cardGroupOf } from '../workbench/groups.ts';
import type { Reference, ReferenceLinks } from '../workbench/references.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { paneLayoutSetting, stepFilterSetting, stepOrderSetting } from '../workbench/settings.ts';
import { type StepFilter, type StepOrder, stepFilters } from '../workbench/step-order.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { CardPanes, type CardPanesHandle } from './CardPanes.tsx';
import { EditableText } from './EditableText.tsx';
import { FilesPane } from './FilesPane.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { noLiveSessionReason, PlanChecklist } from './PlanChecklist.tsx';
import { NewListButton, PlanLists } from './PlanLists.tsx';
import { SessionHistory } from './SessionHistory.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionQuestionForm } from './SessionQuestionForm.tsx';
import { SessionSwitchButton } from './SessionSwitchButton.tsx';
import { TerminalPane } from './TerminalPane.tsx';
import { UndoToast } from './UndoToast.tsx';

const sendStatusMs = 5000;

const stepDeletedMessages: Readonly<Record<SessionNotice, string>> = {
  told: 'Step deleted',
  none: 'Step deleted',
  'not-told': 'Step deleted; the session was not told',
  interrupted: 'Step deleted; the session was interrupted but not told why',
};
const pausedSessionReason = 'The session is paused; resume it first';
const stepListGoneMessage = 'Its list was deleted, so the step cannot be brought back';
const stepGoneMessage = 'The step can no longer be brought back';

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

const stepFilterLabels: Readonly<Record<StepFilter, string>> = {
  all: 'All steps',
  ...stepStatusLabels,
};

function StepFilterChoice({ compact }: { readonly compact: boolean }) {
  const filter = useStoredSetting(stepFilterSetting);
  const filtered = filter !== 'all';
  const choice = (
    <select
      className="step-filter"
      aria-label="Show steps"
      title={filtered ? `Showing ${stepFilterLabels[filter]} steps` : 'Show steps with this status'}
      data-filtered={filtered}
      value={filter}
      onChange={(event) => {
        const chosen = stepFilters.find((candidate) => candidate === event.target.value);
        if (chosen !== undefined) stepFilterSetting.write(chosen);
      }}
    >
      {stepFilters.map((each) => (
        <option key={each} value={each}>
          {stepFilterLabels[each]}
        </option>
      ))}
    </select>
  );
  if (!compact) return choice;
  return (
    <span className="pane-button step-filter-compact" data-filtered={filtered}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M2.5 3h11l-4.25 5v4.5l-2.5 1.25V8z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
      {filtered && <span className="pane-button-mark" />}
      {choice}
    </span>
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
}

function highlightOf(followed: FollowedReference | null, kind: Reference['kind']) {
  return followed?.reference.kind === kind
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
  const [terminalCanTakeFocus] = useState(() => {
    const { maximized } = paneLayoutSetting.read();
    return maximized === null || maximized === 'terminal';
  });
  const stepOrder = useStoredSetting(stepOrderSetting);
  const stepFilter = useStoredSetting(stepFilterSetting);
  const phone = usePhoneScreen();
  const panes = useRef<CardPanesHandle>(null);
  const [followed, setFollowed] = useState<FollowedReference | null>(null);
  const [chosenListId, setChosenListId] = useState<number | null>(null);
  const [addingListOnPhone, setAddingListOnPhone] = useState(false);
  const followCount = useRef(0);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const [sendStatus, setSendStatus] = useState<{
    readonly key: number;
    readonly text: string;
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
  const { card, project, lists, items, notes, sessions, question, liveSessionOutOfReach } =
    view.value;
  const workingList = lists.find((list) => list.working) ?? lists[0];
  const shownList = lists.find((list) => list.id === chosenListId) ?? workingList;
  const shownListId = shownList?.id ?? 0;
  const workingSteps = items.filter((item) => item.listId === workingList?.id);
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
  const showSendStatus = (text: string) => {
    sendCount.current += 1;
    setSendStatus({ key: sendCount.current, text });
  };
  const ask = (itemId: number, question: string) =>
    performAndWait(async () => {
      const { queued } = await askAboutStep(cardId, itemId, question);
      showSendStatus(queued ? 'Question queued for the session' : 'Asked the session');
    });
  const send = (itemIds: readonly number[]) => {
    if (!sendable) return;
    perform(async () => {
      const { queued } = await sendSteps(cardId, itemIds);
      showSendStatus(queued ? 'Queued for the session' : 'Sent to the session');
    });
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
  const hasOpenSteps = workingSteps.some((item) => !item.done && (item.pausedAt ?? null) === null);
  const listOfReference = (reference: Reference) => {
    const wanted = reference.list?.toLocaleLowerCase();
    return wanted === undefined
      ? workingList
      : lists.find((list) => list.name.toLocaleLowerCase() === wanted);
  };
  const links: ReferenceLinks = {
    exists: (reference) => {
      if (reference.kind === 'note') {
        return reference.number >= 1 && reference.number <= notes.length;
      }
      const list = listOfReference(reference);
      return items.some((item) => item.listId === list?.id && item.position === reference.number);
    },
    follow: (reference) => {
      panes.current?.show(reference.kind === 'step' ? 'card' : 'notes');
      if (reference.kind === 'step') setChosenListId(listOfReference(reference)?.id ?? null);
      followCount.current += 1;
      setFollowed({ reference, key: followCount.current });
    },
  };
  const questionForm =
    question === null ? null : (
      <SessionQuestionForm
        key={question.id}
        question={question}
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
  const planLists = (
    <PlanLists
      lists={lists}
      items={items}
      shownListId={shownListId}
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
      onMove={(listId, to) => {
        perform(() => movePlanList(cardId, listId, to));
      }}
      onDelete={(listId, withSteps) => {
        perform(() => deletePlanList(cardId, listId, withSteps));
      }}
      withAddButton={!phone || lists.length > 1}
      addingAtStart={phone && addingListOnPhone}
      onAddingEnd={() => {
        setAddingListOnPhone(false);
      }}
    />
  );
  return (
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
              icon={sessionIcon}
              onOpen={onOpenSessions}
            />
          </h2>
        }
        phonePlanHeading={
          <span className="phone-plan-heading">
            {editableTitle}
            {statusChoice}
          </span>
        }
        planTools={
          <>
            {!phone && planLists}
            {phone && lists.length === 1 && !addingListOnPhone && (
              <NewListButton
                onClick={() => {
                  setAddingListOnPhone(true);
                }}
              />
            )}
            <StepFilterChoice compact={phone} />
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
            <span role="status" className="send-status">
              {sendStatus?.text ?? ''}
            </span>
          </>
        }
        cardPane={
          <div className="card-pane">
            {error !== null && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {phone && (lists.length > 1 || addingListOnPhone) && (
              <div className="plan-lists-strip">{planLists}</div>
            )}
            <PlanChecklist
              items={shownSteps}
              sendable={sendable}
              unsendableReason={unsendableReason}
              session={sessionFacts}
              queueMarks={queueMarks}
              order={stepOrder}
              filter={stepFilter}
              question={questionForm}
              links={links}
              highlight={highlightOf(followed, 'step')}
              onSend={send}
              onAsk={ask}
              onToggle={(itemId, done) => {
                perform(() => updateItem(cardId, itemId, { done }));
              }}
              onSetStatus={(itemId, status) => {
                perform(() => updateItem(cardId, itemId, { status }));
              }}
              onAdd={(text, attachmentIds, requestId) =>
                performAndWait(() => addItem(cardId, text, attachmentIds, requestId, shownListId))
              }
              otherLists={lists.filter((list) => list.id !== shownListId)}
              onMoveToList={(itemId, listId) => {
                perform(() => moveItemToList(cardId, itemId, listId));
              }}
              onUpload={(file, onProgress) => uploadAttachment(cardId, file, onProgress)}
              onRename={(itemId, text) => {
                perform(() => updateItem(cardId, itemId, { text }));
              }}
              onMove={(itemId, placement) => {
                perform(() => moveItem(cardId, itemId, placement));
              }}
              onDelete={(itemId, returnFocus) => {
                deleteThenOfferUndo(
                  'card',
                  ({ sessionNotice }) => stepDeletedMessages[sessionNotice],
                  () => deleteItem(cardId, itemId),
                  async () => {
                    try {
                      return await restoreItem(cardId, itemId);
                    } catch (cause) {
                      if (isNotFound(cause)) throw new Error(stepGoneMessage);
                      throw cause;
                    }
                  },
                  returnFocus,
                  items.find((item) => item.id === itemId)?.listId ?? null,
                );
              }}
            />
            <SessionHistory sessions={sessions} />
            {undoToastIn('card')}
          </div>
        }
        notesPane={
          <div className="notes-pane">
            <NotesFeed
              notes={notes}
              links={links}
              highlight={highlightOf(followed, 'note')}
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
    </div>
  );
}
