import { type CardStatus, cardStatuses } from '@tracker/core/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addItem,
  addNote,
  deleteItem,
  deleteNote,
  endSession,
  getCard,
  moveItem,
  pauseSession,
  restoreItem,
  restoreNote,
  sendSteps,
  updateCard,
  updateItem,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { paneLayoutSetting } from '../workbench/settings.ts';
import { CardPanes } from './CardPanes.tsx';
import { EditableText } from './EditableText.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { noLiveSessionReason, PlanChecklist } from './PlanChecklist.tsx';
import { SessionHistory } from './SessionHistory.tsx';
import { SessionSettings } from './SessionSettings.tsx';
import { TerminalPane } from './TerminalPane.tsx';
import { UndoToast } from './UndoToast.tsx';

const sendStatusMs = 5000;
const pausedSessionReason = 'The session is paused; resume it first';

const statusLabels: Readonly<Record<CardStatus, string>> = {
  backlog: 'Backlog',
  in_progress: 'In progress',
  done: 'Done',
};

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === 404;
}

interface Deletion {
  readonly key: number;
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
}

export function CardEditor({
  cardId,
  focusOnLoad,
  visible,
  openedByUser,
  onMissing,
}: CardEditorProps) {
  const view = useLive(`card:${String(cardId)}`, () => cardOrNull(cardId));
  const { error, perform, performAndWait } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const settled = useRef(false);
  const [terminalCanTakeFocus] = useState(() => paneLayoutSetting.read().maximized !== 'card');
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
  const deleteThenOfferUndo = (
    message: string,
    remove: () => Promise<unknown>,
    restore: () => Promise<unknown>,
    returnFocus: () => void,
  ) => {
    performAndWait(remove).then(
      () => {
        deletionCount.current += 1;
        setDeletion({ key: deletionCount.current, message, restore, returnFocus });
      },
      () => undefined,
    );
  };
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
    if (focusOnLoad && !attachesByItself) heading.current?.focus();
  }, [ready, focusOnLoad, attachesByItself]);
  if (view.status !== 'ready' || view.value === null) {
    return (
      <div className="card-editor">
        <LiveStatus live={view} />
      </div>
    );
  }
  const { card, project, items, notes, sessions } = view.value;
  const currentSession = sessions.find((session) => session.state !== 'ended') ?? null;
  const sessionPaused = currentSession?.state === 'paused';
  const sessionLive = terminalActionOf(sessions).kind === 'open';
  const sendable = sessionLive && !sessionPaused;
  const unsendableReason = sessionPaused ? pausedSessionReason : noLiveSessionReason;
  const send = (itemIds: readonly number[]) => {
    if (!sendable) return;
    perform(async () => {
      const { queued } = await sendSteps(cardId, itemIds);
      sendCount.current += 1;
      setSendStatus({
        key: sendCount.current,
        text: queued ? 'Queued for the session' : 'Sent to the session',
      });
    });
  };
  const hasOpenSteps = items.some((item) => !item.done);
  return (
    <div className="card-editor">
      <header className="card-editor-header">
        <span className="card-editor-origin" title={project.path}>
          {project.name}
        </span>
        <h2 className="card-editor-heading" tabIndex={-1} ref={heading} aria-label={card.title}>
          <EditableText
            className="card-editor-title"
            label="title"
            value={card.title}
            onSave={(title) => {
              perform(() => updateCard(cardId, { title }));
            }}
          />
        </h2>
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
              {statusLabels[status]}
            </option>
          ))}
        </select>
      </header>
      <CardPanes
        cardId={card.id}
        cardPane={
          <div className="card-pane">
            <EditableText
              multiline
              label="description"
              placeholder="Add a description"
              value={card.description}
              onSave={(description) => {
                perform(() => updateCard(cardId, { description }));
              }}
            />
            {error !== null && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="plan-heading">
              <h3>Plan</h3>
              {hasOpenSteps && (
                <button
                  type="button"
                  className="send-all-button"
                  aria-disabled={!sendable}
                  title={sendable ? 'Send every open step to the session' : unsendableReason}
                  onClick={() => {
                    send([]);
                  }}
                >
                  Send open steps
                </button>
              )}
              <span role="status" className="send-status">
                {sendStatus?.text ?? ''}
              </span>
            </div>
            <PlanChecklist
              items={items}
              sendable={sendable}
              unsendableReason={unsendableReason}
              sessionPaused={sessionPaused}
              onSend={send}
              onToggle={(itemId, done) => {
                perform(() => updateItem(cardId, itemId, { done }));
              }}
              onAdd={(text) => performAndWait(() => addItem(cardId, text))}
              onRename={(itemId, text) => {
                perform(() => updateItem(cardId, itemId, { text }));
              }}
              onMove={(itemId, placement) => {
                perform(() => moveItem(cardId, itemId, placement));
              }}
              onDelete={(itemId, returnFocus) => {
                deleteThenOfferUndo(
                  'Step deleted',
                  () => deleteItem(cardId, itemId),
                  () => restoreItem(cardId, itemId),
                  returnFocus,
                );
              }}
            />
            <h3>Notes</h3>
            <NotesFeed
              notes={notes}
              onAdd={(body) => performAndWait(() => addNote(cardId, body))}
              onDelete={(noteId, returnFocus) => {
                deleteThenOfferUndo(
                  'Note deleted',
                  () => deleteNote(cardId, noteId),
                  () => restoreNote(cardId, noteId),
                  returnFocus,
                );
              }}
            />
            <SessionHistory sessions={sessions} />
            {deletion !== null && (
              <UndoToast
                key={deletion.key}
                message={deletion.message}
                onUndo={() => {
                  perform(deletion.restore);
                }}
                onDismiss={dismissDeletion}
                onReturnFocus={deletion.returnFocus}
              />
            )}
          </div>
        }
        terminalControls={
          <SessionSettings
            autoSend={card.autoSend}
            pauseAtPercent={card.pauseAtPercent}
            pausable={sendable && currentSession !== null}
            onAutoSendChange={(autoSend) => {
              perform(() => updateCard(cardId, { autoSend }));
            }}
            onPauseAtPercentChange={(pauseAtPercent) => {
              perform(() => updateCard(cardId, { pauseAtPercent }));
            }}
            onPauseNow={() => {
              if (currentSession !== null) perform(() => pauseSession(currentSession.id));
            }}
            endable={sessionLive && currentSession !== null}
            onEndSession={() => {
              if (currentSession !== null) perform(() => endSession(currentSession.id));
            }}
          />
        }
        terminalPane={(shown) => (
          <TerminalPane
            cardId={cardId}
            sessions={sessions}
            takeFocus={focusOnLoad && terminalCanTakeFocus}
            visible={visible && shown}
            openedByUser={openedByUser}
          />
        )}
      />
    </div>
  );
}
