import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActivityBar } from '../src/components/ActivityBar.tsx';
import { emulateScreenWidth } from './screen-width.ts';

const views = () => screen.getByRole('navigation', { name: 'Views' });

describe('ActivityBar', () => {
  it('offers the dashboard, sessions, remote, settings and profile views in that order', () => {
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />);
    expect(
      within(views())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Dashboard', 'Sessions', 'Remote', 'Settings', 'Profile']);
  });

  it('offers a paired device to sign out after its views, and only a paired device', async () => {
    const onSignOut = vi.fn();
    const { rerender } = render(
      <ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} onSignOut={onSignOut} />,
    );
    const labels = within(views())
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(labels.at(-1)).toBe('Sign out');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledOnce();
    rerender(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('stacks the main views at the top and pins the profile to the bottom on its own', () => {
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />);
    const top = views().querySelector('.activity-views');
    expect(top).not.toBeNull();
    expect(
      within(top as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Dashboard', 'Sessions', 'Remote', 'Settings']);
    const profile = screen.getByRole('button', { name: 'Profile' });
    expect(top?.contains(profile)).toBe(false);
    expect(profile.closest('.activity-account')).not.toBeNull();
  });

  it('draws the profile as a round avatar marked with a ring instead of the current bar', () => {
    const { rerender } = render(
      <ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />,
    );
    const profile = () => screen.getByRole('button', { name: 'Profile' });
    expect(profile().classList.contains('activity-profile')).toBe(true);
    expect(profile().querySelector('.activity-avatar svg')).not.toBeNull();
    expect(profile().classList.contains('activity-profile-current')).toBe(false);
    rerender(<ActivityBar view="profile" waitingCount={0} onSelect={vi.fn()} />);
    expect(profile().getAttribute('aria-current')).toBe('page');
    expect(profile().classList.contains('activity-profile-current')).toBe(true);
    expect(profile().classList.contains('side-nav-item-current')).toBe(false);
  });

  it('keeps sign out under the profile at the bottom', () => {
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} onSignOut={vi.fn()} />);
    const account = views().querySelector('.activity-account');
    expect(
      within(account as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Profile', 'Sign out']);
  });

  it('marks only the current view as the current page', () => {
    render(<ActivityBar view="dashboard" waitingCount={0} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Dashboard' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('button', { name: 'Settings' }).hasAttribute('aria-current')).toBe(
      false,
    );
  });

  it('draws the current view with the shared current-item look of the side lists', () => {
    render(<ActivityBar view="remote" waitingCount={0} onSelect={vi.fn()} />);
    const remote = screen.getByRole('button', { name: 'Remote' });
    expect(remote.classList.contains('side-nav-item')).toBe(true);
    expect(remote.classList.contains('side-nav-item-current')).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Settings' }).classList.contains('side-nav-item-current'),
    ).toBe(false);
  });

  it('switches to the remote view from its own icon', async () => {
    const onSelect = vi.fn();
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={onSelect} />);
    const remote = screen.getByRole('button', { name: 'Remote' });
    expect(remote.querySelector('svg.activity-icon')).not.toBeNull();
    await userEvent.click(remote);
    expect(onSelect).toHaveBeenCalledWith('remote');
  });

  it('gives every view a tooltip', () => {
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Settings' }).title).toBe('Settings');
  });

  it('switches to the view that is clicked', async () => {
    const onSelect = vi.fn();
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
    expect(onSelect).toHaveBeenCalledWith('dashboard');
  });

  it('shows how many sessions need you on the sessions view', () => {
    render(<ActivityBar view="dashboard" waitingCount={3} onSelect={vi.fn()} />);
    const sessions = screen.getByRole('button', { name: 'Sessions, 3 need you' });
    expect(sessions.querySelector('.activity-badge')?.textContent).toBe('3');
  });

  it('shows no badge when nothing needs you', () => {
    render(<ActivityBar view="dashboard" waitingCount={0} onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Sessions' }).querySelector('.activity-badge')).toBe(
      null,
    );
  });

  describe('on a phone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('becomes a bottom tab bar that names each view under its icon', () => {
      emulateScreenWidth(390);
      render(
        <ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} onOpenPicker={vi.fn()} />,
      );
      expect(views().classList.contains('activity-bar-bottom')).toBe(true);
      expect(
        within(views())
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Dashboard', 'Sessions', 'Remote', 'Settings', 'Profile', 'Open']);
    });

    it('opens the card picker from a search button labelled short enough for a phone bar, since the status bar has no Ctrl+K hint', async () => {
      emulateScreenWidth(390);
      const onOpenPicker = vi.fn();
      render(
        <ActivityBar
          view="sessions"
          waitingCount={0}
          onSelect={vi.fn()}
          onOpenPicker={onOpenPicker}
        />,
      );
      const search = within(views()).getByRole('button', { name: 'Open a card' });
      expect(search.textContent).toBe('Open');
      expect(search.hasAttribute('aria-current')).toBe(false);
      await userEvent.click(search);
      expect(onOpenPicker).toHaveBeenCalledOnce();
    });

    it('keeps each view a plain icon rail on a wider screen', () => {
      emulateScreenWidth(1200);
      render(
        <ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} onOpenPicker={vi.fn()} />,
      );
      expect(views().classList.contains('activity-bar-bottom')).toBe(false);
      expect(screen.getByRole('button', { name: 'Dashboard' }).textContent).toBe('');
      expect(screen.queryByRole('button', { name: 'Open a card' })).toBeNull();
    });
  });
});
