import type { TelegramBotChoice, TelegramBotHolder } from '@tracker/core/types';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import {
  chooseSessionTelegramBot,
  createSessionTelegramBot,
  listSessionTelegramBots,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { SheetBar } from './SheetBar.tsx';

export const botPickerTitle = 'Choose a bot';
export const switchRestartLine = 'The session restarts to switch bots.';
export const switchMoveInLine = 'The session restarts in the board to switch bots.';
export const reservedReason = 'Reserved for a session that is starting';

export interface TelegramBotPickerProps {
  readonly sessionId: string;
  readonly outsideBoard: boolean;
  readonly usesOwnBot: boolean;
  readonly onClose: () => void;
  readonly onSwitched: () => void;
}

function ownBotSwitchLineOf(username: string, outsideBoard: boolean): string {
  const restarts = outsideBoard ? 'restarts in the board' : 'restarts';
  return `The session ${restarts} and uses @${username} instead of your own bot (~/.claude/channels/telegram). Your own bot stays as it is.`;
}

function thisSessionLineOf(
  username: string,
  outsideBoard: boolean,
  usesOwnBot: boolean,
  moving: boolean,
): string {
  if (usesOwnBot) return ownBotSwitchLineOf(username, outsideBoard);
  if (moving) {
    return outsideBoard ? 'This session restarts in the board.' : 'This session restarts.';
  }
  return outsideBoard ? switchMoveInLine : switchRestartLine;
}

function quotedTitleOf(sessionTitle: string | null): string {
  return sessionTitle === null ? 'another session' : `«${sessionTitle}»`;
}

export function holderLabelOf(holder: TelegramBotHolder): string {
  switch (holder.kind) {
    case 'this-session':
      return 'This session';
    case 'other-session': {
      const card = holder.cardId === null ? '' : ` (card #${String(holder.cardId)})`;
      return holder.sessionTitle === null
        ? `Another session${card}`
        : `Session «${holder.sessionTitle}»${card}`;
    }
    case 'reserved':
      return 'Reserved';
    case 'free':
      return 'Free';
  }
}

function holderSessionIdOf(sessionId: string, holder: TelegramBotHolder): string | null {
  switch (holder.kind) {
    case 'this-session':
      return sessionId;
    case 'other-session':
      return holder.sessionId;
    case 'reserved':
    case 'free':
      return null;
  }
}

function BotRow({
  bot,
  disabled,
  onChoose,
}: {
  readonly bot: TelegramBotChoice;
  readonly disabled: boolean;
  readonly onChoose: (bot: TelegramBotChoice) => void;
}) {
  const reasonId = useId();
  const current = bot.holder.kind === 'this-session';
  const reserved = bot.holder.kind === 'reserved';
  return (
    <li>
      <button
        type="button"
        className={`bot-choice bot-choice-${bot.holder.kind}`}
        data-username={bot.username}
        aria-current={current ? 'true' : undefined}
        aria-disabled={reserved ? 'true' : undefined}
        aria-describedby={reserved ? reasonId : undefined}
        title={reserved ? reservedReason : undefined}
        disabled={disabled}
        onClick={() => {
          if (!reserved) onChoose(bot);
        }}
      >
        <span className="bot-choice-username">@{bot.username}</span>
        <span className="bot-choice-name">{bot.name ?? ''}</span>
        <span className="bot-choice-holder">{holderLabelOf(bot.holder)}</span>
        {reserved && (
          <span id={reasonId} className="visually-hidden">
            {reservedReason}
          </span>
        )}
      </button>
    </li>
  );
}

function SwitchConfirmation({
  bot,
  outsideBoard,
  usesOwnBot,
  pending,
  onConfirm,
  onCancel,
}: {
  readonly bot: TelegramBotChoice;
  readonly outsideBoard: boolean;
  readonly usesOwnBot: boolean;
  readonly pending: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const questionId = useId();
  const detailId = useId();
  const { holder } = bot;
  const moving = holder.kind === 'other-session';
  const thisSessionLine = thisSessionLineOf(bot.username, outsideBoard, usesOwnBot, moving);
  return (
    <fieldset
      className="bot-switch-confirm"
      aria-labelledby={questionId}
      aria-describedby={detailId}
    >
      <p id={questionId} className="bot-switch-question">
        {moving
          ? `Move @${bot.username} from ${quotedTitleOf(holder.sessionTitle)} to this session?`
          : `Switch to @${bot.username}?`}
      </p>
      <p id={detailId}>
        {moving
          ? `${quotedTitleOf(holder.sessionTitle)} gets a new bot when it restarts. If it is running, it keeps working without Telegram until then. ${thisSessionLine}`
          : thisSessionLine}
      </p>
      <div className="device-dialog-actions">
        <button type="button" disabled={pending} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="button-primary" disabled={pending} onClick={onConfirm}>
          {moving ? 'Move bot' : 'Switch'}
        </button>
      </div>
    </fieldset>
  );
}

export function TelegramBotPicker({
  sessionId,
  outsideBoard,
  usesOwnBot,
  onClose,
  onSwitched,
}: TelegramBotPickerProps) {
  const { dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const titleId = useId();
  const [bots, setBots] = useState<readonly TelegramBotChoice[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<TelegramBotChoice | null>(null);
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const creation = useAction();
  const switching = useAction();
  const dialog = dialogProps.ref;
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const target =
      confirming === null
        ? lastAsked === null
          ? null
          : element.querySelector<HTMLElement>(`[data-username="${lastAsked}"]`)
        : element.querySelector<HTMLElement>('.bot-switch-confirm button');
    target?.focus();
  }, [dialog, confirming, lastAsked]);
  useEffect(() => {
    let current = true;
    listSessionTelegramBots(sessionId).then(
      (listed) => {
        if (current) setBots(listed.bots);
      },
      (error: unknown) => {
        if (current) setLoadError(messageOf(error));
      },
    );
    return () => {
      current = false;
    };
  }, [sessionId]);
  const choose = (bot: TelegramBotChoice) => {
    setNote(null);
    if (bot.holder.kind === 'reserved') return;
    if (bot.holder.kind === 'this-session') {
      onClose();
      return;
    }
    switching.clearError();
    setLastAsked(bot.username);
    setConfirming(bot);
  };
  const backToList = () => {
    switching.clearError();
    setConfirming(null);
  };
  const createBot = () => {
    setNote(null);
    creation.perform(async () => {
      const created = await createSessionTelegramBot(sessionId);
      const listed = await listSessionTelegramBots(sessionId);
      setBots(listed.bots);
      const fresh = listed.bots.find((bot) => bot.username === created.username);
      if (fresh === undefined) {
        throw new Error(`@${created.username} is no longer on the board; choose another bot`);
      }
      choose(fresh);
    });
  };
  const switchTo = (bot: TelegramBotChoice) => {
    switching.perform(async () => {
      const chosen = await chooseSessionTelegramBot(
        sessionId,
        bot.username,
        holderSessionIdOf(sessionId, bot.holder),
      );
      if ('unchanged' in chosen) {
        setBots((await listSessionTelegramBots(sessionId)).bots);
        setConfirming(null);
        setNote(`This session already uses @${bot.username}.`);
        return;
      }
      onSwitched();
    });
  };
  const leaveOnEscape = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (confirming === null) onClose();
    else if (!switching.pending) backToList();
  };
  const busy = creation.pending || switching.pending;
  return (
    <dialog
      {...dialogProps}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        leaveOnEscape(event);
      }}
      onCancel={leaveOnEscape}
      className="picker device-dialog bot-picker"
      aria-labelledby={titleId}
    >
      {closable && <SheetBar title={botPickerTitle} onClose={onClose} />}
      <div className="picker-body">
        <h2 id={titleId} className={closable ? 'visually-hidden' : 'device-dialog-title'}>
          {botPickerTitle}
        </h2>
        <div className="device-dialog-form">
          {confirming === null ? (
            <>
              {bots === null ? (
                loadError === null ? (
                  <p className="picker-note">Loading…</p>
                ) : (
                  <p role="alert" className="error">
                    {loadError}
                  </p>
                )
              ) : bots.length === 0 ? (
                <p className="session-settings-hint">The board has no bots yet.</p>
              ) : (
                <ul className="bot-choices" aria-label="Bots">
                  {bots.map((bot) => (
                    <BotRow key={bot.username} bot={bot} disabled={busy} onChoose={choose} />
                  ))}
                </ul>
              )}
              {note !== null && (
                <p role="status" className="session-settings-hint">
                  {note}
                </p>
              )}
              {creation.error !== null && (
                <p role="alert" className="error">
                  {creation.error}
                </p>
              )}
              <div className="device-dialog-actions bot-picker-actions">
                <button type="button" disabled={busy} onClick={createBot}>
                  {creation.pending ? 'Creating a bot…' : 'New bot'}
                </button>
                {!closable && (
                  <button type="button" onClick={onClose}>
                    Close
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <SwitchConfirmation
                bot={confirming}
                outsideBoard={outsideBoard}
                usesOwnBot={usesOwnBot}
                pending={switching.pending}
                onConfirm={() => {
                  switchTo(confirming);
                }}
                onCancel={backToList}
              />
              {switching.error !== null && (
                <p role="alert" className="error">
                  {switching.error}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
