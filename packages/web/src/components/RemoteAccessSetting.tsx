import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { setRemoteEnabled } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import {
  type AccessStepId,
  accessHealthOf,
  accessSetupOf,
  checkingHealth,
  type RemoteHealth,
  type SetupStep,
  withServerHealth,
} from '../workbench/remote-status.ts';
import { Row } from './Page.tsx';
import { RelayServerSetting } from './RelayServerSetting.tsx';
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
  readonly onRelayChange: () => void;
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
  if (step.id === 'connect' && !status.enabled) {
    return (
      <button type="button" className="button-primary" disabled={pending} onClick={connect}>
        Connect
      </button>
    );
  }
  if (step.id === 'connect' && status.lastError !== null) {
    return (
      <p className="muted">
        The board keeps trying. Check that the relay runs and its domain answers.
      </p>
    );
  }
  if (step.id === 'connect') return <p className="muted">The board is opening the tunnel.</p>;
  return null;
}

export function RemoteAccessSetting({
  status,
  loadError = null,
  onStatus,
  onRelayChange,
  onHealth,
}: RemoteAccessSettingProps) {
  const { error, pending, perform } = useAction();
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const local = status?.viewer === 'local';
  const [serverHealth, setServerHealth] = useState<RemoteHealth>(checkingHealth);
  const accessHealth = accessHealthOf(status, local ? deviceCount : null, loadError);
  const health = local
    ? withServerHealth(accessHealth, serverHealth, status.configured)
    : accessHealth;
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
  const steps = status.configured ? accessSetupOf(status, deviceCount) : null;
  const connectionShown = status.configured && status.relayUrl !== null;
  return (
    <>
      {header}
      <RemoteBlocks>
        <RelayServerSetting
          remote={status}
          onStatus={onStatus}
          onChange={onRelayChange}
          onHealth={setServerHealth}
        />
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
            <RemoteBlock title="Connection" icon={remoteBlockIcons.connection}>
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
              <Row label="Remote access">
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
