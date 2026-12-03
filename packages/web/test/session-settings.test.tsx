import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SessionSettings, type SessionSettingsProps } from '../src/components/SessionSettings.tsx';

function renderSettings(overrides: Partial<SessionSettingsProps> = {}) {
  const props: SessionSettingsProps = {
    autoSend: false,
    pauseAtPercent: null,
    pausable: true,
    onAutoSendChange: vi.fn(),
    onPauseAtPercentChange: vi.fn(),
    onPauseNow: vi.fn(),
    ...overrides,
  };
  render(<SessionSettings {...props} />);
  return props;
}

const gear = () => screen.getByRole('button', { name: 'Session settings' });
const threshold = () => screen.getByRole('spinbutton', { name: 'Pause threshold' });
const pauseCheckbox = () => screen.getByRole('checkbox', { name: 'Pause when usage reaches' });

describe('SessionSettings', () => {
  it('opens a dialog from the gear and closes it with Escape, returning focus', async () => {
    renderSettings();
    await userEvent.click(gear());
    expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('turns Auto-send on from its switch', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    expect(props.onAutoSendChange).toHaveBeenCalledWith(true);
  });

  it('turns the pause on at 80% by default and leaves it off until then', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    expect(pauseCheckbox()).toHaveProperty('checked', false);
    expect(threshold()).toHaveProperty('disabled', true);
    expect(threshold()).toHaveProperty('value', '80');
    await userEvent.click(pauseCheckbox());
    expect(props.onPauseAtPercentChange).toHaveBeenCalledWith(80);
  });

  it('turns the pause off', async () => {
    const props = renderSettings({ pauseAtPercent: 90 });
    await userEvent.click(gear());
    expect(threshold()).toHaveProperty('value', '90');
    await userEvent.click(pauseCheckbox());
    expect(props.onPauseAtPercentChange).toHaveBeenCalledWith(null);
  });

  it('saves a new threshold when the field is left', async () => {
    const props = renderSettings({ pauseAtPercent: 80 });
    await userEvent.click(gear());
    await userEvent.clear(threshold());
    await userEvent.type(threshold(), '75');
    fireEvent.blur(threshold());
    expect(props.onPauseAtPercentChange).toHaveBeenCalledWith(75);
  });

  it('keeps a threshold outside 50 to 100 unsaved and says why', async () => {
    const props = renderSettings({ pauseAtPercent: 80 });
    await userEvent.click(gear());
    await userEvent.clear(threshold());
    await userEvent.type(threshold(), '30{Enter}');
    expect(props.onPauseAtPercentChange).not.toHaveBeenCalled();
    expect(screen.getByText('Choose a whole number from 50 to 100.')).toBeDefined();
  });

  it('pauses the session now on request', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('button', { name: 'Pause now' }));
    expect(props.onPauseNow).toHaveBeenCalledOnce();
  });

  it('offers no pause while the session is not live or already paused', async () => {
    renderSettings({ pausable: false });
    await userEvent.click(gear());
    expect(screen.getByRole('button', { name: 'Pause now' })).toHaveProperty('disabled', true);
  });
});
