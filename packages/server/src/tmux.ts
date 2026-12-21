import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { LaunchProfile, LaunchProxy } from '@tracker/core';
import { launchCommandOf } from './launch-command.ts';

const execFileAsync = promisify(execFile);
const tmuxTimeoutMs = 5000;

export interface Tmux {
  readonly run: (args: readonly string[]) => string;
  readonly runAsync: (args: readonly string[], input?: string) => Promise<string>;
  readonly baseArgs: readonly string[];
  readonly socketPath: string;
}

export class LaunchFailure extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ProgramExitedAtOnce extends LaunchFailure {}

export class FolderMissing extends LaunchFailure {}

export class UnsafeTmuxArgument extends LaunchFailure {}

export interface Launch {
  readonly cwd: string;
  readonly cardId: number | null;
  readonly resume: string | null;
  readonly claudeArgs: readonly string[];
  readonly keepExitedPane: boolean;
  readonly telegramStateDir?: string;
  readonly telegramDeclined?: boolean;
  readonly name?: string;
  readonly proxy?: LaunchProxy;
  readonly profile?: LaunchProfile | null;
  readonly standIn?: StandInProgram;
}

export interface StandInProgram {
  readonly command: readonly [string, ...string[]];
  readonly environment: readonly string[];
}

export function newBoardSessionName(): string {
  return `tabline-${randomBytes(4).toString('hex')}`;
}

const targetPattern = /^(%[0-9]+|tabline-[0-9a-f]{8})$/;

export function isTmuxTarget(value: string): boolean {
  return targetPattern.test(value);
}

export function attachArgs(tmux: Tmux, target: string): string[] {
  return [...tmux.baseArgs, 'attach-session', '-t', exactTarget(target)].map(tmuxArgument);
}

export function switchArgs(tmux: Tmux, target: string): string[] {
  return [...tmux.baseArgs, 'switch-client', '-t', exactTarget(target)].map(tmuxArgument);
}

export function exactTarget(target: string): string {
  return target.startsWith('tabline-') ? `=${target}` : target;
}

export function exactPaneTarget(target: string): string {
  if (!isTmuxTarget(target)) {
    throw new UnsafeTmuxArgument(`Not a board session or pane id: ${target}`);
  }
  return target.startsWith('tabline-') ? `=${target}:` : target;
}

export type PasteOutcome = 'submitted' | 'pasted-without-enter';

export async function pasteIntoPane(
  tmux: Tmux,
  target: string,
  text: string,
): Promise<PasteOutcome> {
  const pane = exactPaneTarget(target);
  const buffer = `tabline-send-${randomBytes(4).toString('hex')}`;
  await tmux.runAsync(['load-buffer', '-b', buffer, '-'], text);
  try {
    await tmux.runAsync(['paste-buffer', '-p', '-d', '-b', buffer, '-t', pane]);
  } catch (error) {
    await tmux.runAsync(['delete-buffer', '-b', buffer]).catch(() => undefined);
    throw error;
  }
  try {
    await tmux.runAsync(['send-keys', '-t', pane, 'Enter']);
    return 'submitted';
  } catch {
    return 'pasted-without-enter';
  }
}

export type PaneKey = 'Escape' | 'C-c' | 'C-s';

export async function sendKeyToPane(tmux: Tmux, target: string, key: PaneKey): Promise<void> {
  await tmux.runAsync(['send-keys', '-t', exactPaneTarget(target), key]);
}

export function tmuxAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return spawnSync('tmux', ['-V'], { env }).status === 0;
}

const availabilityByEnvironment = new WeakMap<NodeJS.ProcessEnv, boolean>();

export function tmuxAvailableCached(env: NodeJS.ProcessEnv = process.env): boolean {
  const known = availabilityByEnvironment.get(env);
  if (known !== undefined) return known;
  const available = tmuxAvailable(env);
  availabilityByEnvironment.set(env, available);
  return available;
}

export function createTmux(env: NodeJS.ProcessEnv): Tmux {
  const name = env['TABLINE_TMUX_SOCKET'];
  const named = name !== undefined && name !== '';
  return tmuxWith(
    env,
    named ? ['-L', name] : [],
    join(
      env['TMUX_TMPDIR'] || '/tmp',
      `tmux-${String(process.getuid?.() ?? 0)}`,
      named ? name : 'default',
    ),
  );
}

export function tmuxAt(env: NodeJS.ProcessEnv, socketPath: string): Tmux {
  return tmuxWith(env, ['-S', socketPath], socketPath);
}

function tmuxWith(env: NodeJS.ProcessEnv, baseArgs: readonly string[], socketPath: string): Tmux {
  return {
    baseArgs,
    socketPath,
    run: (args) =>
      execFileSync('tmux', tmuxCommand(baseArgs, args), {
        encoding: 'utf8',
        env: withoutOuterSession(env),
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: tmuxTimeoutMs,
      }),
    runAsync: async (args, input) => {
      const running = execFileAsync('tmux', tmuxCommand(baseArgs, args), {
        encoding: 'utf8',
        env: withoutOuterSession(env),
        timeout: tmuxTimeoutMs,
      });
      const { stdin } = running.child;
      stdin?.on('error', () => undefined);
      if (input === undefined) stdin?.end();
      else stdin?.end(input);
      const { stdout } = await running;
      return stdout;
    },
  };
}

export const utf8Client = '-u';

function tmuxCommand(baseArgs: readonly string[], args: readonly string[]): string[] {
  return [utf8Client, ...baseArgs, ...args].map(tmuxArgument);
}

export function tmuxArgument(argument: string): string {
  if (argument.endsWith('\\;')) {
    throw new UnsafeTmuxArgument(
      `tmux cannot pass an argument ending in a backslash and ";": ${argument}`,
    );
  }
  return argument.endsWith(';') ? `${argument.slice(0, -1)}\\;` : argument;
}

const variablesOfTheOuterSession: ReadonlySet<string> = new Set([
  'TMUX',
  'TMUX_PANE',
  'CLAUDE_PID',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_ENV_FILE',
  'TABLINE_CARD_ID',
  'TABLINE_SESSION_ID',
  'TABLINE_CLAUDE_ARGS',
  'TABLINE_LAUNCH_NAME',
  'TABLINE_LAUNCH_PROFILE',
  'TABLINE_TELEGRAM_DECLINED',
]);

export function withoutOuterSession(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !variablesOfTheOuterSession.has(key)),
  );
}

const proxyUrlVariables = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'] as const;
const allProxyVariables = ['ALL_PROXY', 'all_proxy'] as const;
const noProxyVariables = ['NO_PROXY', 'no_proxy'] as const;

function proxyEnvironment(proxy: LaunchProxy | undefined): string[] {
  if (proxy === undefined || proxy.kind === 'inherit') return [];
  const url = proxy.kind === 'off' ? '' : proxy.proxy.url;
  return [
    ...proxyUrlVariables.map((name) => `${name}=${url}`),
    ...allProxyVariables.map((name) => `${name}=`),
    ...(proxy.kind === 'off'
      ? []
      : noProxyVariables.map((name) => `${name}=${proxy.proxy.noProxy}`)),
  ].flatMap((assignment) => ['-e', assignment]);
}

interface LaunchPlan {
  readonly name: string;
  readonly claude: string;
  readonly create: readonly string[];
  readonly configure: readonly (readonly string[])[];
}

function programOf(profile: LaunchProfile | null, env: NodeJS.ProcessEnv): string {
  if (profile === null) return env['TABLINE_CLAUDE'] ?? 'claude';
  const command = launchCommandOf(profile.command, env);
  if (!command.found) throw new LaunchFailure(command.problem);
  return command.path;
}

function variableNameOf(assignment: string): string {
  return assignment.slice(0, assignment.indexOf('='));
}

function assignmentsOf(environment: readonly string[]): string[] {
  return environment.filter((entry, index) => index % 2 === 1);
}

function profileEnvironment(
  profile: LaunchProfile | null,
  boardEnvironment: readonly string[],
): string[] {
  if (profile === null) return [];
  const boardNames = new Set(assignmentsOf(boardEnvironment).map(variableNameOf));
  return [
    ...Object.entries(profile.environment)
      .filter(([name]) => !boardNames.has(name))
      .map(([name, value]) => `${name}=${value}`),
    `TABLINE_LAUNCH_PROFILE=${String(profile.id)}`,
  ].flatMap((assignment) => ['-e', assignment]);
}

function planLaunch(launch: Launch, env: NodeJS.ProcessEnv): LaunchPlan {
  if (!isDirectory(launch.cwd)) throw new FolderMissing(`Folder ${launch.cwd} does not exist`);
  const name = launch.name ?? newBoardSessionName();
  const profile = launch.standIn === undefined ? (launch.profile ?? null) : null;
  const cardEnv = launch.cardId === null ? [] : ['-e', `TABLINE_CARD_ID=${String(launch.cardId)}`];
  const argsEnv = [
    '-e',
    `TABLINE_CLAUDE_ARGS=${JSON.stringify(launch.claudeArgs)}`,
    '-e',
    `TABLINE_LAUNCH_NAME=${name}`,
  ];
  const telegramEnv =
    launch.telegramStateDir === undefined
      ? launch.telegramDeclined === true
        ? ['-e', 'TABLINE_TELEGRAM_DECLINED=1']
        : []
      : ['-e', `TELEGRAM_STATE_DIR=${launch.telegramStateDir}`];
  const resume = launch.resume === null ? [] : ['--resume', launch.resume];
  const command: readonly [string, ...string[]] = launch.standIn?.command ?? [
    programOf(profile, env),
    ...(profile?.args ?? []),
    ...resume,
    ...launch.claudeArgs,
  ];
  const standInEnv = (launch.standIn?.environment ?? []).flatMap((entry) => ['-e', entry]);
  const boardEnv = [
    ...cardEnv,
    ...argsEnv,
    ...telegramEnv,
    ...proxyEnvironment(launch.proxy),
    ...standInEnv,
  ];
  return {
    name,
    claude: command[0],
    create: [
      'new-session',
      '-d',
      '-s',
      name,
      '-c',
      launch.cwd.replaceAll('#', '##'),
      ...profileEnvironment(profile, boardEnv),
      ...boardEnv,
      '--',
      'env',
      '--',
      ...command,
    ],
    configure: [
      ['set-option', '-t', `${exactTarget(name)}:`, 'window-size', 'latest'],
      statusLineOff(name),
      ...(launch.keepExitedPane
        ? [['set-option', '-w', '-t', `${exactTarget(name)}:`, 'remain-on-exit', 'on']]
        : []),
    ],
  };
}

function statusLineOff(target: string): string[] {
  return ['set-option', '-t', `${exactTarget(target)}:`, 'status', 'off'];
}

const boardSessionPattern = /^tabline-[0-9a-f]{8}$/;

export function isBoardSessionName(name: string): boolean {
  return boardSessionPattern.test(name);
}

export async function hideStatusLine(tmux: Tmux, target: string): Promise<void> {
  const name = await tmux.runAsync([
    'display-message',
    '-p',
    '-t',
    target.startsWith('tabline-') ? `=${target}:` : target,
    '#{session_name}',
  ]);
  if (isBoardSessionName(name.trim())) await tmux.runAsync(statusLineOff(name.trim()));
}

export async function closeDeadBoardSession(
  tmux: Tmux,
  target: string,
  recordedServerPid: number | null,
): Promise<void> {
  if (!isTmuxTarget(target)) return;
  try {
    const shown = await tmux.runAsync([
      'display-message',
      '-p',
      '-t',
      exactPaneTarget(target),
      '#{pid}\t#{session_name}',
    ]);
    const [serverPid, name = ''] = shown.trim().split('\t');
    if (recordedServerPid !== null && serverPid !== String(recordedServerPid)) return;
    if (!isBoardSessionName(name)) return;
    const deadFlags = await tmux.runAsync([
      'list-panes',
      '-s',
      '-t',
      exactTarget(name),
      '-F',
      '#{pane_dead}',
    ]);
    const allDead = deadFlags
      .trim()
      .split('\n')
      .every((flag) => flag === '1');
    if (allDead) {
      await tmux.runAsync(['kill-session', '-t', exactTarget(name)]);
    }
  } catch {
    return;
  }
}

interface BoardPaneState {
  readonly paneId: string;
  readonly sessionName: string;
  readonly dead: boolean;
  readonly attached: boolean;
  readonly deadSinceMs: number | null;
}

const boardPaneStateFormat =
  '#{pane_dead}\t#{session_attached}\t#{pane_dead_time}\t#{pane_id}\t#{session_name}';

function parseBoardPaneStates(listing: string): BoardPaneState[] {
  return listing.split('\n').flatMap((line) => {
    const [dead, attached, deadTime, paneId, ...nameParts] = line.split('\t');
    if (
      dead === undefined ||
      attached === undefined ||
      deadTime === undefined ||
      paneId === undefined
    ) {
      return [];
    }
    return [
      {
        paneId,
        sessionName: nameParts.join('\t'),
        dead: dead === '1',
        attached: attached !== '0',
        deadSinceMs: /^[0-9]+$/.test(deadTime) ? Number(deadTime) * 1000 : null,
      },
    ];
  });
}

function withDeathTimes(
  panes: readonly BoardPaneState[],
  socketPath: string,
  now: number,
  firstSeenDead: Map<string, number>,
): BoardPaneState[] {
  const keyOf = (pane: BoardPaneState) => `${socketPath}\t${pane.paneId}`;
  const unrecorded = new Set(
    panes.filter((pane) => pane.dead && pane.deadSinceMs === null).map(keyOf),
  );
  for (const key of firstSeenDead.keys()) {
    if (key.startsWith(`${socketPath}\t`) && !unrecorded.has(key)) firstSeenDead.delete(key);
  }
  return panes.map((pane) => {
    if (!pane.dead || pane.deadSinceMs !== null) return pane;
    const key = keyOf(pane);
    const seen = firstSeenDead.get(key) ?? now;
    firstSeenDead.set(key, seen);
    return { ...pane, deadSinceMs: seen };
  });
}

function longDead(panes: readonly BoardPaneState[], graceMs: number, now: number): boolean {
  return panes.every(
    (pane) =>
      pane.dead && !pane.attached && pane.deadSinceMs !== null && now - pane.deadSinceMs >= graceMs,
  );
}

export async function closeLongDeadBoardSessions(
  tmux: Tmux,
  graceMs: number,
  now: number,
  firstSeenDead: Map<string, number>,
): Promise<number> {
  let listing: string;
  try {
    listing = await tmux.runAsync(['list-panes', '-a', '-F', boardPaneStateFormat]);
  } catch {
    return 0;
  }
  const panes = withDeathTimes(parseBoardPaneStates(listing), tmux.socketPath, now, firstSeenDead);
  const panesBySession = Map.groupBy(
    panes.filter((pane) => isBoardSessionName(pane.sessionName)),
    (pane) => pane.sessionName,
  );
  let closed = 0;
  for (const [name, sessionPanes] of panesBySession) {
    if (!longDead(sessionPanes, graceMs, now)) continue;
    try {
      await tmux.runAsync(['kill-session', '-t', exactTarget(name)]);
      closed += 1;
    } catch {}
  }
  return closed;
}

export interface Pane {
  readonly socketPath: string;
  readonly serverPid: number;
  readonly paneId: string;
  readonly pid: number;
  readonly sessionName: string;
}

const paneFormat = '#{pid}\t#{pane_dead}\t#{pane_id}\t#{pane_pid}\t#{session_name}';

export async function listPanesAsync(tmux: Tmux): Promise<Pane[]> {
  try {
    return parsePanes(tmux, await tmux.runAsync(['list-panes', '-a', '-F', paneFormat]));
  } catch {
    return [];
  }
}

export async function paneAtAsync(tmux: Tmux, target: string): Promise<Pane | null> {
  try {
    const listing = await tmux.runAsync([
      'display-message',
      '-p',
      '-t',
      exactPaneTarget(target),
      paneFormat,
    ]);
    return parsePanes(tmux, listing)[0] ?? null;
  } catch {
    return null;
  }
}

export async function paneOfSessionAsync(tmux: Tmux, name: string): Promise<Pane | null> {
  try {
    const listing = await tmux.runAsync([
      'list-panes',
      '-s',
      '-t',
      exactTarget(name),
      '-F',
      paneFormat,
    ]);
    return parsePanes(tmux, listing)[0] ?? null;
  } catch {
    return null;
  }
}

function parsePanes(tmux: Tmux, listing: string): Pane[] {
  return listing.split('\n').flatMap((line) => {
    const [serverPid, dead, paneId, pid, ...nameParts] = line.split('\t');
    if (dead !== '0' || paneId === undefined || !/^%[0-9]+$/.test(paneId)) return [];
    if (!/^[0-9]+$/.test(serverPid ?? '') || !/^[0-9]+$/.test(pid ?? '')) return [];
    return [
      {
        socketPath: tmux.socketPath,
        serverPid: Number(serverPid),
        paneId,
        pid: Number(pid),
        sessionName: nameParts.join('\t'),
      },
    ];
  });
}

class ProgramEnded extends Error {
  readonly lastWords: string;

  constructor(lastWords: string) {
    super('The program ended before it was shown');
    this.name = new.target.name;
    this.lastWords = lastWords;
  }
}

function launchFailure(plan: LaunchPlan, live: LiveTargets | null, error: unknown): unknown {
  if (live?.targets.has(plan.name) === true) return error;
  const lastWords = error instanceof ProgramEnded ? error.lastWords : '';
  return new ProgramExitedAtOnce(
    `${plan.claude} exited as soon as it started${lastWords === '' ? '' : `: ${lastWords}`}`,
    { cause: error },
  );
}

function passwordHidden(url: string): string {
  const { password } = new URL(url);
  return password === '' ? url : url.replace(`:${password}@`, ':••••@');
}

const hiddenValue = '••••';
const shortestHiddenValue = 3;

function secretsOf(launch: Launch): [string, string][] {
  const proxySecret: [string, string][] = [];
  if (launch.proxy?.kind === 'through') {
    const { url } = launch.proxy.proxy;
    const hidden = passwordHidden(url);
    if (hidden !== url) proxySecret.push([url, hidden]);
  }
  const profileSecrets = Object.entries(launch.profile?.environment ?? {})
    .filter(([, value]) => value.length >= shortestHiddenValue)
    .map(([, value]): [string, string] => [value, hiddenValue]);
  return [...proxySecret, ...profileSecrets];
}

function hideSecrets(text: string, secrets: readonly [string, string][]): string {
  return secrets.reduce((shown, [secret, hidden]) => shown.replaceAll(secret, hidden), text);
}

function withoutSecrets(error: unknown, launch: Launch): unknown {
  const secrets = secretsOf(launch);
  if (secrets.length === 0 || !(error instanceof Error)) return error;
  const hide = (text: string) => hideSecrets(text, secrets);
  const redacted = new Error(hide(error.message));
  redacted.name = error.name;
  redacted.stack = hide(error.stack ?? '');
  return redacted;
}

export function launchSession(tmux: Tmux, launch: Launch, env: NodeJS.ProcessEnv): string {
  const plan = planLaunch(launch, env);
  try {
    tmux.run(plan.create);
  } catch (error) {
    throw withoutSecrets(error, launch);
  }
  try {
    for (const command of plan.configure) tmux.run(command);
  } catch (error) {
    throw launchFailure(plan, liveTargets(tmux), error);
  }
  return plan.name;
}

const programStartWaitMs = 3000;
const programStartPollMs = 10;
const commandsBeforeProgram: ReadonlySet<string> = new Set(['env', 'tmux', 'tmux: server']);

const lastWordsLines = 5;
const lastWordsLimit = 500;
const deadPaneNotice = /^Pane is dead\b/;

async function lastWordsOf(tmux: Tmux, plan: LaunchPlan, launch: Launch): Promise<string> {
  const text = await tmux
    .runAsync(['capture-pane', '-p', '-J', '-S', '-', '-t', `${exactTarget(plan.name)}:`])
    .catch(() => '');
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !deadPaneNotice.test(line));
  return hideSecrets(lines.slice(-lastWordsLines).join('\n'), secretsOf(launch)).slice(
    -lastWordsLimit,
  );
}

async function programStarted(tmux: Tmux, plan: LaunchPlan, launch: Launch): Promise<void> {
  const deadline = Date.now() + programStartWaitMs;
  while (Date.now() < deadline) {
    const shown = await tmux.runAsync([
      'display-message',
      '-p',
      '-t',
      `${exactTarget(plan.name)}:`,
      '#{pane_dead}\t#{pane_current_command}',
    ]);
    const [dead, command = ''] = shown.trim().split('\t');
    if (dead === '1') {
      const lastWords = await lastWordsOf(tmux, plan, launch);
      await tmux.runAsync(['kill-session', '-t', exactTarget(plan.name)]);
      throw new ProgramEnded(lastWords);
    }
    if (!commandsBeforeProgram.has(command)) return;
    await sleep(programStartPollMs);
  }
}

export async function launchSessionAsync(
  tmux: Tmux,
  launch: Launch,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const plan = planLaunch(launch, env);
  try {
    await tmux.runAsync(plan.create);
  } catch (error) {
    throw withoutSecrets(error, launch);
  }
  try {
    for (const command of plan.configure) await tmux.runAsync(command);
    await programStarted(tmux, plan, launch);
  } catch (error) {
    throw launchFailure(plan, await liveTargetsAsync(tmux), error);
  }
  return plan.name;
}

export interface LiveTargets {
  readonly pid: number;
  readonly targets: ReadonlySet<string>;
}

const noServerPid = 0;

const listPanesArgs = [
  'list-panes',
  '-a',
  '-F',
  '#{pid}\t#{pane_dead}\t#{pane_id}\t#{session_name}',
];

export function liveTargets(tmux: Tmux): LiveTargets | null {
  try {
    return parseListing(tmux.run(listPanesArgs));
  } catch (error) {
    return withoutListing(error);
  }
}

export async function liveTargetsAsync(tmux: Tmux): Promise<LiveTargets | null> {
  try {
    return parseListing(await tmux.runAsync(listPanesArgs));
  } catch (error) {
    return withoutListing(error);
  }
}

function withoutListing(error: unknown): LiveTargets | null {
  return isNoServer(error) ? { pid: noServerPid, targets: new Set() } : null;
}

function parseListing(listing: string): LiveTargets {
  let pid = noServerPid;
  const targets = new Set<string>();
  for (const line of listing.split('\n')) {
    const [linePid, dead, paneId, ...nameParts] = line.split('\t');
    if (linePid === undefined || paneId === undefined || !/^[0-9]+$/.test(linePid)) continue;
    pid = Number(linePid);
    if (dead === '1') continue;
    for (const target of [paneId, nameParts.join('\t')]) {
      if (isTmuxTarget(target)) targets.add(target);
    }
  }
  return { pid, targets };
}

function isNoServer(error: unknown): boolean {
  if (!(error instanceof Error) || !('stderr' in error)) return false;
  const stderr = String(error.stderr);
  return /no server running|error connecting to .* \(No such file or directory\)/.test(stderr);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
