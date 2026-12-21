import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSession, recordSession, sessionLaunchProfileId } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { isolatedEnv, startTestServer, type TestServerOptions } from './harness.ts';
import { claudeEntry, testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const sessionProfilePath = `/api/sessions/${sessionId}/launch-profile`;
const claudePid = 4242;

function wrapperFolder(body = 'exit 0'): string {
  const bin = tempFolder('tabline-bin-');
  const path = join(bin, 'claude-issue');
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return bin;
}

function envWithWrapper(bin: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...isolatedEnv(), PATH: `${bin}:${process.env['PATH'] ?? ''}`, ...extra };
}

async function boardWithSession(env: NodeJS.ProcessEnv, options: TestServerOptions = {}) {
  const folder = tempFolder('tabline-profile-api-');
  const server = await startTestServer({ ...options, env });
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  recordSession(server.seed, {
    id: sessionId,
    projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
    claudePid,
  });
  return { server, cardId };
}

const issueProfile = {
  name: 'Issue',
  command: 'claude-issue',
  args: ['--channels', 'plugin:telegram@official'],
  environment: [
    { name: 'TELEGRAM_STATE_DIR', value: '/home/ada/.tg' },
    { name: 'GITHUB_TOKEN', value: 'ghp-secret-1' },
    { name: 'api_key', value: 'key-secret-2' },
  ],
};

interface ProfileList {
  readonly profiles: readonly { readonly id: number; readonly name: string }[];
}

async function createdProfileId(server: Awaited<ReturnType<typeof startTestServer>>) {
  const created = await server.api('POST', '/api/launch-profiles', issueProfile);
  expect(created.status).toBe(201);
  const profile = (created.body as ProfileList).profiles.find((entry) => entry.name === 'Issue');
  return profile?.id ?? 0;
}

describe('launch profiles in the board settings', () => {
  it('lists a saved profile with the values of secret variables hidden', async () => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    expect(await server.api('GET', '/api/launch-profiles')).toEqual({
      status: 200,
      body: { profiles: [] },
    });
    const id = await createdProfileId(server);
    const listed = await server.api('GET', '/api/launch-profiles');
    expect(listed).toEqual({
      status: 200,
      body: {
        profiles: [
          {
            id,
            name: 'Issue',
            command: 'claude-issue',
            args: ['--channels', 'plugin:telegram@official'],
            environment: [
              { name: 'TELEGRAM_STATE_DIR', value: '/home/ada/.tg' },
              { name: 'GITHUB_TOKEN', value: null },
              { name: 'api_key', value: null },
            ],
            sessionCount: 0,
          },
        ],
      },
    });
    expect(JSON.stringify(listed.body)).not.toContain('secret');
  });

  it('keeps a hidden value when the profile is saved again without it', async () => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    const id = await createdProfileId(server);
    const saved = await server.api('PUT', `/api/launch-profiles/${String(id)}`, {
      ...issueProfile,
      name: 'Issue work',
      environment: [
        { name: 'GITHUB_TOKEN', value: null },
        { name: 'EXTRA', value: 'on' },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      profiles: [
        {
          name: 'Issue work',
          environment: [
            { name: 'GITHUB_TOKEN', value: null },
            { name: 'EXTRA', value: 'on' },
          ],
        },
      ],
    });
  });

  it.each([
    ['no name', { ...issueProfile, name: ' ' }, 'Name the profile'],
    [
      'a command missing from PATH',
      { ...issueProfile, command: 'claude-gone' },
      'claude-gone was not found on PATH',
    ],
    [
      'a relative command',
      { ...issueProfile, command: './claude-issue' },
      './claude-issue must be a name on PATH or an absolute path',
    ],
    [
      'arguments that are not text',
      { ...issueProfile, args: ['--x', 1] },
      'args must be a list of strings',
    ],
    [
      'a bad variable name',
      { ...issueProfile, environment: [{ name: 'BAD-NAME', value: 'x' }] },
      'BAD-NAME is not a valid variable name',
    ],
    [
      'a variable of the board',
      { ...issueProfile, environment: [{ name: 'TABLINE_CARD_ID', value: '7' }] },
      'TABLINE_CARD_ID belongs to the board',
    ],
    [
      'a variable listed twice',
      {
        ...issueProfile,
        environment: [
          { name: 'MODE', value: 'a' },
          { name: 'MODE', value: 'b' },
        ],
      },
      'MODE is listed twice',
    ],
    [
      'a variable value ending in ;',
      { ...issueProfile, environment: [{ name: 'API_TOKEN', value: 'secret-3;' }] },
      'The value of API_TOKEN cannot hold a NUL character or end in ;',
    ],
    [
      'a new variable without a value',
      { ...issueProfile, environment: [{ name: 'API_TOKEN', value: null }] },
      'API_TOKEN needs a value',
    ],
  ])('refuses a profile with %s', async (_case, body, error) => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    const refused = await server.api('POST', '/api/launch-profiles', body);
    expect(refused).toEqual({ status: 400, body: { error } });
    expect(JSON.stringify(refused.body)).not.toContain('secret');
  });

  it('refuses a second profile with the same name', async () => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    await createdProfileId(server);
    expect(
      await server.api('POST', '/api/launch-profiles', { ...issueProfile, name: 'issue' }),
    ).toEqual({ status: 409, body: { error: 'A launch profile named issue already exists' } });
  });

  it('deletes a profile in use and starts its sessions with Default from then on', async () => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    const id = await createdProfileId(server);
    await server.api('PUT', sessionProfilePath, { profileId: id });
    expect((await server.api('GET', '/api/launch-profiles')).body).toMatchObject({
      profiles: [{ id, sessionCount: 1 }],
    });
    expect(await server.api('DELETE', `/api/launch-profiles/${String(id)}`)).toEqual({
      status: 200,
      body: { profiles: [] },
    });
    expect(sessionLaunchProfileId(server.seed, sessionId)).toBeNull();
    expect((await server.api('DELETE', `/api/launch-profiles/${String(id)}`)).status).toBe(404);
  });
});

describe('the launch profile of a session', () => {
  it('is Default until chosen, and says a running session needs a restart', async () => {
    const processes = testProcesses({
      fixed: new Map([[claudePid, claudeEntry('--resume', sessionId)]]),
      environments: new Map([[claudePid, ['PATH=/bin']]]),
    });
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()), {
      claudeProcesses: processes,
    });
    const id = await createdProfileId(server);
    expect(await server.api('GET', sessionProfilePath)).toEqual({
      status: 200,
      body: {
        profileId: null,
        profiles: [{ id, name: 'Issue' }],
        running: true,
        appliesAfterRestart: false,
      },
    });
    expect((await server.api('PUT', sessionProfilePath, { profileId: id })).body).toMatchObject({
      profileId: id,
      appliesAfterRestart: true,
    });
  });

  it('refuses a profile it does not know and a profile id that is not a number', async () => {
    const { server } = await boardWithSession(envWithWrapper(wrapperFolder()));
    expect((await server.api('PUT', sessionProfilePath, { profileId: 9 })).status).toBe(404);
    expect(await server.api('PUT', sessionProfilePath, { profileId: 'x' })).toEqual({
      status: 400,
      body: { error: 'profileId must be a profile id or null' },
    });
  });
});

describe('starting a session with a launch profile', () => {
  it('refuses a profile for a resumed session', async () => {
    const { server, cardId } = await boardWithSession(envWithWrapper(wrapperFolder()));
    expect(
      await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
        resume: sessionId,
        profileId: 1,
      }),
    ).toEqual({
      status: 400,
      body: { error: 'profileId applies only to a new session; change it in the session settings' },
    });
  });
});

describe.skipIf(!tmuxAvailable())('launching sessions through their launch profile', () => {
  function wrapperRecording() {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(
      `printf '%s\\n%s\\n' "$*" "\${WRAPPED-unset}" > "${seen}.part"; mv "${seen}.part" "${seen}"; sleep 30`,
    );
    const bin = wrapperFolder(`export WRAPPED=yes\nexec "${claude}" "$@"`);
    const { env } = privateTmux(envWithWrapper(bin, { TABLINE_CLAUDE: '/nonexistent/claude' }));
    const launchSeen = async () => {
      await waitFor(() => existsSync(seen));
      const [args = '', wrapped = ''] = readFileSync(seen, 'utf8').split('\n');
      return { args, wrapped };
    };
    return { env, launchSeen };
  }

  it('starts a new session through the profile it was given', async () => {
    const { env, launchSeen } = wrapperRecording();
    const { server, cardId } = await boardWithSession(env);
    const id = await createdProfileId(server);
    const started = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      profileId: id,
      claudeArgs: ['--model', 'opus'],
    });
    expect(started.status).toBe(201);
    expect(await launchSeen()).toEqual({
      args: '--channels plugin:telegram@official --model opus',
      wrapped: 'yes',
    });
  });

  it('resumes a session through its profile', async () => {
    const { env, launchSeen } = wrapperRecording();
    const { server, cardId } = await boardWithSession(env, { claudeProcesses: testProcesses() });
    const id = await createdProfileId(server);
    await server.api('PUT', sessionProfilePath, { profileId: id });
    const resumed = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(resumed.status).toBe(201);
    expect(await launchSeen()).toEqual({
      args: `--channels plugin:telegram@official --resume ${sessionId}`,
      wrapped: 'yes',
    });
  });

  it('says clearly when the command of the profile is gone at launch', async () => {
    const { env } = wrapperRecording();
    const { server, cardId } = await boardWithSession(env, { claudeProcesses: testProcesses() });
    const wrapper = join(wrapperFolder(), 'claude-issue');
    const created = await server.api('POST', '/api/launch-profiles', {
      ...issueProfile,
      command: wrapper,
    });
    const id = (created.body as ProfileList).profiles[0]?.id ?? 0;
    await server.api('PUT', sessionProfilePath, { profileId: id });
    rmSync(wrapper);
    expect(
      await server.api('POST', `/api/cards/${String(cardId)}/sessions`, { resume: sessionId }),
    ).toEqual({ status: 409, body: { error: `${wrapper} is not an executable file` } });
  });

  it('leaves a running session alone when the command of its profile is gone at restart', async () => {
    const { env } = wrapperRecording();
    const processes = testProcesses({
      fixed: new Map([[claudePid, claudeEntry('--resume', sessionId)]]),
    });
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    const wrapper = join(wrapperFolder(), 'claude-issue');
    const created = await server.api('POST', '/api/launch-profiles', {
      ...issueProfile,
      command: wrapper,
    });
    const id = (created.body as ProfileList).profiles[0]?.id ?? 0;
    await server.api('PUT', sessionProfilePath, { profileId: id });
    rmSync(wrapper);
    expect(await server.api('POST', `${sessionProfilePath}/restart`, {})).toEqual({
      status: 409,
      body: { error: `${wrapper} is not an executable file` },
    });
    expect(processes.terminated).toEqual([]);
  });

  it('restarts a running session through its new profile without taking the profile arguments into its own', async () => {
    const { env, launchSeen } = wrapperRecording();
    const processes = testProcesses({
      fixed: new Map([
        [
          claudePid,
          claudeEntry(
            '--channels',
            'plugin:telegram@official',
            '--resume',
            sessionId,
            '--model',
            'opus',
          ),
        ],
      ]),
    });
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    const id = await createdProfileId(server);
    await server.api('PUT', sessionProfilePath, { profileId: id });
    const restarted = await server.api('POST', `${sessionProfilePath}/restart`, {});
    expect(restarted).toMatchObject({ status: 201, body: { sessionId } });
    expect(processes.terminated).toEqual([claudePid]);
    expect(getSession(server.seed, sessionId).claudeArgs).toEqual(['--model', 'opus']);
    expect(await launchSeen()).toEqual({
      args: `--channels plugin:telegram@official --resume ${sessionId} --model opus`,
      wrapped: 'yes',
    });
  });
});
