import type { ReleaseNotes, ReleaseView } from '@tracker/core/types';

export interface SeenReleases {
  readonly installed: string | null;
  readonly available: string | null;
}

export type ReleaseAnnouncement =
  | {
      readonly kind: 'available';
      readonly version: string;
      readonly notes: ReleaseNotes;
      readonly updateCommand: string;
    }
  | { readonly kind: 'installed'; readonly version: string; readonly notes: ReleaseNotes };

const noNotes: ReleaseNotes = { added: [], fixed: [] };

export function availableAnnouncementOf(release: ReleaseView): ReleaseAnnouncement | null {
  if (release.available === null || release.updateCommand === null) return null;
  return {
    kind: 'available',
    version: release.available,
    notes: release.availableNotes ?? noNotes,
    updateCommand: release.updateCommand,
  };
}

export function announcementOf(
  release: ReleaseView,
  seen: SeenReleases,
): ReleaseAnnouncement | null {
  const updatedHere =
    seen.installed !== null &&
    seen.installed !== release.current &&
    seen.available !== release.current;
  if (updatedHere)
    return { kind: 'installed', version: release.current, notes: release.currentNotes };
  const available = availableAnnouncementOf(release);
  return available !== null && seen.available !== available.version ? available : null;
}
