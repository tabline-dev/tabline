import type { SessionTelegram, TelegramStatus } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  disconnectSessionTelegram,
  getSessionTelegram,
  getTelegramStatus,
  restartToApplyTelegramInstructions,
  saveSessionTelegramInstructions,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { remoteHashOf } from '../workbench/view.ts';
import { IconLabel, icons } from './IconLabel.tsx';
import { SessionRow, SessionSettingsSection } from './SessionSettingsSection.tsx';
import { SessionSwitchRow } from './SessionSwitchRow.tsx';
import { TelegramBotPicker } from './TelegramBotPicker.tsx';

export const ownBotLine = 'Uses your own Telegram bot (~/.claude/channels/telegram)';
export const restartQuestion = 'This restarts the session. Continue?';
export const moveQuestion = 'This restarts the session in the board. Continue?';

export interface SessionTelegramSectionProps {
  readonly sessionId: string;
}

type BotsOffer = 'ready' | 'signed-out' | 'switched-off';

function offerOf(status: TelegramStatus): BotsOffer {
  if (status.state !== 'signed-in') return 'signed-out';
  return status.enabled ? 'ready' : 'switched-off';
}

function BotsNotReady({ offer }: { readonly offer: Exclude<BotsOffer, 'ready'> }) {
  return (
    <SessionRow label="Bot">
      <a
        className="session-row-value"
        href={remoteHashOf('telegram')}
        title={
          offer === 'signed-out'
            ? 'Sign in to Telegram on the Remote tab to give sessions bots'
            : 'Telegram is off. Turn it on on the Remote tab to give sessions bots'
        }
      >
        {offer === 'signed-out' ? 'Sign in on Remote' : 'Turn on on Remote'}
      </a>
    </SessionRow>
  );
}

function InstructionsSource({ id }: { readonly id: string }) {
  return (
    <p id={id} className="visually-hidden">
      From Remote › Telegram: what the bot does with each message
    </p>
  );
}

function RestartForInstructions({
  sessionId,
  onRestarted,
}: {
  readonly sessionId: string;
  readonly onRestarted: () => void;
}) {
  const { error, pending, perform } = useAction();
  return (
    <SessionRow wide label="Applies after restart">
      <button
        type="button"
        className="icon-button"
        disabled={pending}
        onClick={() => {
          perform(async () => {
            await restartToApplyTelegramInstructions(sessionId);
            onRestarted();
          });
        }}
      >
        <IconLabel icon={icons.restart}>{pending ? 'Restarting…' : 'Restart now'}</IconLabel>
      </button>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </SessionRow>
  );
}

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
  const [awaitingRestart, setAwaitingRestart] = useState(false);
  const { error, pending, perform } = useAction();
  const sourceId = useId();
  const save = (next: string | null) => {
    perform(async () => {
      const saved = await saveSessionTelegramInstructions(sessionId, next);
      setAwaitingRestart(saved.instructionsApplyAfterRestart);
      onSaved(saved);
    });
  };
  return (
    <div className="session-telegram-instructions">
      <SessionSwitchRow
        label="Default reply instructions"
        checked={!ownText}
        onChange={(useDefaultChecked) => {
          setOwnText(!useDefaultChecked);
          if (useDefaultChecked && !useDefault) save(null);
        }}
      />
      <InstructionsSource id={sourceId} />
      {ownText && (
        <>
          <label className="session-telegram-field">
            Instructions for this session
            <textarea
              value={draft}
              rows={3}
              aria-describedby={sourceId}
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
      {awaitingRestart && (
        <RestartForInstructions
          sessionId={sessionId}
          onRestarted={() => {
            setAwaitingRestart(false);
          }}
        />
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}

export function SessionTelegramSection({ sessionId }: SessionTelegramSectionProps) {
  const [offer, setOffer] = useState<BotsOffer | null>(null);
  const [loaded, setLoaded] = useState<{
    readonly sessionId: string;
    readonly telegram: SessionTelegram;
  } | null>(null);
  const telegram = loaded?.sessionId === sessionId ? loaded.telegram : null;
  const setTelegram = (next: SessionTelegram) => {
    setLoaded({ sessionId, telegram: next });
  };
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [choosingBot, setChoosingBot] = useState(false);
  const restart = useAction();
  useEffect(() => {
    let current = true;
    Promise.all([getTelegramStatus(), getSessionTelegram(sessionId)])
      .then(([status, sessionTelegram]) => {
        if (!current) return;
        setOffer(offerOf(status));
        setLoaded({ sessionId, telegram: sessionTelegram });
      })
      .catch((error: unknown) => {
        if (current) setLoadError(messageOf(error));
      });
    return () => {
      current = false;
    };
  }, [sessionId]);
  if (loadError !== null) {
    return (
      <SessionSettingsSection title="Telegram" icon={icons.paperPlane}>
        <p role="alert" className="error">
          {loadError}
        </p>
      </SessionSettingsSection>
    );
  }
  if (offer === null || telegram === null) return null;
  const showSwitchedBot = () => {
    setChoosingBot(false);
    restart.perform(async () => {
      setTelegram(await getSessionTelegram(sessionId));
    });
  };
  const picker = choosingBot && (
    <TelegramBotPicker
      sessionId={sessionId}
      outsideBoard={telegram.outsideBoard}
      usesOwnBot={telegram.ownBot}
      onClose={() => {
        setChoosingBot(false);
      }}
      onSwitched={showSwitchedBot}
    />
  );
  const restartError = restart.error !== null && (
    <p role="alert" className="error">
      {restart.error}
    </p>
  );
  if (telegram.ownBot) {
    return (
      <SessionSettingsSection title="Telegram" icon={icons.paperPlane}>
        <SessionRow label="Bot">
          <span className="session-row-value" title={ownBotLine}>
            Your own bot
          </span>
        </SessionRow>
        {offer === 'ready' ? (
          <div className="session-settings-actions">
            <button
              type="button"
              className="icon-button"
              disabled={restart.pending}
              aria-haspopup="dialog"
              onClick={() => {
                setChoosingBot(true);
              }}
            >
              <IconLabel icon={icons.swap}>Choose bot</IconLabel>
            </button>
          </div>
        ) : (
          <BotsNotReady offer={offer} />
        )}
        {picker}
        {restartError}
      </SessionSettingsSection>
    );
  }
  if (offer !== 'ready' && telegram.bot === null) {
    return (
      <SessionSettingsSection title="Telegram" icon={icons.paperPlane}>
        <BotsNotReady offer={offer} />
      </SessionSettingsSection>
    );
  }
  const { bot } = telegram;
  const disconnectNow = () => {
    setConfirming(false);
    restart.perform(async () => {
      await disconnectSessionTelegram(sessionId);
      setTelegram(await getSessionTelegram(sessionId));
    });
  };
  const offersButton = bot !== null || telegram.connectable;
  const offersChoice = offer === 'ready' && offersButton;
  return (
    <SessionSettingsSection title="Telegram" icon={icons.paperPlane}>
      {offer !== 'ready' && <BotsNotReady offer={offer} />}
      <SessionRow label="Bot">
        {bot === null ? (
          <span className="session-row-value">No bot</span>
        ) : (
          <a
            className="session-row-value session-bot-link"
            href={`https://t.me/${bot.username}`}
            title={`@${bot.username}`}
            target="_blank"
            rel="noreferrer"
          >
            @{bot.username}
          </a>
        )}
      </SessionRow>
      {offersButton && (
        <div className="session-settings-actions">
          {offersChoice && (
            <button
              type="button"
              className="icon-button"
              disabled={restart.pending || confirming}
              aria-haspopup="dialog"
              onClick={() => {
                setChoosingBot(true);
              }}
            >
              <IconLabel icon={icons.swap}>{bot === null ? 'Choose bot' : 'Change bot'}</IconLabel>
            </button>
          )}
          {bot !== null && (
            <button
              type="button"
              className="icon-button"
              disabled={restart.pending || confirming}
              onClick={() => {
                setConfirming(true);
              }}
            >
              <IconLabel icon={icons.unlink}>Disconnect bot</IconLabel>
            </button>
          )}
        </div>
      )}
      {confirming && (
        <fieldset className="session-settings-confirm">
          <legend className="session-settings-heading">
            {telegram.outsideBoard ? moveQuestion : restartQuestion}
          </legend>
          <button
            type="button"
            onClick={() => {
              disconnectNow();
            }}
          >
            Continue
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
            }}
          >
            Cancel
          </button>
        </fieldset>
      )}
      {picker}
      {restartError}
      {offer === 'ready' && (
        <SessionInstructions
          key={sessionId}
          sessionId={sessionId}
          instructions={telegram.instructions}
          onSaved={setTelegram}
        />
      )}
    </SessionSettingsSection>
  );
}
