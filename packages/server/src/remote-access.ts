import {
  RemoteAccessNotSetUp,
  type RemoteConfig,
  readRemoteConfig,
  writeRemoteConfig,
} from '@tracker/core';
import type { RemoteStatus } from '@tracker/core/types';
import { type Backoff, type Connector, startConnector } from './connector.ts';
import type { RemoteAdmission } from './remote-admission.ts';

export interface RemoteAccess {
  readonly status: () => RemoteStatus;
  readonly setEnabled: (enabled: boolean) => RemoteStatus;
  readonly connect: (config: RemoteConfig) => RemoteStatus;
  readonly stop: () => Promise<void>;
}

export interface RemoteAccessOptions {
  readonly home: string;
  readonly boardPort: number;
  readonly boardToken: string;
  readonly tunnelMark: string;
  readonly admitsRemote: RemoteAdmission;
  readonly backoff?: Backoff;
  readonly checkMs?: number;
}

export const defaultRemoteCheckMs = 5000;

interface RunningTunnel {
  readonly connector: Connector;
  readonly config: RemoteConfig;
}

export function createRemoteAccess(options: RemoteAccessOptions): RemoteAccess {
  let running: RunningTunnel | null = null;
  let setupFailure: string | null = null;

  const stopTunnel = () => {
    void running?.connector.stop();
    running = null;
  };

  const startTunnel = (config: RemoteConfig) => {
    try {
      running = {
        config,
        connector: startConnector({
          relayUrl: config.relayUrl,
          privateKey: config.privateKey,
          boardPort: options.boardPort,
          boardToken: options.boardToken,
          tunnelMark: options.tunnelMark,
          admitsRemote: options.admitsRemote,
          ...(options.backoff === undefined ? {} : { backoff: options.backoff }),
        }),
      };
    } catch (error) {
      setupFailure = `Could not start the tunnel: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const reconcile = (): RemoteConfig | null => {
    let config: RemoteConfig | null;
    setupFailure = null;
    try {
      config = readRemoteConfig(options.home);
    } catch (error) {
      config = null;
      setupFailure = error instanceof Error ? error.message : String(error);
    }
    const wanted = config?.enabled === true ? config : null;
    if (running !== null && !sameTunnel(running.config, wanted)) stopTunnel();
    if (wanted !== null && running === null) startTunnel(wanted);
    return config;
  };

  const status = (): RemoteStatus => {
    const config = reconcile();
    const state = running?.connector.state() ?? { tunnel: 'off' as const, lastError: null };
    return {
      configured: config !== null,
      enabled: config?.enabled ?? false,
      relayUrl: config?.relayUrl ?? null,
      tunnel: state.tunnel,
      lastError: state.lastError ?? setupFailure,
    };
  };

  status();
  const checker = setInterval(status, options.checkMs ?? defaultRemoteCheckMs);
  checker.unref();
  return {
    status,
    setEnabled: (enabled) => {
      const config = readRemoteConfig(options.home);
      if (config === null) throw new RemoteAccessNotSetUp();
      writeRemoteConfig(options.home, { ...config, enabled });
      return status();
    },
    connect: (config) => {
      writeRemoteConfig(options.home, config);
      return status();
    },
    stop: async () => {
      clearInterval(checker);
      const stopping = running?.connector.stop();
      running = null;
      await stopping;
    },
  };
}

function sameTunnel(current: RemoteConfig, wanted: RemoteConfig | null): boolean {
  return (
    wanted !== null &&
    current.relayUrl === wanted.relayUrl &&
    current.privateKey === wanted.privateKey
  );
}
