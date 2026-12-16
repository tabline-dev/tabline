import {
  cancelledJobError,
  type RelayJob,
  type RelayServerView,
  type RemoteView,
  type SessionState,
  type TelegramStatus,
} from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import {
  accessHealthOf,
  accessSetupOf,
  checkingHealth,
  serverHealthOf,
  serverSetupOf,
  sessionBotStateOf,
  telegramHealthOf,
  telegramSetupOf,
  withServerHealth,
} from '../src/workbench/remote-status.ts';

const unset: RemoteView = {
  configured: false,
  enabled: false,
  relayUrl: null,
  tunnel: 'off',
  lastError: null,
  viewer: 'local',
};

const connected: RemoteView = {
  ...unset,
  configured: true,
  enabled: true,
  relayUrl: 'https://relay.example',
  tunnel: 'connected',
};

const boardVersion = '1.4.0';

const noServer: RelayServerView = {
  settings: null,
  hostKey: null,
  relayUrl: null,
  relayReachable: false,
  deployedVersion: null,
  boardRelayVersion: boardVersion,
  job: null,
};

const savedServer: RelayServerView = {
  ...noServer,
  settings: {
    host: '203.0.113.5',
    port: 22,
    user: 'root',
    domain: 'relay.example',
    keyPath: null,
  },
  relayUrl: 'https://relay.example',
};

const confirmedServer: RelayServerView = {
  ...savedServer,
  hostKey: { type: 'ssh-ed25519', fingerprint: 'SHA256:key' },
};

const runningRelay: RelayServerView = {
  ...confirmedServer,
  relayReachable: true,
  deployedVersion: boardVersion,
};

function job(kind: RelayJob['kind'], state: RelayJob['state'], error: string | null): RelayJob {
  return {
    kind,
    state,
    error,
    steps: [
      { name: 'Upload', state: 'done', output: '' },
      {
        name: 'Node',
        state: state === 'failed' ? 'failed' : state === 'running' ? 'running' : 'done',
        output: '',
      },
      { name: 'Relay', state: state === 'done' ? 'done' : 'pending', output: '' },
    ],
  };
}

const signedOut: TelegramStatus = {
  state: 'signed-out',
  account: null,
  prerequisites: { plugin: true, bun: true },
  viewer: 'local',
  sessionBots: [],
};

const signedIn: TelegramStatus = {
  ...signedOut,
  state: 'signed-in',
  account: { userId: '1', username: 'ada', phone: null },
};

const bot = (sessionState: SessionState, number: number) => ({
  sessionId: `session-${String(number)}`,
  sessionTitle: null,
  username: `trk_${String(number)}_bot`,
  sessionState,
});

const stepStates = (steps: readonly { readonly state: string }[] | null) =>
  steps?.map((step) => step.state) ?? null;

describe('the Remote access status', () => {
  it('is being checked until the board answers', () => {
    expect(accessHealthOf(null, null)).toEqual(checkingHealth);
  });

  it('is not set up while no relay is configured', () => {
    expect(accessHealthOf(unset, null)).toEqual({
      tone: 'off',
      word: 'Not set up',
      fact: 'This board opens only on this machine',
    });
  });

  it('is a problem when connecting to a relay failed before it was configured', () => {
    expect(accessHealthOf({ ...unset, lastError: 'The relay refused the code' }, null)).toEqual({
      tone: 'problem',
      word: 'Problem',
      fact: 'The relay refused the code',
    });
  });

  it('is off while the switch is off', () => {
    expect(accessHealthOf({ ...connected, enabled: false, tunnel: 'off' }, 2)).toEqual({
      tone: 'off',
      word: 'Off',
      fact: 'Switched off · relay https://relay.example',
    });
  });

  it('is on with the address and how many devices are paired', () => {
    expect(accessHealthOf(connected, 2)).toEqual({
      tone: 'on',
      word: 'On',
      fact: 'Reachable at https://relay.example · 2 devices paired',
    });
    expect(accessHealthOf(connected, 1).fact).toBe(
      'Reachable at https://relay.example · 1 device paired',
    );
    expect(accessHealthOf(connected, 0).fact).toBe(
      'Reachable at https://relay.example · no device paired yet',
    );
    expect(accessHealthOf(connected, null).fact).toBe('Reachable at https://relay.example');
  });

  it('is connecting while the tunnel opens', () => {
    expect(accessHealthOf({ ...connected, tunnel: 'connecting' }, 0)).toEqual({
      tone: 'pending',
      word: 'Connecting…',
      fact: 'Connecting to https://relay.example',
    });
    expect(accessHealthOf({ ...connected, tunnel: 'reconnecting' }, 0).word).toBe('Connecting…');
  });

  it('is a problem with the reason while the tunnel keeps failing', () => {
    expect(
      accessHealthOf(
        { ...connected, tunnel: 'reconnecting', lastError: 'connect ECONNREFUSED' },
        0,
      ),
    ).toEqual({ tone: 'problem', word: 'Problem', fact: 'connect ECONNREFUSED' });
  });
});

describe('the Remote access setup steps', () => {
  it('starts with running a relay', () => {
    expect(stepStates(accessSetupOf(unset, null))).toEqual(['current', 'later', 'later']);
  });

  it('asks to connect once a relay is configured but the board is not connected', () => {
    const steps = accessSetupOf({ ...connected, enabled: false, tunnel: 'off' }, 0);
    expect(steps?.map((step) => step.id)).toEqual(['relay', 'connect', 'device']);
    expect(stepStates(steps)).toEqual(['done', 'current', 'later']);
  });

  it('keeps a step done that was done before the current one', () => {
    expect(stepStates(accessSetupOf({ ...connected, tunnel: 'reconnecting' }, 1))).toEqual([
      'done',
      'current',
      'done',
    ]);
  });

  it('asks for nothing while remote access is on', () => {
    expect(accessSetupOf(connected, 0)).toBeNull();
  });
});

describe('the own server status', () => {
  it('is being checked until the server view loads', () => {
    expect(serverHealthOf(null)).toEqual(checkingHealth);
  });

  it('is not set up without a server', () => {
    expect(serverHealthOf(noServer)).toEqual({
      tone: 'off',
      word: 'Not set up',
      fact: 'No server yet',
    });
  });

  it('is not set up until the host key is confirmed and the relay answers', () => {
    expect(serverHealthOf(savedServer).fact).toBe(
      'The host key of 203.0.113.5 is not confirmed yet',
    );
    expect(serverHealthOf(confirmedServer)).toEqual({
      tone: 'off',
      word: 'Not set up',
      fact: 'No relay answers at https://relay.example yet',
    });
  });

  it('is on with the relay version and the server', () => {
    expect(serverHealthOf(runningRelay)).toEqual({
      tone: 'on',
      word: 'On',
      fact: 'Relay 1.4.0 running on 203.0.113.5',
    });
  });

  it('needs an update when the relay differs from the board', () => {
    expect(serverHealthOf({ ...runningRelay, deployedVersion: '1.3.0' })).toEqual({
      tone: 'problem',
      word: 'Update needed',
      fact: 'Relay 1.3.0 on 203.0.113.5 · this board needs 1.4.0',
    });
    expect(serverHealthOf({ ...runningRelay, deployedVersion: null }).fact).toBe(
      'Relay of unknown version on 203.0.113.5 · this board needs 1.4.0',
    );
  });

  it('follows a running job by its step', () => {
    expect(serverHealthOf({ ...confirmedServer, job: job('deploy', 'running', null) })).toEqual({
      tone: 'pending',
      word: 'Deploying…',
      fact: 'Step 2 of 3: Node',
    });
    expect(serverHealthOf({ ...runningRelay, job: job('remove', 'running', null) }).word).toBe(
      'Removing…',
    );
  });

  it('is a problem naming the step a job failed at', () => {
    expect(
      serverHealthOf({ ...confirmedServer, job: job('deploy', 'failed', 'Node: line 40 failed') }),
    ).toEqual({ tone: 'problem', word: 'Problem', fact: 'Deploy failed at Node' });
    expect(
      serverHealthOf({ ...confirmedServer, job: job('remove', 'failed', 'ssh failed') }).fact,
    ).toBe('Removal failed at Node');
  });

  it('is no problem when the user cancelled the job', () => {
    expect(
      serverHealthOf({ ...runningRelay, job: job('deploy', 'failed', cancelledJobError) }),
    ).toEqual({ tone: 'on', word: 'On', fact: 'Relay 1.4.0 running on 203.0.113.5' });
    expect(
      serverHealthOf({ ...confirmedServer, job: job('deploy', 'failed', cancelledJobError) }).word,
    ).toBe('Not set up');
  });

  it('leaves a failed job behind once the relay answers again', () => {
    expect(
      serverHealthOf({ ...runningRelay, job: job('deploy', 'failed', 'Node: line 40 failed') }),
    ).toEqual({ tone: 'on', word: 'On', fact: 'Relay 1.4.0 running on 203.0.113.5' });
  });

  it('is on and asks for the host key when a relay answers before it is confirmed', () => {
    expect(
      serverHealthOf({ ...savedServer, relayReachable: true, deployedVersion: '1.4.0' }),
    ).toEqual({
      tone: 'on',
      word: 'On',
      fact: 'A relay answers at https://relay.example · confirm the host key of 203.0.113.5 to manage it here',
    });
    expect(
      stepStates(serverSetupOf({ ...savedServer, relayReachable: true, deployedVersion: '1.4.0' })),
    ).toEqual(['done', 'current', 'done']);
  });

  it('is a problem with the reason when the server view cannot be loaded', () => {
    expect(serverHealthOf(null, null, 'The server answered 500')).toEqual({
      tone: 'problem',
      word: 'Problem',
      fact: 'Could not load the status: The server answered 500. Trying again…',
    });
  });

  it('takes the job given apart from the view, which follows it live', () => {
    expect(serverHealthOf(confirmedServer, job('deploy', 'running', null)).word).toBe('Deploying…');
  });
});

describe('the own server setup steps', () => {
  it('walks from the server address over the host key to the deploy', () => {
    expect(serverSetupOf(noServer)?.map((step) => step.id)).toEqual([
      'server',
      'host-key',
      'deploy',
    ]);
    expect(stepStates(serverSetupOf(noServer))).toEqual(['current', 'later', 'later']);
    expect(stepStates(serverSetupOf(savedServer))).toEqual(['done', 'current', 'later']);
    expect(stepStates(serverSetupOf(confirmedServer))).toEqual(['done', 'done', 'current']);
  });

  it('asks for nothing once the relay answers', () => {
    expect(serverSetupOf(runningRelay)).toBeNull();
    expect(serverSetupOf({ ...runningRelay, deployedVersion: '1.3.0' })).toBeNull();
  });
});

describe('the Telegram status', () => {
  it('is being checked until the status loads', () => {
    expect(telegramHealthOf(null)).toEqual(checkingHealth);
  });

  it('is not set up while signed out', () => {
    expect(telegramHealthOf(signedOut)).toEqual({
      tone: 'off',
      word: 'Not set up',
      fact: 'Not signed in to Telegram',
    });
  });

  it('is signing in while Telegram waits for the code or the password', () => {
    expect(telegramHealthOf({ ...signedOut, state: 'awaiting-code' })).toEqual({
      tone: 'pending',
      word: 'Signing in…',
      fact: 'Telegram sent a login code to your Telegram app',
    });
    expect(telegramHealthOf({ ...signedOut, state: 'awaiting-password' }).fact).toBe(
      'Telegram waits for the two-step password',
    );
  });

  it('is a problem when Telegram signed the board out', () => {
    expect(telegramHealthOf({ ...signedIn, state: 'session-expired' })).toEqual({
      tone: 'problem',
      word: 'Problem',
      fact: 'Telegram signed this board out',
    });
  });

  it('is on with the account and how many session bots run', () => {
    expect(
      telegramHealthOf({
        ...signedIn,
        sessionBots: [bot('working', 1), bot('idle', 2), bot('ended', 3), bot('paused', 4)],
      }),
    ).toEqual({ tone: 'on', word: 'On', fact: 'Signed in as @ada · 2 session bots running' });
    expect(telegramHealthOf({ ...signedIn, sessionBots: [bot('asking', 1)] }).fact).toBe(
      'Signed in as @ada · 1 session bot running',
    );
    expect(telegramHealthOf(signedIn).fact).toBe('Signed in as @ada · no session bot running');
    expect(
      telegramHealthOf({ ...signedIn, account: { userId: '42', username: null, phone: null } })
        .fact,
    ).toBe('Signed in as user 42 · no session bot running');
  });

  it('is a problem while signed in without what the bots need', () => {
    expect(telegramHealthOf({ ...signedIn, prerequisites: { plugin: false, bun: false } })).toEqual(
      {
        tone: 'problem',
        word: 'Problem',
        fact: 'Signed in as @ada · the Telegram plugin and Bun are missing',
      },
    );
    expect(
      telegramHealthOf({ ...signedIn, prerequisites: { plugin: true, bun: false } }).fact,
    ).toBe('Signed in as @ada · Bun is missing');
  });
});

describe('the Telegram setup steps', () => {
  it('starts with signing in and lists what the bots need after it', () => {
    const steps = telegramSetupOf({ ...signedOut, prerequisites: { plugin: false, bun: true } });
    expect(steps?.map((step) => step.id)).toEqual(['sign-in', 'plugin', 'bun']);
    expect(stepStates(steps)).toEqual(['current', 'later', 'done']);
  });

  it('keeps signing in current while Telegram waits or signed the board out', () => {
    expect(stepStates(telegramSetupOf({ ...signedOut, state: 'awaiting-code' }))).toEqual([
      'current',
      'done',
      'done',
    ]);
    expect(stepStates(telegramSetupOf({ ...signedIn, state: 'session-expired' }))).toEqual([
      'current',
      'done',
      'done',
    ]);
  });

  it('asks for a missing prerequisite once signed in', () => {
    expect(
      stepStates(telegramSetupOf({ ...signedIn, prerequisites: { plugin: false, bun: false } })),
    ).toEqual(['done', 'current', 'later']);
  });

  it('asks for nothing once signed in with everything installed', () => {
    expect(telegramSetupOf(signedIn)).toBeNull();
  });
});

describe('a status that could not be loaded', () => {
  it('is a problem with the reason for remote access and Telegram', () => {
    expect(accessHealthOf(null, null, 'connect ECONNREFUSED')).toEqual({
      tone: 'problem',
      word: 'Problem',
      fact: 'Could not load the status: connect ECONNREFUSED. Trying again…',
    });
    expect(telegramHealthOf(null, 'The server answered 500').tone).toBe('problem');
  });

  it('prefers a loaded status over a later failed refresh', () => {
    expect(telegramHealthOf(signedOut, 'The server answered 500').word).toBe('Not set up');
  });
});

describe('the state of a session bot', () => {
  it('runs while its session is live, pauses with it and stops when it ends', () => {
    expect(
      (['working', 'asking', 'done', 'idle', 'paused', 'ended'] as const).map((state) =>
        sessionBotStateOf(bot(state, 1)),
      ),
    ).toEqual(['running', 'running', 'running', 'running', 'paused', 'stopped']);
  });
});

describe('remote access together with its server', () => {
  const on = { tone: 'on', word: 'On', fact: 'Reachable' } as const;
  const off = { tone: 'off', word: 'Off', fact: 'Switched off' } as const;
  const notSetUp = { tone: 'off', word: 'Not set up', fact: 'Only here' } as const;
  const updateNeeded = { tone: 'problem', word: 'Update needed', fact: 'Relay 0.0.9' } as const;
  const deploying = { tone: 'pending', word: 'Deploying…', fact: 'Step 2 of 8' } as const;

  it('shows a relay that needs an update while the board is reachable', () => {
    expect(withServerHealth(on, updateNeeded, true)).toBe(updateNeeded);
  });

  it('stays off while switched off, whatever the server needs', () => {
    expect(withServerHealth(off, updateNeeded, true)).toBe(off);
  });

  it('follows the first deploy', () => {
    expect(withServerHealth(notSetUp, deploying, false)).toBe(deploying);
  });

  it('does not wait for the server to load', () => {
    expect(withServerHealth(on, checkingHealth, true)).toBe(on);
    expect(withServerHealth(notSetUp, checkingHealth, false)).toBe(notSetUp);
  });
});
