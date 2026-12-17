import type { RemoteView } from '@tracker/core/types';
import { useState } from 'react';
import { setRemoteEnabled } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { remoteAccessLayout } from '../workbench/page-layouts.ts';
import {
  accessHealthOf,
  checkingHealth,
  type RemoteHealth,
  withServerHealth,
} from '../workbench/remote-status.ts';
import { LeadBlock, LeadValue } from './LeadBlock.tsx';
import { boardIcon, LeadSwitch, phoneIcon } from './LeadSwitch.tsx';
import { LineIcon } from './LineIcon.tsx';
import { Row } from './Page.tsx';
import type { PageBlockName } from './PageBlocks.tsx';
import { PanelPage } from './PanelPage.tsx';
import { RelayServerSetting } from './RelayServerSetting.tsx';
import { RemoteDevices } from './RemoteDevices.tsx';
import {
  type HealthReport,
  RemoteBlock,
  RemoteBlocks,
  RemoteTabHeader,
  useHealthReport,
} from './RemoteTab.tsx';

export interface RemoteAccessSettingProps {
  readonly status: RemoteView | null;
  readonly loadError?: string | null;
  readonly onStatus: (status: RemoteView) => void;
  readonly onRelayChange: () => void;
  readonly onHealth?: HealthReport;
}

function CopyButton({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);
  const label = copied ? 'Copied' : 'Copy link';
  return (
    <button
      type="button"
      className="side-panel-tool"
      aria-label={label}
      title={label}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
        });
      }}
    >
      <LineIcon className="lead-icon" size={16}>
        {copied ? (
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
            <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
          </>
        )}
      </LineIcon>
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
  const { error, perform } = useAction();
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
      <PanelPage header={header} layout={remoteAccessLayout}>
        {loadError === null && <p className="muted">Loading…</p>}
      </PanelPage>
    );
  }
  if (!local) {
    return (
      <PanelPage header={header} layout={remoteAccessLayout}>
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
  const relayUrl = status.configured ? status.relayUrl : null;
  const devicesShown = status.enabled || (deviceCount ?? 0) > 0;
  const blocks: readonly PageBlockName[] =
    relayUrl === null
      ? []
      : ['connection', 'server', ...(devicesShown ? ['devices' as const] : [])];
  return (
    <PanelPage
      header={header}
      layout={remoteAccessLayout}
      blocks={blocks}
      panel={
        relayUrl !== null && <RemoteDevices addable={status.enabled} onCount={setDeviceCount} />
      }
    >
      <RemoteBlocks>
        {relayUrl !== null && (
          <RemoteBlock title="Connection" block="connection" accented>
            <LeadBlock>
              <LeadSwitch
                label="Remote access"
                link={accessHealth.tone}
                from={{ icon: boardIcon, title: 'This board', detail: 'On this computer' }}
                to={{
                  icon: phoneIcon,
                  title: 'Your devices',
                  detail: deviceCount === null ? null : `${String(deviceCount)} paired`,
                }}
                checked={status.enabled}
                onChange={switchTo}
              />
              {!status.enabled && (
                <span className="lead-hint">Turn it on to open this board from your phone.</span>
              )}
              {error !== null && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              {status.enabled && (
                <LeadValue label="Board address" action={<CopyButton text={relayUrl} />}>
                  <a className="lead-link" href={relayUrl} target="_blank" rel="noreferrer">
                    {relayUrl}
                  </a>
                </LeadValue>
              )}
            </LeadBlock>
          </RemoteBlock>
        )}
        <RelayServerSetting
          remote={status}
          choice={(setUp) => <ServerChoice onSetUp={setUp} />}
          onStatus={onStatus}
          onChange={onRelayChange}
          onHealth={setServerHealth}
        />
      </RemoteBlocks>
    </PanelPage>
  );
}
