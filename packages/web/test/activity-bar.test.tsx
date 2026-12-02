import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActivityBar } from '../src/components/ActivityBar.tsx';

const views = () => screen.getByRole('navigation', { name: 'Views' });

describe('ActivityBar', () => {
  it('offers the dashboard, sessions and settings views in that order', () => {
    render(<ActivityBar view="sessions" waitingCount={0} onSelect={vi.fn()} />);
    expect(
      within(views())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Dashboard', 'Sessions', 'Settings']);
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
});
