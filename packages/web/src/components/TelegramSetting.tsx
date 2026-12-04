import type {
  TelegramAccountSummary,
  TelegramPrerequisites,
  TelegramState,
  TelegramStatus,
} from '@tracker/core/types';
import { type SyntheticEvent, useEffect, useId, useState } from 'react';
import {
  cancelTelegramSignIn,
  disconnectTelegram,
  getTelegramInstructions,
  getTelegramStatus,
  saveTelegramInstructions,
  sendTelegramCode,
  sendTelegramPassword,
  signInToTelegram,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { BotProfileSetting } from './BotProfileSetting.tsx';
import { instructionsTakeEffect } from './SessionTelegramSection.tsx';

type StatusChange = (status: TelegramStatus) => void;

const prerequisiteHints: Readonly<Record<keyof TelegramPrerequisites, string>> = {
  plugin: 'Install the Telegram plugin: /plugin install telegram@claude-plugins-official',
  bun: 'Install Bun: https://bun.sh',
};

function MissingPrerequisites({
  prerequisites,
}: {
  readonly prerequisites: TelegramPrerequisites;
}) {
  const missing = (Object.keys(prerequisiteHints) as (keyof TelegramPrerequisites)[]).filter(
    (name) => !prerequisites[name],
  );
  return missing.map((name) => (
    <p key={name} className="telegram-prerequisite">
      {prerequisiteHints[name]}
    </p>
  ));
}

function ErrorLine({ error }: { readonly error: string | null }) {
  return error === null ? null : (
    <p role="alert" className="error">
      {error}
    </p>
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
        <button type="submit" disabled={pending}>
          Send code
        </button>
      </div>
    </form>
  );
}

interface SecretStepProps {
  readonly label: string;
  readonly hidden: boolean;
  readonly hint: string;
  readonly submit: (value: string) => Promise<TelegramStatus>;
  readonly onStatus: StatusChange;
}

function SecretStep({ label, hidden, hint, submit, onStatus }: SecretStepProps) {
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
      <p className="muted">{hint}</p>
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
          disabled={startOver.pending}
          onClick={() => {
            startOver.perform(async () => {
              onStatus(await cancelTelegramSignIn());
            });
          }}
        >
          Start over
        </button>
        <button type="submit" disabled={pending}>
          Sign in
        </button>
      </div>
    </form>
  );
}

function accountName(account: TelegramAccountSummary): string {
  const name = account.username === null ? `user ${account.userId}` : `@${account.username}`;
  return account.phone === null ? name : `${name} (+${account.phone.replace(/^\+/, '')})`;
}

function DisconnectButton({ onStatus }: { readonly onStatus: StatusChange }) {
  const { error, pending, perform } = useAction();
  return (
    <>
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
      <ErrorLine error={error} />
    </>
  );
}

function signedInLine(account: TelegramAccountSummary | null): string {
  return account === null ? 'Signed in' : `Signed in as ${accountName(account)}`;
}

function SignedIn({
  account,
  onStatus,
}: {
  readonly account: TelegramAccountSummary | null;
  readonly onStatus: StatusChange;
}) {
  return (
    <>
      <div className="settings-row">
        <span>{signedInLine(account)}</span>
        <DisconnectButton onStatus={onStatus} />
      </div>
      <ReplyInstructions />
      <BotProfileSetting />
    </>
  );
}

const remoteStateLines: Readonly<Record<TelegramState, string>> = {
  'signed-out': 'Not signed in.',
  'awaiting-code': 'Signing in: Telegram waits for the login code.',
  'awaiting-password': 'Signing in: Telegram waits for the two-step password.',
  'signed-in': 'Signed in',
  'session-expired': 'Telegram signed this board out.',
};

function SeenFromAnotherDevice({ status }: { readonly status: TelegramStatus }) {
  return (
    <>
      <div className="settings-row">
        <span>
          {status.state === 'signed-in'
            ? signedInLine(status.account)
            : remoteStateLines[status.state]}
        </span>
      </div>
      <p className="muted">Sign in or disconnect Telegram on the board's own machine</p>
      {status.state === 'signed-in' && (
        <>
          <ReplyInstructions />
          <BotProfileSetting />
        </>
      )}
    </>
  );
}

function ReplyInstructions() {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  const hintId = useId();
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
          aria-describedby={hintId}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      </label>
      <p id={hintId} className="muted">
        {instructionsTakeEffect}
      </p>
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
    <div className="settings-row">
      <span>Telegram signed this board out.</span>
      <button
        type="button"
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

function TelegramStep({
  status,
  onStatus,
}: {
  readonly status: TelegramStatus;
  readonly onStatus: StatusChange;
}) {
  if (status.viewer === 'remote') return <SeenFromAnotherDevice status={status} />;
  switch (status.state) {
    case 'signed-out':
      return <SignInForm onStatus={onStatus} />;
    case 'awaiting-code':
      return (
        <SecretStep
          key="code"
          label="Login code"
          hidden={false}
          hint="Telegram sent a login code to your Telegram app."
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
          hint="This account has a two-step verification password."
          submit={sendTelegramPassword}
          onStatus={onStatus}
        />
      );
    case 'signed-in':
      return <SignedIn account={status.account} onStatus={onStatus} />;
    case 'session-expired':
      return <SessionExpired onStatus={onStatus} />;
  }
}

export function TelegramSetting() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    getTelegramStatus()
      .then((loaded) => {
        if (current) setStatus(loaded);
      })
      .catch((error: unknown) => {
        if (current) setLoadError(messageOf(error));
      });
    return () => {
      current = false;
    };
  }, []);
  return (
    <>
      <p className="muted">
        Signing in with your Telegram account lets the board give each session its own bot.
      </p>
      {status === null ? (
        loadError === null ? (
          <p className="muted">Loading…</p>
        ) : (
          <ErrorLine error={loadError} />
        )
      ) : (
        <>
          <MissingPrerequisites prerequisites={status.prerequisites} />
          <TelegramStep status={status} onStatus={setStatus} />
        </>
      )}
    </>
  );
}
