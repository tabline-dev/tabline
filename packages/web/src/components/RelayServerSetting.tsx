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
  type ReactNode,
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
import { useAction } from '../api/use-action.ts';
import {
  type RemoteHealth,
  type ServerStepId,
  type SetupStep,
  serverHealthOf,
  serverSetupOf,
} from '../workbench/remote-status.ts';
import { useRetriedLoad } from '../workbench/use-retried-load.ts';
import { remoteHashOf } from '../workbench/view.ts';
import { Row } from './Page.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  remoteBlockIcons,
  SetupChecklist,
  useHealthReport,
} from './RemoteTab.tsx';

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

const serverStepLabels: Readonly<Record<ServerStepId, string>> = {
  server: 'Enter the server and how to reach it over SSH',
  'host-key': "Confirm the server's host key",
  deploy: 'Deploy the relay',
};

const readOnlyHealth: RemoteHealth = {
  tone: 'off',
  word: 'Board machine only',
  fact: "Set up the server on the board's own machine.",
};

function loadServerAndKeys(): Promise<[RelayServerView, SshKeyList]> {
  return Promise.all([getRelayServer(), listSshKeys()]);
}

export function RelayServerReadOnly({ onHealth }: { readonly onHealth?: HealthReport }) {
  useHealthReport(readOnlyHealth, onHealth);
  return (
    <>
      <RemoteTabHeader category="server" health={readOnlyHealth} />
      <p className="muted">Deploying, updating and removing the relay happen there too.</p>
    </>
  );
}

export function RelayServerSetting({
  onChange,
  onHealth,
}: {
  readonly onChange: () => void;
  readonly onHealth?: HealthReport;
}) {
  const [view, setView] = useState<RelayServerView | null>(null);
  const [keys, setKeys] = useState<SshKeyList | null>(null);
  const [form, setForm] = useState<ServerForm>(emptyForm);
  const [editing, setEditing] = useState(false);
  const [offer, setOffer] = useState<HostKeyOffer | null>(null);
  const [checks, setChecks] = useState<readonly ServerCheck[] | null>(null);
  const [job, setJob] = useState<RelayJob | null>(null);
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
  const health = serverHealthOf(keys === null ? null : view, job, loadError);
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

  const header = <RemoteTabHeader category="server" health={health} />;
  if (view === null || keys === null) {
    return (
      <>
        {header}
        {loadError === null && <p className="muted">Loading…</p>}
      </>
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
      setEditing(false);
    });
  };

  const field = (name: keyof ServerForm) => (value: string) => {
    setForm((current) => ({ ...current, [name]: value }));
  };

  const settings = view.settings;
  const confirmed = settings !== null && view.hostKey !== null;
  const busy = pending || running;
  const steps = serverSetupOf(view);
  const deployCurrent = steps?.some((step) => step.id === 'deploy' && step.state === 'current');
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
    });
  };
  const deployButtons = (
    <div className="server-actions">
      <button type="button" disabled={busy} onClick={check}>
        Check
      </button>
      {deployLabel !== null && (
        <button type="button" className="button-primary" disabled={busy} onClick={deploy}>
          {deployLabel}
        </button>
      )}
    </div>
  );
  const progress = (
    <>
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
    </>
  );
  const serverForm = (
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
        <button type="submit" disabled={busy}>
          Save
        </button>
        {settings !== null && (
          <button
            type="button"
            onClick={() => {
              setForm(formOf(view));
              setEditing(false);
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );

  const stepDetail = (step: SetupStep<ServerStepId>) => {
    if (step.state !== 'current') return null;
    if (step.id === 'server') {
      return (
        <>
          <p className="muted">
            The board installs the relay over SSH, gets a certificate for the domain and connects to
            it.
          </p>
          {serverForm}
        </>
      );
    }
    if (step.id === 'host-key') {
      return (
        <>
          <p className="muted">
            The board checks it talks to your server before it sends anything.
          </p>
          <button type="button" className="button-primary" disabled={busy} onClick={fetchKey}>
            Fetch host key
          </button>
        </>
      );
    }
    return (
      <>
        {deployButtons}
        {progress}
      </>
    );
  };

  return (
    <>
      {header}
      <RemoteBlocks>
        {steps !== null && (
          <SetupChecklist
            steps={steps}
            labels={serverStepLabels}
            detailOf={stepDetail}
            title={health.tone === 'on' ? 'To manage it here' : 'To get it working'}
          />
        )}
        {settings !== null && (
          <RemoteBlock
            title="Server"
            description="The machine the relay runs on and how the board reaches it over SSH."
            icon={remoteBlockIcons.server}
            actions={
              !editing && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(true);
                  }}
                >
                  Edit
                </button>
              )
            }
          >
            <Row
              label="Address"
              hint={
                <span className="remote-address">{`${settings.user}@${settings.host}:${String(settings.port)} · ${settings.domain}`}</span>
              }
            />
            {editing && serverForm}
            {view.hostKey !== null && (
              <Row
                label="Host key"
                hint={
                  <span className="remote-address">{`${view.hostKey.fingerprint} (${view.hostKey.type})`}</span>
                }
              >
                <button type="button" disabled={busy} onClick={fetchKey}>
                  Fetch again
                </button>
              </Row>
            )}
            {!confirmed && deployCurrent !== true && progress}
          </RemoteBlock>
        )}
        {confirmed && (
          <RelayBlock
            view={view}
            busy={busy}
            actions={deployCurrent === true ? null : deployButtons}
            progress={deployCurrent === true ? null : progress}
            onRemove={(purgeCertificate) => {
              perform(async () => {
                setJob(await removeRelay(purgeCertificate));
              });
            }}
          />
        )}
      </RemoteBlocks>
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

function relayLineOf(view: RelayServerView): string {
  if (!view.relayReachable) return 'Not running';
  const version = view.deployedVersion ?? 'Unknown version';
  return view.deployedVersion === view.boardRelayVersion
    ? `${version} · up to date`
    : `${version} · this board needs ${view.boardRelayVersion}`;
}

function RelayBlock({
  view,
  busy,
  actions,
  progress,
  onRemove,
}: {
  readonly view: RelayServerView;
  readonly busy: boolean;
  readonly actions: ReactNode;
  readonly progress: ReactNode;
  readonly onRemove: (purgeCertificate: boolean) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [purge, setPurge] = useState(false);
  return (
    <RemoteBlock
      title="Relay"
      description="The program on that server that carries your devices to this board."
      icon={remoteBlockIcons.relay}
      actions={
        <>
          {actions}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRemoving(true);
            }}
          >
            Remove from server
          </button>
        </>
      }
    >
      <Row label="Version" hint={relayLineOf(view)} />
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
      {progress}
    </RemoteBlock>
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
  const failedStep = job.steps.find((step) => step.state === 'failed');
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
        <p>
          The relay runs and this board is connected to it.{' '}
          <a href={remoteHashOf('access')}>Add a device</a> under Remote access to open the board on
          it.
        </p>
      )}
      {job.kind === 'remove' && job.state === 'done' && (
        <p>The relay was removed from the server.</p>
      )}
    </div>
  );
}
