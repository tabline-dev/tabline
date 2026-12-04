import type {
  HostKeyOffer,
  RelayJob,
  RelayServerView,
  RelayStepState,
  ServerCheck,
  SshKeyList,
} from '@tracker/core/types';
import {
  type KeyboardEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  cancelRelayJob,
  checkRelayServer,
  confirmHostKey,
  deployRelay,
  fetchHostKey,
  getRelayJob,
  getRelayServer,
  listSshKeys,
  removeRelay,
  saveRelayServer,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';

export const relayJobPollMs = 1000;

const stepLabels: Readonly<Record<RelayStepState, string>> = {
  pending: 'Waiting',
  running: 'Running…',
  done: 'Done',
  failed: 'Failed',
};

const jobTitles = { deploy: 'Deploy steps', remove: 'Removal steps' } as const;

interface ServerForm {
  readonly host: string;
  readonly port: string;
  readonly user: string;
  readonly domain: string;
  readonly keyPath: string;
}

const emptyForm: ServerForm = { host: '', port: '22', user: 'root', domain: '', keyPath: '' };

const portProblem = 'The SSH port must be a whole number from 1 to 65535';

const hostKeyFiles: Readonly<Record<string, string>> = {
  'ssh-ed25519': 'ssh_host_ed25519_key.pub',
  'ssh-rsa': 'ssh_host_rsa_key.pub',
};

function hostKeyFileOf(type: string): string {
  return (
    hostKeyFiles[type] ??
    (type.startsWith('ecdsa-') ? 'ssh_host_ecdsa_key.pub' : 'ssh_host_*_key.pub')
  );
}

function formOf(view: RelayServerView): ServerForm {
  const settings = view.settings;
  if (settings === null) return emptyForm;
  return {
    host: settings.host,
    port: String(settings.port),
    user: settings.user,
    domain: settings.domain,
    keyPath: settings.keyPath ?? '',
  };
}

export function RelayServerReadOnly() {
  return (
    <section aria-label="Your own server" className="settings-server">
      <h3>Your own server</h3>
      <p className="muted">Set up the server on the board's own machine.</p>
    </section>
  );
}

export function RelayServerSetting({
  tunnel,
  onChange,
}: {
  readonly tunnel: string;
  readonly onChange: () => void;
}) {
  const [view, setView] = useState<RelayServerView | null>(null);
  const [keys, setKeys] = useState<SshKeyList | null>(null);
  const [form, setForm] = useState<ServerForm>(emptyForm);
  const [offer, setOffer] = useState<HostKeyOffer | null>(null);
  const [checks, setChecks] = useState<readonly ServerCheck[] | null>(null);
  const [job, setJob] = useState<RelayJob | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { error, pending, perform } = useAction();

  const reload = useCallback(async () => {
    const loaded = await getRelayServer();
    setView(loaded);
    setJob(loaded.job);
    return loaded;
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getRelayServer(), listSshKeys()]).then(
      ([loaded, found]) => {
        if (!active) return;
        setView(loaded);
        setJob(loaded.job);
        setForm(formOf(loaded));
        setKeys(found);
      },
      (cause: unknown) => {
        if (active) setLoadError(messageOf(cause));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const running = job?.state === 'running';
  useEffect(() => {
    if (!running) return;
    let active = true;
    const timer = window.setInterval(() => {
      getRelayJob().then(
        (latest) => {
          if (!active || latest === null) return;
          setJob(latest);
          if (latest.state !== 'running') {
            void reload().then(onChange, () => undefined);
          }
        },
        () => undefined,
      );
    }, relayJobPollMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [running, reload, onChange]);

  if (view === null || keys === null) {
    return (
      <section aria-label="Your own server" className="settings-server">
        <h3>Your own server</h3>
        <p className="muted">{loadError ?? 'Loading…'}</p>
      </section>
    );
  }

  const save = (event: SyntheticEvent) => {
    event.preventDefault();
    perform(async () => {
      const port = form.port.trim();
      if (!/^\d{1,5}$/.test(port)) throw new Error(portProblem);
      const saved = await saveRelayServer({
        host: form.host.trim(),
        port: Number(port),
        user: form.user.trim(),
        domain: form.domain.trim(),
        keyPath: form.keyPath === '' ? null : form.keyPath,
      });
      setView(saved);
      setForm(formOf(saved));
      setChecks(null);
    });
  };

  const field = (name: keyof ServerForm) => (value: string) => {
    setForm((current) => ({ ...current, [name]: value }));
  };

  const settings = view.settings;
  const confirmed = settings !== null && view.hostKey !== null;

  return (
    <section aria-label="Your own server" className="settings-server">
      <h3>Your own server</h3>
      <StatusLine view={view} tunnel={tunnel} />
      <form className="server-form" aria-label="Server settings" onSubmit={save}>
        <TextField label="Server address" value={form.host} onChange={field('host')} />
        <TextField label="SSH port" value={form.port} onChange={field('port')} />
        <TextField label="SSH user" value={form.user} onChange={field('user')} />
        <TextField label="Domain" value={form.domain} onChange={field('domain')} />
        <label className="server-field">
          <span>SSH key</span>
          <select
            value={form.keyPath}
            onChange={(event) => {
              field('keyPath')(event.target.value);
            }}
          >
            <option value="">Use ssh-agent</option>
            {keys.keys.map((key) => (
              <option key={key.path} value={key.path}>
                {key.name}
              </option>
            ))}
          </select>
        </label>
        {form.keyPath === '' && !keys.agent && (
          <p className="muted">No ssh-agent is running for the board; choose a key instead.</p>
        )}
        <div className="server-actions">
          <button type="submit" disabled={pending || running}>
            Save
          </button>
        </div>
      </form>
      {settings !== null && (
        <div className="settings-row">
          <span className="settings-label">Host key</span>
          {view.hostKey === null ? (
            <span className="muted">Not confirmed yet</span>
          ) : (
            <span className="settings-project-path">{`${view.hostKey.fingerprint} (${view.hostKey.type})`}</span>
          )}
          <button
            type="button"
            disabled={pending || running}
            onClick={() => {
              perform(async () => {
                setOffer(await fetchHostKey());
              });
            }}
          >
            {view.hostKey === null ? 'Fetch host key' : 'Fetch again'}
          </button>
        </div>
      )}
      {offer !== null && settings !== null && (
        <HostKeyDialog
          host={settings.host}
          offer={offer}
          pending={pending}
          onCancel={() => {
            setOffer(null);
          }}
          onTrust={() => {
            perform(async () => {
              await confirmHostKey(offer.fingerprint);
              setOffer(null);
              await reload();
            });
          }}
        />
      )}
      {confirmed && (
        <ServerActions
          view={view}
          job={job}
          busy={pending || running}
          onCheck={() => {
            perform(async () => {
              setChecks(null);
              setChecks(await checkRelayServer());
            });
          }}
          onDeploy={() => {
            perform(async () => {
              setJob(await deployRelay());
            });
          }}
          onRemove={(purgeCertificate) => {
            perform(async () => {
              setJob(await removeRelay(purgeCertificate));
            });
          }}
        />
      )}
      {checks !== null && <CheckList checks={checks} />}
      {job !== null && <JobSteps job={job} />}
      {running && (
        <div className="server-actions">
          <button
            type="button"
            onClick={() => {
              perform(async () => {
                const cancelled = await cancelRelayJob();
                if (cancelled !== null) setJob(cancelled);
              });
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

function StatusLine({ view, tunnel }: { readonly view: RelayServerView; readonly tunnel: string }) {
  if (view.settings === null) {
    return (
      <p className="muted">
        Deploy a relay to a server you reach over SSH: the board installs it, gets a certificate for
        the domain and connects to it.
      </p>
    );
  }
  const relay = !view.relayReachable
    ? 'not reachable'
    : (view.deployedVersion ?? 'running, version unknown');
  return (
    <p className="server-status">{`Server ${view.settings.host} · Relay ${relay} · Tunnel ${tunnel}`}</p>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="server-field">
      <span>{label}</span>
      <input
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function HostKeyDialog({
  host,
  offer,
  pending,
  onCancel,
  onTrust,
}: {
  readonly host: string;
  readonly offer: HostKeyOffer;
  readonly pending: boolean;
  readonly onCancel: () => void;
  readonly onTrust: () => void;
}) {
  const previous =
    offer.previous !== null && offer.previous.fingerprint !== offer.fingerprint
      ? offer.previous.fingerprint
      : null;
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm the host key"
      className="server-dialog"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <p>{`${host} presented this ${offer.type} host key:`}</p>
      <p className="server-fingerprint">{offer.fingerprint}</p>
      {previous !== null && (
        <p role="alert" className="error">
          {`This is not the key you confirmed before (${previous}). Someone may be intercepting the connection, or the server was reinstalled. Trust the new key only if you know why it changed.`}
        </p>
      )}
      <p className="muted">
        Compare it with the server's own fingerprint, for example the output of{' '}
        <code>{`ssh-keygen -lf /etc/ssh/${hostKeyFileOf(offer.type)}`}</code> on its console, before
        you trust it.
      </p>
      <div className="server-actions">
        <button ref={cancel} type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" disabled={pending} onClick={onTrust}>
          Trust this key
        </button>
      </div>
    </div>
  );
}

function deployLabelOf(view: RelayServerView, job: RelayJob | null): string | null {
  if (job?.kind === 'deploy' && job.state === 'failed') return 'Deploy again';
  if (!view.relayReachable) return 'Deploy';
  if (view.deployedVersion !== view.boardRelayVersion) return 'Update relay';
  return null;
}

function ServerActions({
  view,
  job,
  busy,
  onCheck,
  onDeploy,
  onRemove,
}: {
  readonly view: RelayServerView;
  readonly job: RelayJob | null;
  readonly busy: boolean;
  readonly onCheck: () => void;
  readonly onDeploy: () => void;
  readonly onRemove: (purgeCertificate: boolean) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [purge, setPurge] = useState(false);
  const deployLabel = deployLabelOf(view, job);
  return (
    <>
      <div className="server-actions">
        <button type="button" disabled={busy} onClick={onCheck}>
          Check
        </button>
        {deployLabel !== null && (
          <button type="button" disabled={busy} onClick={onDeploy}>
            {deployLabel}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setRemoving(true);
          }}
        >
          Remove from server
        </button>
      </div>
      {deployLabel === null && (
        <p className="muted">{`The relay on the server is up to date (${view.boardRelayVersion}).`}</p>
      )}
      {removing && (
        <fieldset className="server-remove">
          <legend>{`Remove the relay from ${view.settings?.host ?? 'the server'}?`}</legend>
          <p className="muted">
            Remote access through it stops. Its settings and state stay on the server unless you
            also remove the certificate.
          </p>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={purge}
              onChange={(event) => {
                setPurge(event.target.checked);
              }}
            />
            Also remove the certificate
          </label>
          <div className="server-actions">
            <button
              type="button"
              onClick={() => {
                setRemoving(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRemoving(false);
                onRemove(purge);
              }}
            >
              Remove
            </button>
          </div>
        </fieldset>
      )}
    </>
  );
}

function CheckList({ checks }: { readonly checks: readonly ServerCheck[] }) {
  return (
    <ul aria-label="Checks" className="server-checks">
      {checks.map((check) => (
        <li key={check.name} data-ok={check.ok}>
          <span className="server-check-mark">{check.ok ? 'Pass' : 'Fail'}</span>
          <span className="server-check-name">{check.name}</span>
          <span className="muted">{check.reason}</span>
        </li>
      ))}
    </ul>
  );
}

function JobSteps({ job }: { readonly job: RelayJob }) {
  return (
    <div className="server-job">
      <ol aria-label={jobTitles[job.kind]} className="server-steps">
        {job.steps.map((step) => (
          <li key={step.name} data-state={step.state}>
            <span className="server-step-name">{step.name}</span>
            <span className="muted">{stepLabels[step.state]}</span>
            {step.output !== '' && step.state === 'failed' && (
              <pre className="server-step-output">{step.output}</pre>
            )}
          </li>
        ))}
      </ol>
      {job.error !== null && (
        <p role="alert" className="error">
          {job.error}
        </p>
      )}
      {job.kind === 'deploy' && job.state === 'done' && (
        <p>
          The relay runs and this board is connected to it. Add a device below to open the board on
          it.
        </p>
      )}
      {job.kind === 'remove' && job.state === 'done' && (
        <p>The relay was removed from the server.</p>
      )}
    </div>
  );
}
