import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { setRemoteEnabled } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import {
  type AccessStepId,
  accessHealthOf,
  accessSetupOf,
  type SetupStep,
} from '../workbench/remote-status.ts';
import { remoteHashOf } from '../workbench/view.ts';
import { Row } from './Page.tsx';
import { RemoteDevices } from './RemoteDevices.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  remoteBlockIcons,
  SetupChecklist,
  useHealthReport,
} from './RemoteTab.tsx';
import { Switch } from './Switch.tsx';

const accessStepLabels: Readonly<Record<AccessStepId, string>> = {
  relay: 'Run a relay on a server',
  connect: 'Connect this board to the relay',
  device: 'Pair your phone or another device',
};

export interface RemoteAccessSettingProps {
  readonly status: RemoteView | null;
  readonly loadError?: string | null;
  readonly onStatus: (status: RemoteView) => void;
  readonly onHealth?: HealthReport;
}

function CopyButton({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy link'}
    </button>
  );
}

function AccessStepDetail({
  step,
  status,
  connect,
  pending,
}: {
  readonly step: SetupStep<AccessStepId>;
  readonly status: RemoteView;
  readonly connect: () => void;
  readonly pending: boolean;
}) {
  if (step.state !== 'current') return null;
  if (step.id === 'relay') {
    return (
      <>
        <a className="remote-link-button button-primary" href={remoteHashOf('server')}>
          Deploy a relay to your server
        </a>
        <p className="muted">
          Already run a relay? Run <code>trk remote connect https://your-relay</code> on this
          machine.
        </p>
      </>
    );
  }
  if (step.id === 'connect' && !status.enabled) {
    return (
      <button type="button" className="button-primary" disabled={pending} onClick={connect}>
        Connect
      </button>
    );
  }
  if (step.id === 'connect' && status.lastError !== null) {
    return (
      <>
        <p className="muted">
          The board keeps trying. Check that the relay runs and its domain answers.
        </p>
        <a className="remote-link-button" href={remoteHashOf('server')}>
          Check your server
        </a>
      </>
    );
  }
  if (step.id === 'connect') return <p className="muted">The board is opening the tunnel.</p>;
  return null;
}

export function RemoteAccessSetting({
  status,
  loadError = null,
  onStatus,
  onHealth,
}: RemoteAccessSettingProps) {
  const { error, pending, perform } = useAction();
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const local = status?.viewer === 'local';
  const health = accessHealthOf(status, local ? deviceCount : null, loadError);
  useHealthReport(health, onHealth);
  const header = <RemoteTabHeader category="access" health={health} />;
  if (status === null) {
    return (
      <>
        {header}
        {loadError === null && <p className="muted">Loading…</p>}
      </>
    );
  }
  if (!local) {
    return (
      <>
        {header}
        <p className="muted">
          Remote access and its devices are managed on the board's own machine.
        </p>
      </>
    );
  }
  const switchTo = (enabled: boolean) => {
    perform(async () => {
      onStatus(await setRemoteEnabled(enabled));
    });
  };
  const steps = accessSetupOf(status, deviceCount);
  const connectionShown = status.configured && status.relayUrl !== null;
  return (
    <>
      {header}
      <RemoteBlocks>
        {steps !== null && (
          <SetupChecklist
            steps={steps}
            labels={accessStepLabels}
            detailOf={(step) => (
              <AccessStepDetail
                step={step}
                status={status}
                pending={pending}
                connect={() => {
                  switchTo(true);
                }}
              />
            )}
          />
        )}
        {connectionShown && (
          <>
            <RemoteBlock
              title="Connection"
              description="The address your devices open and the tunnel that carries it."
              icon={remoteBlockIcons.connection}
            >
              <Row
                label="Board address"
                hint={<span className="remote-address">{status.relayUrl}</span>}
              >
                <a
                  className="remote-link-button"
                  href={status.relayUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open
                </a>
                <CopyButton text={status.relayUrl} />
              </Row>
              <Row
                label="Remote access"
                hint="Keep a tunnel to the relay open while the board runs"
              >
                <Switch
                  label="Remote access"
                  labelShown={false}
                  checked={status.enabled}
                  onChange={switchTo}
                />
              </Row>
              {error !== null && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </RemoteBlock>
            <RemoteDevices onCount={setDeviceCount} />
          </>
        )}
      </RemoteBlocks>
      {error !== null && !connectionShown && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  );
}
