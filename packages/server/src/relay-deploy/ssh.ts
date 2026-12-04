import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

export const sshConnectTimeoutSeconds = 15;

export interface SshTarget {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly keyPath: string | null;
  readonly hostKeyType: string;
  readonly knownHostsFile: string;
}

export interface ScannedHostKey {
  readonly type: string;
  readonly key: string;
  readonly fingerprint: string;
}

export type OutputStream = 'stdout' | 'stderr';

export interface ToolResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ToolRun {
  readonly env: NodeJS.ProcessEnv;
  readonly input?: string | Buffer | Readable;
  readonly onOutput?: (text: string, stream: OutputStream) => void;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export class HostKeyChanged extends Error {
  constructor() {
    super(
      "The server's host key is not the one you confirmed. Someone may be intercepting the connection, or the server was reinstalled. Nothing was run on it. Fetch and confirm its key again only if you know why it changed.",
    );
    this.name = new.target.name;
  }
}

const hostKeyPreference = [
  'ssh-ed25519',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'ssh-rsa',
];

const hostKeyAlgorithmsOf: Readonly<Record<string, string>> = {
  'ssh-rsa': 'rsa-sha2-512,rsa-sha2-256',
};

export function sshArgs(target: SshTarget, remoteCommand: string): string[] {
  return [
    '-F',
    'none',
    '-o',
    'BatchMode=yes',
    '-o',
    `ConnectTimeout=${String(sshConnectTimeoutSeconds)}`,
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=4',
    '-o',
    `UserKnownHostsFile=${target.knownHostsFile}`,
    '-o',
    'GlobalKnownHostsFile=/dev/null',
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    'CheckHostIP=no',
    '-o',
    'UpdateHostKeys=no',
    '-o',
    `HostKeyAlgorithms=${hostKeyAlgorithmsOf[target.hostKeyType] ?? target.hostKeyType}`,
    ...(target.keyPath === null ? [] : ['-i', target.keyPath, '-o', 'IdentitiesOnly=yes']),
    '-p',
    String(target.port),
    '-l',
    target.user,
    '--',
    target.host,
    remoteCommand,
  ];
}

export async function runSsh(
  target: SshTarget,
  remoteCommand: string,
  run: ToolRun,
): Promise<ToolResult> {
  const result = await runTool('ssh', sshArgs(target, remoteCommand), run);
  if (result.code === 255 && hostKeyRefused(result.stderr)) throw new HostKeyChanged();
  return result;
}

export async function scanHostKey(
  host: string,
  port: number,
  env: NodeJS.ProcessEnv,
): Promise<ScannedHostKey> {
  const result = await runTool(
    'ssh-keyscan',
    [
      '-T',
      String(sshConnectTimeoutSeconds),
      '-p',
      String(port),
      '-t',
      'ed25519,ecdsa,rsa',
      '--',
      host,
    ],
    { env, timeoutMs: (sshConnectTimeoutSeconds + 5) * 1000 },
  );
  const keys = result.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields.length >= 3 && !(fields[0] ?? '').startsWith('#'))
    .map(([, type = '', key = '']) => ({ type, key }))
    .filter(({ key }) => /^[A-Za-z0-9+/]+={0,2}$/.test(key));
  const chosen = hostKeyPreference
    .map((type) => keys.find((found) => found.type === type))
    .find((found) => found !== undefined);
  if (chosen === undefined) {
    const reason = result.stderr.trim().split('\n').at(-1) ?? '';
    throw new Error(`Could not read the host key of ${host}${reason === '' ? '' : `: ${reason}`}`);
  }
  return { ...chosen, fingerprint: fingerprintOf(chosen.key) };
}

export function fingerprintOf(base64Key: string): string {
  const digest = createHash('sha256').update(Buffer.from(base64Key, 'base64')).digest('base64');
  return `SHA256:${digest.replace(/=+$/, '')}`;
}

function hostKeyRefused(stderr: string): boolean {
  return (
    stderr.includes('REMOTE HOST IDENTIFICATION HAS CHANGED') ||
    stderr.includes('Host key verification failed')
  );
}

export const killAfterStopMs = 5000;

export function runTool(
  command: string,
  args: readonly string[],
  run: ToolRun,
): Promise<ToolResult> {
  return new Promise((resolve, reject) => {
    const signal = run.signal;
    const input = run.input;
    if (signal?.aborted === true) {
      if (input instanceof Readable) input.destroy();
      reject(abortReasonOf(signal));
      return;
    }
    const child = spawn(command, args, { env: run.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let killer: NodeJS.Timeout | undefined;
    const stop = () => {
      child.kill('SIGTERM');
      killer = setTimeout(() => {
        child.kill('SIGKILL');
      }, killAfterStopMs);
    };
    const timer = run.timeoutMs === undefined ? undefined : setTimeout(stop, run.timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    const settle = () => {
      clearTimeout(timer);
      clearTimeout(killer);
      signal?.removeEventListener('abort', stop);
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (text: string) => {
      stdout += text;
      run.onOutput?.(text, 'stdout');
    });
    child.stderr.on('data', (text: string) => {
      stderr += text;
      run.onOutput?.(text, 'stderr');
    });
    child.stdin.on('error', () => undefined);
    child.once('error', (error) => {
      settle();
      reject(error);
    });
    child.once('close', (code) => {
      settle();
      if (signal?.aborted === true) reject(abortReasonOf(signal));
      else resolve({ code, stdout, stderr });
    });
    if (input === undefined) child.stdin.end();
    else if (typeof input === 'string' || Buffer.isBuffer(input)) child.stdin.end(input);
    else {
      input.once('error', () => {
        child.stdin.destroy();
      });
      input.pipe(child.stdin);
    }
  });
}

function abortReasonOf(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error('Cancelled');
}
