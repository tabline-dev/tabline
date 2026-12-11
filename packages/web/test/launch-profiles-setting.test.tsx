import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LaunchProfileView } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getLaunchProfiles: vi.fn(),
  createLaunchProfile: vi.fn(),
  saveLaunchProfile: vi.fn(),
  deleteLaunchProfile: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { ApiError } =
  await vi.importActual<typeof import('../src/api/client.ts')>('../src/api/client.ts');
const { argumentsNote, LaunchProfilesSetting, wrapperNote } = await import(
  '../src/components/LaunchProfilesSetting.tsx'
);

const issue: LaunchProfileView = {
  id: 3,
  name: 'Issue',
  command: 'claude-issue',
  args: ['--channels', 'plugin:telegram@official'],
  environment: [
    { name: 'GITHUB_TOKEN', value: null },
    { name: 'MODE', value: 'work' },
  ],
  sessionCount: 2,
};

const textbox = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });

describe('LaunchProfilesSetting', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
  });

  it('says sessions start with plain claude while there are no profiles', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [] });
    render(<LaunchProfilesSetting />);
    expect(
      await screen.findByText('No profiles yet. Sessions start with plain claude (Default).'),
    ).toBeDefined();
  });

  it('lists each profile with its command and how many sessions use it', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issue] });
    render(<LaunchProfilesSetting />);
    const row = await screen.findByRole('listitem', { name: 'Issue' });
    expect(row.textContent).toContain('claude-issue');
    expect(row.textContent).toContain('2 sessions');
  });

  it('adds a profile from its name, command, arguments one per line and variables', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [] });
    client.createLaunchProfile.mockResolvedValue({ profiles: [{ ...issue, sessionCount: 0 }] });
    render(<LaunchProfilesSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add profile' }));
    expect(screen.getByText(wrapperNote)).toBeDefined();
    expect(textbox('Arguments, one per line').getAttribute('aria-describedby')).toBe(
      screen.getByText(argumentsNote).id,
    );
    await userEvent.type(textbox('Name'), 'Issue');
    await userEvent.type(textbox('Command'), 'claude-issue');
    await userEvent.type(
      textbox('Arguments, one per line'),
      '--channels{Enter}plugin:telegram@official',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add variable' }));
    await userEvent.type(textbox('Variable name'), 'MODE');
    await userEvent.type(textbox('Value of MODE'), 'work');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.createLaunchProfile).toHaveBeenCalledWith({
      name: 'Issue',
      command: 'claude-issue',
      args: ['--channels', 'plugin:telegram@official'],
      environment: [{ name: 'MODE', value: 'work' }],
    });
    expect(await screen.findByRole('listitem', { name: 'Issue' })).toBeDefined();
    expect(screen.queryByRole('form', { name: 'Launch profile' })).toBeNull();
  });

  it('keeps a hidden secret value unless a new one is typed', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issue] });
    client.saveLaunchProfile.mockResolvedValue({ profiles: [issue] });
    render(<LaunchProfilesSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Issue' }));
    const secret = screen.getByLabelText<HTMLInputElement>('Value of GITHUB_TOKEN');
    expect(secret.type).toBe('password');
    expect(secret.value).toBe('');
    expect(secret.placeholder).toBe('Saved, hidden. Type to replace');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.saveLaunchProfile).toHaveBeenCalledWith(3, {
      name: 'Issue',
      command: 'claude-issue',
      args: ['--channels', 'plugin:telegram@official'],
      environment: [
        { name: 'GITHUB_TOKEN', value: null },
        { name: 'MODE', value: 'work' },
      ],
    });
  });

  it('removes a variable row', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issue] });
    client.saveLaunchProfile.mockResolvedValue({ profiles: [issue] });
    render(<LaunchProfilesSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Issue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove MODE' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.saveLaunchProfile).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ environment: [{ name: 'GITHUB_TOKEN', value: null }] }),
    );
  });

  it('shows why the board refused the profile and keeps the form open', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [] });
    client.createLaunchProfile.mockRejectedValue(
      new ApiError(400, 'claude-issue was not found on PATH'),
    );
    render(<LaunchProfilesSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add profile' }));
    await userEvent.type(textbox('Name'), 'Issue');
    await userEvent.type(textbox('Command'), 'claude-issue');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'claude-issue was not found on PATH',
    );
    expect(screen.getByRole('form', { name: 'Launch profile' })).toBeDefined();
  });

  it('asks before deleting a profile in use and says its sessions fall back to Default', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issue] });
    client.deleteLaunchProfile.mockResolvedValue({ profiles: [] });
    render(<LaunchProfilesSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Issue' }));
    const row = screen.getByRole('listitem', { name: 'Issue' });
    expect(
      within(row).getByText('Delete Issue? Its 2 sessions will start with Default from then on.'),
    ).toBeDefined();
    expect(client.deleteLaunchProfile).not.toHaveBeenCalled();
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(client.deleteLaunchProfile).toHaveBeenCalledWith(3);
    await waitFor(() => {
      expect(screen.queryByRole('listitem', { name: 'Issue' })).toBeNull();
    });
  });
});
