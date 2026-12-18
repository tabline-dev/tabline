import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { SessionSettings, type SessionSettingsProps } from '../src/components/SessionSettings.tsx';
import { emulateScreenWidth } from './screen-width.ts';

function renderSettings(overrides: Partial<SessionSettingsProps> = {}) {
  const props: SessionSettingsProps = {
    cardTitle: 'Fix login',
    autoSend: false,
    pauseAtPercent: null,
    pausable: true,
    onAutoSendChange: vi.fn(),
    onPauseAtPercentChange: vi.fn(),
    onPauseNow: vi.fn(),
    endable: true,
    onEndSession: vi.fn(),
    icon: null,
    onIconChange: vi.fn(),
    onRename: vi.fn(),
    ...overrides,
  };
  render(<SessionSettings {...props} />);
  return props;
}

const gear = () => screen.getByRole('button', { name: 'Session settings of Fix login' });
const threshold = () => screen.getByRole('spinbutton', { name: 'Pause threshold' });
const pauseSwitch = () => screen.getByRole('switch', { name: 'Pause when usage reaches' });
const changeIcon = () => screen.getByRole('button', { name: 'Change icon' });
const iconPage = () => document.querySelector('.session-icon-page');

describe('SessionSettings', () => {
  it('opens a dialog from the gear and closes it with Escape, returning focus', async () => {
    renderSettings();
    await userEvent.click(gear());
    expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('stays open when a click inside it lands on text that cannot take focus', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    await userEvent.click(screen.getByText('Pause when usage reaches'));
    expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
  });

  it('marks the gear while Auto-send is on', () => {
    renderSettings({ autoSend: true });
    expect(gear().querySelector('.pane-button-mark')).not.toBeNull();
    expect(gear().title).toBe('Session settings (Auto-send is on)');
  });

  it('opens the dialog under the tab that holds the gear', async () => {
    render(
      <div className="editor-tab">
        <SessionSettings
          cardTitle="Fix login"
          autoSend={false}
          pauseAtPercent={null}
          pausable
          onAutoSendChange={vi.fn()}
          onPauseAtPercentChange={vi.fn()}
          onPauseNow={vi.fn()}
          endable
          onEndSession={vi.fn()}
          icon={null}
          onIconChange={null}
        />
      </div>,
    );
    const tab = gear().closest<HTMLElement>('.editor-tab');
    if (tab === null) throw new Error('no tab');
    tab.getBoundingClientRect = () => new DOMRect(120, 0, 200, 36);
    await userEvent.click(gear());
    const dialog = screen.getByRole('dialog', { name: 'Session settings' });
    expect(dialog.style.top).toBe('40px');
    expect(dialog.style.left).toBe('120px');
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
    expect(pauseSwitch().getAttribute('aria-checked')).toBe('false');
    expect(threshold()).toHaveProperty('disabled', true);
    expect(threshold()).toHaveProperty('value', '80');
    await userEvent.click(pauseSwitch());
    expect(props.onPauseAtPercentChange).toHaveBeenCalledWith(80);
  });

  it('turns the pause off', async () => {
    const props = renderSettings({ pauseAtPercent: 90 });
    await userEvent.click(gear());
    expect(threshold()).toHaveProperty('value', '90');
    await userEvent.click(pauseSwitch());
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

  it('ties the threshold problem and the hint to the threshold field', async () => {
    renderSettings({ pauseAtPercent: 80 });
    await userEvent.click(gear());
    const describedBy = () => threshold().getAttribute('aria-describedby') ?? '';
    const hint = screen.getByText(/the board resumes it after the reset/);
    expect(describedBy().split(' ')).toContain(hint.id);
    await userEvent.clear(threshold());
    await userEvent.type(threshold(), '30{Enter}');
    expect(threshold().getAttribute('aria-invalid')).toBe('true');
    const problem = screen.getByText('Choose a whole number from 50 to 100.');
    expect(describedBy().split(' ')).toContain(problem.id);
  });

  it('says in words why it cannot pause now', async () => {
    renderSettings({ pausable: false });
    await userEvent.click(gear());
    const pauseNow = screen.getByRole('button', { name: 'Pause now' });
    const reason = screen.getByText('Pause now needs a running session.');
    expect(pauseNow.getAttribute('aria-describedby')).toBe(reason.id);
  });

  it('marks the gear while Auto-send is on', () => {
    renderSettings({ autoSend: true });
    expect(gear().title).toBe('Session settings (Auto-send is on)');
    expect(gear().querySelector('.pane-button-mark')).not.toBeNull();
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

  it('asks before ending the session and ends it once confirmed', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    expect(props.onEndSession).not.toHaveBeenCalled();
    const confirm = screen.getByRole('group', { name: 'End the session?' });
    expect(confirm.textContent).toContain('Claude Code exits, stopping a turn in progress.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, end session' }));
    expect(props.onEndSession).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('keeps the session running when ending it is cancelled', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onEndSession).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: 'End the session?' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'End session' }));
  });

  it('asks again after the dialog was closed with the question open', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(gear());
    expect(screen.queryByRole('group', { name: 'End the session?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'End session' })).toBeDefined();
  });

  it('offers no end while the session is not running and says why', async () => {
    renderSettings({ endable: false });
    await userEvent.click(gear());
    const end = screen.getByRole('button', { name: 'End session' });
    expect(end).toHaveProperty('disabled', true);
    const reason = screen.getByText('End session needs a running session.');
    expect(end.getAttribute('aria-describedby')).toBe(reason.id);
  });
});

describe('the icon in SessionSettings', () => {
  it('shows the current icon on the Change icon button', async () => {
    renderSettings({ icon: '🦄' });
    await userEvent.click(gear());
    expect(changeIcon().textContent).toBe('🦄');
  });

  it('shows a photo icon on the Change icon button and as the current one on the icon page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(new Blob(['png'], { type: 'image/png' }), { status: 200 })),
      ),
    );
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:session-photo');
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    renderSettings({ icon: `image:${'9'.repeat(64)}` });
    await userEvent.click(gear());
    await waitFor(() => {
      expect(changeIcon().querySelector('img.session-icon-image')).not.toBeNull();
    });
    expect(changeIcon().textContent).toBe('');
    await userEvent.click(changeIcon());
    expect(screen.getByRole('img', { name: 'Current photo' })).toBeDefined();
  });

  it('opens the icon page from Change icon and moves focus to its first control', async () => {
    renderSettings();
    await userEvent.click(gear());
    expect(iconPage()?.getAttribute('aria-hidden')).toBe('true');
    await userEvent.click(changeIcon());
    expect(iconPage()?.getAttribute('aria-hidden')).toBe('false');
    expect(screen.getByText('Choose an icon')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('switch', { name: 'Auto-send' })).toBeNull();
  });

  it('applies a chosen icon and returns to the settings with focus on Change icon', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    await userEvent.click(screen.getByRole('button', { name: /^Icon 2 / }));
    expect(props.onIconChange).toHaveBeenCalledOnce();
    expect(iconPage()?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Auto-send' })).toBeDefined();
    expect(document.activeElement).toBe(changeIcon());
  });

  it('goes back from the Back button without changing the icon', async () => {
    const props = renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(props.onIconChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(changeIcon());
  });

  it('goes back on Escape instead of closing the dialog', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
    expect(document.activeElement).toBe(changeIcon());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens on the settings page again after the dialog was closed on the icon page', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    await userEvent.click(gear());
    await userEvent.click(gear());
    expect(iconPage()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('removes the icon from the icon page and returns', async () => {
    const props = renderSettings({ icon: '🦄' });
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    await userEvent.click(screen.getByRole('button', { name: 'Remove icon' }));
    expect(props.onIconChange).toHaveBeenCalledWith(null);
    expect(iconPage()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('goes back on a swipe to the right of a touch', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    const page = iconPage();
    if (page === null) throw new Error('no icon page');
    fireEvent.pointerDown(page, { pointerType: 'touch', clientX: 20, clientY: 100 });
    fireEvent.pointerUp(page, { pointerType: 'touch', clientX: 140, clientY: 110 });
    expect(page.getAttribute('aria-hidden')).toBe('true');
  });

  it('stays on the icon page for a vertical drag', async () => {
    renderSettings();
    await userEvent.click(gear());
    await userEvent.click(changeIcon());
    const page = iconPage();
    if (page === null) throw new Error('no icon page');
    fireEvent.pointerDown(page, { pointerType: 'touch', clientX: 20, clientY: 100 });
    fireEvent.pointerUp(page, { pointerType: 'touch', clientX: 90, clientY: 300 });
    expect(page.getAttribute('aria-hidden')).toBe('false');
  });

  it('has no checkbox among its settings', async () => {
    renderSettings();
    await userEvent.click(gear());
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(screen.getAllByRole('switch').length).toBe(2);
  });

  it('offers no icon without a session to hold it', async () => {
    renderSettings({ onIconChange: null });
    await userEvent.click(gear());
    expect(screen.queryByRole('group', { name: 'Ready icons' })).toBeNull();
  });

  describe('the Name field', () => {
    const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });

    it('shows the name in the Appearance block with the icon', async () => {
      renderSettings();
      await userEvent.click(gear());
      const appearance = screen.getByRole('region', { name: 'Appearance' });
      expect(within(appearance).getByRole('textbox', { name: 'Name' })).toBe(nameField());
      expect(within(appearance).getByRole('button', { name: 'Change icon' })).toBe(changeIcon());
      expect(nameField().value).toBe('Fix login');
    });

    it('renames on Enter with the name trimmed', async () => {
      const { onRename } = renderSettings();
      await userEvent.click(gear());
      await userEvent.clear(nameField());
      await userEvent.type(nameField(), '  Fix sign-in {Enter}');
      expect(onRename).toHaveBeenCalledWith('Fix sign-in');
    });

    it('renames when the field is left', async () => {
      const { onRename } = renderSettings();
      await userEvent.click(gear());
      await userEvent.type(nameField(), ' now');
      await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
      expect(onRename).toHaveBeenCalledWith('Fix login now');
    });

    it('does not rename to the same name', async () => {
      const { onRename } = renderSettings();
      await userEvent.click(gear());
      await userEvent.type(nameField(), '{Enter}');
      expect(onRename).not.toHaveBeenCalled();
    });

    it('puts the name back on Escape and keeps the dialog open', async () => {
      const { onRename } = renderSettings();
      await userEvent.click(gear());
      await userEvent.type(nameField(), ' typo{Escape}');
      expect(nameField().value).toBe('Fix login');
      expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
      expect(onRename).not.toHaveBeenCalled();
    });

    it('refuses an empty name and says why', async () => {
      const { onRename } = renderSettings();
      await userEvent.click(gear());
      await userEvent.clear(nameField());
      await userEvent.type(nameField(), '   {Enter}');
      expect(onRename).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent).toBe('A name cannot be empty.');
      expect(nameField().getAttribute('aria-invalid')).toBe('true');
    });

    it('takes a name changed elsewhere while the field is untouched', async () => {
      const props = renderSettings();
      await userEvent.click(gear());
      cleanup();
      render(<SessionSettings {...props} cardTitle="Renamed" />);
      await userEvent.click(screen.getByRole('button', { name: 'Session settings of Renamed' }));
      expect(nameField().value).toBe('Renamed');
    });

    it('offers no Name field without a way to rename', async () => {
      renderSettings({ onRename: null });
      await userEvent.click(gear());
      expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    });
  });

  it('keeps focus on Auto-send when the dialog opens', async () => {
    renderSettings();
    await userEvent.click(gear());
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Auto-send' }));
  });
});

describe('SessionSettings on a phone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens as a full-screen sheet that closes from its Close button, returning focus', async () => {
    emulateScreenWidth(390);
    renderSettings();
    await userEvent.click(gear());
    const sheet = screen.getByRole('dialog', { name: 'Session settings' });
    expect(sheet.classList.contains('sheet')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('stays a popup under the gear on a mid-width screen, with a Close button', async () => {
    emulateScreenWidth(768);
    renderSettings();
    await userEvent.click(gear());
    expect(
      screen.getByRole('dialog', { name: 'Session settings' }).classList.contains('sheet'),
    ).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('stays a small popup under the gear on a wide screen', async () => {
    emulateScreenWidth(1200);
    renderSettings();
    await userEvent.click(gear());
    expect(
      screen.getByRole('dialog', { name: 'Session settings' }).classList.contains('sheet'),
    ).toBe(false);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
