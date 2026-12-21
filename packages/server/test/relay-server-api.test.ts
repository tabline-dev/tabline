import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { readRemoteConfig, writeRemoteConfig } from '@tracker/core';
import type {
  HostKeyOffer,
  RelayJob,
  RelayServerView,
  ServerCheck,
  SshKeyList,
} from '@tracker/core/types';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import { relayBuildVersion } from '../src/relay-deploy/relay-package.ts';
import { runRemoteScriptCommand, uploadCommand } from '../src/relay-deploy/remote-scripts.ts';
import { fingerprintOf } from '../src/relay-deploy/ssh.ts';
import { enrollBoard } from '../src/relay-enrollment.ts';
import { type FakeSsh, fakeSsh } from './fake-ssh.ts';
import { startTestServer, type TestServer, type TestServerOptions } from './harness.ts';
import { tunnelOf } from './relay-harness.ts';
import { tempFolder } from './temp-folder.ts';

const host = '203.0.113.10';
const domain = 'relay.example.com';
const enrollSecret = 'deploy-secret-0123456789abcdefghijklmnop';

interface Board {
  readonly board: TestServer;
  readonly ssh: FakeSsh;
  readonly userHome: string;
}

function publicKeyBlob(): string {
  const { publicKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const type = Buffer.from('ssh-ed25519');
  const length = (bytes: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(bytes.length);
    return size;
  };
  return Buffer.concat([length(type), type, length(raw), raw]).toString('base64');
}

async function boardWithFakeSsh(
  options: TestServerOptions & { readonly agent?: boolean } = {},
): Promise<Board> {
  const ssh = fakeSsh();
  const userHome = tempFolder('tabline-user-home-');
  const board = await startTestServer({
    ...options,
    env: ssh.env({
      HOME: userHome,
      ...(options.agent === true ? { SSH_AUTH_SOCK: join(userHome, 'agent.sock') } : {}),
    }),
  });
  return { board, ssh, userHome };
}

function sshFolderOf(userHome: string): string {
  const folder = join(userHome, '.ssh');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return folder;
}

async function save(board: TestServer, body: unknown): Promise<RelayServerView> {
  const { status, body: saved } = await board.api('PUT', '/api/remote/server', body);
  expect(status).toBe(200);
  return saved as RelayServerView;
}

async function confirmedServer(setup: Board, keyPath: string | null = null): Promise<string> {
  const key = publicKeyBlob();
  setup.ssh.reply({ tool: 'ssh-keyscan', stdout: `${host} ssh-ed25519 ${key}\n` });
  await save(setup.board, { host, user: 'root', domain, keyPath });
  const offer = (await setup.board.api('POST', '/api/remote/server/host-key')).body as HostKeyOffer;
  const { status } = await setup.board.api('POST', '/api/remote/server/host-key/confirm', {
    fingerprint: offer.fingerprint,
  });
  expect(status).toBe(200);
  return key;
}

const jobProgressWait = { timeout: 10_000, interval: 20 };

async function finishedJob(board: TestServer): Promise<RelayJob> {
  return vi.waitFor(async () => {
    const job = (await board.api('GET', '/api/remote/server/job')).body as RelayJob;
    expect(job.state).not.toBe('running');
    return job;
  }, jobProgressWait);
}

async function freshRelay(): Promise<RunningRelay> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port: 0,
    stateDir: tempFolder('tabline-relay-state-'),
    enrollSecret,
    publicHost: '127.0.0.1',
    version: relayBuildVersion(),
  });
  onTestFinished(() => relay.close());
  return relay;
}

const installOutput = [
  '::step Upload',
  '::step Node',
  'Node is already there',
  '::step Relay',
  '::step Service',
  '::step Site',
  '::step Certificate',
  'Certificate is already there',
  '::step Health',
  `tracker-relay: running at https://${domain}`,
  '::done',
  '',
].join('\n');

function replyToDeploy(ssh: FakeSsh, output = installOutput, code = 0): void {
  ssh.reply({ tool: 'ssh', when: 'cat > /opt/tracker-relay/incoming/relay.tgz' });
  ssh.reply({ tool: 'ssh', when: 'node_version=', stdout: output, code });
  ssh.reply({ tool: 'ssh', when: 'RELAY_ENROLL_SECRET=//p', stdout: `${enrollSecret}\n` });
}

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe('saving the own server settings', () => {
  it('keeps the server, the user root by default and the domain in lower case, for the owner only', async () => {
    const { board } = await boardWithFakeSsh();
    expect(await save(board, { host, domain: 'Relay.Example.COM' })).toMatchObject({
      settings: { host, port: 22, user: 'root', domain, keyPath: null },
      hostKey: null,
      relayUrl: 'http://127.0.0.1:9',
      relayReachable: false,
      deployedVersion: null,
      boardRelayVersion: relayBuildVersion(),
      job: null,
    });
    const file = join(board.home, 'remote-server.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      host,
      port: 22,
      user: 'root',
      domain,
      keyPath: null,
      hostKey: null,
    });
  });

  it.each([
    [{ host: '-oProxyCommand=reboot', domain }, /not a host name/],
    [{ host: 'server one', domain }, /not a host name/],
    [{ host: 'srv;reboot', domain }, /not a host name/],
    [{ host, user: 'Root', domain }, /not a valid SSH user/],
    [{ host, user: 'root;reboot', domain }, /not a valid SSH user/],
    [{ host, user: `a${'b'.repeat(32)}`, domain }, /not a valid SSH user/],
    [{ host, domain: 'localhost' }, /not a domain name/],
    [{ host, domain: 'relay.example.com;reboot' }, /not a domain name/],
    [{ host, domain: '$(reboot).example.com' }, /not a domain name/],
    [{ domain }, /server address/],
    [{ host, domain, keyPath: '/etc/shadow' }, /SSH keys in ~\/\.ssh/],
  ])('refuses %j', async (body, message) => {
    const { board } = await boardWithFakeSsh();
    const { status, body: answer } = await board.api('PUT', '/api/remote/server', body);
    expect(status).toBe(400);
    expect(answer).toMatchObject({ error: expect.stringMatching(message) as unknown });
    expect((await board.api('GET', '/api/remote/server')).body).toMatchObject({ settings: null });
  });

  it('accepts an IPv6 address and a host name', async () => {
    const { board } = await boardWithFakeSsh();
    expect((await save(board, { host: '2001:db8::10', domain })).settings?.host).toBe(
      '2001:db8::10',
    );
    expect((await save(board, { host: 'vds.example.net', domain })).settings?.host).toBe(
      'vds.example.net',
    );
  });
});

describe('choosing an SSH key', () => {
  it('lists private keys in ~/.ssh by path, never their contents, and tells whether an agent runs', async () => {
    const setup = await boardWithFakeSsh({ agent: true });
    const folder = sshFolderOf(setup.userHome);
    writeFileSync(join(folder, 'id_ed25519'), 'secret-key-bytes-one');
    writeFileSync(join(folder, 'id_ed25519.pub'), 'ssh-ed25519 AAAA me');
    writeFileSync(
      join(folder, 'deploy'),
      '-----BEGIN OPENSSH PRIVATE KEY-----\nsecret-key-bytes-two\n',
    );
    writeFileSync(
      join(folder, 'old.pem'),
      '-----BEGIN RSA PRIVATE KEY-----\nsecret-key-bytes-three\n',
    );
    writeFileSync(join(folder, 'notes.txt'), 'not a key');
    writeFileSync(join(folder, 'known_hosts'), 'x');
    writeFileSync(join(folder, 'config'), 'Host x');
    const { status, body } = await setup.board.api('GET', '/api/remote/server/keys');
    expect(status).toBe(200);
    expect(body).toEqual({
      keys: [
        { name: 'deploy', path: join(folder, 'deploy') },
        { name: 'id_ed25519', path: join(folder, 'id_ed25519') },
        { name: 'old.pem', path: join(folder, 'old.pem') },
      ],
      agent: true,
    } satisfies SshKeyList);
    expect(JSON.stringify(body)).not.toMatch(/secret-key-bytes|PRIVATE KEY/);
  });

  it('says there is no agent and no key when ~/.ssh is missing', async () => {
    const { board } = await boardWithFakeSsh();
    expect((await board.api('GET', '/api/remote/server/keys')).body).toEqual({
      keys: [],
      agent: false,
    });
  });

  it('keeps a listed key by its path', async () => {
    const setup = await boardWithFakeSsh();
    const key = join(sshFolderOf(setup.userHome), 'id_ed25519');
    writeFileSync(key, 'secret');
    writeFileSync(`${key}.pub`, 'ssh-ed25519 AAAA');
    expect((await save(setup.board, { host, domain, keyPath: key })).settings?.keyPath).toBe(key);
  });
});

describe("confirming the server's host key", () => {
  it('shows the SHA256 fingerprint of the key it scanned and stores it only when confirmed', async () => {
    const setup = await boardWithFakeSsh();
    const key = publicKeyBlob();
    setup.ssh.reply({
      tool: 'ssh-keyscan',
      stdout: `# ${host}:22 SSH-2.0-OpenSSH_9.6\n${host} ssh-rsa AAAAB3NzaC1yc2E=\n${host} ssh-ed25519 ${key}\n`,
    });
    await save(setup.board, { host, domain });
    const { status, body } = await setup.board.api('POST', '/api/remote/server/host-key');
    expect(status).toBe(200);
    expect(body).toEqual({ type: 'ssh-ed25519', fingerprint: fingerprintOf(key), previous: null });
    expect(setup.ssh.calls().at(-1)).toMatchObject({
      tool: 'ssh-keyscan',
      args: ['-T', '15', '-p', '22', '-t', 'ed25519,ecdsa,rsa', '--', host],
    });
    expect((await setup.board.api('GET', '/api/remote/server')).body).toMatchObject({
      hostKey: null,
    });
    const confirmed = await setup.board.api('POST', '/api/remote/server/host-key/confirm', {
      fingerprint: fingerprintOf(key),
    });
    expect(confirmed).toEqual({
      status: 200,
      body: { type: 'ssh-ed25519', fingerprint: fingerprintOf(key) },
    });
    const knownHosts = join(setup.board.home, 'remote-known-hosts');
    expect(readFileSync(knownHosts, 'utf8')).toBe(`${host} ssh-ed25519 ${key}\n`);
    expect(statSync(knownHosts).mode & 0o777).toBe(0o600);
    expect((await setup.board.api('GET', '/api/remote/server')).body).toMatchObject({
      hostKey: { type: 'ssh-ed25519', fingerprint: fingerprintOf(key) },
    });
  });

  it.skipIf(spawnSync('ssh-keygen', ['-?']).error !== undefined)(
    'computes the same fingerprint as ssh-keygen',
    () => {
      const folder = tempFolder('tabline-fingerprint-');
      const key = publicKeyBlob();
      writeFileSync(join(folder, 'key.pub'), `ssh-ed25519 ${key} test\n`);
      const listed = spawnSync(
        'ssh-keygen',
        ['-l', '-E', 'sha256', '-f', join(folder, 'key.pub')],
        {
          encoding: 'utf8',
        },
      );
      expect(listed.stdout.split(' ')[1]).toBe(fingerprintOf(key));
    },
  );

  it('refuses to confirm when the server now shows another key, and stores nothing', async () => {
    const setup = await boardWithFakeSsh();
    const first = publicKeyBlob();
    setup.ssh.reply({ tool: 'ssh-keyscan', stdout: `${host} ssh-ed25519 ${first}\n`, once: true });
    setup.ssh.reply({ tool: 'ssh-keyscan', stdout: `${host} ssh-ed25519 ${publicKeyBlob()}\n` });
    await save(setup.board, { host, domain });
    await setup.board.api('POST', '/api/remote/server/host-key');
    const { status, body } = await setup.board.api('POST', '/api/remote/server/host-key/confirm', {
      fingerprint: fingerprintOf(first),
    });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: expect.stringMatching(/changed/) as unknown });
    expect((await setup.board.api('GET', '/api/remote/server')).body).toMatchObject({
      hostKey: null,
    });
    expect(readdirSync(setup.board.home)).not.toContain('remote-known-hosts');
  });

  it('names the confirmed key when the server now shows a different one', async () => {
    const setup = await boardWithFakeSsh();
    const first = await confirmedServer(setup);
    const next = publicKeyBlob();
    setup.ssh.reply({ tool: 'ssh-keyscan', stdout: `${host} ssh-ed25519 ${next}\n` });
    const { body } = await setup.board.api('POST', '/api/remote/server/host-key');
    expect(body).toMatchObject({
      previous: { type: 'ssh-ed25519', fingerprint: fingerprintOf(first) },
    });
  });

  it('forgets the confirmed key when the server address changes', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    expect((await save(setup.board, { host, domain: 'other.example.com' })).hostKey).not.toBeNull();
    expect((await save(setup.board, { host: '203.0.113.20', domain })).hostKey).toBeNull();
    expect(readdirSync(setup.board.home)).not.toContain('remote-known-hosts');
  });

  it('says why when the key cannot be read', async () => {
    const setup = await boardWithFakeSsh();
    setup.ssh.reply({
      tool: 'ssh-keyscan',
      stderr: 'connect to host: Connection refused\n',
      code: 1,
    });
    await save(setup.board, { host, domain });
    expect(await setup.board.api('POST', '/api/remote/server/host-key')).toMatchObject({
      status: 502,
      body: { error: expect.stringMatching(/Connection refused/) as unknown },
    });
  });
});

describe('checking the server', () => {
  it('logs in over ssh only with its own known hosts, batch mode and the chosen key', async () => {
    const setup = await boardWithFakeSsh();
    const key = join(sshFolderOf(setup.userHome), 'id_ed25519');
    writeFileSync(key, 'secret');
    writeFileSync(`${key}.pub`, 'ssh-ed25519 AAAA');
    await confirmedServer(setup, key);
    await setup.board.api('POST', '/api/remote/server/check');
    const call = setup.ssh.calls().find((found) => found.tool === 'ssh');
    expect(call?.args).toEqual([
      '-F',
      'none',
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=15',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=4',
      '-o',
      `UserKnownHostsFile=${join(setup.board.home, 'remote-known-hosts')}`,
      '-o',
      'GlobalKnownHostsFile=/dev/null',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'CheckHostIP=no',
      '-o',
      'UpdateHostKeys=no',
      '-o',
      'HostKeyAlgorithms=ssh-ed25519',
      '-i',
      key,
      '-o',
      'IdentitiesOnly=yes',
      '-p',
      '22',
      '-l',
      'root',
      '--',
      host,
      runRemoteScriptCommand,
    ]);
    expect(call?.stdin.toString('utf8')).toContain(`domain=${domain}`);
  });

  it('uses the agent and no key file when no key is chosen', async () => {
    const setup = await boardWithFakeSsh({ agent: true });
    await confirmedServer(setup);
    await setup.board.api('POST', '/api/remote/server/check');
    const call = setup.ssh.calls().find((found) => found.tool === 'ssh');
    expect(call?.args).not.toContain('-i');
    expect(call?.env.SSH_AUTH_SOCK).toBe(join(setup.userHome, 'agent.sock'));
  });

  it('shows each check with a plain reason', async () => {
    const setup = await boardWithFakeSsh({
      resolveDomain: (name) => Promise.resolve(name === domain ? [host] : []),
    });
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'report programs',
      stdout: [
        '::check programs fail missing on the server: certbot',
        '::check architecture pass x86_64',
        '::check nginx-sites pass nginx keeps sites in sites-available and sites-enabled',
        `::check domain-free pass no other nginx site serves ${domain}`,
        '',
      ].join('\n'),
    });
    const { status, body } = await setup.board.api('POST', '/api/remote/server/check');
    expect(status).toBe(200);
    expect(body).toEqual([
      { name: 'Domain points at the server', ok: true, reason: `${domain} resolves to ${host}` },
      { name: 'SSH login', ok: true, reason: 'Logged in as root' },
      { name: 'Programs the install needs', ok: false, reason: 'missing on the server: certbot' },
      { name: 'x86_64 server', ok: true, reason: 'x86_64' },
      {
        name: 'nginx sites-available and sites-enabled',
        ok: true,
        reason: 'nginx keeps sites in sites-available and sites-enabled',
      },
      {
        name: 'No other nginx site serves the domain',
        ok: true,
        reason: `no other nginx site serves ${domain}`,
      },
    ] satisfies ServerCheck[]);
  });

  it('fails the root check for a user other than root', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'report root',
      stdout: '::check root fail the install needs root; log in as root\n',
    });
    const checks = (await setup.board.api('POST', '/api/remote/server/check'))
      .body as ServerCheck[];
    expect(checks).toContainEqual({
      name: 'Root on the server',
      ok: false,
      reason: 'the install needs root; log in as root',
    });
  });

  it('fails the DNS check when the domain points elsewhere', async () => {
    const setup = await boardWithFakeSsh({
      resolveDomain: () => Promise.resolve(['198.51.100.7']),
    });
    await save(setup.board, { host, domain });
    const checks = (await setup.board.api('POST', '/api/remote/server/check'))
      .body as ServerCheck[];
    expect(checks).toEqual([
      {
        name: 'Domain points at the server',
        ok: false,
        reason: `${domain} resolves to 198.51.100.7, not to ${host}`,
      },
      { name: 'SSH login', ok: false, reason: "Confirm the server's host key first" },
    ]);
    expect(setup.ssh.calls()).toEqual([]);
  });

  it('reports a failed login with what ssh said', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      stderr: 'root@203.0.113.10: Permission denied (publickey).\n',
      code: 255,
    });
    const checks = (await setup.board.api('POST', '/api/remote/server/check'))
      .body as ServerCheck[];
    expect(checks[1]).toEqual({
      name: 'SSH login',
      ok: false,
      reason: 'root@203.0.113.10: Permission denied (publickey).',
    });
  });

  it('stops with a clear warning when the host key changed', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      stderr:
        '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nHost key verification failed.\n',
      code: 255,
    });
    const checks = (await setup.board.api('POST', '/api/remote/server/check'))
      .body as ServerCheck[];
    expect(checks[1]).toMatchObject({
      name: 'SSH login',
      ok: false,
      reason: expect.stringMatching(/host key is not the one you confirmed/) as unknown,
    });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    const job = await finishedJob(setup.board);
    expect(job.state).toBe('failed');
    expect(job.error).toMatch(/host key is not the one you confirmed/);
  });

  it('asks for the settings first', async () => {
    const { board } = await boardWithFakeSsh();
    expect(await board.api('POST', '/api/remote/server/check')).toMatchObject({ status: 409 });
  });
});

describe('deploying the relay', () => {
  it('refuses to deploy before the host key is confirmed', async () => {
    const setup = await boardWithFakeSsh();
    await save(setup.board, { host, domain });
    expect(await setup.board.api('POST', '/api/remote/server/deploy')).toMatchObject({
      status: 409,
      body: { error: "Confirm the server's host key first" },
    });
    expect(setup.ssh.calls()).toEqual([]);
  });

  it('uploads the relay, runs the install, follows its steps and enrolls the board', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    replyToDeploy(setup.ssh);
    const started = await setup.board.api('POST', '/api/remote/server/deploy');
    expect(started).toMatchObject({ status: 200, body: { kind: 'deploy', state: 'running' } });
    const job = await finishedJob(setup.board);
    expect(job).toEqual({
      kind: 'deploy',
      state: 'done',
      error: null,
      steps: [
        { name: 'Upload', state: 'done', output: '' },
        { name: 'Node', state: 'done', output: 'Node is already there' },
        { name: 'Relay', state: 'done', output: '' },
        { name: 'Service', state: 'done', output: '' },
        { name: 'Site', state: 'done', output: '' },
        { name: 'Certificate', state: 'done', output: 'Certificate is already there' },
        { name: 'Health', state: 'done', output: `tracker-relay: running at https://${domain}` },
        { name: 'Enroll', state: 'done', output: '' },
      ],
    } satisfies RelayJob);
    const sshCalls = setup.ssh.calls().filter((call) => call.tool === 'ssh');
    expect(sshCalls.map((call) => call.args.at(-1))).toEqual([
      uploadCommand,
      runRemoteScriptCommand,
      "sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env",
    ]);
    expect(sshCalls[0]?.stdin.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
    const script = sshCalls[1]?.stdin.toString('utf8') ?? '';
    expect(script).toContain(`domain=${domain}`);
    expect(script).not.toContain('tabline remote connect');
    expect(readRemoteConfig(setup.board.home)).toMatchObject({
      relayUrl: relay.url,
      enabled: true,
    });
    await tunnelOf(setup.board, 'connected');
    expect((await setup.board.api('GET', '/api/remote/server')).body).toMatchObject({
      relayReachable: true,
      deployedVersion: relayBuildVersion(),
      boardRelayVersion: relayBuildVersion(),
    });
  });

  it('never shows, logs or stores the enrollment secret on the board machine', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    replyToDeploy(setup.ssh);
    const answers = [JSON.stringify(await setup.board.api('POST', '/api/remote/server/deploy'))];
    await finishedJob(setup.board);
    for (const path of ['/api/remote/server/job', '/api/remote/server', '/api/remote']) {
      answers.push(JSON.stringify(await setup.board.api('GET', path)));
    }
    for (const answer of answers) expect(answer).not.toContain(enrollSecret);
    for (const file of filesUnder(setup.board.home)) {
      expect(readFileSync(file, 'utf8'), file).not.toContain(enrollSecret);
    }
  });

  it('does not enroll again with a relay that still knows its key', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    const { config } = await enrollBoard(relay.url, enrollSecret);
    writeRemoteConfig(setup.board.home, { ...config, enabled: false });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    expect((await finishedJob(setup.board)).state).toBe('done');
    const commands = setup.ssh.calls().map((call) => call.args.at(-1));
    expect(commands).not.toContain("sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env");
    expect(readRemoteConfig(setup.board.home)).toEqual({ ...config, enabled: true });
  });

  it('enrolls again when the relay no longer knows the key it has for that relay', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    writeRemoteConfig(setup.board.home, {
      relayUrl: relay.url,
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      enabled: true,
    });
    const forgotten = readRemoteConfig(setup.board.home);
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    expect((await finishedJob(setup.board)).state).toBe('done');
    const commands = setup.ssh.calls().map((call) => call.args.at(-1));
    expect(commands).toContain("sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env");
    const enrolled = readRemoteConfig(setup.board.home);
    expect(enrolled?.publicKey).not.toBe(forgotten?.publicKey);
    await tunnelOf(setup.board, 'connected');
  });

  it('shows the failed step with the tail of its output, and deploys again when asked', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      once: true,
      code: 1,
      stdout: [
        '::step Upload',
        '::step Node',
        ...Array.from({ length: 45 }, (_, index) => `line ${String(index + 1)}`),
        'curl: (6) Could not resolve host: nodejs.org',
        '::fail Node the command on line 40 failed',
        '',
      ].join('\n'),
    });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    const failed = await finishedJob(setup.board);
    expect(failed).toMatchObject({
      state: 'failed',
      error: 'Node: the command on line 40 failed',
    });
    expect(failed.steps.map((step) => step.state)).toEqual([
      'done',
      'failed',
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
    const nodeOutput = failed.steps[1]?.output.split('\n') ?? [];
    expect(nodeOutput).toHaveLength(40);
    expect(nodeOutput.at(-1)).toBe('curl: (6) Could not resolve host: nodejs.org');
    expect(readRemoteConfig(setup.board.home)).toBeNull();
    expect(await setup.board.api('POST', '/api/remote/server/deploy')).toMatchObject({
      status: 200,
    });
    expect(await finishedJob(setup.board)).toMatchObject({ state: 'done', error: null });
  });

  it('shows the job as running until the install that reported a failed step has ended, so deploying again is never refused', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      once: true,
      code: 1,
      stdout: '::step Upload\n::step Node\n::fail Node the command on line 7 failed\n',
      holdUntil: 'install-ended',
    });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(async () => {
      const job = (await setup.board.api('GET', '/api/remote/server/job')).body as RelayJob;
      expect(job.steps[1]?.state).toBe('failed');
    }, jobProgressWait);
    expect((await setup.board.api('GET', '/api/remote/server/job')).body).toMatchObject({
      state: 'running',
    });
    setup.ssh.release('install-ended');
    expect(await finishedJob(setup.board)).toMatchObject({
      state: 'failed',
      error: 'Node: the command on line 7 failed',
    });
    expect(await setup.board.api('POST', '/api/remote/server/deploy')).toMatchObject({
      status: 200,
    });
    expect(await finishedJob(setup.board)).toMatchObject({ state: 'done', error: null });
  });

  it('does not enroll after a script that reported a failed step, even when it then says it is done', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    replyToDeploy(setup.ssh, '::step Upload\n::step Node\n::fail Node no disk space\n::done\n', 0);
    await setup.board.api('POST', '/api/remote/server/deploy');
    expect(await finishedJob(setup.board)).toMatchObject({
      state: 'failed',
      error: 'Node: no disk space',
    });
    expect(readRemoteConfig(setup.board.home)).toBeNull();
  });

  it('fails the install when the script stops without saying it is done', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    replyToDeploy(setup.ssh, '::step Upload\n::step Node\n', 255);
    await setup.board.api('POST', '/api/remote/server/deploy');
    expect(await finishedJob(setup.board)).toMatchObject({
      state: 'failed',
      error: 'Node: the install stopped (exit status 255)',
    });
  });

  it('runs one job at a time', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      stdout: '::step Upload\n::step Node\n',
      code: 1,
      holdUntil: 'go',
    });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(async () => {
      const job = (await setup.board.api('GET', '/api/remote/server/job')).body as RelayJob;
      expect(job.steps[1]?.state).toBe('running');
    }, jobProgressWait);
    expect(await setup.board.api('POST', '/api/remote/server/deploy')).toMatchObject({
      status: 409,
    });
    expect(await setup.board.api('POST', '/api/remote/server/remove')).toMatchObject({
      status: 409,
    });
    setup.ssh.release('go');
    expect((await finishedJob(setup.board)).state).toBe('failed');
  });
});

describe('the relay already on the server', () => {
  it('counts a relay installed by the older script, which tells no version, as reachable and out of date', async () => {
    const relay = await startRelay({
      host: '127.0.0.1',
      port: 0,
      stateDir: tempFolder('tabline-relay-state-'),
      enrollSecret,
      publicHost: '127.0.0.1',
    });
    onTestFinished(() => relay.close());
    const { board } = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    expect(await save(board, { host, domain })).toMatchObject({
      relayReachable: true,
      deployedVersion: null,
    });
  });
});

describe('removing the relay from the server', () => {
  const removeOutput =
    '::step Service\n::step Site\n::step Files\ntracker-relay: removed\n::done\n';

  it('runs the removal, keeps the certificate and turns remote access off', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    writeRemoteConfig(setup.board.home, {
      relayUrl: 'http://127.0.0.1:9',
      privateKey: 'kept',
      publicKey: 'kept',
      enabled: true,
    });
    setup.ssh.reply({ tool: 'ssh', when: 'purge=', stdout: removeOutput });
    await setup.board.api('POST', '/api/remote/server/remove', { purgeCertificate: false });
    const job = await finishedJob(setup.board);
    expect(job).toMatchObject({ kind: 'remove', state: 'done' });
    expect(job.steps.map((step) => step.name)).toEqual(['Service', 'Site', 'Files']);
    const script = setup.ssh.calls().at(-1)?.stdin.toString('utf8') ?? '';
    expect(script).toContain('purge=false');
    expect(readRemoteConfig(setup.board.home)).toMatchObject({ enabled: false });
  });

  it('also removes the certificate and forgets the relay when asked', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    writeRemoteConfig(setup.board.home, {
      relayUrl: 'http://127.0.0.1:9',
      privateKey: 'kept',
      publicKey: 'kept',
      enabled: true,
    });
    setup.ssh.reply({ tool: 'ssh', when: 'purge=', stdout: removeOutput });
    await setup.board.api('POST', '/api/remote/server/remove', { purgeCertificate: true });
    expect((await finishedJob(setup.board)).state).toBe('done');
    expect(setup.ssh.calls().at(-1)?.stdin.toString('utf8')).toContain('purge=true');
    expect(readRemoteConfig(setup.board.home)).toBeNull();
  });

  it.each([
    ['keeps', false],
    ['purges', true],
  ])(
    'leaves remote access as it was when a removal that %s the certificate reported a failed step and then said it is done',
    async (_, purgeCertificate) => {
      const setup = await boardWithFakeSsh();
      await confirmedServer(setup);
      const config = {
        relayUrl: 'http://127.0.0.1:9',
        privateKey: 'kept',
        publicKey: 'kept',
        enabled: true,
      };
      writeRemoteConfig(setup.board.home, config);
      setup.ssh.reply({
        tool: 'ssh',
        when: 'purge=',
        stdout: '::step Service\n::step Site\n::fail Site nginx would not reload\n::done\n',
      });
      await setup.board.api('POST', '/api/remote/server/remove', { purgeCertificate });
      expect(await finishedJob(setup.board)).toMatchObject({
        kind: 'remove',
        state: 'failed',
        error: 'Site: nginx would not reload',
      });
      expect(readRemoteConfig(setup.board.home)).toEqual(config);
    },
  );

  it('refuses a purge choice that is not true or false', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    expect(
      await setup.board.api('POST', '/api/remote/server/remove', { purgeCertificate: 'yes' }),
    ).toMatchObject({ status: 400 });
  });
});

describe('cancelling a job', () => {
  it('stops a deploy whose ssh hangs, ends it as cancelled and lets it run again', async () => {
    const relay = await freshRelay();
    const setup = await boardWithFakeSsh({ relayUrlOf: () => relay.url });
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      stdout: '::step Upload\n::step Node\n',
      once: true,
      holdUntil: 'never',
    });
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(async () => {
      const job = (await setup.board.api('GET', '/api/remote/server/job')).body as RelayJob;
      expect(job.steps[1]?.state).toBe('running');
    }, jobProgressWait);
    const cancelled = await setup.board.api('POST', '/api/remote/server/job/cancel');
    expect(cancelled).toMatchObject({ status: 200, body: { state: 'failed', error: 'Cancelled' } });
    expect((cancelled.body as RelayJob).steps[1]?.state).toBe('failed');
    expect(await finishedJob(setup.board)).toMatchObject({ state: 'failed', error: 'Cancelled' });
    await vi.waitFor(async () => {
      expect((await setup.board.api('POST', '/api/remote/server/deploy')).status).toBe(200);
    }, jobProgressWait);
    expect(await finishedJob(setup.board)).toMatchObject({ state: 'done', error: null });
  });

  it('starts no new job until the cancelled one has stopped', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      stdout: '::step Upload\n',
      code: 1,
      once: true,
      holdUntil: 'stopped',
      ignoreTerm: true,
    });
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(() => {
      expect(setup.ssh.calls().some((call) => call.stdin.includes('node_version='))).toBe(true);
    }, jobProgressWait);
    await setup.board.api('POST', '/api/remote/server/job/cancel');
    expect(await setup.board.api('POST', '/api/remote/server/deploy')).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/still stopping/) as unknown },
    });
    expect(
      await setup.board.api('PUT', '/api/remote/server', { host: '203.0.113.20', domain }),
    ).toMatchObject({ status: 409 });
    setup.ssh.release('stopped');
    replyToDeploy(setup.ssh);
    await vi.waitFor(async () => {
      expect((await setup.board.api('POST', '/api/remote/server/deploy')).status).toBe(200);
    }, jobProgressWait);
    await finishedJob(setup.board);
  });

  it('abandons the enrollment request when the job is cancelled', async () => {
    let enrollmentArrived = false;
    let enrollmentClosed = false;
    const hanging = createServer((request, response) => {
      request.resume();
      if (request.url !== '/_relay/enroll') {
        response.writeHead(404).end();
        return;
      }
      enrollmentArrived = true;
      request.socket.on('close', () => {
        enrollmentClosed = true;
      });
    });
    await new Promise<void>((resolve) => {
      hanging.listen(0, '127.0.0.1', resolve);
    });
    onTestFinished(() => {
      hanging.closeAllConnections();
      hanging.close();
    });
    const { port } = hanging.address() as AddressInfo;
    const setup = await boardWithFakeSsh({ relayUrlOf: () => `http://127.0.0.1:${String(port)}` });
    await confirmedServer(setup);
    replyToDeploy(setup.ssh);
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(() => {
      expect(enrollmentArrived).toBe(true);
    }, jobProgressWait);
    expect(enrollmentClosed).toBe(false);
    await setup.board.api('POST', '/api/remote/server/job/cancel');
    await vi.waitFor(() => {
      expect(enrollmentClosed).toBe(true);
    }, jobProgressWait);
    expect(readRemoteConfig(setup.board.home)).toBeNull();
    await vi.waitFor(async () => {
      expect((await setup.board.api('POST', '/api/remote/server/deploy')).status).toBe(200);
    }, jobProgressWait);
  });

  it('waits for a running job when the board shuts down', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      stdout: '::step Upload\n',
      holdUntil: 'stopped',
      ignoreTerm: true,
    });
    await setup.board.api('POST', '/api/remote/server/deploy');
    await vi.waitFor(() => {
      expect(setup.ssh.calls().some((call) => call.stdin.includes('node_version='))).toBe(true);
    }, jobProgressWait);
    let closed = false;
    const closing = setup.board.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(closed).toBe(false);
    setup.ssh.release('stopped');
    await closing;
    expect(closed).toBe(true);
  });

  it('answers a cancel with no job as nothing', async () => {
    const { board } = await boardWithFakeSsh();
    expect(await board.api('POST', '/api/remote/server/job/cancel')).toEqual({
      status: 200,
      body: null,
    });
  });

  it('keeps the settings and the host key while a job runs', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    setup.ssh.reply({
      tool: 'ssh',
      when: 'node_version=',
      stdout: '::step Upload\n',
      holdUntil: 'go',
    });
    await setup.board.api('POST', '/api/remote/server/deploy');
    for (const [method, path, body] of [
      ['PUT', '/api/remote/server', { host: '203.0.113.20', domain }],
      ['POST', '/api/remote/server/host-key', {}],
      ['POST', '/api/remote/server/host-key/confirm', { fingerprint: 'SHA256:x' }],
    ] as const) {
      expect(await setup.board.api(method, path, body)).toMatchObject({ status: 409 });
    }
    expect(readFileSync(join(setup.board.home, 'remote-known-hosts'), 'utf8')).toContain(host);
    setup.ssh.release('go');
    await finishedJob(setup.board);
  });
});

describe('the SSH port', () => {
  it.each([0, 65536, '22a', -1, 2.5, '22'])('refuses %j', async (port) => {
    const { board } = await boardWithFakeSsh();
    expect(await board.api('PUT', '/api/remote/server', { host, domain, port })).toMatchObject({
      status: 400,
      body: { error: expect.stringMatching(/SSH port/) as unknown },
    });
  });

  it('scans, trusts and connects on a port other than 22', async () => {
    const setup = await boardWithFakeSsh();
    const key = publicKeyBlob();
    setup.ssh.reply({ tool: 'ssh-keyscan', stdout: `[${host}]:2222 ssh-ed25519 ${key}\n` });
    await save(setup.board, { host, port: 2222, domain });
    const offer = (await setup.board.api('POST', '/api/remote/server/host-key'))
      .body as HostKeyOffer;
    expect(setup.ssh.calls().at(-1)?.args).toEqual([
      '-T',
      '15',
      '-p',
      '2222',
      '-t',
      'ed25519,ecdsa,rsa',
      '--',
      host,
    ]);
    await setup.board.api('POST', '/api/remote/server/host-key/confirm', {
      fingerprint: offer.fingerprint,
    });
    expect(readFileSync(join(setup.board.home, 'remote-known-hosts'), 'utf8')).toBe(
      `[${host}]:2222 ssh-ed25519 ${key}\n`,
    );
    await setup.board.api('POST', '/api/remote/server/check');
    const args = setup.ssh.calls().find((call) => call.tool === 'ssh')?.args ?? [];
    expect(args.slice(args.indexOf('-p'), args.indexOf('-p') + 2)).toEqual(['-p', '2222']);
  });

  it('forgets the confirmed host key when the port changes', async () => {
    const setup = await boardWithFakeSsh();
    await confirmedServer(setup);
    expect((await save(setup.board, { host, port: 22, domain })).hostKey).not.toBeNull();
    expect((await save(setup.board, { host, port: 2222, domain })).hostKey).toBeNull();
  });

  it('reads settings saved before the port existed as port 22', async () => {
    const { board } = await boardWithFakeSsh();
    writeFileSync(
      join(board.home, 'remote-server.json'),
      JSON.stringify({ host, user: 'root', domain, keyPath: null, hostKey: null }),
    );
    expect((await board.api('GET', '/api/remote/server')).body).toMatchObject({
      settings: { host, port: 22 },
    });
  });
});

describe('the known-hosts file', () => {
  it('is written again from the confirmed key when it went missing, instead of warning of a changed key', async () => {
    const setup = await boardWithFakeSsh();
    const key = await confirmedServer(setup);
    const knownHosts = join(setup.board.home, 'remote-known-hosts');
    rmSync(knownHosts);
    await setup.board.api('POST', '/api/remote/server/check');
    expect(readFileSync(knownHosts, 'utf8')).toBe(`${host} ssh-ed25519 ${key}\n`);
    writeFileSync(knownHosts, '');
    await setup.board.api('POST', '/api/remote/server/check');
    expect(readFileSync(knownHosts, 'utf8')).toBe(`${host} ssh-ed25519 ${key}\n`);
  });
});
