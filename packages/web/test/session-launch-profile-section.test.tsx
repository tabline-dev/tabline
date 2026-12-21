import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionLaunchProfile } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getSessionLaunchProfile: vi.fn(),
  saveSessionLaunchProfile: vi.fn(),
  restartWithNewProfile: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { ApiError } =
  await vi.importActual<typeof import('../src/api/client.ts')>('../src/api/client.ts');
const { SessionLaunchProfileSection } = await import(
  '../src/components/SessionLaunchProfileSection.tsx'
);

function sessionProfile(fields: Partial<SessionLaunchProfile>): SessionLaunchProfile {
  return {
    profileId: null,
    profiles: [{ id: 3, name: 'Issue' }],
    running: false,
    appliesAfterRestart: false,
    ...fields,
  };
}

const section = () => screen.findByRole('region', { name: 'Launch profile' });
const select = async () =>
  within(await section()).getByRole<HTMLSelectElement>('combobox', { name: 'Launch profile' });

describe('SessionLaunchProfileSection', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
  });

  it('shows the profile of the session among Default and the board profiles', async () => {
    client.getSessionLaunchProfile.mockResolvedValue(sessionProfile({ profileId: 3 }));
    render(<SessionLaunchProfileSection sessionId="s1" />);
    const field = await select();
    expect([...field.options].map((option) => option.text)).toEqual(['Default (claude)', 'Issue']);
    expect(field.value).toBe('3');
  });

  it('stays hidden while the board has no profiles and the session uses Default', async () => {
    client.getSessionLaunchProfile.mockResolvedValue(sessionProfile({ profiles: [] }));
    const { container } = render(<SessionLaunchProfileSection sessionId="s1" />);
    await vi.waitFor(() => {
      expect(client.getSessionLaunchProfile).toHaveBeenCalledWith('s1');
    });
    expect(container.textContent).toBe('');
  });

  it('saves a stopped session’s choice without offering a restart', async () => {
    client.getSessionLaunchProfile.mockResolvedValue(sessionProfile({}));
    client.saveSessionLaunchProfile.mockResolvedValue(sessionProfile({ profileId: 3 }));
    render(<SessionLaunchProfileSection sessionId="s1" />);
    await userEvent.selectOptions(await select(), 'Issue');
    expect(client.saveSessionLaunchProfile).toHaveBeenCalledWith('s1', 3);
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  });

  it('says a running session takes the new profile after a restart, and restarts it', async () => {
    client.getSessionLaunchProfile.mockResolvedValueOnce(sessionProfile({ running: true }));
    client.saveSessionLaunchProfile.mockResolvedValue(
      sessionProfile({ profileId: 3, running: true, appliesAfterRestart: true }),
    );
    client.restartWithNewProfile.mockResolvedValue({ target: 'tabline-1', sessionId: 's1' });
    client.getSessionLaunchProfile.mockResolvedValueOnce(
      sessionProfile({ profileId: 3, running: true }),
    );
    render(<SessionLaunchProfileSection sessionId="s1" />);
    await userEvent.selectOptions(await select(), 'Issue');
    expect(await screen.findByText('Applies after restart')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(client.restartWithNewProfile).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
    });
  });

  it('shows why the board refused the restart', async () => {
    client.getSessionLaunchProfile.mockResolvedValue(
      sessionProfile({ profileId: 3, running: true, appliesAfterRestart: true }),
    );
    client.restartWithNewProfile.mockRejectedValue(
      new ApiError(409, 'claude-issue was not found on PATH'),
    );
    render(<SessionLaunchProfileSection sessionId="s1" />);
    await userEvent.click(
      await within(await section()).findByRole('button', { name: 'Restart now' }),
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      'claude-issue was not found on PATH',
    );
  });
});
