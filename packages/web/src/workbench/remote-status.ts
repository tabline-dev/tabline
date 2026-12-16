import {
  cancelledJobError,
  type RelayJob,
  type RelayServerView,
  type RemoteView,
  type TelegramAccountSummary,
  type TelegramSessionBot,
  type TelegramStatus,
} from '@tracker/core/types';

export type StatusTone = 'on' | 'off' | 'problem' | 'pending';

export interface RemoteHealth {
  readonly tone: StatusTone;
  readonly word: string;
  readonly fact: string;
}

export type SetupStepState = 'done' | 'current' | 'later';

export interface SetupStep<Id extends string> {
  readonly id: Id;
  readonly state: SetupStepState;
}

export const checkingHealth: RemoteHealth = {
  tone: 'pending',
  word: 'Checking…',
  fact: 'Asking the board',
};

function loadedOrChecking(loadError: string | null): RemoteHealth {
  return loadError === null
    ? checkingHealth
    : problem(`Could not load the status: ${loadError}. Trying again…`);
}

function on(fact: string): RemoteHealth {
  return { tone: 'on', word: 'On', fact };
}

function notSetUp(fact: string): RemoteHealth {
  return { tone: 'off', word: 'Not set up', fact };
}

function problem(fact: string, word = 'Problem'): RemoteHealth {
  return { tone: 'problem', word, fact };
}

function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function stepsOf<Id extends string>(
  steps: readonly { readonly id: Id; readonly done: boolean }[],
): SetupStep<Id>[] {
  const currentIndex = steps.findIndex((step) => !step.done);
  return steps.map((step, index) => ({
    id: step.id,
    state: step.done ? 'done' : index === currentIndex ? 'current' : 'later',
  }));
}

function devicesFact(count: number | null): string | null {
  if (count === null) return null;
  if (count === 0) return 'no device paired yet';
  return `${counted(count, 'device', 'devices')} paired`;
}

export function accessHealthOf(
  remote: RemoteView | null,
  deviceCount: number | null,
  loadError: string | null = null,
): RemoteHealth {
  if (remote === null) return loadedOrChecking(loadError);
  if (!remote.configured) {
    return remote.lastError === null
      ? notSetUp('This board opens only on this machine')
      : problem(remote.lastError);
  }
  const relay = remote.relayUrl ?? 'the relay';
  if (!remote.enabled) return { tone: 'off', word: 'Off', fact: `Switched off · relay ${relay}` };
  if (remote.tunnel === 'connected') {
    return on(
      [`Reachable at ${relay}`, devicesFact(deviceCount)]
        .filter((part) => part !== null)
        .join(' · '),
    );
  }
  if (remote.lastError !== null) return problem(remote.lastError);
  return { tone: 'pending', word: 'Connecting…', fact: `Connecting to ${relay}` };
}

export function managedElsewhereHealth(relayUrl: string): RemoteHealth {
  return {
    tone: 'off',
    word: 'Set up elsewhere',
    fact: `This board uses the relay at ${relayUrl}`,
  };
}

export function withServerHealth(
  access: RemoteHealth,
  server: RemoteHealth,
  configured: boolean,
): RemoteHealth {
  if (server.word === checkingHealth.word) return access;
  const settingUp = !configured && access.tone === 'off' && server.tone === 'pending';
  const serverFails = server.tone === 'problem' && (access.tone === 'on' || !configured);
  return settingUp || serverFails ? server : access;
}

export type AccessStepId = 'relay' | 'connect' | 'device';

export function accessSetupOf(
  remote: RemoteView,
  deviceCount: number | null,
): readonly SetupStep<AccessStepId>[] | null {
  if (accessHealthOf(remote, deviceCount).tone === 'on') return null;
  return stepsOf<AccessStepId>([
    { id: 'relay', done: remote.configured },
    { id: 'connect', done: remote.configured && remote.enabled && remote.tunnel === 'connected' },
    { id: 'device', done: (deviceCount ?? 0) > 0 },
  ]);
}

const jobWords: Readonly<
  Record<RelayJob['kind'], { readonly running: string; readonly failed: string }>
> = {
  deploy: { running: 'Deploying…', failed: 'Deploy' },
  remove: { running: 'Removing…', failed: 'Removal' },
};

function jobHealthOf(job: RelayJob, relayReachable: boolean): RemoteHealth | null {
  if (job.state === 'running') {
    const index = job.steps.findIndex(
      (step) => step.state === 'running' || step.state === 'failed',
    );
    const step = job.steps[index];
    return {
      tone: 'pending',
      word: jobWords[job.kind].running,
      fact:
        step === undefined
          ? 'Starting'
          : `Step ${String(index + 1)} of ${String(job.steps.length)}: ${step.name}`,
    };
  }
  if (job.state === 'failed' && job.error !== cancelledJobError && !relayReachable) {
    const failed = job.steps.find((step) => step.state === 'failed');
    return problem(
      failed === undefined
        ? (job.error ?? `${jobWords[job.kind].failed} failed`)
        : `${jobWords[job.kind].failed} failed at ${failed.name}`,
    );
  }
  return null;
}

export function serverHealthOf(
  view: RelayServerView | null,
  job: RelayJob | null = view?.job ?? null,
  loadError: string | null = null,
): RemoteHealth {
  if (view === null) return loadedOrChecking(loadError);
  const fromJob = job === null ? null : jobHealthOf(job, view.relayReachable);
  if (fromJob !== null) return fromJob;
  const { settings } = view;
  if (settings === null) return notSetUp('No server yet');
  if (view.hostKey === null && view.relayReachable) {
    return on(
      `A relay answers at ${view.relayUrl ?? settings.domain} · confirm the host key of ${settings.host} to manage it here`,
    );
  }
  if (view.hostKey === null) {
    return notSetUp(`The host key of ${settings.host} is not confirmed yet`);
  }
  if (!view.relayReachable) {
    return notSetUp(`No relay answers at ${view.relayUrl ?? settings.domain} yet`);
  }
  if (view.deployedVersion !== view.boardRelayVersion) {
    const deployed = view.deployedVersion ?? 'of unknown version';
    return problem(
      `Relay ${deployed} on ${settings.host} · this board needs ${view.boardRelayVersion}`,
      'Update needed',
    );
  }
  return on(`Relay ${view.boardRelayVersion} running on ${settings.host}`);
}

export type ServerStepId = 'server' | 'host-key' | 'deploy';

export function serverSetupOf(view: RelayServerView): readonly SetupStep<ServerStepId>[] | null {
  if (view.relayReachable && view.settings !== null && view.hostKey !== null) return null;
  return stepsOf<ServerStepId>([
    { id: 'server', done: view.settings !== null },
    { id: 'host-key', done: view.settings !== null && view.hostKey !== null },
    { id: 'deploy', done: view.relayReachable },
  ]);
}

export function telegramAccountName(account: TelegramAccountSummary): string {
  return account.username === null ? `user ${account.userId}` : `@${account.username}`;
}

function missingPrerequisites(status: TelegramStatus): string | null {
  const missing = [
    status.prerequisites.plugin ? null : 'the Telegram plugin',
    status.prerequisites.bun ? null : 'Bun',
  ].filter((name) => name !== null);
  if (missing.length === 0) return null;
  return `${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing`;
}

export type SessionBotState = 'running' | 'paused' | 'stopped';

export function sessionBotStateOf(bot: TelegramSessionBot): SessionBotState {
  if (bot.sessionState === 'ended') return 'stopped';
  if (bot.sessionState === 'paused') return 'paused';
  return 'running';
}

export function telegramHealthOf(
  status: TelegramStatus | null,
  loadError: string | null = null,
): RemoteHealth {
  if (status === null) return loadedOrChecking(loadError);
  switch (status.state) {
    case 'signed-out':
      return notSetUp('Not signed in to Telegram');
    case 'awaiting-code':
      return {
        tone: 'pending',
        word: 'Signing in…',
        fact: 'Telegram sent a login code to your Telegram app',
      };
    case 'awaiting-password':
      return {
        tone: 'pending',
        word: 'Signing in…',
        fact: 'Telegram waits for the two-step password',
      };
    case 'session-expired':
      return problem('Telegram signed this board out');
    case 'signed-in': {
      const account =
        status.account === null
          ? 'Signed in'
          : `Signed in as ${telegramAccountName(status.account)}`;
      const missing = missingPrerequisites(status);
      if (missing !== null) return problem(`${account} · ${missing}`);
      const running = status.sessionBots.filter(
        (bot) => sessionBotStateOf(bot) === 'running',
      ).length;
      const bots =
        running === 0
          ? 'no session bot running'
          : `${counted(running, 'session bot', 'session bots')} running`;
      return on(`${account} · ${bots}`);
    }
  }
}

export type TelegramStepId = 'sign-in' | 'plugin' | 'bun';

export function telegramSetupOf(
  status: TelegramStatus,
): readonly SetupStep<TelegramStepId>[] | null {
  const steps = stepsOf<TelegramStepId>([
    { id: 'sign-in', done: status.state === 'signed-in' },
    { id: 'plugin', done: status.prerequisites.plugin },
    { id: 'bun', done: status.prerequisites.bun },
  ]);
  return steps.every((step) => step.state === 'done') ? null : steps;
}
