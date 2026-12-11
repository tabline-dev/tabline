import type {
  TelegramAccountSummary,
  TelegramSessionBot,
  TelegramStatus,
} from '@tracker/core/types';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import {
  cancelTelegramSignIn,
  disconnectSessionTelegram,
  disconnectTelegram,
  getTelegramInstructions,
  getTelegramStatus,
  saveTelegramInstructions,
  sendTelegramCode,
  sendTelegramPassword,
  signInToTelegram,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import {
  type SessionBotState,
  type StatusTone,
  sessionBotStateOf,
  type TelegramStepId,
  telegramAccountName,
  telegramHealthOf,
  telegramSetupOf,
} from '../workbench/remote-status.ts';
import { useRetriedLoad } from '../workbench/use-retried-load.ts';
import { BotProfileSetting } from './BotProfileSetting.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  remoteBlockIcons,
  SetupChecklist,
  useHealthReport,
} from './RemoteTab.tsx';
import { restartQuestion } from './SessionTelegramSection.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

type StatusChange = (status: TelegramStatus) => void;

function ErrorLine({ error }: { readonly error: string | null }) {
  return error === null ? null : (
    <p role="alert" className="error">
      {error}
    </p>
  );
}

function SubmitButton({
  busy,
  label,
  busyLabel,
}: {
  readonly busy: boolean;
  readonly label: string;
  readonly busyLabel: string;
}) {
  return (
    <button
      type="submit"
      className="telegram-submit"
      disabled={busy}
      {...(busy ? { 'aria-busy': true } : {})}
    >
      {busy && <span className="indicator indicator-spinner" aria-hidden="true" />}
      {busy ? busyLabel : label}
    </button>
  );
}

function submitted(event: SyntheticEvent, work: () => void): void {
  event.preventDefault();
  work();
}

function SignInForm({ onStatus }: { readonly onStatus: StatusChange }) {
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [phone, setPhone] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  return (
    <form
      className="telegram-form"
      aria-label="Sign in to Telegram"
      onSubmit={(event) => {
        submitted(event, () => {
          const parsedApiId = Number(apiId.trim());
          if (!/^[1-9][0-9]*$/.test(apiId.trim())) {
            setProblem('api_id is the number shown on my.telegram.org.');
            return;
          }
          setProblem(null);
          if (pending) return;
          perform(async () => {
            onStatus(
              await signInToTelegram({
                apiId: parsedApiId,
                apiHash: apiHash.trim(),
                phone: phone.trim(),
              }),
            );
          });
        });
      }}
    >
      <p className="muted">
        Create an app on my.telegram.org to get the api_id and api_hash, then Telegram sends a login
        code to your account.
      </p>
      <label className="telegram-field">
        <span>api_id</span>
        <input
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={apiId}
          onChange={(event) => {
            setApiId(event.target.value);
          }}
        />
      </label>
      <label className="telegram-field">
        <span>api_hash</span>
        <input
          autoComplete="off"
          spellCheck={false}
          value={apiHash}
          onChange={(event) => {
            setApiHash(event.target.value);
          }}
        />
      </label>
      <label className="telegram-field">
        <span>Phone number</span>
        <input
          type="tel"
          autoComplete="tel"
          placeholder="+15550001111"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
      </label>
      <ErrorLine error={problem ?? error} />
      <div className="telegram-actions">
        <SubmitButton busy={pending} label="Send code" busyLabel="Sending code…" />
      </div>
    </form>
  );
}

interface SecretStepProps {
  readonly label: string;
  readonly hidden: boolean;
  readonly submit: (value: string) => Promise<TelegramStatus>;
  readonly onStatus: StatusChange;
}

function SecretStep({ label, hidden, submit, onStatus }: SecretStepProps) {
  const [value, setValue] = useState('');
  const { error, pending, perform } = useAction();
  const startOver = useAction();
  return (
    <form
      className="telegram-form"
      aria-label="Finish signing in to Telegram"
      onSubmit={(event) => {
        submitted(event, () => {
          if (value === '' || pending) return;
          perform(async () => {
            onStatus(await submit(value));
          });
        });
      }}
    >
      <label className="telegram-field">
        <span>{label}</span>
        <input
          type={hidden ? 'password' : 'text'}
          inputMode={hidden ? undefined : 'numeric'}
          autoComplete={hidden ? 'current-password' : 'one-time-code'}
          spellCheck={false}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />
      </label>
      <ErrorLine error={error ?? startOver.error} />
      <div className="telegram-actions">
        <button
          type="button"
          disabled={startOver.pending || pending}
          onClick={() => {
            startOver.perform(async () => {
              onStatus(await cancelTelegramSignIn());
            });
          }}
        >
          Start over
        </button>
        <SubmitButton busy={pending} label="Sign in" busyLabel="Signing in…" />
      </div>
    </form>
  );
}

function accountName(account: TelegramAccountSummary): string {
  const name = telegramAccountName(account);
  return account.phone === null ? name : `${name} (+${account.phone.replace(/^\+/, '')})`;
}

function useDisconnect(onStatus: StatusChange) {
  const { error, pending, perform } = useAction();
  const button = (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        perform(async () => {
          onStatus(await disconnectTelegram());
        });
      }}
    >
      Disconnect
    </button>
  );
  return { button, errorLine: <ErrorLine error={error} /> };
}

function DisconnectButton({ onStatus }: { readonly onStatus: StatusChange }) {
  const { button, errorLine } = useDisconnect(onStatus);
  return (
    <>
      {button}
      {errorLine}
    </>
  );
}

function signedInLine(account: TelegramAccountSummary | null): string {
  return account === null ? 'Signed in' : `Signed in as ${accountName(account)}`;
}

function sessionNameOf(bot: TelegramSessionBot): string {
  return bot.sessionTitle ?? `Session ${bot.sessionId.slice(0, 8)}`;
}

function DisconnectBot({
  bot,
  onDone,
}: {
  readonly bot: TelegramSessionBot;
  readonly onDone: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { error, pending, perform } = useAction();
  if (!confirming) {
    return (
      <>
        <button
          type="button"
          aria-label={`Disconnect @${bot.username}`}
          disabled={pending}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Disconnect
        </button>
        <ErrorLine error={error} />
      </>
    );
  }
  return (
    <span className="remote-bot-confirm">
      <span>{restartQuestion}</span>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          perform(async () => {
            await disconnectSessionTelegram(bot.sessionId);
            onDone();
          });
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
    </span>
  );
}

const botStatuses: Readonly<Record<SessionBotState, { tone: StatusTone; label: string }>> = {
  running: { tone: 'on', label: 'Running' },
  paused: { tone: 'pending', label: 'Paused' },
  stopped: { tone: 'off', label: 'Stopped' },
};

function SessionBotRow({
  bot,
  manageable,
  onChange,
}: {
  readonly bot: TelegramSessionBot;
  readonly manageable: boolean;
  readonly onChange: () => void;
}) {
  const state = sessionBotStateOf(bot);
  return (
    <li className="remote-bot">
      <span className="remote-bot-session">{sessionNameOf(bot)}</span>
      <a
        className="remote-bot-name"
        href={`https://t.me/${bot.username}`}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open @${bot.username} in Telegram`}
      >
        @{bot.username}
      </a>
      <StatusIndicator {...botStatuses[state]} />
      {manageable && state === 'running' && <DisconnectBot bot={bot} onDone={onChange} />}
    </li>
  );
}

function endedSessionsLine(count: number): string {
  return count === 1
    ? '1 ended session still holds a bot'
    : `${String(count)} ended sessions still hold a bot`;
}

function SessionBots({
  bots,
  manageable,
  onChange,
}: {
  readonly bots: readonly TelegramSessionBot[];
  readonly manageable: boolean;
  readonly onChange: () => void;
}) {
  const live = bots.filter((bot) => sessionBotStateOf(bot) !== 'stopped');
  const ended = bots.filter((bot) => sessionBotStateOf(bot) === 'stopped');
  const rows = (shown: readonly TelegramSessionBot[]) => (
    <ul className="remote-bot-list">
      {shown.map((bot) => (
        <SessionBotRow key={bot.username} bot={bot} manageable={manageable} onChange={onChange} />
      ))}
    </ul>
  );
  return (
    <RemoteBlock title="Session bots" icon={remoteBlockIcons.bots}>
      {bots.length === 0 && <p className="muted">No session has a bot yet.</p>}
      {live.length > 0 && rows(live)}
      {ended.length > 0 && (
        <details className="remote-bots-ended">
          <summary>{endedSessionsLine(ended.length)}</summary>
          {rows(ended)}
        </details>
      )}
    </RemoteBlock>
  );
}

function AccountBlock({
  account,
  onStatus,
}: {
  readonly account: TelegramAccountSummary | null;
  readonly onStatus: StatusChange;
}) {
  const { button, errorLine } = useDisconnect(onStatus);
  return (
    <RemoteBlock title="Telegram account" icon={remoteBlockIcons.account} actions={button}>
      <p className="remote-block-fact">{signedInLine(account)}</p>
      {errorLine}
    </RemoteBlock>
  );
}

function SharedBotBlocks() {
  return (
    <>
      <RemoteBlock title="Reply instructions" icon={remoteBlockIcons.instructions}>
        <ReplyInstructions />
      </RemoteBlock>
      <RemoteBlock title="Bot profile" icon={remoteBlockIcons.profile}>
        <BotProfileSetting />
      </RemoteBlock>
    </>
  );
}

function SignedIn({
  status,
  onStatus,
  onReload,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
  readonly onReload: () => void;
}) {
  return (
    <>
      <AccountBlock account={status.account} onStatus={onStatus} />
      <SessionBots bots={status.sessionBots} manageable onChange={onReload} />
      <SharedBotBlocks />
    </>
  );
}

const boardMachineOnly = "Sign in or disconnect Telegram on the board's own machine";

function SeenFromAnotherDevice({ status }: { readonly status: TelegramStatus }) {
  if (status.state !== 'signed-in') return <p className="muted">{boardMachineOnly}</p>;
  return (
    <RemoteBlocks>
      <RemoteBlock title="Telegram account" icon={remoteBlockIcons.account}>
        <p className="remote-block-fact">{signedInLine(status.account)}</p>
        <p className="muted">{boardMachineOnly}</p>
      </RemoteBlock>
      <SessionBots bots={status.sessionBots} manageable={false} onChange={() => undefined} />
      <SharedBotBlocks />
    </RemoteBlocks>
  );
}

function ReplyInstructions() {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    let current = true;
    getTelegramInstructions()
      .then((instructions) => {
        if (!current) return;
        setSaved(instructions);
        setDraft(instructions);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    return () => {
      current = false;
    };
  }, []);
  if (saved === null) return <ErrorLine error={loadError} />;
  return (
    <form
      className="telegram-form"
      aria-label="Reply instructions"
      onSubmit={(event) => {
        submitted(event, () => {
          perform(async () => {
            const stored = await saveTelegramInstructions(draft);
            setSaved(stored);
            setDraft(stored);
          });
        });
      }}
    >
      <label>
        Reply instructions for every session
        <textarea
          value={draft}
          rows={4}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      </label>
      <button type="submit" disabled={pending || draft === saved}>
        Save
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

function SessionExpired({ onStatus }: { readonly onStatus: StatusChange }) {
  const [signingIn, setSigningIn] = useState(false);
  if (signingIn) return <SignInForm onStatus={onStatus} />;
  return (
    <div className="telegram-actions">
      <button
        type="button"
        className="button-primary"
        onClick={() => {
          setSigningIn(true);
        }}
      >
        Sign in again
      </button>
      <DisconnectButton onStatus={onStatus} />
    </div>
  );
}

function SignInStep({
  status,
  onStatus,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
}) {
  switch (status.state) {
    case 'signed-out':
      return <SignInForm onStatus={onStatus} />;
    case 'awaiting-code':
      return (
        <SecretStep
          key="code"
          label="Login code"
          hidden={false}
          submit={sendTelegramCode}
          onStatus={onStatus}
        />
      );
    case 'awaiting-password':
      return (
        <SecretStep
          key="password"
          label="Two-step password"
          hidden
          submit={sendTelegramPassword}
          onStatus={onStatus}
        />
      );
    case 'session-expired':
      return <SessionExpired onStatus={onStatus} />;
    case 'signed-in':
      return null;
  }
}

const telegramStepLabels: Readonly<Record<TelegramStepId, string>> = {
  'sign-in': 'Sign in to Telegram',
  plugin: 'Install the Telegram plugin',
  bun: 'Install Bun',
};

function PrerequisiteHint({ step }: { readonly step: TelegramStepId }) {
  if (step === 'plugin') {
    return (
      <p className="muted">
        In Claude Code, run <code>/plugin install telegram@claude-plugins-official</code>
      </p>
    );
  }
  return (
    <p className="muted">
      Get it from{' '}
      <a href="https://bun.sh" target="_blank" rel="noreferrer">
        bun.sh
      </a>
    </p>
  );
}

function TelegramTab({
  status,
  onStatus,
  onReload,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
  readonly onReload: () => void;
}) {
  if (status.viewer === 'remote') return <SeenFromAnotherDevice status={status} />;
  const steps = telegramSetupOf(status);
  const signInCurrent = steps?.some((step) => step.id === 'sign-in' && step.state === 'current');
  return (
    <RemoteBlocks>
      {steps !== null && (
        <SetupChecklist
          steps={steps}
          labels={telegramStepLabels}
          detailOf={(step) => {
            if (step.state === 'done') return null;
            if (step.id === 'sign-in') {
              return step.state === 'current' ? (
                <SignInStep status={status} onStatus={onStatus} />
              ) : null;
            }
            return (
              <>
                <PrerequisiteHint step={step.id} />
                {step.state === 'current' && signInCurrent !== true && (
                  <button type="button" onClick={onReload}>
                    Check again
                  </button>
                )}
              </>
            );
          }}
        />
      )}
      {status.state === 'signed-in' && (
        <SignedIn status={status} onStatus={onStatus} onReload={onReload} />
      )}
    </RemoteBlocks>
  );
}

export function TelegramSetting({ onHealth }: { readonly onHealth?: HealthReport }) {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const loadError = useRetriedLoad(getTelegramStatus, setStatus);
  const refresh = useAction();
  const health = telegramHealthOf(status, loadError);
  useHealthReport(health, onHealth);
  const { perform } = refresh;
  const reload = useCallback(() => {
    perform(async () => {
      setStatus(await getTelegramStatus());
    });
  }, [perform]);
  return (
    <>
      <RemoteTabHeader category="telegram" health={health} />
      {status === null ? (
        loadError === null && <p className="muted">Loading…</p>
      ) : (
        <>
          <TelegramTab status={status} onStatus={setStatus} onReload={reload} />
          <ErrorLine error={refresh.error} />
        </>
      )}
    </>
  );
}
