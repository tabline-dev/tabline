import { cardStatuses } from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  addItem,
  addNote,
  answerQuestion,
  askAboutStep,
  deleteItem,
  deleteNote,
  getCard,
  moveItem,
  refreshPlan,
  releaseQuestion,
  restoreItem,
  restoreNote,
  type SessionNotice,
  sendSteps,
  updateCard,
  updateItem,
  uploadAttachment,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { cardStatusLabels } from '../workbench/card-status.ts';
import { cardGroupOf } from '../workbench/groups.ts';
import type { Reference, ReferenceLinks } from '../workbench/references.ts';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { paneLayoutSetting, stepOrderSetting } from '../workbench/settings.ts';
import type { StepOrder } from '../workbench/step-order.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { CardPanes, type CardPanesHandle } from './CardPanes.tsx';
import { EditableText } from './EditableText.tsx';
import { FilesPane } from './FilesPane.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { noLiveSessionReason, PlanChecklist } from './PlanChecklist.tsx';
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
  const phone = usePhoneScreen();
  const panes = useRef<CardPanesHandle>(null);
  const [followed, setFollowed] = useState<FollowedReference | null>(null);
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
      });
    }).catch(() => undefined);
  };
  const undoToastIn = (pane: DeletionPane) =>
    deletion?.pane === pane ? (
      <UndoToast
        key={deletion.key}
        message={deletion.message}
        onUndo={() => {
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
  const { card, project, items, notes, sessions, question } = view.value;
  const currentSession = sessions.find((session) => session.state !== 'ended') ?? null;
  const sessionIcon = iconOfSessions(currentSession, sessions[0] ?? null);
  const sessionPaused = currentSession?.state === 'paused';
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
  const hasOpenSteps = items.some((item) => !item.done);
  const links: ReferenceLinks = {
    exists: ({ kind, number }) =>
      kind === 'step'
        ? items.some((item) => item.position === number)
        : number >= 1 && number <= notes.length,
    follow: (reference) => {
      panes.current?.show(reference.kind === 'step' ? 'card' : 'notes');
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
            <PlanChecklist
              items={items}
              sendable={sendable}
              unsendableReason={unsendableReason}
              sessionPaused={sessionPaused}
              order={stepOrder}
              question={questionForm}
              links={links}
              highlight={highlightOf(followed, 'step')}
              onSend={send}
              onAsk={ask}
              onToggle={(itemId, done) => {
                perform(() => updateItem(cardId, itemId, { done }));
              }}
              onAdd={(text, attachmentIds, requestId) =>
                performAndWait(() => addItem(cardId, text, attachmentIds, requestId))
              }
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
                  () => restoreItem(cardId, itemId),
                  returnFocus,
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
        filesPane={<FilesPane sessionId={(currentSession ?? sessions[0] ?? null)?.id ?? null} />}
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
