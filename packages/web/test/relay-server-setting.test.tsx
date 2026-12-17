import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RelayJob, RelayServerView, RemoteView, SshKeyList } from '@tracker/core/types';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteHealth } from '../src/workbench/remote-status.ts';

const client = vi.hoisted(() => ({
  getRelayServer: vi.fn(),
  saveRelayServer: vi.fn(),
  listSshKeys: vi.fn(),
  fetchHostKey: vi.fn(),
  confirmHostKey: vi.fn(),
  checkRelayServer: vi.fn(),
  deployRelay: vi.fn(),
  removeRelay: vi.fn(),
  getRelayJob: vi.fn(),
  cancelRelayJob: vi.fn(),
  connectRelay: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { RelayServerSetting, relayJobPollMs } = await import(
  '../src/components/RelayServerSetting.tsx'
);
const { checkingHealth } = await import('../src/workbench/remote-status.ts');
const { statusRetryMs } = await import('../src/workbench/use-retried-load.ts');

const boardVersion = '0.1.0+aaaaaaaaaaaa';

const empty: RelayServerView = {
  settings: null,
  hostKey: null,
  relayUrl: null,
  relayReachable: false,
  deployedVersion: null,
  boardRelayVersion: boardVersion,
  job: null,
};

const saved: RelayServerView = {
  ...empty,
  settings: {
    host: '203.0.113.10',
    port: 22,
    user: 'root',
    domain: 'relay.example.com',
    keyPath: null,
  },
  relayUrl: 'https://relay.example.com',
};

const confirmed: RelayServerView = {
  ...saved,
  hostKey: { type: 'ssh-ed25519', fingerprint: 'SHA256:first' },
};

const keys: SshKeyList = {
  keys: [{ name: 'id_ed25519', path: '/home/me/.ssh/id_ed25519' }],
  agent: true,
};

const stepNames = ['Upload', 'Node', 'Relay', 'Service', 'Site', 'Certificate', 'Health', 'Enroll'];

function deployJob(states: readonly string[], extra: Partial<RelayJob> = {}): RelayJob {
  return {
    kind: 'deploy',
    state: 'running',
    error: null,
    steps: stepNames.map((name, index) => ({
      name,
      state: (states[index] ?? 'pending') as RelayJob['steps'][number]['state'],
      output: '',
    })),
    ...extra,
  };
}

const notConnected: RemoteView = {
  configured: false,
  enabled: false,
  relayUrl: null,
  tunnel: 'off',
  lastError: null,
  viewer: 'local',
};

const connectedRemote: RemoteView = {
  ...notConnected,
  configured: true,
  enabled: true,
  relayUrl: 'https://relay.example.com',
  tunnel: 'connected',
};

function Harness({
  remote,
  onChange,
  onStatus,
}: {
  readonly remote: RemoteView;
  readonly onChange: () => void;
  readonly onStatus: (status: RemoteView) => void;
}) {
  const [health, setHealth] = useState<RemoteHealth>(checkingHealth);
  return (
    <>
      <p>{health.word}</p>
      <p>{health.fact}</p>
      <RelayServerSetting
        remote={remote}
        choice={(setUp) => (
          <button type="button" onClick={setUp}>
            Set up
          </button>
        )}
        onStatus={onStatus}
        onChange={onChange}
        onHealth={setHealth}
      />
    </>
  );
}

function renderSetting(onChange = vi.fn(), remote = notConnected, onStatus = vi.fn()) {
  render(<Harness remote={remote} onStatus={onStatus} onChange={onChange} />);
  return onChange;
}

async function chooseOwnServer() {
  fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
}

describe('RelayServerSetting', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.listSshKeys.mockResolvedValue(keys);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the server, the SSH user and the domain with the chosen key', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    client.saveRelayServer.mockResolvedValue(saved);
    renderSetting();
    await chooseOwnServer();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Server address'), '203.0.113.10');
    expect(screen.getByLabelText<HTMLInputElement>('SSH user').value).toBe('root');
    await user.type(screen.getByLabelText('Domain'), 'relay.example.com');
    await user.selectOptions(screen.getByLabelText('SSH key'), 'id_ed25519');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.saveRelayServer).toHaveBeenCalledWith({
      host: '203.0.113.10',
      port: 22,
      user: 'root',
      domain: 'relay.example.com',
      keyPath: '/home/me/.ssh/id_ed25519',
    });
    expect(await screen.findByRole('button', { name: 'Fetch host key' })).toBeDefined();
    expect(screen.getByText('The host key of 203.0.113.10 is not confirmed yet')).toBeDefined();
  });

  it('shows why the board refused the settings', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    client.saveRelayServer.mockRejectedValue(new Error('localhost is not a domain name'));
    renderSetting();
    await chooseOwnServer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('localhost is not a domain name');
  });

  it('asks in a window to trust the fingerprint before it confirms the host key', async () => {
    client.getRelayServer.mockResolvedValueOnce(saved).mockResolvedValue(confirmed);
    client.fetchHostKey.mockResolvedValue({
      type: 'ssh-ed25519',
      fingerprint: 'SHA256:first',
      previous: null,
    });
    client.confirmHostKey.mockResolvedValue(confirmed.hostKey);
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fetch host key' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm the host key' });
    expect(await within(dialog).findByText('SHA256:first')).toBeDefined();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(client.confirmHostKey).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Trust this key' }));
    expect(client.confirmHostKey).toHaveBeenCalledWith('SHA256:first');
    expect(await screen.findByText('SHA256:first (ssh-ed25519)')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check the server' })).toBeDefined();
  });

  it('warns loudly when the host key is not the one confirmed before, and cancels', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.fetchHostKey.mockResolvedValue({
      type: 'ssh-ed25519',
      fingerprint: 'SHA256:second',
      previous: { type: 'ssh-ed25519', fingerprint: 'SHA256:first' },
    });
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fetch the host key again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm the host key' });
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(
      /not the key you confirmed before \(SHA256:first\)/,
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.confirmHostKey).not.toHaveBeenCalled();
  });

  it('says the host key has not changed and asks for nothing when it is the trusted one', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.fetchHostKey.mockResolvedValue({
      type: 'ssh-ed25519',
      fingerprint: 'SHA256:first',
      previous: { type: 'ssh-ed25519', fingerprint: 'SHA256:first' },
    });
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fetch the host key again' }));
    const dialog = await screen.findByRole('dialog', { name: 'The host key has not changed' });
    expect(within(dialog).queryByRole('button', { name: 'Trust this key' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens each server action in a window of its own and leaves nothing on the page after it', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.checkRelayServer.mockResolvedValue([
      { name: 'SSH login', ok: true, reason: 'Logged in as root' },
    ]);
    client.fetchHostKey.mockRejectedValue(new Error('The server did not answer'));
    renderSetting(vi.fn(), connectedRemote);
    const user = userEvent.setup();
    const titles = {
      'Check the server': 'Check the server',
      'Fetch the host key again': 'Confirm the host key',
      'Use another relay': 'Connect to a running relay',
      'Remove the relay': 'Remove the relay from 203.0.113.10?',
    };
    for (const [action, title] of Object.entries(titles)) {
      await user.click(await screen.findByRole('button', { name: action }));
      expect(screen.getAllByRole('dialog')).toEqual([screen.getByRole('dialog', { name: title })]);
      await user.click(screen.getByRole('button', { name: /^(Close|Cancel)$/ }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('list', { name: 'Checks' })).toBeNull();
    }
    expect(client.removeRelay).not.toHaveBeenCalled();
  });

  it('shows in the window why the check failed and checks again', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.checkRelayServer
      .mockRejectedValueOnce(new Error('The server did not answer'))
      .mockResolvedValue([{ name: 'SSH login', ok: true, reason: 'Logged in as root' }]);
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check the server' }));
    const dialog = screen.getByRole('dialog', { name: 'Check the server' });
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'The server did not answer',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Check again' }));
    expect(await within(dialog).findByText('Logged in as root')).toBeDefined();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('lists the checks with pass or fail and the reason', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.checkRelayServer.mockResolvedValue([
      { name: 'Domain points at the server', ok: true, reason: 'relay.example.com resolves' },
      { name: 'Programs the install needs', ok: false, reason: 'missing on the server: certbot' },
    ]);
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check the server' }));
    const list = await screen.findByRole('list', { name: 'Checks' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'PassDomain points at the serverrelay.example.com resolves',
      'FailPrograms the install needsmissing on the server: certbot',
    ]);
  });

  it('follows the deploy steps live and offers devices once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const finished = deployJob(Array(8).fill('done'), { state: 'done' });
    client.getRelayServer
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValue({ ...confirmed, job: finished });
    client.deployRelay.mockResolvedValue(deployJob(['running']));
    client.getRelayJob
      .mockResolvedValueOnce(deployJob(['done', 'done', 'running']))
      .mockResolvedValue(finished);
    const onChange = renderSetting();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await user.click(await screen.findByRole('button', { name: 'Deploy' }));
    const steps = await screen.findByRole('list', { name: 'Deploy steps' });
    expect(within(steps).getAllByRole('listitem')[0]?.textContent).toBe('UploadRunning…');
    expect(screen.getByRole('button', { name: 'Check the server' }).hasAttribute('disabled')).toBe(
      true,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(relayJobPollMs);
    });
    expect(within(steps).getAllByRole('listitem')[2]?.textContent).toBe('RelayRunning…');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(relayJobPollMs);
    });
    expect(await screen.findByText(/Add your phone under Devices/)).toBeDefined();
    expect(onChange).toHaveBeenCalled();
  });

  it('shows the failed step with its output and offers to deploy again', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      job: deployJob(['done', 'failed'], {
        state: 'failed',
        error: 'Node: the command on line 40 failed',
        steps: deployJob(['done', 'failed']).steps.map((step) =>
          step.name === 'Node' ? { ...step, output: 'curl: (6) Could not resolve host' } : step,
        ),
      }),
    });
    renderSetting();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Node: the command on line 40 failed',
    );
    expect(screen.getByText('curl: (6) Could not resolve host')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Deploy again' })).toBeDefined();
  });

  it('offers Update relay only when the deployed relay differs from the board', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: '0.1.0+bbbbbbbbbbbb',
    });
    renderSetting();
    expect(await screen.findByRole('button', { name: 'Update relay' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Deploy' })).toBeNull();
  });

  it('says above the server fields, in plain words, what the relay is and that it is old, without a second status light', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: null,
    });
    renderSetting(vi.fn(), connectedRemote);
    const state = await screen.findByText('Update the relay');
    expect(
      screen.getByRole('region', { name: 'Server' }).querySelector('.status-indicator'),
    ).toBeNull();
    expect(
      screen.getByText(
        'The program on your server that connects your devices to this board is older than the board itself',
      ),
    ).toBeDefined();
    const row = state.closest('.row');
    expect(row?.contains(screen.getByRole('button', { name: 'Update relay' }))).toBe(true);
    expect(
      row?.compareDocumentPosition(screen.getByRole('form', { name: 'Server settings' })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says nothing about the relay in the Server block while it is up to date', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: boardVersion,
    });
    renderSetting(vi.fn(), connectedRemote);
    const server = await screen.findByRole('region', { name: 'Server' });
    await within(server).findByRole('form', { name: 'Server settings' });
    expect(server.querySelector('.status-indicator')).toBeNull();
    expect(within(server).queryByText(/The program on your server/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Deploy|Update relay/ })).toBeNull();
  });

  it('removes the relay from the server, keeping the certificate unless asked', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.removeRelay.mockResolvedValue({
      kind: 'remove',
      state: 'done',
      error: null,
      steps: [],
    });
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Remove the relay' }));
    await user.click(screen.getByRole('checkbox', { name: 'Also remove the certificate' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(client.removeRelay).toHaveBeenCalledWith(true);
    expect(await screen.findByText('The relay was removed from the server.')).toBeDefined();
  });

  it('saves another SSH port and refuses one that is not a number before asking the board', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    client.saveRelayServer.mockResolvedValue(saved);
    renderSetting();
    await chooseOwnServer();
    const user = userEvent.setup();
    const port = await screen.findByLabelText('SSH port');
    await user.clear(port);
    await user.type(port, '22a');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The SSH port must be a whole number from 1 to 65535',
    );
    expect(client.saveRelayServer).not.toHaveBeenCalled();
    await user.clear(port);
    await user.type(port, '2222');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.saveRelayServer).toHaveBeenCalledWith(expect.objectContaining({ port: 2222 }));
  });

  it('marks a step the server reported failed while the job is still ending, and keeps Cancel', async () => {
    const ending = deployJob(['done', 'failed']);
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      job: {
        ...ending,
        steps: ending.steps.map((step) =>
          step.name === 'Node' ? { ...step, output: 'curl: (6) Could not resolve host' } : step,
        ),
      },
    });
    client.getRelayJob.mockReturnValue(new Promise(() => undefined));
    renderSetting();
    const steps = await screen.findByRole('list', { name: 'Deploy steps' });
    expect(within(steps).getAllByRole('listitem')[1]?.textContent).toBe(
      'NodeFailedcurl: (6) Could not resolve host',
    );
    expect(screen.getByRole('status').textContent).toBe(
      'Node failed; waiting for the server to stop.',
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Deploy again' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/under Remote access to open the board/)).toBeNull();
  });

  it('cancels a running job', async () => {
    client.getRelayServer.mockResolvedValue({ ...confirmed, job: deployJob(['running']) });
    client.getRelayJob.mockReturnValue(new Promise(() => undefined));
    client.cancelRelayJob.mockResolvedValue(
      deployJob(['failed'], { state: 'failed', error: 'Cancelled' }),
    );
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(client.cancelRelayJob).toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toBe('Cancelled');
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Deploy again' })).toBeDefined();
  });

  it('names the host key file of the offered key type', async () => {
    client.getRelayServer.mockResolvedValue(saved);
    client.fetchHostKey.mockResolvedValue({
      type: 'ecdsa-sha2-nistp256',
      fingerprint: 'SHA256:ecdsa',
      previous: null,
    });
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fetch host key' }));
    expect(await screen.findByText('ssh-keygen -lf /etc/ssh/ssh_host_ecdsa_key.pub')).toBeDefined();
  });

  it('says the server is not set up and asks for its address first', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    renderSetting();
    await chooseOwnServer();
    const checklist = await screen.findByRole('region', { name: 'Set up your own server' });
    expect(await screen.findByText('Not set up')).toBeDefined();
    expect(screen.getByText('No server yet')).toBeDefined();
    expect(
      within(checklist)
        .getAllByRole('listitem')
        .map((step) => step.querySelector('.remote-step-label')?.textContent),
    ).toEqual([
      'Enter the server and how to reach it over SSH, to do now',
      "Confirm the server's host key, later",
      'Deploy the relay, later',
    ]);
    expect(within(checklist).getByRole('form', { name: 'Server settings' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Server' })).toBeNull();
    expect(screen.queryByText(/installs the relay over SSH/)).toBeNull();
  });

  it('asks to fetch the host key without explaining why', async () => {
    client.getRelayServer.mockResolvedValue(saved);
    renderSetting();
    expect(await screen.findByRole('button', { name: 'Fetch host key' })).toBeDefined();
    expect(screen.queryByText(/checks it talks to your server/)).toBeNull();
  });

  it('shows the relay version, the checks and the deploy steps with the shared status indicator', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    client.checkRelayServer.mockResolvedValue([
      { name: 'Domain points at the server', ok: true, reason: 'relay.example.com resolves' },
      { name: 'Programs the install needs', ok: false, reason: 'missing on the server: certbot' },
    ]);
    client.deployRelay.mockResolvedValue(deployJob(['done', 'running']));
    client.getRelayJob.mockReturnValue(new Promise(() => undefined));
    renderSetting();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Check the server' }));
    const checks = await screen.findByRole('list', { name: 'Checks' });
    const toneOf = (row: HTMLElement) => {
      const indicator = row.querySelector('.status-indicator');
      return [indicator?.textContent, indicator?.getAttribute('data-tone')];
    };
    expect(within(checks).getAllByRole('listitem').map(toneOf)).toEqual([
      ['Pass', 'on'],
      ['Fail', 'problem'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Deploy' }));
    const steps = await screen.findByRole('list', { name: 'Deploy steps' });
    expect(within(steps).getAllByRole('listitem').slice(0, 3).map(toneOf)).toEqual([
      ['Done', 'on'],
      ['Running…', 'pending'],
      ['Waiting', 'off'],
    ]);
  });

  it('says the relay is on with its version and server, and shows the server fields filled in', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: boardVersion,
    });
    renderSetting();
    expect(await screen.findByText(`Relay ${boardVersion} running on 203.0.113.10`)).toBeDefined();
    expect(screen.getByText('On')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Set up your own server' })).toBeNull();
    const server = screen.getByRole('region', { name: 'Server' });
    const form = within(server).getByRole('form', { name: 'Server settings' });
    const fieldValue = (label: string) =>
      within(form).getByLabelText<HTMLInputElement>(label).value;
    expect(['Server address', 'SSH port', 'SSH user', 'Domain'].map(fieldValue)).toEqual([
      '203.0.113.10',
      '22',
      'root',
      'relay.example.com',
    ]);
    expect(within(server).queryByRole('button', { name: 'Change' })).toBeNull();
    expect(within(server).queryByRole('button', { name: 'Update relay' })).toBeNull();
  });

  it('calls a failed deploy a problem and names the step it failed at', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      job: deployJob(['done', 'failed'], { state: 'failed', error: 'Node: line 40 failed' }),
    });
    renderSetting();
    expect(await screen.findByText('Deploy failed at Node')).toBeDefined();
    expect(screen.getByText('Problem')).toBeDefined();
  });

  it('reports its status to the view', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: '0.0.9',
    });
    const onHealth = vi.fn();
    render(
      <RelayServerSetting
        remote={notConnected}
        choice={() => null}
        onStatus={vi.fn()}
        onChange={vi.fn()}
        onHealth={onHealth}
      />,
    );
    await vi.waitFor(() => {
      expect(onHealth).toHaveBeenCalledTimes(2);
    });
    expect(onHealth).toHaveBeenLastCalledWith({
      tone: 'problem',
      word: 'Update needed',
      fact: 'The relay on 203.0.113.10 needs an update',
    });
  });

  it('calls a server view that could not be loaded a problem and tries again on its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client.getRelayServer
      .mockRejectedValueOnce(new Error('The server answered 500'))
      .mockResolvedValue(empty);
    renderSetting();
    expect(
      await screen.findByText('Could not load the status: The server answered 500. Trying again…'),
    ).toBeDefined();
    expect(screen.getByText('Problem')).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(statusRetryMs);
    });
    expect(screen.getByText('No server yet')).toBeDefined();
  });

  it('does not call a deploy the user cancelled a problem', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: boardVersion,
      job: deployJob(['failed'], { state: 'failed', error: 'Cancelled' }),
    });
    renderSetting();
    expect(await screen.findByText(`Relay ${boardVersion} running on 203.0.113.10`)).toBeDefined();
    expect(screen.queryByText('Problem')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('Cancelled');
  });

  it('tells to confirm the host key of a server whose relay already answers', async () => {
    client.getRelayServer.mockResolvedValue({
      ...saved,
      relayReachable: true,
      deployedVersion: boardVersion,
    });
    renderSetting();
    expect(
      await screen.findByText(
        'A relay answers at https://relay.example.com · confirm the host key of 203.0.113.10 to manage it here',
      ),
    ).toBeDefined();
    const checklist = screen.getByRole('region', { name: 'Set up your own server' });
    expect(within(checklist).getByRole('button', { name: 'Fetch host key' })).toBeDefined();
  });

  it('shows the server of a connected board at once, with nothing to open first', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: boardVersion,
    });
    renderSetting(vi.fn(), connectedRemote);
    const server = await screen.findByRole('region', { name: 'Server' });
    expect(within(server).getByDisplayValue('203.0.113.10')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Set up' })).toBeNull();
  });

  it('goes back from an untouched setup to the choice of a server', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    renderSetting();
    await chooseOwnServer();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Set up' })).toBeDefined();
    expect(screen.queryByRole('form', { name: 'Server settings' })).toBeNull();
  });

  it('does not show the steps of a deploy that ended before the page was opened', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: boardVersion,
      job: deployJob(Array(8).fill('done'), { state: 'done' }),
    });
    renderSetting(vi.fn(), connectedRemote);
    expect(await screen.findByRole('form', { name: 'Server settings' })).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Deploy steps' })).toBeNull();
  });

  it('shows every server action at once, each with an icon and what it does', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: '0.0.9',
    });
    renderSetting(vi.fn(), connectedRemote);
    const hints = {
      'Check the server': 'The domain, the SSH login and what the install needs',
      'Fetch the host key again': 'SHA256:first (ssh-ed25519)',
      'Use another relay': 'Connect to one that already runs',
      'Remove the relay': 'Stops remote access through this server',
    };
    for (const [name, hint] of Object.entries(hints)) {
      const action = await screen.findByRole('button', { name, description: hint });
      expect(action.querySelector('svg')).not.toBeNull();
      expect(action.closest('details')).toBeNull();
    }
  });

  it('saves only changed fields, can discard them, and updates no relay before that', async () => {
    client.getRelayServer.mockResolvedValue({
      ...confirmed,
      relayReachable: true,
      deployedVersion: '0.0.9',
    });
    renderSetting(vi.fn(), connectedRemote);
    const user = userEvent.setup();
    const address = await screen.findByLabelText<HTMLInputElement>('Server address');
    const disabled = (name: string) =>
      screen.getByRole('button', { name }).hasAttribute('disabled');
    expect([disabled('Save'), disabled('Update relay')]).toEqual([true, false]);
    await user.type(address, '9');
    expect([disabled('Save'), disabled('Update relay')]).toEqual([false, true]);
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(address.value).toBe('203.0.113.10');
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
    expect([disabled('Save'), disabled('Update relay')]).toEqual([true, false]);
  });

  it('says Deploying on a blocked button while a deploy runs', async () => {
    client.getRelayServer.mockResolvedValue({ ...confirmed, job: deployJob(['running']) });
    renderSetting();
    const button = await screen.findByRole('button', { name: 'Deploying…' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Deploy' })).toBeNull();
  });

  it('shows the steps of a deploy that is already running', async () => {
    client.getRelayServer.mockResolvedValue({ ...confirmed, job: deployJob(['running']) });
    client.getRelayJob.mockReturnValue(new Promise(() => undefined));
    render(<Harness remote={notConnected} onStatus={vi.fn()} onChange={vi.fn()} />);
    expect(await screen.findByRole('list', { name: 'Deploy steps' })).toBeDefined();
  });

  it('does not call a connected board without SSH settings not set up', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    renderSetting(vi.fn(), connectedRemote);
    expect(await screen.findByText('A relay set up outside this board')).toBeDefined();
    expect(screen.queryByText('No server yet')).toBeNull();
  });

  it('connects to a relay that already runs and forgets the typed secret', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    client.connectRelay.mockResolvedValue(connectedRemote);
    const onStatus = vi.fn();
    renderSetting(vi.fn(), notConnected, onStatus);
    await chooseOwnServer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Connect to it' }));
    const form = screen.getByRole('form', { name: 'Connect to a relay' });
    const connect = within(form).getByRole('button', { name: 'Connect' });
    expect(connect.hasAttribute('disabled')).toBe(true);
    await user.type(within(form).getByLabelText('Relay address'), 'relay.example.com');
    const secret = within(form).getByLabelText('Enrollment secret');
    expect(secret.getAttribute('type')).toBe('password');
    await user.type(secret, 'test-secret');
    await user.click(connect);
    expect(client.connectRelay).toHaveBeenCalledWith('relay.example.com', 'test-secret');
    expect(onStatus).toHaveBeenCalledWith(connectedRemote);
    expect(screen.queryByRole('form', { name: 'Connect to a relay' })).toBeNull();
  });

  it('shows why a relay refused the board and keeps the form open', async () => {
    client.getRelayServer.mockResolvedValue(empty);
    client.connectRelay.mockRejectedValue(new Error('The relay refused the enrollment secret'));
    renderSetting();
    await chooseOwnServer();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Connect to it' }));
    await user.type(screen.getByLabelText('Relay address'), 'relay.example.com');
    await user.type(screen.getByLabelText('Enrollment secret'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The relay refused the enrollment secret',
    );
    expect(screen.getByRole('form', { name: 'Connect to a relay' })).toBeDefined();
  });

  it('keeps the address and the domain together, apart from the SSH access', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    renderSetting(vi.fn(), connectedRemote);
    const address = within(await screen.findByRole('group', { name: 'Address' }));
    const access = within(screen.getByRole('group', { name: 'SSH access' }));
    for (const name of ['Server address', 'Domain']) address.getByLabelText(name);
    for (const name of ['SSH user', 'SSH port', 'SSH key']) access.getByLabelText(name);
  });

  it('warns that paired devices need a new link only when the board address changes', async () => {
    client.getRelayServer.mockResolvedValue(confirmed);
    renderSetting(vi.fn(), connectedRemote);
    const user = userEvent.setup();
    await screen.findByLabelText('Domain');
    expect(screen.queryByText(/give each one a new link/)).toBeNull();
    const domain = screen.getByLabelText('Domain');
    await user.clear(domain);
    await user.type(domain, 'new.example.com');
    expect(screen.getByText(/give each one a new link/)).toBeDefined();
  });
});
