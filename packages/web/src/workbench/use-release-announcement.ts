import type { ReleaseView } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import {
  announcementOf,
  availableAnnouncementOf,
  type ReleaseAnnouncement,
  type SeenReleases,
} from './release-announcement.ts';
import { readStored, writeStored } from './stored.ts';

const installedSeenKey = 'tabline.release.installed-seen';
const availableSeenKey = 'tabline.release.available-seen';

export interface ReleaseAnnouncementControl {
  readonly shown: ReleaseAnnouncement | null;
  readonly openAvailable: () => void;
  readonly dismiss: () => void;
}

export function useReleaseAnnouncement(release: ReleaseView | null): ReleaseAnnouncementControl {
  const [seen, setSeen] = useState<SeenReleases>(() => ({
    installed: readStored(installedSeenKey),
    available: readStored(availableSeenKey),
  }));
  const [requested, setRequested] = useState<ReleaseAnnouncement | null>(null);
  const due = release === null ? null : announcementOf(release, seen);
  const current = release?.current ?? null;
  const announcingInstalled = due?.kind === 'installed';
  useEffect(() => {
    if (current === null || announcingInstalled) return;
    writeStored(installedSeenKey, current);
  }, [current, announcingInstalled]);
  const shown = requested ?? due;
  return {
    shown,
    openAvailable: () => {
      setRequested(release === null ? null : availableAnnouncementOf(release));
    },
    dismiss: () => {
      setRequested(null);
      if (shown === null) return;
      if (shown.kind === 'installed') {
        writeStored(installedSeenKey, shown.version);
        setSeen((earlier) => ({ ...earlier, installed: shown.version }));
        return;
      }
      writeStored(availableSeenKey, shown.version);
      setSeen((earlier) => ({ ...earlier, available: shown.version }));
    },
  };
}
