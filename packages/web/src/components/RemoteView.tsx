import type { RemoteView as RemoteStatus } from '@tracker/core/types';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { getRemoteStatus } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { checkingHealth, type RemoteHealth, serverHealthOf } from '../workbench/remote-status.ts';
import { useAddressedCategory } from '../workbench/use-addressed-category.ts';
import { type RemoteCategory, remoteAddress, remoteCategories } from '../workbench/view.ts';
import { CategoryEditor, type CategoryStatuses } from './CategoryEditor.tsx';
import { RelayServerReadOnly, RelayServerSetting } from './RelayServerSetting.tsx';
import { RemoteAccessSetting } from './RemoteAccessSetting.tsx';
import {
  type HealthReport,
  RemoteTabHeader,
  remoteCategoryIcons,
  remoteCategoryTitles,
  useHealthReport,
} from './RemoteTab.tsx';
import { TelegramSetting } from './TelegramSetting.tsx';

export const remotePollMs = 3000;

function RemoteSection({
  category,
  shown,
  children,
}: {
  readonly category: RemoteCategory;
  readonly shown: RemoteCategory;
  readonly children: ReactNode;
}) {
  return (
    <section
      className="category-section remote-section"
      aria-label={remoteCategoryTitles[category]}
      hidden={category !== shown}
    >
      {children}
    </section>
  );
}

function ServerWaitingForBoard({
  loadError,
  onHealth,
}: {
  readonly loadError: string | null;
  readonly onHealth: HealthReport;
}) {
  const health = serverHealthOf(null, null, loadError);
  useHealthReport(health, onHealth);
  return (
    <>
      <RemoteTabHeader category="server" health={health} />
      {loadError === null && <p className="muted">Loading…</p>}
    </>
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

function useHealths() {
  const [healths, setHealths] = useState<Readonly<Record<RemoteCategory, RemoteHealth>>>({
    access: checkingHealth,
    server: checkingHealth,
    telegram: checkingHealth,
  });
  const reporters = useMemo(() => {
    const reporterOf = (category: RemoteCategory) => (health: RemoteHealth) => {
      setHealths((current) => ({ ...current, [category]: health }));
    };
    return {
      access: reporterOf('access'),
      server: reporterOf('server'),
      telegram: reporterOf('telegram'),
    };
  }, []);
  return { healths, reporters };
}

export function RemoteView() {
  const { status, setStatus, loadError, reload } = useRemoteStatus();
  const [category, chooseCategory] = useAddressedCategory(remoteAddress, 'access');
  const { healths, reporters } = useHealths();
  const statuses: CategoryStatuses<RemoteCategory> = healths;
  return (
    <CategoryEditor
      title="Remote"
      categories={remoteCategories}
      titles={remoteCategoryTitles}
      icons={remoteCategoryIcons}
      selected={category}
      onSelect={chooseCategory}
      statuses={statuses}
    >
      <RemoteSection category="access" shown={category}>
        <RemoteAccessSetting
          status={status}
          loadError={loadError}
          onStatus={setStatus}
          onHealth={reporters.access}
        />
      </RemoteSection>
      <RemoteSection category="server" shown={category}>
        {status === null ? (
          <ServerWaitingForBoard loadError={loadError} onHealth={reporters.server} />
        ) : status.viewer === 'remote' ? (
          <RelayServerReadOnly onHealth={reporters.server} />
        ) : (
          <RelayServerSetting onChange={reload} onHealth={reporters.server} />
        )}
      </RemoteSection>
      <RemoteSection category="telegram" shown={category}>
        <TelegramSetting onHealth={reporters.telegram} />
      </RemoteSection>
    </CategoryEditor>
  );
}
