import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { setRemoteEnabled } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import {
  accessHealthOf,
  checkingHealth,
  type RemoteHealth,
  withServerHealth,
} from '../workbench/remote-status.ts';
import { Row } from './Page.tsx';
import { PanelPage } from './PanelPage.tsx';
import { RelayServerSetting, type ServerSummary } from './RelayServerSetting.tsx';
import { RemoteDevices } from './RemoteDevices.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  useHealthReport,
} from './RemoteTab.tsx';
import { Switch } from './Switch.tsx';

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

function ServerChoice({ onSetUp }: { readonly onSetUp: () => void }) {
  return (
    <RemoteBlock title="Open this board from your phone">
      <Row
        label={
          <>
            Your own server <span className="plan-card-badge">Free</span>
          </>
        }
        hint="You need a Linux server with a domain. The board installs the rest."
      >
        <button type="button" className="button-primary" onClick={onSetUp}>
          Set up
        </button>
      </Row>
      <Row
        label={
          <>
            Tabline server <span className="plan-card-badge">Pro, planned</span>
          </>
        }
        hint="We run the server, so there is nothing to install."
      >
        <a href="#profile">Join the waitlist</a>
      </Row>
    </RemoteBlock>
  );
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
      <PanelPage header={header}>
        {loadError === null && <p className="muted">Loading…</p>}
      </PanelPage>
    );
  }
  if (!local) {
    return (
      <PanelPage header={header}>
        <p className="muted">
          Remote access and its devices are managed on the board's own machine.
        </p>
      </PanelPage>
    );
  }
  const switchTo = (enabled: boolean) => {
    perform(async () => {
      onStatus(await setRemoteEnabled(enabled));
    });
  };
  const overview = (server: ServerSummary) => {
    const { relayUrl } = status;
    if (!status.configured || relayUrl === null) return <ServerChoice onSetUp={server.open} />;
    return (
      <>
        <RemoteBlock title="Connection" accented>
          <Row
            label="Remote access"
            hint={status.enabled ? undefined : 'Turn it on to open this board from your phone.'}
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
          {status.enabled && (
            <Row
              label="Board address"
              hint={
                <a className="remote-address" href={relayUrl} target="_blank" rel="noreferrer">
                  {relayUrl}
                </a>
              }
            >
              <CopyButton text={relayUrl} />
            </Row>
          )}
        </RemoteBlock>
        <RemoteBlock title="Server">
          <Row label={server.health.word} hint={server.health.fact}>
            <button type="button" disabled={pending} onClick={server.open}>
              Server settings
            </button>
          </Row>
        </RemoteBlock>
      </>
    );
  };
  return (
    <PanelPage
      header={header}
      panel={
        status.configured &&
        status.relayUrl !== null && (
          <RemoteDevices addable={status.enabled} onCount={setDeviceCount} />
        )
      }
    >
      <RemoteBlocks>
        <RelayServerSetting
          remote={status}
          overview={overview}
          onStatus={onStatus}
          onChange={onRelayChange}
          onHealth={setServerHealth}
        />
      </RemoteBlocks>
    </PanelPage>
  );
}
