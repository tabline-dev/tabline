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
import { LeadActionFace, LeadBlock, LeadValue } from './LeadBlock.tsx';
import { boardIcon, LeadSwitch, phoneIcon } from './LeadSwitch.tsx';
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

const copiedIcon = <path d="m5 12.5 4.5 4.5L19 7.5" />;

const copyIcon = (
  <>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </>
);

const globeIcon = (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5Z" />
  </>
);

const openIcon = (
  <path d="M13.5 4.5h6v6M19.5 4.5 11 13M17.5 14v3.5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2H10" />
);

function AddressActions({ address }: { readonly address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        className="lead-action"
        onClick={() => {
          void navigator.clipboard.writeText(address).then(() => {
            setCopied(true);
          });
        }}
      >
        <LeadActionFace
          icon={copied ? copiedIcon : copyIcon}
          word={copied ? 'Copied' : 'Copy link'}
        />
      </button>
      <a className="lead-action" href={address} target="_blank" rel="noreferrer">
        <LeadActionFace icon={openIcon} word="Open" />
      </a>
    </>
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
                from={{ icon: boardIcon, title: 'This board' }}
                to={{
                  icon: phoneIcon,
                  title: 'Your devices',
                }}
                checked={status.enabled}
                onChange={switchTo}
              />
              {error !== null && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </LeadBlock>
            {status.enabled && (
              <LeadValue
                icon={globeIcon}
                label="Board address"
                actions={<AddressActions address={relayUrl} />}
              >
                {relayUrl}
              </LeadValue>
            )}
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
