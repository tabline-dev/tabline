import type { SessionTelegram, TelegramState } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  connectSessionTelegram,
  disconnectSessionTelegram,
  getSessionTelegram,
  getTelegramStatus,
  saveSessionTelegramInstructions,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';

export const instructionsTakeEffect = 'Takes effect the next time the session starts.';
export const signInForBots = 'Sign in to Telegram in Settings to give sessions bots';
export const ownBotLine = 'Uses your own Telegram bot (~/.claude/channels/telegram)';
export const restartQuestion = 'This restarts the session. Continue?';

export interface SessionTelegramSectionProps {
  readonly sessionId: string;
}

type Restart = 'connect' | 'disconnect';

function SessionInstructions({
  sessionId,
  instructions,
  onSaved,
}: {
  readonly sessionId: string;
  readonly instructions: string | null;
  readonly onSaved: (telegram: SessionTelegram) => void;
}) {
  const useDefault = instructions === null;
  const [draft, setDraft] = useState(instructions ?? '');
  const [ownText, setOwnText] = useState(!useDefault);
  const { error, pending, perform } = useAction();
  const hintId = useId();
  const save = (next: string | null) => {
    perform(async () => {
      onSaved(await saveSessionTelegramInstructions(sessionId, next));
    });
  };
  return (
    <div className="session-telegram-instructions">
      <label>
        <input
          type="checkbox"
          checked={!ownText}
          onChange={(event) => {
            setOwnText(!event.target.checked);
            if (event.target.checked && !useDefault) save(null);
          }}
        />{' '}
        Use the default
      </label>
      {ownText && (
        <>
          <label className="session-telegram-field">
            Instructions for this session
            <textarea
              value={draft}
              rows={3}
              aria-describedby={hintId}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
          </label>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              save(draft);
            }}
          >
            Save
          </button>
        </>
      )}
      <p id={hintId} className="session-settings-hint">
        {instructionsTakeEffect}
      </p>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}

export function SessionTelegramSection({ sessionId }: SessionTelegramSectionProps) {
  const [accountState, setAccountState] = useState<TelegramState | null>(null);
  const [telegram, setTelegram] = useState<SessionTelegram | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Restart | null>(null);
  const restart = useAction();
  useEffect(() => {
    let current = true;
    Promise.all([getTelegramStatus(), getSessionTelegram(sessionId)])
      .then(([status, loaded]) => {
        if (!current) return;
        setAccountState(status.state);
        setTelegram(loaded);
      })
      .catch((error: unknown) => {
        if (current) setLoadError(messageOf(error));
      });
    return () => {
      current = false;
    };
  }, [sessionId]);
  const heading = <p className="session-settings-heading">Telegram</p>;
  if (loadError !== null) {
    return (
      <section className="session-telegram" aria-label="Telegram">
        {heading}
        <p role="alert" className="error">
          {loadError}
        </p>
      </section>
    );
  }
  if (accountState === null || telegram === null) return null;
  if (accountState !== 'signed-in') {
    return (
      <section className="session-telegram" aria-label="Telegram">
        {heading}
        <p className="session-settings-hint">{signInForBots}</p>
      </section>
    );
  }
  if (telegram.ownBot) {
    return (
      <section className="session-telegram" aria-label="Telegram">
        {heading}
        <p className="session-settings-hint">{ownBotLine}</p>
      </section>
    );
  }
  const { bot } = telegram;
  const restartNow = (change: Restart) => {
    setConfirming(null);
    restart.perform(async () => {
      await (change === 'connect'
        ? connectSessionTelegram(sessionId)
        : disconnectSessionTelegram(sessionId));
      setTelegram(await getSessionTelegram(sessionId));
    });
  };
  return (
    <section className="session-telegram" aria-label="Telegram">
      {heading}
      <div className="session-telegram-bot">
        {bot === null ? (
          <span>No bot</span>
        ) : (
          <a href={`https://t.me/${bot.username}`} target="_blank" rel="noreferrer">
            @{bot.username}
          </a>
        )}
        <button
          type="button"
          disabled={restart.pending || confirming !== null}
          onClick={() => {
            setConfirming(bot === null ? 'connect' : 'disconnect');
          }}
        >
          {bot === null ? 'Connect bot' : 'Disconnect bot'}
        </button>
      </div>
      {confirming !== null && (
        <fieldset className="session-settings-confirm">
          <legend className="session-settings-heading">{restartQuestion}</legend>
          <button
            type="button"
            onClick={() => {
              restartNow(confirming);
            }}
          >
            Continue
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(null);
            }}
          >
            Cancel
          </button>
        </fieldset>
      )}
      {restart.error !== null && (
        <p role="alert" className="error">
          {restart.error}
        </p>
      )}
      <SessionInstructions
        sessionId={sessionId}
        instructions={telegram.instructions}
        onSaved={setTelegram}
      />
    </section>
  );
}
