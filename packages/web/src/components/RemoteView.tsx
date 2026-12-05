import type {
  RemoteView as RemoteStatus,
  TelegramState,
  TelegramStatus,
} from '@tracker/core/types';
import { useCallback, useEffect, useState } from 'react';
import { getRemoteStatus } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { remoteSummaryOf } from '../workbench/remote-summary.ts';
import type { RemoteFocusRequest, RemotePanel } from '../workbench/view.ts';
import { Page, Panel } from './Page.tsx';
import { RelayServerReadOnly, RelayServerSetting } from './RelayServerSetting.tsx';
import { RemoteAccessSetting, tunnelLabels } from './RemoteAccessSetting.tsx';
import { TelegramSetting } from './TelegramSetting.tsx';

export const remotePollMs = 3000;

export const remotePanelIds: Readonly<Record<RemotePanel, string>> = {
  access: 'remote-access',
  server: 'remote-server',
  telegram: 'remote-telegram',
};

function useRemoteStatus() {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      getRemoteStatus().then(
        (loaded) => {
          if (!active) return;
          setStatus(loaded);
          setLoadError(null);
        },
        (error: unknown) => {
          if (active) setLoadError(messageOf(error));
        },
      );
    };
    load();
    const timer = setInterval(load, remotePollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const reload = useCallback(() => {
    getRemoteStatus().then(setStatus, () => undefined);
  }, []);
  return { status, setStatus, loadError, reload };
}

export function RemoteView({ focusRequest }: { readonly focusRequest: RemoteFocusRequest | null }) {
  const { status, setStatus, loadError, reload } = useRemoteStatus();
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const [telegram, setTelegram] = useState<TelegramState | null>(null);
  const followTelegram = useCallback((next: TelegramStatus) => {
    setTelegram(next.state);
  }, []);
  useEffect(() => {
    if (focusRequest === null) return;
    document.getElementById(remotePanelIds[focusRequest.panel])?.focus();
  }, [focusRequest]);
  const loading = <p className="muted">{loadError ?? 'Loading…'}</p>;
  return (
    <Page
      title="Remote"
      subtitle={remoteSummaryOf({ remote: status, deviceCount, telegram })}
      className="remote"
      width="full"
    >
      <div className="page-grid">
        <Panel
          id={remotePanelIds.access}
          focusable
          title="Remote access"
          description="Open this board from your phone through a relay."
        >
          {status === null ? (
            loading
          ) : (
            <RemoteAccessSetting
              status={status}
              onStatus={setStatus}
              onDeviceCount={setDeviceCount}
            />
          )}
        </Panel>
        <Panel
          id={remotePanelIds.server}
          focusable
          title="Your own server"
          description="Run the relay on a server you own."
        >
          {status === null ? (
            loading
          ) : status.viewer === 'remote' ? (
            <RelayServerReadOnly />
          ) : (
            <RelayServerSetting tunnel={tunnelLabels[status.tunnel]} onChange={reload} />
          )}
        </Panel>
        <Panel
          id={remotePanelIds.telegram}
          focusable
          title="Telegram"
          description="Give every session its own Telegram bot."
        >
          <TelegramSetting onStatus={followTelegram} />
        </Panel>
      </div>
    </Page>
  );
}
