import { resolve4, resolve6 } from 'node:dns/promises';
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forgetRemoteConfig, readRemoteConfig, writeRemoteConfig } from '@tracker/core';
import type {
  HostKeyOffer,
  HostKeyView,
  RelayJob,
  RelayServerView,
  ServerCheck,
  SshKeyList,
} from '@tracker/core/types';
import { HttpError, type JsonObject } from '../http-json.ts';
import { enrollBoard } from '../relay-enrollment.ts';
import { createJobRecord, type JobRecord } from './relay-job.ts';
import { boardKeyStanding } from './relay-key-check.ts';
import { packRelay, relayBuildVersion } from './relay-package.ts';
import {
  checkScript,
  deploySteps,
  installScript,
  readSecretCommand,
  releaseNameOf,
  removeSteps,
  runRemoteScriptCommand,
  uninstallScript,
  uploadCommand,
} from './remote-scripts.ts';
import { isDomainName, isServerAddress, isSshUser } from './server-fields.ts';
import {
  defaultSshPort,
  isSshPort,
  knownHostsPath,
  readServerSettings,
  type StoredRelayServer,
  writeKnownHosts,
  writeServerSettings,
} from './server-settings.ts';
import { HostKeyChanged, runSsh, type SshTarget, scanHostKey, type ToolResult } from './ssh.ts';
import { listSshKeys, sshKeysIn } from './ssh-keys.ts';

export type DomainResolver = (name: string) => Promise<readonly string[]>;

export interface RelayServerOptions {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  readonly userHome: string;
  readonly resolveDomain?: DomainResolver;
  readonly relayUrlOf?: (domain: string) => string;
}

export interface RelayServer {
  readonly view: () => Promise<RelayServerView>;
  readonly keys: () => SshKeyList;
  readonly save: (body: JsonObject) => Promise<RelayServerView>;
  readonly fetchHostKey: () => Promise<HostKeyOffer>;
  readonly confirmHostKey: (fingerprint: unknown) => Promise<HostKeyView>;
  readonly check: () => Promise<readonly ServerCheck[]>;
  readonly deploy: () => RelayJob;
  readonly remove: (purgeCertificate: unknown) => RelayJob;
  readonly job: () => RelayJob | null;
  readonly cancel: () => RelayJob | null;
  readonly stop: () => Promise<void>;
}

export const enrollStep = 'Enroll';
const healthWaitMs = 3000;
const sshCheckTimeoutMs = 60_000;

const checkNames: Readonly<Record<string, string>> = {
  programs: 'Programs the install needs',
  architecture: 'x86_64 server',
  'nginx-sites': 'nginx sites-available and sites-enabled',
  'domain-free': 'No other nginx site serves the domain',
  root: 'Root on the server',
};

export const dnsCheckName = 'Domain points at the server';
export const loginCheckName = 'SSH login';

export function createRelayServer(options: RelayServerOptions): RelayServer {
  const resolveDomain = options.resolveDomain ?? resolveAddresses;
  const relayUrlOf = options.relayUrlOf ?? ((domain: string) => `https://${domain}`);
  const aborts = new AbortController();
  let record: JobRecord | null = null;
  let jobAborts: AbortController | null = null;
  let settled = true;
  let running: Promise<void> = Promise.resolve();

  const stored = () => readServerSettings(options.home);

  const requireSettings = (): StoredRelayServer => {
    const settings = stored();
    if (settings === null) throw new HttpError(409, 'Save the server settings first');
    return settings;
  };

  const refuseWhileBusy = () => {
    if (record?.isRunning() === true) {
      throw new HttpError(409, 'The server is busy with another deploy or removal');
    }
    if (!settled) {
      throw new HttpError(409, 'The cancelled job is still stopping; try again in a moment');
    }
  };

  const requireTarget = (): { settings: StoredRelayServer; target: SshTarget } => {
    const settings = requireSettings();
    if (settings.hostKey === null) {
      throw new HttpError(409, "Confirm the server's host key first");
    }
    writeKnownHosts(options.home, settings);
    return {
      settings,
      target: {
        host: settings.host,
        port: settings.port,
        user: settings.user,
        keyPath: settings.keyPath,
        hostKeyType: settings.hostKey.type,
        knownHostsFile: knownHostsPath(options.home),
      },
    };
  };

  const sshRun = { env: options.env, signal: aborts.signal };

  const view = async (): Promise<RelayServerView> => {
    const settings = stored();
    const relayUrl = settings === null ? null : relayUrlOf(settings.domain);
    return {
      settings:
        settings === null
          ? null
          : {
              host: settings.host,
              port: settings.port,
              user: settings.user,
              domain: settings.domain,
              keyPath: settings.keyPath,
            },
      hostKey:
        settings?.hostKey === null || settings === null ? null : hostKeyViewOf(settings.hostKey),
      relayUrl,
      ...(relayUrl === null ? unreachable : await deployedRelayAt(relayUrl)),
      boardRelayVersion: relayBuildVersion(),
      job: record?.view() ?? null,
    };
  };

  const startJob = (
    kind: 'deploy' | 'remove',
    steps: readonly string[],
    work: (job: JobRecord, signal: AbortSignal) => Promise<void>,
  ): RelayJob => {
    refuseWhileBusy();
    const job = createJobRecord(kind, steps);
    const ownAborts = new AbortController();
    record = job;
    jobAborts = ownAborts;
    settled = false;
    running = work(job, AbortSignal.any([aborts.signal, ownAborts.signal]))
      .catch((error: unknown) => {
        job.fail(messageOf(error));
      })
      .finally(() => {
        settled = true;
      });
    return job.view();
  };

  const runDeploy = async (
    job: JobRecord,
    settings: StoredRelayServer,
    target: SshTarget,
    signal: AbortSignal,
  ) => {
    const sshRun = { env: options.env, signal };
    const relayUrl = relayUrlOf(settings.domain);
    job.begin('Upload');
    const folder = mkdtempSync(join(tmpdir(), 'tabline-relay-upload-'));
    try {
      const tarball = join(folder, 'relay.tgz');
      const { sha256 } = await packRelay(tarball);
      signal.throwIfAborted();
      const packed = createReadStream(tarball);
      packed.on('error', () => undefined);
      const upload = await runSsh(target, uploadCommand, {
        ...sshRun,
        input: packed,
        onOutput: job.write,
      });
      job.flush();
      if (upload.code !== 0) {
        job.fail(`could not upload the relay (ssh exited with ${String(upload.code)})`);
        return;
      }
      const script = installScript({
        domain: settings.domain,
        release: releaseNameOf(sha256, new Date()),
        announceSecret: false,
      });
      const install = await runSsh(target, runRemoteScriptCommand, {
        ...sshRun,
        input: script,
        onOutput: job.write,
      });
      job.flush();
      if (install.code !== 0 || !job.sawDone() || job.reportedFailure()) {
        job.fail(`the install stopped (exit status ${String(install.code)})`);
        return;
      }
      job.begin(enrollStep);
      await enrollWithDeployedRelay(target, relayUrl, signal);
      job.finish();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  const enrollWithDeployedRelay = async (
    target: SshTarget,
    relayUrl: string,
    signal: AbortSignal,
  ) => {
    const existing = readRemoteConfig(options.home);
    if (
      existing?.relayUrl === relayUrl &&
      (await boardKeyStanding(relayUrl, existing.privateKey, signal)) !== 'unknown'
    ) {
      signal.throwIfAborted();
      if (!existing.enabled) writeRemoteConfig(options.home, { ...existing, enabled: true });
      return;
    }
    signal.throwIfAborted();
    const read = await runSsh(target, readSecretCommand, {
      env: options.env,
      signal,
      timeoutMs: sshCheckTimeoutMs,
    });
    const secret = read.stdout.trim();
    if (read.code !== 0 || secret === '') {
      throw new Error('Could not read the enrollment secret on the server');
    }
    const { config } = await enrollBoard(relayUrl, secret, signal);
    signal.throwIfAborted();
    writeRemoteConfig(options.home, config);
  };

  const runRemove = async (
    job: JobRecord,
    settings: StoredRelayServer,
    target: SshTarget,
    purge: boolean,
    signal: AbortSignal,
  ) => {
    const removal = await runSsh(target, runRemoteScriptCommand, {
      env: options.env,
      signal,
      input: uninstallScript({ purge }),
      onOutput: job.write,
    });
    job.flush();
    if (removal.code !== 0 || !job.sawDone() || job.reportedFailure()) {
      job.fail(`the removal stopped (exit status ${String(removal.code)})`);
      return;
    }
    const existing = readRemoteConfig(options.home);
    if (existing?.relayUrl === relayUrlOf(settings.domain)) {
      if (purge) forgetRemoteConfig(options.home);
      else writeRemoteConfig(options.home, { ...existing, enabled: false });
    }
    job.finish();
  };

  const check = async (): Promise<ServerCheck[]> => {
    const settings = requireSettings();
    const dns = await checkDomain(settings, resolveDomain);
    if (settings.hostKey === null) {
      return [
        dns,
        { name: loginCheckName, ok: false, reason: "Confirm the server's host key first" },
      ];
    }
    const { target } = requireTarget();
    let result: ToolResult;
    try {
      result = await runSsh(target, runRemoteScriptCommand, {
        ...sshRun,
        input: checkScript({ domain: settings.domain }),
        timeoutMs: sshCheckTimeoutMs,
      });
    } catch (error) {
      return [dns, { name: loginCheckName, ok: false, reason: messageOf(error) }];
    }
    const reports = [...result.stdout.matchAll(/^::check ([\w-]+) (pass|fail) (.*)$/gm)];
    if (reports.length === 0) {
      return [
        dns,
        {
          name: loginCheckName,
          ok: false,
          reason: lastLineOf(result.stderr) ?? `ssh exited with ${String(result.code)}`,
        },
      ];
    }
    return [
      dns,
      { name: loginCheckName, ok: true, reason: `Logged in as ${settings.user}` },
      ...reports.map(([, id = '', outcome, reason = '']) => ({
        name: checkNames[id] ?? id,
        ok: outcome === 'pass',
        reason,
      })),
    ];
  };

  return {
    view,
    keys: () => listSshKeys(options.userHome, options.env),
    save: async (body) => {
      refuseWhileBusy();
      const previous = stored();
      const host = requiredField(body, 'host', 'Enter the server address').trim();
      if (!isServerAddress(host)) {
        throw new HttpError(400, `${host} is not a host name or an IP address`);
      }
      const typedUser =
        body['user'] === undefined ? 'root' : requiredField(body, 'user', 'Enter the SSH user');
      const user = typedUser.trim() === '' ? 'root' : typedUser.trim();
      if (!isSshUser(user)) throw new HttpError(400, `${user} is not a valid SSH user name`);
      const domain = requiredField(body, 'domain', 'Enter the domain').trim().toLowerCase();
      if (!isDomainName(domain)) throw new HttpError(400, `${domain} is not a domain name`);
      const keyPath = body['keyPath'] ?? null;
      if (
        keyPath !== null &&
        (typeof keyPath !== 'string' ||
          !sshKeysIn(options.userHome).some((key) => key.path === keyPath))
      ) {
        throw new HttpError(400, 'Choose one of the SSH keys in ~/.ssh, or ssh-agent');
      }
      const port = body['port'] ?? defaultSshPort;
      if (!isSshPort(port)) {
        throw new HttpError(400, 'The SSH port must be a whole number from 1 to 65535');
      }
      const sameHost =
        previous !== null &&
        previous.host.toLowerCase() === host.toLowerCase() &&
        previous.port === port;
      writeServerSettings(options.home, {
        host,
        port,
        user,
        domain,
        keyPath,
        hostKey: sameHost ? previous.hostKey : null,
      });
      return view();
    },
    fetchHostKey: async () => {
      refuseWhileBusy();
      const settings = requireSettings();
      const scanned = await scanOrExplain(settings, options.env);
      return {
        type: scanned.type,
        fingerprint: scanned.fingerprint,
        previous: settings.hostKey === null ? null : hostKeyViewOf(settings.hostKey),
      };
    },
    confirmHostKey: async (fingerprint) => {
      if (typeof fingerprint !== 'string' || fingerprint === '') {
        throw new HttpError(400, 'fingerprint must be the fingerprint you were shown');
      }
      refuseWhileBusy();
      const settings = requireSettings();
      const scanned = await scanOrExplain(settings, options.env);
      if (scanned.fingerprint !== fingerprint) {
        throw new HttpError(
          409,
          "The server's host key changed since you fetched it. Fetch it again and compare it before you confirm.",
        );
      }
      const hostKey = { type: scanned.type, fingerprint: scanned.fingerprint, key: scanned.key };
      writeServerSettings(options.home, { ...settings, hostKey });
      return hostKeyViewOf(hostKey);
    },
    check,
    deploy: () => {
      const { settings, target } = requireTarget();
      return startJob('deploy', [...deploySteps, enrollStep], (job, signal) =>
        runDeploy(job, settings, target, signal),
      );
    },
    remove: (purgeCertificate) => {
      if (purgeCertificate !== undefined && typeof purgeCertificate !== 'boolean') {
        throw new HttpError(400, 'purgeCertificate must be true or false');
      }
      const { settings, target } = requireTarget();
      return startJob('remove', removeSteps, (job, signal) =>
        runRemove(job, settings, target, purgeCertificate === true, signal),
      );
    },
    job: () => record?.view() ?? null,
    cancel: () => {
      if (record === null) return null;
      if (record.isRunning()) {
        record.cancel();
        jobAborts?.abort();
      }
      return record.view();
    },
    stop: async () => {
      aborts.abort();
      await running;
    },
  };
}

async function scanOrExplain(settings: StoredRelayServer, env: NodeJS.ProcessEnv) {
  try {
    return await scanHostKey(settings.host, settings.port, env);
  } catch (error) {
    throw new HttpError(502, messageOf(error));
  }
}

async function checkDomain(
  settings: StoredRelayServer,
  resolveDomain: DomainResolver,
): Promise<ServerCheck> {
  const domainAddresses = await resolveDomain(settings.domain).catch(() => []);
  if (domainAddresses.length === 0) {
    return { name: dnsCheckName, ok: false, reason: `${settings.domain} does not resolve` };
  }
  const serverAddresses =
    isIP(settings.host) === 0
      ? await resolveDomain(settings.host).catch(() => [])
      : [settings.host];
  const points = domainAddresses.some((address) => serverAddresses.includes(address));
  return {
    name: dnsCheckName,
    ok: points,
    reason: points
      ? `${settings.domain} resolves to ${domainAddresses.join(', ')}`
      : `${settings.domain} resolves to ${domainAddresses.join(', ')}, not to ${settings.host}`,
  };
}

async function resolveAddresses(name: string): Promise<readonly string[]> {
  const found = await Promise.allSettled([resolve4(name), resolve6(name)]);
  return found.flatMap((outcome) => (outcome.status === 'fulfilled' ? outcome.value : []));
}

interface DeployedRelay {
  readonly relayReachable: boolean;
  readonly deployedVersion: string | null;
}

const unreachable: DeployedRelay = { relayReachable: false, deployedVersion: null };

async function deployedRelayAt(relayUrl: string): Promise<DeployedRelay> {
  try {
    const response = await fetch(new URL('/_relay/health', relayUrl), {
      signal: AbortSignal.timeout(healthWaitMs),
    });
    if (!response.ok) return unreachable;
    const health: unknown = await response.json();
    if (typeof health !== 'object' || health === null || !('ok' in health)) return unreachable;
    const version = 'version' in health ? health.version : null;
    return {
      relayReachable: true,
      deployedVersion: typeof version === 'string' ? version : null,
    };
  } catch {
    return unreachable;
  }
}

function hostKeyViewOf(hostKey: HostKeyView): HostKeyView {
  return { type: hostKey.type, fingerprint: hostKey.fingerprint };
}

function requiredField(body: JsonObject, name: string, missing: string): string {
  const value = body[name];
  if (typeof value !== 'string' || value.trim() === '') throw new HttpError(400, missing);
  return value;
}

function lastLineOf(text: string): string | null {
  const lines = text.trim().split('\n');
  const last = lines.at(-1)?.trim();
  return last === undefined || last === '' ? null : last;
}

export function messageOf(error: unknown): string {
  if (error instanceof HostKeyChanged) return error.message;
  return error instanceof Error ? error.message : String(error);
}
