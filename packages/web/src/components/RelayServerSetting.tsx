import type {
  HostKeyOffer,
  RelayJob,
  RelayServerView,
  RelayStepState,
  RemoteView,
  ServerCheck,
  SshKeyList,
} from '@tracker/core/types';
import {
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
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
import { useAction } from '../api/use-action.ts';
import {
  managedElsewhereHealth,
  type ServerStepId,
  type SetupStep,
  type StatusTone,
  serverHealthOf,
  serverSetupOf,
} from '../workbench/remote-status.ts';
import { useRetriedLoad } from '../workbench/use-retried-load.ts';
import { ConnectRelayBlock } from './ConnectRelayBlock.tsx';
import { LineIcon } from './LineIcon.tsx';
import { Row } from './Page.tsx';
import { type HealthReport, RemoteBlock, SetupChecklist, useHealthReport } from './RemoteTab.tsx';
import { MovedAddressWarning, TextField } from './ServerFields.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export const relayJobPollMs = 1000;

const stepStatuses: Readonly<Record<RelayStepState, { tone: StatusTone; label: string }>> = {
  pending: { tone: 'off', label: 'Waiting' },
  running: { tone: 'pending', label: 'Running…' },
  done: { tone: 'on', label: 'Done' },
  failed: { tone: 'problem', label: 'Failed' },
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

function sameForm(one: ServerForm, other: ServerForm): boolean {
  return (
    one.host === other.host &&
    one.port === other.port &&
    one.user === other.user &&
    one.domain === other.domain &&
    one.keyPath === other.keyPath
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

const serverStepLabels: Readonly<Record<ServerStepId, string>> = {
  server: 'Enter the server and how to reach it over SSH',
  'host-key': "Confirm the server's host key",
  deploy: 'Deploy the relay',
};

function loadServerAndKeys(): Promise<[RelayServerView, SshKeyList]> {
  return Promise.all([getRelayServer(), listSshKeys()]);
}

export function RelayServerSetting({
  remote,
  choice,
  onStatus,
  onChange,
  onHealth,
}: {
  readonly remote: RemoteView;
  readonly choice: (setUp: () => void) => ReactNode;
  readonly onStatus: (status: RemoteView) => void;
  readonly onChange: () => void;
  readonly onHealth?: HealthReport;
}) {
  const [view, setView] = useState<RelayServerView | null>(null);
  const [keys, setKeys] = useState<SshKeyList | null>(null);
  const [form, setForm] = useState<ServerForm>(emptyForm);
  const [settingUp, setSettingUp] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [offer, setOffer] = useState<HostKeyOffer | null>(null);
  const [checks, setChecks] = useState<readonly ServerCheck[] | null>(null);
  const [job, setJob] = useState<RelayJob | null>(null);
  const [jobFollowed, setJobFollowed] = useState(false);
  const { error, pending, perform } = useAction();

  const reload = useCallback(async () => {
    const loaded = await getRelayServer();
    setView(loaded);
    setJob(loaded.job);
    return loaded;
  }, []);

  const loadError = useRetriedLoad(loadServerAndKeys, ([loaded, found]) => {
    setView(loaded);
    setJob(loaded.job);
    setForm(formOf(loaded));
    setKeys(found);
  });
  const ownHealth = serverHealthOf(keys === null ? null : view, job, loadError);
  const currentRelay = remote.configured ? remote.relayUrl : null;
  const setUpElsewhere = view !== null && view.settings === null && currentRelay !== null;
  const health = setUpElsewhere ? managedElsewhereHealth : ownHealth;
  useHealthReport(health, onHealth);

  const running = job?.state === 'running';
  useEffect(() => {
    if (!running) return;
    let active = true;
    const timer = window.setInterval(() => {
      getRelayJob().then(
        (latest) => {
          if (!active || latest === null) return;
          setJob(latest);
          setJobFollowed(true);
          if (latest.state !== 'running') void reload().then(onChange, () => undefined);
        },
        () => undefined,
      );
    }, relayJobPollMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [running, reload, onChange]);

  const title = currentRelay === null ? 'Set up your own server' : 'Server';
  if (view === null || keys === null) {
    return (
      <RemoteBlock title={title} block="server">
        <p className="muted">{loadError === null ? 'Loading…' : health.fact}</p>
      </RemoteBlock>
    );
  }
  const untouched = view.settings === null && job === null && !settingUp;
  if (connecting) {
    return (
      <ConnectRelayBlock
        currentRelay={currentRelay}
        onCancel={() => {
          setConnecting(false);
        }}
        onConnected={(status) => {
          onStatus(status);
          setConnecting(false);
          setSettingUp(false);
          void reload().catch(() => undefined);
        }}
      />
    );
  }
  const openConnect = () => {
    setConnecting(true);
  };
  if (untouched) {
    const setUp = () => {
      setSettingUp(true);
    };
    if (currentRelay === null) return choice(setUp);
    return (
      <RemoteBlock title={title} block="server">
        <Row label={health.word} hint={health.fact}>
          <button type="button" onClick={setUp}>
            Set up over SSH
          </button>
        </Row>
        <Row label="Use another relay" hint="Connect to one that already runs">
          <button type="button" onClick={openConnect}>
            Connect to it
          </button>
        </Row>
      </RemoteBlock>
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
  const savedForm = formOf(view);
  const changed = settings !== null && !sameForm(form, savedForm);
  const confirmed = settings !== null && view.hostKey !== null;
  const busy = pending || running;
  const steps = serverSetupOf(view);
  const deployLabel = deployLabelOf(view, job);

  const fetchKey = () => {
    perform(async () => {
      setOffer(await fetchHostKey());
    });
  };
  const check = () => {
    perform(async () => {
      setChecks(null);
      setChecks(await checkRelayServer());
    });
  };
  const deploy = () => {
    perform(async () => {
      setJob(await deployRelay());
      setJobFollowed(true);
    });
  };
  const deployButton = deployLabel !== null && (
    <button
      type="button"
      className="button-primary"
      disabled={busy || changed}
      {...(changed ? { title: 'Save or discard the changes first' } : {})}
      onClick={deploy}
    >
      {deployLabel}
    </button>
  );
  const progress = (
    <>
      {job !== null && (job.state !== 'done' || jobFollowed) && <JobSteps job={job} />}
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
    </>
  );
  const serverForm = (
    <form className="server-form server-settings-form" aria-label="Server settings" onSubmit={save}>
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
      <MovedAddressWarning currentRelay={currentRelay} typed={form.domain} />
      <div className="server-actions">
        <button type="submit" disabled={busy || (settings !== null && !changed)}>
          Save
        </button>
        {changed && (
          <button
            type="button"
            onClick={() => {
              setForm(savedForm);
            }}
          >
            Discard changes
          </button>
        )}
      </div>
    </form>
  );
  const stepDetail = (step: SetupStep<ServerStepId>) => {
    if (step.id === 'server') return serverForm;
    if (step.state !== 'current') return null;
    if (step.id === 'host-key') {
      return (
        <button type="button" className="button-primary" disabled={busy} onClick={fetchKey}>
          Fetch host key
        </button>
      );
    }
    return (
      <>
        {deployButton}
        {progress}
      </>
    );
  };

  const rest = (
    <>
      {!confirmed && job !== null && progress}
      {settings === null && (
        <p className="server-alternative">
          {currentRelay === null ? 'Already run a relay?' : 'Want a different relay?'}{' '}
          <button type="button" disabled={busy} onClick={openConnect}>
            Connect to it
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingUp(false);
            }}
          >
            Back
          </button>
        </p>
      )}
      {settings !== null && (
        <div className="server-tools">
          {confirmed && (
            <ServerTool
              icon={toolIcons.check}
              label="Check the server"
              hint="The domain, the SSH login and what the install needs"
              disabled={busy}
              onClick={check}
            />
          )}
          {view.hostKey !== null && (
            <ServerTool
              icon={toolIcons.hostKey}
              label="Fetch the host key again"
              hint={
                <span className="remote-address">{`${view.hostKey.fingerprint} (${view.hostKey.type})`}</span>
              }
              disabled={busy}
              onClick={fetchKey}
            />
          )}
          <ServerTool
            icon={toolIcons.connect}
            label="Use another relay"
            hint="Connect to one that already runs"
            disabled={busy}
            onClick={openConnect}
          />
          {confirmed && (
            <ServerTool
              icon={toolIcons.remove}
              label="Remove the relay"
              hint="Stops remote access through this server"
              disabled={busy}
              onClick={() => {
                setRemoving(true);
              }}
            />
          )}
        </div>
      )}
      {checks !== null && <CheckList checks={checks} />}
      {confirmed && removing && (
        <RelayRemoval
          host={settings.host}
          busy={busy}
          onCancel={() => {
            setRemoving(false);
          }}
          onRemove={(purgeCertificate) => {
            setRemoving(false);
            perform(async () => {
              setJob(await removeRelay(purgeCertificate));
              setJobFollowed(true);
            });
          }}
        />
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
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  );
  if (steps !== null) {
    return (
      <SetupChecklist
        steps={steps}
        labels={serverStepLabels}
        detailOf={stepDetail}
        title={title}
        block="server"
      >
        {rest}
      </SetupChecklist>
    );
  }
  return (
    <RemoteBlock title="Server" block="server">
      <RelayState view={view} updating={running && job.kind === 'deploy'}>
        {deployButton}
      </RelayState>
      {progress}
      {serverForm}
      {rest}
    </RemoteBlock>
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
  if (job?.kind === 'deploy' && job.state === 'running') return 'Deploying…';
  if (job?.kind === 'deploy' && job.state === 'failed') return 'Deploy again';
  if (!view.relayReachable) return 'Deploy';
  if (view.deployedVersion !== view.boardRelayVersion) return 'Update relay';
  return null;
}

function RelayState({
  view,
  updating,
  children,
}: {
  readonly view: RelayServerView;
  readonly updating: boolean;
  readonly children: ReactNode;
}) {
  const current = view.deployedVersion === view.boardRelayVersion;
  const program = 'The program on your server that connects your devices to this board';
  if (updating) {
    return (
      <Row label={<StatusIndicator tone="pending" label="Updating the relay…" />} hint={program}>
        {children}
      </Row>
    );
  }
  return (
    <Row
      label={
        <StatusIndicator
          tone={current ? 'on' : 'problem'}
          label={current ? 'Relay is up to date' : 'Relay is out of date'}
        />
      }
      hint={current ? program : `${program} is older than the board itself`}
    >
      {children}
    </Row>
  );
}

const toolIcons = {
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  hostKey: (
    <>
      <circle cx="8" cy="15.5" r="4" />
      <path d="m11 12.5 8.5-8.5M16 7.5l3 3" />
    </>
  ),
  connect: <path d="M4 8h14l-4-4M20 16H6l4 4" />,
  remove: (
    <>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" />
      <path d="M10.5 11v5M13.5 11v5" />
    </>
  ),
} as const;

function ServerTool({
  icon,
  label,
  hint,
  disabled,
  onClick,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly hint: ReactNode;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className="server-tool"
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-hint`}
      disabled={disabled}
      onClick={onClick}
    >
      <LineIcon className="server-tool-icon">{icon}</LineIcon>
      <span id={`${id}-label`} className="server-tool-label">
        {label}
      </span>
      <span id={`${id}-hint`} className="server-tool-hint">
        {hint}
      </span>
    </button>
  );
}

function RelayRemoval({
  host,
  busy,
  onCancel,
  onRemove,
}: {
  readonly host: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onRemove: (purgeCertificate: boolean) => void;
}) {
  const [purge, setPurge] = useState(false);
  return (
    <fieldset className="server-remove">
      <legend>{`Remove the relay from ${host}?`}</legend>
      <p className="muted">
        Remote access through it stops. Its settings and state stay on the server unless you also
        remove the certificate.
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
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onRemove(purge);
          }}
        >
          Remove
        </button>
      </div>
    </fieldset>
  );
}

function CheckList({ checks }: { readonly checks: readonly ServerCheck[] }) {
  return (
    <ul aria-label="Checks" className="server-checks">
      {checks.map((check) => (
        <li key={check.name} data-ok={check.ok}>
          <span className="server-check-mark">
            <StatusIndicator
              tone={check.ok ? 'on' : 'problem'}
              label={check.ok ? 'Pass' : 'Fail'}
            />
          </span>
          <span className="server-check-name">{check.name}</span>
          <span className="muted">{check.reason}</span>
        </li>
      ))}
    </ul>
  );
}

function JobSteps({ job }: { readonly job: RelayJob }) {
  const failedStep = job.steps.find((step) => step.state === 'failed');
  return (
    <div className="server-job">
      <ol aria-label={jobTitles[job.kind]} className="server-steps">
        {job.steps.map((step) => (
          <li key={step.name} data-state={step.state}>
            <span className="server-step-name">{step.name}</span>
            <StatusIndicator {...stepStatuses[step.state]} />
            {step.output !== '' && step.state === 'failed' && (
              <pre className="server-step-output">{step.output}</pre>
            )}
          </li>
        ))}
      </ol>
      {job.state === 'running' && failedStep !== undefined && (
        <p role="status" className="muted">
          {`${failedStep.name} failed; waiting for the server to stop.`}
        </p>
      )}
      {job.error !== null && (
        <p role="alert" className="error">
          {job.error}
        </p>
      )}
      {job.kind === 'deploy' && job.state === 'done' && (
        <p>The relay runs and this board is connected to it. Add your phone under Devices.</p>
      )}
      {job.kind === 'remove' && job.state === 'done' && (
        <p>The relay was removed from the server.</p>
      )}
    </div>
  );
}
