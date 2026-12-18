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
  setTelegramEnabled,
  signInToTelegram,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { telegramLayout } from '../workbench/page-layouts.ts';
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
import { LeadActionFace, LeadBlock, LeadValue } from './LeadBlock.tsx';
import { LeadSwitch, paperPlaneIcon } from './LeadSwitch.tsx';
import { LineIcon } from './LineIcon.tsx';
import type { PageBlockName } from './PageBlocks.tsx';
import { PagePanel, PanelCard, PanelPage } from './PanelPage.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  SetupChecklist,
  useHealthReport,
} from './RemoteTab.tsx';
import { restartQuestion } from './SessionTelegramSection.tsx';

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
  const disconnect = () => {
    perform(async () => {
      onStatus(await disconnectTelegram());
    });
  };
  return { disconnect, pending, errorLine: <ErrorLine error={error} /> };
}

function DisconnectButton({ onStatus }: { readonly onStatus: StatusChange }) {
  const { disconnect, pending, errorLine } = useDisconnect(onStatus);
  return (
    <>
      <button type="button" disabled={pending} onClick={disconnect}>
        Disconnect
      </button>
      {errorLine}
    </>
  );
}

function signedInAs(account: TelegramAccountSummary | null): string {
  return account === null ? 'Signed in' : accountName(account);
}

function sessionNameOf(bot: TelegramSessionBot): string {
  return bot.sessionTitle ?? `Session ${bot.sessionId.slice(0, 8)}`;
}

const botStatuses: Readonly<Record<SessionBotState, { tone: StatusTone; label: string }>> = {
  running: { tone: 'on', label: 'Running' },
  paused: { tone: 'pending', label: 'Paused' },
  stopped: { tone: 'off', label: 'Stopped' },
};

const botIcon = (
  <>
    <rect x="4.5" y="8" width="15" height="12" rx="3" />
    <path d="M12 8V4M9.5 13v1.5M14.5 13v1.5" />
  </>
);

function DisconnectIcon() {
  return (
    <LineIcon className="bot-action-icon" size={16}>
      <path d="m9 15-2.5 2.5a3.5 3.5 0 0 1-5-5L5 9M15 9l2.5-2.5a3.5 3.5 0 0 1 5 5L19 15" />
      <path d="M8.5 4v2.5M4 8.5h2.5M15.5 20v-2.5M20 15.5h-2.5" />
    </LineIcon>
  );
}

function SessionBotCard({
  bot,
  manageable,
  onChange,
}: {
  readonly bot: TelegramSessionBot;
  readonly manageable: boolean;
  readonly onChange: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { error, pending, perform } = useAction();
  const state = sessionBotStateOf(bot);
  const disconnectable = manageable && state === 'running';
  const disconnect = () => {
    setConfirming(false);
    perform(async () => {
      await disconnectSessionTelegram(bot.sessionId);
      onChange();
    });
  };
  return (
    <PanelCard
      icon={botIcon}
      name={<span className="panel-card-name">{sessionNameOf(bot)}</span>}
      actions={
        disconnectable && (
          <button
            type="button"
            className="side-panel-tool"
            aria-label={`Disconnect @${bot.username}`}
            title="Disconnect"
            disabled={pending || confirming}
            onClick={() => {
              setConfirming(true);
            }}
          >
            <DisconnectIcon />
          </button>
        )
      }
      status={botStatuses[state]}
      notice={
        <>
          {confirming && disconnectable && (
            <div className="panel-card-question">
              <p>{restartQuestion}</p>
              <button type="button" onClick={disconnect}>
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
            </div>
          )}
          <ErrorLine error={error} />
        </>
      }
      facts={[
        {
          label: 'Bot',
          value: (
            <a
              className="remote-bot-name"
              href={`https://t.me/${bot.username}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open @${bot.username} in Telegram`}
            >
              @{bot.username}
            </a>
          ),
        },
        { label: 'Session ID', value: <code>{bot.sessionId.slice(0, 8)}</code> },
      ]}
    />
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
  error,
  onChange,
}: {
  readonly bots: readonly TelegramSessionBot[];
  readonly manageable: boolean;
  readonly error: string | null;
  readonly onChange: () => void;
}) {
  const live = bots.filter((bot) => sessionBotStateOf(bot) !== 'stopped');
  const ended = bots.filter((bot) => sessionBotStateOf(bot) === 'stopped');
  const rows = (shown: readonly TelegramSessionBot[]) => (
    <ul className="panel-card-list">
      {shown.map((bot) => (
        <SessionBotCard key={bot.username} bot={bot} manageable={manageable} onChange={onChange} />
      ))}
    </ul>
  );
  return (
    <PagePanel block="session-bots" title="Session bots">
      <ErrorLine error={error} />
      {bots.length === 0 && <p className="muted">No session has a bot yet.</p>}
      {live.length > 0 && rows(live)}
      {ended.length > 0 && (
        <div className="remote-bots-ended">
          <p className="muted">{endedSessionsLine(ended.length)}</p>
          {rows(ended)}
        </div>
      )}
    </PagePanel>
  );
}

const accountIcon = (
  <>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 19.5c1-3.3 3.6-5 7-5s6 1.7 7 5" />
  </>
);

const signOutIcon = (
  <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M15 8l4 4-4 4M19 12H9.5" />
);

function AccountBlock({
  status,
  onStatus,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
}) {
  const { disconnect, pending, errorLine } = useDisconnect(onStatus);
  const { error, perform } = useAction();
  const switchTo = (enabled: boolean) => {
    perform(async () => {
      onStatus(await setTelegramEnabled(enabled));
    });
  };
  return (
    <RemoteBlock title="Telegram account" block="account" accented>
      <LeadBlock>
        <LeadSwitch
          label="Telegram"
          link={telegramHealthOf(status).tone}
          from={{ icon: botIcon, title: 'Session bots' }}
          to={{ icon: paperPlaneIcon, title: 'Telegram' }}
          checked={status.enabled}
          onChange={switchTo}
        />
        <ErrorLine error={error} />
        {errorLine}
      </LeadBlock>
      <LeadValue
        icon={accountIcon}
        label="Account"
        actions={
          <button type="button" className="lead-action" disabled={pending} onClick={disconnect}>
            <LeadActionFace icon={signOutIcon} word="Sign out" />
          </button>
        }
      >
        {signedInAs(status.account)}
      </LeadValue>
    </RemoteBlock>
  );
}

function SharedBotBlocks() {
  return (
    <div className="remote-block-pair">
      <RemoteBlock title="Reply instructions" block="reply-instructions">
        <ReplyInstructions />
      </RemoteBlock>
      <RemoteBlock title="Bot profile" block="bot-profile">
        <BotProfileSetting />
      </RemoteBlock>
    </div>
  );
}

function SignedIn({
  status,
  onStatus,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
}) {
  return (
    <>
      <AccountBlock status={status} onStatus={onStatus} />
      <SharedBotBlocks />
    </>
  );
}

const boardMachineOnly = "Sign in to or out of Telegram on the board's own machine";

function SeenFromAnotherDevice({ status }: { readonly status: TelegramStatus }) {
  if (status.state !== 'signed-in') return <p className="muted">{boardMachineOnly}</p>;
  return (
    <RemoteBlocks>
      <RemoteBlock title="Telegram account" block="account" accented>
        <LeadValue icon={accountIcon} label="Account" hint={boardMachineOnly}>
          {signedInAs(status.account)}
        </LeadValue>
      </RemoteBlock>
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
          block="account"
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
      {status.state === 'signed-in' && <SignedIn status={status} onStatus={onStatus} />}
    </RemoteBlocks>
  );
}

const signedInBlocks: readonly PageBlockName[] = [
  'account',
  'session-bots',
  'reply-instructions',
  'bot-profile',
];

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
  const signedIn = status?.state === 'signed-in';
  const settled = signedIn && (status.viewer === 'remote' || telegramSetupOf(status) === null);
  return (
    <PanelPage
      header={<RemoteTabHeader category="telegram" health={health} />}
      layout={telegramLayout}
      blocks={settled ? signedInBlocks : []}
      panel={
        signedIn && (
          <SessionBots
            bots={status.sessionBots}
            manageable={status.viewer === 'local'}
            error={refresh.error}
            onChange={reload}
          />
        )
      }
    >
      {status === null ? (
        loadError === null && <p className="muted">Loading…</p>
      ) : (
        <>
          <TelegramTab status={status} onStatus={setStatus} onReload={reload} />
          {!signedIn && <ErrorLine error={refresh.error} />}
        </>
      )}
    </PanelPage>
  );
}
