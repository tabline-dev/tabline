import type { TelegramBotChoice, TelegramBotHolder } from '@tracker/core/types';
import type { KeyboardEvent } from 'react';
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

export interface TelegramBotPickerProps {
  readonly sessionId: string;
  readonly outsideBoard: boolean;
  readonly onClose: () => void;
  readonly onSwitched: () => void;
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

function BotRow({
  bot,
  disabled,
  onChoose,
}: {
  readonly bot: TelegramBotChoice;
  readonly disabled: boolean;
  readonly onChoose: (bot: TelegramBotChoice) => void;
}) {
  const current = bot.holder.kind === 'this-session';
  return (
    <li>
      <button
        type="button"
        className={`bot-choice bot-choice-${bot.holder.kind}`}
        data-username={bot.username}
        aria-current={current ? 'true' : undefined}
        disabled={disabled || bot.holder.kind === 'reserved'}
        onClick={() => {
          onChoose(bot);
        }}
      >
        <span className="bot-choice-username">@{bot.username}</span>
        <span className="bot-choice-name">{bot.name ?? ''}</span>
        <span className="bot-choice-holder">{holderLabelOf(bot.holder)}</span>
      </button>
    </li>
  );
}

function SwitchConfirmation({
  bot,
  outsideBoard,
  pending,
  onConfirm,
  onCancel,
}: {
  readonly bot: TelegramBotChoice;
  readonly outsideBoard: boolean;
  readonly pending: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const { holder } = bot;
  const restartLine = outsideBoard ? switchMoveInLine : switchRestartLine;
  return (
    <div className="bot-switch-confirm">
      {holder.kind === 'other-session' ? (
        <>
          <p className="bot-switch-question">
            Move @{bot.username} from {quotedTitleOf(holder.sessionTitle)} to this session?
          </p>
          <p>
            {quotedTitleOf(holder.sessionTitle)} will have no bot until it restarts. If it is
            running, it keeps working without Telegram until then.{' '}
            {outsideBoard ? 'This session restarts in the board.' : 'This session restarts.'}
          </p>
        </>
      ) : (
        <>
          <p className="bot-switch-question">Switch to @{bot.username}?</p>
          <p>{restartLine}</p>
        </>
      )}
      <div className="device-dialog-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="button-primary" disabled={pending} onClick={onConfirm}>
          {holder.kind === 'other-session' ? 'Move bot' : 'Switch'}
        </button>
      </div>
    </div>
  );
}

export function TelegramBotPicker({
  sessionId,
  outsideBoard,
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
    if (bot.holder.kind === 'this-session') {
      onClose();
      return;
    }
    switching.clearError();
    setLastAsked(bot.username);
    setConfirming(bot);
  };
  const createBot = () => {
    creation.perform(async () => {
      const created = await createSessionTelegramBot(sessionId);
      const listed = await listSessionTelegramBots(sessionId);
      setBots(listed.bots);
      choose(listed.bots.find((bot) => bot.username === created.username) ?? created);
    });
  };
  const switchTo = (bot: TelegramBotChoice) => {
    switching.perform(async () => {
      await chooseSessionTelegramBot(sessionId, bot.username);
      onSwitched();
    });
  };
  const busy = creation.pending || switching.pending;
  return (
    <dialog
      {...dialogProps}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        dialogProps.onKeyDown(event);
      }}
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
                pending={switching.pending}
                onConfirm={() => {
                  switchTo(confirming);
                }}
                onCancel={() => {
                  switching.clearError();
                  setConfirming(null);
                }}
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
