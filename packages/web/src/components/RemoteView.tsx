import type {
  RemoteView as RemoteStatus,
  TelegramState,
  TelegramStatus,
} from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useId, useState } from 'react';
import { getRemoteStatus } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { remoteSummaryOf } from '../workbench/remote-summary.ts';
import { useAddressedCategory } from '../workbench/use-addressed-category.ts';
import { type RemoteCategory, remoteAddress, remoteCategories } from '../workbench/view.ts';
import { CategoryEditor } from './CategoryEditor.tsx';
import { RelayServerReadOnly, RelayServerSetting } from './RelayServerSetting.tsx';
import { RemoteAccessSetting, tunnelLabels } from './RemoteAccessSetting.tsx';
import { TelegramSetting } from './TelegramSetting.tsx';

export const remotePollMs = 3000;

const remoteCategoryTitles: Readonly<Record<RemoteCategory, string>> = {
  access: 'Remote access',
  server: 'Your own server',
  telegram: 'Telegram',
};

const remoteCategoryDescriptions: Readonly<Record<RemoteCategory, string>> = {
  access: 'Open this board from your phone through a relay.',
  server: 'Run the relay on a server you own.',
  telegram: 'Give every session its own Telegram bot.',
};

function RemoteSection({
  category,
  shown,
  children,
}: {
  readonly category: RemoteCategory;
  readonly shown: RemoteCategory;
  readonly children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="category-section" aria-labelledby={headingId} hidden={category !== shown}>
      <h2 id={headingId} className="category-section-title">
        {remoteCategoryTitles[category]}
      </h2>
      <p className="category-section-description">{remoteCategoryDescriptions[category]}</p>
      {children}
    </section>
  );
}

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

export function RemoteView() {
  const { status, setStatus, loadError, reload } = useRemoteStatus();
  const [category, chooseCategory] = useAddressedCategory(remoteAddress, 'access');
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const [telegram, setTelegram] = useState<TelegramState | null>(null);
  const followTelegram = useCallback((next: TelegramStatus) => {
    setTelegram(next.state);
  }, []);
  const loading = <p className="muted">{loadError ?? 'Loading…'}</p>;
  return (
    <CategoryEditor
      title="Remote"
      categories={remoteCategories}
      titles={remoteCategoryTitles}
      selected={category}
      onSelect={chooseCategory}
      bar={
        <p className="category-summary">
          {remoteSummaryOf({ remote: status, deviceCount, telegram })}
        </p>
      }
    >
      <RemoteSection category="access" shown={category}>
        {status === null ? (
          loading
        ) : (
          <RemoteAccessSetting
            status={status}
            onStatus={setStatus}
            onDeviceCount={setDeviceCount}
          />
        )}
      </RemoteSection>
      <RemoteSection category="server" shown={category}>
        {status === null ? (
          loading
        ) : status.viewer === 'remote' ? (
          <RelayServerReadOnly />
        ) : (
          <RelayServerSetting tunnel={tunnelLabels[status.tunnel]} onChange={reload} />
        )}
      </RemoteSection>
      <RemoteSection category="telegram" shown={category}>
        <TelegramSetting onStatus={followTelegram} />
      </RemoteSection>
    </CategoryEditor>
  );
}
