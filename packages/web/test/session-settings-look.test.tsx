import { readFileSync } from 'node:fs';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  setSessionClaudeArgs: vi.fn(),
  getSessionLaunchProfile: vi.fn(() =>
    Promise.resolve({
      profileId: null,
      profiles: [{ id: 3, name: 'Issue' }],
      running: false,
      appliesAfterRestart: false,
    }),
  ),
  saveSessionLaunchProfile: vi.fn(),
  restartWithNewProfile: vi.fn(),
  getSessionProxy: vi.fn(() =>
    Promise.resolve({
      kind: 'board-default',
      custom: null,
      boardDefault: null,
      running: false,
      status: null,
    }),
  ),
  saveSessionProxy: vi.fn(),
  restartWithNewProxy: vi.fn(),
  checkProxy: vi.fn(),
  getTelegramStatus: vi.fn(() =>
    Promise.resolve({
      state: 'signed-in',
      account: null,
      enabled: true,
      prerequisites: { plugin: true, bun: true },
      viewer: 'local',
    }),
  ),
  getSessionTelegram: vi.fn(() =>
    Promise.resolve({
      bot: { username: 'trk_00000001_bot' },
      ownBot: false,
      declined: false,
      connectable: true,
      outsideBoard: false,
      instructions: null,
    }),
  ),
  disconnectSessionTelegram: vi.fn(),
  saveSessionTelegramInstructions: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const stylesheet = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

const { SessionSettings } = await import('../src/components/SessionSettings.tsx');
const { SessionClaudeArguments } = await import('../src/components/SessionClaudeArguments.tsx');
const { SessionLaunchProfileSection } = await import(
  '../src/components/SessionLaunchProfileSection.tsx'
);
const { SessionProxySection } = await import('../src/components/SessionProxySection.tsx');
const { SessionTelegramSection } = await import('../src/components/SessionTelegramSection.tsx');

async function openFullSettings() {
  render(
    <SessionSettings
      cardTitle="Fix login"
      autoSend={false}
      pauseAtPercent={80}
      pausable
      onAutoSendChange={vi.fn()}
      onPauseAtPercentChange={vi.fn()}
      onPauseNow={vi.fn()}
      endable
      onEndSession={vi.fn()}
      icon={null}
      onIconChange={vi.fn()}
      onRename={vi.fn()}
    >
      <SessionClaudeArguments sessionId="s1" claudeArgs={['--model', 'opus']} />
      <SessionLaunchProfileSection sessionId="s1" />
      <SessionProxySection sessionId="s1" />
      <SessionTelegramSection sessionId="s1" />
    </SessionSettings>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Session settings of Fix login' }));
  const dialog = screen.getByRole('dialog', { name: 'Session settings' });
  await within(dialog).findByRole('region', { name: 'Telegram' });
  await within(dialog).findByRole('region', { name: 'Proxy' });
  await within(dialog).findByRole('region', { name: 'Launch profile' });
  return dialog;
}

describe('the look of session settings', () => {
  it('puts every block in a section card that opens with one title', async () => {
    const dialog = await openFullSettings();
    const page = dialog.querySelector('.session-settings-page');
    const blocks = [...(page?.children ?? [])].filter(
      (child) => !child.classList.contains('session-settings-heading'),
    );
    expect(blocks.every((block) => block.classList.contains('session-settings-section'))).toBe(
      true,
    );
    expect(
      blocks.map((block) => {
        const title = block.firstElementChild;
        return title?.classList.contains('session-settings-section-title') === true
          ? title.textContent
          : null;
      }),
    ).toEqual([
      'Appearance',
      'Automation',
      'Session',
      'Claude arguments',
      'Launch profile',
      'Proxy',
      'Telegram',
    ]);
  });

  it('draws every on/off setting with the shared switch at the right of a labelled row', async () => {
    const dialog = await openFullSettings();
    const switches = within(dialog).getAllByRole('switch');
    expect(switches.map((each) => each.getAttribute('aria-label'))).toEqual([
      'Auto-send',
      'Pause when usage reaches',
      'Default reply instructions',
    ]);
    for (const each of switches) {
      expect(each.classList.contains('pane-switch')).toBe(true);
      const row = each.closest('.session-row');
      expect(row?.lastElementChild).toBe(each);
      expect(row?.firstElementChild?.classList.contains('session-row-text')).toBe(true);
    }
    expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('lays out the choices of a block as rows with the label left and the control right, and the bot buttons under the bot', async () => {
    const dialog = await openFullSettings();
    const radios = within(dialog).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      const row = radio.closest('.session-row');
      expect(row?.lastElementChild).toBe(radio);
      expect(row?.firstElementChild?.classList.contains('session-row-text')).toBe(true);
    }
    const profile = within(dialog).getByRole('combobox', { name: 'Launch profile' });
    expect(profile.closest('.session-row')?.lastElementChild).toBe(profile);
    const bot = within(dialog).getByRole('link', { name: '@trk_00000001_bot' });
    const disconnect = within(dialog).getByRole('button', { name: 'Disconnect bot' });
    const actions = disconnect.closest('.session-bot-actions');
    expect(bot.closest('.session-row')?.nextElementSibling).toBe(actions);
    expect(within(dialog).getByRole('button', { name: 'Change bot' }).parentElement).toBe(actions);
    const icon = within(dialog).getByRole('button', { name: 'Change icon' });
    expect(icon.closest('.session-row')?.lastElementChild).toBe(icon);
  });

  it('names the threshold field by the label it shows', async () => {
    const dialog = await openFullSettings();
    const field = within(dialog).getByRole('spinbutton', { name: 'Pause threshold' });
    expect(field.closest('.session-row')?.querySelector('.session-row-label')?.textContent).toBe(
      'Pause threshold',
    );
  });

  it('names each section by its visible title rather than a copy of it', async () => {
    const dialog = await openFullSettings();
    for (const section of dialog.querySelectorAll('.session-settings-section')) {
      expect(section.hasAttribute('aria-label')).toBe(false);
      const title = section.querySelector('.session-settings-section-title');
      expect(section.getAttribute('aria-labelledby')).toBe(title?.id);
    }
    expect(within(dialog).getByRole('region', { name: 'Automation' })).toBeDefined();
  });

  it('keeps the bot name on one line, cut with an ellipsis, with the full name in its title', async () => {
    const dialog = await openFullSettings();
    const bot = within(dialog).getByRole('link', { name: '@trk_00000001_bot' });
    expect(bot.classList.contains('session-bot-link')).toBe(true);
    expect(bot.title).toBe('@trk_00000001_bot');
  });

  it('draws the dialog flat, with a border and no glow around it', () => {
    const popupRule = /(?:^|\n)\.session-settings-popup \{([^}]*)\}/.exec(stylesheet)?.[1] ?? '';
    expect(popupRule).toContain('border: 1px solid var(--line)');
    expect(popupRule).not.toContain('box-shadow');
  });

  it('keeps the Claude arguments field named by its block title', async () => {
    const dialog = await openFullSettings();
    await waitFor(() => {
      expect(within(dialog).getByRole('textbox', { name: 'Claude arguments' })).toBeDefined();
    });
  });
});
