import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReleaseNotes, ReleaseView } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReleaseNotesDialog } from '../src/components/ReleaseNotesDialog.tsx';
import { announcementOf } from '../src/workbench/release-announcement.ts';
import { useReleaseAnnouncement } from '../src/workbench/use-release-announcement.ts';

const installedNotes: ReleaseNotes = { added: ['Search the steps'], fixed: ['A lost draft'] };
const publishedNotes: ReleaseNotes = { added: ['Photos as icons'], fixed: [] };

function releaseOf(current: string, available: string | null = null): ReleaseView {
  return {
    current,
    currentNotes: installedNotes,
    available,
    availableNotes: available === null ? null : publishedNotes,
    updateCommand: available === null ? null : 'tabline update',
  };
}

describe('which release the board announces', () => {
  it('announces a newer release that this browser has not shown yet', () => {
    expect(
      announcementOf(releaseOf('0.1.0', '0.2.0'), { installed: '0.1.0', available: null }),
    ).toEqual({
      kind: 'available',
      version: '0.2.0',
      notes: publishedNotes,
      updateCommand: 'tabline update',
    });
  });

  it('stays quiet about a newer release once it was shown', () => {
    expect(
      announcementOf(releaseOf('0.1.0', '0.2.0'), { installed: '0.1.0', available: '0.2.0' }),
    ).toBeNull();
  });

  it('tells what is new once the board runs a release this browser has not seen', () => {
    expect(announcementOf(releaseOf('0.2.0'), { installed: '0.1.0', available: null })).toEqual({
      kind: 'installed',
      version: '0.2.0',
      notes: installedNotes,
    });
  });

  it('tells what is new before offering an even newer release', () => {
    expect(
      announcementOf(releaseOf('0.2.0', '0.3.0'), { installed: '0.1.0', available: null })?.kind,
    ).toBe('installed');
  });

  it('does not repeat the notes of an update already announced before it was installed', () => {
    expect(
      announcementOf(releaseOf('0.2.0'), { installed: '0.1.0', available: '0.2.0' }),
    ).toBeNull();
  });

  it('says nothing on the first visit of a browser', () => {
    expect(announcementOf(releaseOf('0.2.0'), { installed: null, available: null })).toBeNull();
  });
});

describe('remembering announced releases', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('remembers the release of a first visit without announcing it', () => {
    const first = renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0')));
    expect(first.result.current.shown).toBeNull();
    first.unmount();
    const later = renderHook(() => useReleaseAnnouncement(releaseOf('0.2.0')));
    expect(later.result.current.shown?.kind).toBe('installed');
  });

  it('shows an announcement once and not again after it is closed', () => {
    renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0'))).unmount();
    const hook = renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0', '0.2.0')));
    expect(hook.result.current.shown?.version).toBe('0.2.0');
    act(() => {
      hook.result.current.dismiss();
    });
    expect(hook.result.current.shown).toBeNull();
    hook.unmount();
    const again = renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0', '0.2.0')));
    expect(again.result.current.shown).toBeNull();
  });

  it('opens the newer release again on request after it was closed', () => {
    renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0'))).unmount();
    localStorage.setItem('tabline.release.available-seen', '0.2.0');
    const hook = renderHook(() => useReleaseAnnouncement(releaseOf('0.1.0', '0.2.0')));
    expect(hook.result.current.shown).toBeNull();
    act(() => {
      hook.result.current.openAvailable();
    });
    expect(hook.result.current.shown?.version).toBe('0.2.0');
  });
});

describe('the release notes window', () => {
  it('names the newer release, what it adds and fixes, and copies the command that installs it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onClose = vi.fn();
    render(
      <ReleaseNotesDialog
        announcement={{
          kind: 'available',
          version: '0.2.0',
          notes: { added: ['Photos as icons'], fixed: ['A lost draft'] },
          updateCommand: 'tabline update',
        }}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Tabline 0.2.0 is out' });
    expect(dialog.textContent).toContain('Photos as icons');
    expect(dialog.textContent).toContain('A lost draft');
    expect(screen.getByRole('heading', { name: 'Added' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Fixed' })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Copy tabline update' }));
    expect(writeText).toHaveBeenCalledWith('tabline update');
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('tells what the installed release brought and leaves out an empty part', () => {
    render(
      <ReleaseNotesDialog
        announcement={{
          kind: 'installed',
          version: '0.2.0',
          notes: { added: ['Search the steps'], fixed: [] },
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: "What's new in Tabline 0.2.0" })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Fixed' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Copy/ })).toBeNull();
  });

  it('says so when a release came without notes', () => {
    render(
      <ReleaseNotesDialog
        announcement={{ kind: 'installed', version: '0.2.0', notes: { added: [], fixed: [] } }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('This release came without notes.')).toBeDefined();
  });
});
