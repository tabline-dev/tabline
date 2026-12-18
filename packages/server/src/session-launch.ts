import {
  bindTelegramBot,
  getCard,
  getLaunchProfile,
  getProject,
  getSession,
  isTelegramBotReserved,
  isTracked,
  type LaunchProfile,
  launchProfileOfSession,
  launchProxyOf,
  type MachineAdoptionResult,
  pidRecordedByAnotherSession,
  pidSightedLaterByAnotherSession,
  recordLaunch,
  recordRunStart,
  rememberClaudeArgs,
  replaceClaudeArgs,
  type Session,
  type SessionProxyChoice,
  setSessionLaunchProfile,
  setSessionProxyChoice,
  setTelegramDeclined,
  type TelegramBot,
  telegramBotOfSession,
  telegramBotsEnabled,
  telegramBotWithUsername,
  telegramDeclined,
  tmuxSocketsInUse,
  undoMachineAdoption,
} from '@tracker/core';
import type { LaunchStage } from '@tracker/core/types';
import { launchArgsFromCommandLine } from './claude-launch-args.ts';
import { isClaudeOfUser, type StopOutcome } from './claude-process.ts';
import { HttpError } from './http-json.ts';
import { launchCommandOf } from './launch-command.ts';
import { created, ok, type RouteContext, type RouteResult } from './routes.ts';
import {
  type ClaudeCopy,
  findCardLaunches,
  findSessionCopies,
  paneShowsTarget,
} from './session-copies.ts';
import type { BotStageReport } from './telegram/bot-pool.ts';
import {
  botDisplayNameOf,
  botDisplayNameOfSession,
  botSessionNameOf,
  moveBotToSession,
  releaseSessionBot,
} from './telegram/session-bot.ts';
import { hasTelegramChannel, withTelegramChannel } from './telegram/telegram-channel.ts';
import {
  closeDeadBoardSession,
  isBoardSessionName,
  type Launch,
  LaunchFailure,
  launchSessionAsync,
  listPanesAsync,
  liveTargetsAsync,
  newBoardSessionName,
  type Pane,
  paneOfSessionAsync,
  type Tmux,
  tmuxAt,
  tmuxAvailableCached,
} from './tmux.ts';
import { refuseTourSession } from './tour-guard.ts';

export function requireTmux(env: NodeJS.ProcessEnv): void {
  if (!tmuxAvailableCached(env)) {
    throw new HttpError(
      409,
      'The board needs tmux to start sessions; install it and restart the board',
    );
  }
}

export type SessionView = Pick<RouteContext, 'db' | 'env' | 'tmux' | 'processes'>;

async function panesInView(context: SessionView): Promise<Pane[]> {
  const servers = new Map<string, Tmux>([[context.tmux.socketPath, context.tmux]]);
  for (const socketPath of tmuxSocketsInUse(context.db)) {
    if (!servers.has(socketPath)) servers.set(socketPath, tmuxAt(context.env, socketPath));
  }
  return (await Promise.all([...servers.values()].map(listPanesAsync))).flat();
}

interface SessionCopies {
  readonly session: Session;
  readonly copies: readonly ClaudeCopy[];
  readonly shownPane: Pane | null;
  readonly recordedPid: number | null;
}

async function copiesOf(context: SessionView, sessionId: string): Promise<SessionCopies> {
  const session = getSession(context.db, sessionId);
  const panes = await panesInView(context);
  const recordedPid =
    session.claudePid !== null &&
    !pidSightedLaterByAnotherSession(context.db, session.id, session.claudePid)
      ? session.claudePid
      : null;
  const { tmuxTarget, tmuxSocket } = session;
  const shownPane =
    tmuxTarget === null || tmuxSocket === null
      ? null
      : (panes.find((pane) => paneShowsTarget(pane, tmuxTarget, tmuxSocket)) ?? null);
  return {
    session,
    copies: findSessionCopies(context.processes, panes, session.id, recordedPid).filter(
      (copy) =>
        copy.pid === recordedPid || !pidRecordedByAnotherSession(context.db, session.id, copy.pid),
    ),
    shownPane,
    recordedPid,
  };
}

function runsAnywhere(found: SessionCopies): boolean {
  return found.copies.length > 0 || found.shownPane !== null;
}

export async function sessionRunsAnywhere(
  context: SessionView,
  sessionId: string,
): Promise<boolean> {
  return runsAnywhere(await copiesOf(context, sessionId));
}

function isShown(copy: ClaudeCopy, shownPane: Pane | null): boolean {
  return (
    copy.pane !== null &&
    shownPane !== null &&
    copy.pane.paneId === shownPane.paneId &&
    copy.pane.socketPath === shownPane.socketPath
  );
}

function attachExisting(context: RouteContext, found: SessionCopies): RouteResult | null {
  const { session, copies, shownPane } = found;
  const shownCopy = copies.find((copy) => isShown(copy, shownPane));
  if (shownPane !== null && session.tmuxTarget !== null && shownCopy !== undefined) {
    recordLaunch(context.db, session.id, {
      tmuxTarget: session.tmuxTarget,
      tmuxSocket: shownPane.socketPath,
      tmuxServerPid: shownPane.serverPid,
      claudePid: shownCopy.pid,
    });
    return ok({ target: session.tmuxTarget, sessionId: session.id });
  }
  const inPane = copies.find((copy) => copy.pane !== null);
  if (inPane?.pane == null) return null;
  recordLaunch(context.db, session.id, {
    tmuxTarget: inPane.pane.paneId,
    tmuxSocket: inPane.pane.socketPath,
    tmuxServerPid: inPane.pane.serverPid,
    claudePid: inPane.pid,
  });
  return ok({ target: inPane.pane.paneId, sessionId: session.id });
}

async function launchInTmux(
  context: RouteContext,
  launch: Omit<Launch, 'keepExitedPane'>,
): Promise<string> {
  try {
    return await launchSessionAsync(context.tmux, { ...launch, keepExitedPane: true }, context.env);
  } catch (error) {
    if (error instanceof LaunchFailure) throw new HttpError(409, error.message);
    throw error;
  }
}

interface TelegramOfLaunch {
  readonly claudeArgs: readonly string[];
  readonly telegramStateDir?: string;
  readonly telegramNotice?: string;
}

interface TelegramOfResume extends TelegramOfLaunch {
  readonly chatOpened: Promise<void>;
}

const chatAlreadyOpen: Promise<void> = Promise.resolve();

async function telegramOfResume(
  context: RouteContext,
  session: Session,
  cardId: number | null,
): Promise<TelegramOfResume> {
  if (!telegramBotsEnabled(context.db)) releaseBotOf(context, session.id);
  const storedArgs = getSession(context.db, session.id).claudeArgs ?? [];
  const stateDir = context.bots.stateDirOfSession(session.id);
  const channelAtLaunch = hasTelegramChannelAtLaunch(context, session.id, storedArgs);
  if (stateDir !== null) {
    return {
      claudeArgs: channelAtLaunch ? storedArgs : withTelegramChannel(storedArgs),
      telegramStateDir: stateDir,
      chatOpened: chatAlreadyOpen,
    };
  }
  if (channelAtLaunch || telegramDeclined(context.db, session.id)) {
    return { claudeArgs: storedArgs, chatOpened: chatAlreadyOpen };
  }
  const giving = await context.bots.giveToSession(
    session.id,
    botDisplayNameOfSession(context.db, session, cardId),
  );
  if (giving.kind === 'failed') {
    return { claudeArgs: storedArgs, telegramNotice: giving.notice, chatOpened: chatAlreadyOpen };
  }
  if (giving.kind === 'none') return { claudeArgs: storedArgs, chatOpened: chatAlreadyOpen };
  const claudeArgs = withTelegramChannel(storedArgs);
  replaceClaudeArgs(context.db, session.id, claudeArgs);
  return {
    claudeArgs,
    telegramStateDir: giving.stateDir,
    chatOpened: giving.chatOpened,
    ...(giving.notice === undefined ? {} : { telegramNotice: giving.notice }),
  };
}

function noticeOf(telegram: TelegramOfLaunch): { telegramNotice?: string } {
  return telegram.telegramNotice === undefined ? {} : { telegramNotice: telegram.telegramNotice };
}

async function launchResumed(
  context: RouteContext,
  session: Session,
  cardId: number | null,
): Promise<RouteResult> {
  refuseTourSession(context.db, session.id);
  const folder = session.cwd ?? getProject(context.db, session.projectId).path;
  const telegram = await telegramOfResume(context, session, cardId);
  const name = await launchInTmux(context, {
    cwd: folder,
    cardId,
    resume: session.id,
    claudeArgs: telegram.claudeArgs,
    proxy: launchProxyOf(context.db, session.id),
    profile: launchProfileOfSession(context.db, session.id),
    ...(telegram.telegramStateDir === undefined
      ? {}
      : { telegramStateDir: telegram.telegramStateDir }),
  });
  await closeDeadPaneOf(context, session);
  const pane = await paneOfSessionAsync(context.tmux, name);
  recordLaunch(context.db, session.id, {
    tmuxTarget: name,
    tmuxSocket: context.tmux.socketPath,
    tmuxServerPid: pane?.serverPid ?? null,
    claudePid: pane?.pid ?? session.claudePid,
  });
  recordRunStart(context.db, session.id);
  greetFromBotOfSession(context, session, cardId, folder, telegram.chatOpened);
  return created({ target: name, sessionId: session.id, ...noticeOf(telegram) });
}

function greetFromBotOfSession(
  context: RouteContext,
  session: Session,
  cardId: number | null,
  folder: string,
  chatOpened: Promise<void>,
): void {
  const bot = telegramBotOfSession(context.db, session.id);
  if (bot === null) return;
  context.greetings.greetOnceChatOpens(
    bot,
    {
      sessionName: botDisplayNameOfSession(context.db, session, cardId),
      folder,
      card: cardId === null ? null : { id: cardId, title: getCard(context.db, cardId).title },
    },
    chatOpened,
  );
}

async function closeDeadPaneOf(context: RouteContext, session: Session): Promise<void> {
  const { tmuxTarget, tmuxSocket, tmuxServerPid } = session;
  if (tmuxTarget === null || tmuxSocket !== context.tmux.socketPath) return;
  await closeDeadBoardSession(context.tmux, tmuxTarget, tmuxServerPid);
}

export function sessionKey(sessionId: string): string {
  return `session:${sessionId}`;
}

export function saveSessionClaudeArgs(
  context: RouteContext,
  sessionId: string,
  claudeArgs: readonly string[],
): Promise<RouteResult> {
  return context.launches.hold(sessionKey(sessionId), () =>
    Promise.resolve(ok(replaceClaudeArgs(context.db, sessionId, claudeArgs))),
  );
}

function releaseBotOf(context: RouteContext, sessionId: string): void {
  const bot = telegramBotOfSession(context.db, sessionId);
  if (bot !== null) releaseSessionBot(context.db, sessionId, bot.telegramBotId);
}

interface BotStateBeforeWish {
  readonly declined: boolean;
  readonly telegramBotId: string | null;
  readonly claudeArgs: readonly string[] | null;
}

function applyBotWish(
  context: RouteContext,
  sessionId: string,
  wantsBot: boolean,
): BotStateBeforeWish {
  requireLaunchCommand(context, sessionId);
  const before = {
    declined: telegramDeclined(context.db, sessionId),
    telegramBotId: telegramBotOfSession(context.db, sessionId)?.telegramBotId ?? null,
    claudeArgs: getSession(context.db, sessionId).claudeArgs,
  };
  if (!wantsBot) releaseBotOf(context, sessionId);
  setTelegramDeclined(context.db, sessionId, !wantsBot);
  return before;
}

function undoBotWish(context: RouteContext, sessionId: string, before: BotStateBeforeWish): void {
  if (before.telegramBotId === null) releaseBotOf(context, sessionId);
  else bindTelegramBot(context.db, before.telegramBotId, sessionId);
  setTelegramDeclined(context.db, sessionId, before.declined);
  if (before.claudeArgs !== null) replaceClaudeArgs(context.db, sessionId, before.claudeArgs);
}

export function resumeSession(
  context: RouteContext,
  sessionId: string,
  cardId: number,
  wantsBot?: boolean,
): Promise<RouteResult> {
  requireTmux(context.env);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const found = await copiesOf(context, sessionId);
    const attached = attachExisting(context, found);
    if (attached !== null) return attached;
    const elsewhere = found.copies[0];
    if (elsewhere !== undefined) throw runningElsewhere(elsewhere.pid);
    if (wantsBot === undefined) {
      return await launchResumed(context, getSession(context.db, sessionId), cardId);
    }
    const before = applyBotWish(context, sessionId, wantsBot);
    try {
      return await launchResumed(context, getSession(context.db, sessionId), cardId);
    } catch (error) {
      undoBotWish(context, sessionId, before);
      throw error;
    }
  });
}

function runningElsewhere(pid: number): HttpError {
  return new HttpError(
    409,
    `Claude Code (process ${String(pid)}) still runs this session; move it here instead`,
    'running-elsewhere',
  );
}

async function copiesBeforeAdoption(
  context: RouteContext,
  sessionId: string,
): Promise<readonly ClaudeCopy[]> {
  if (isTracked(context.db, sessionId)) return (await copiesOf(context, sessionId)).copies;
  return findSessionCopies(context.processes, await panesInView(context), sessionId, null).filter(
    (copy) => !pidRecordedByAnotherSession(context.db, sessionId, copy.pid),
  );
}

export interface AdoptedResume {
  readonly launch: RouteResult;
  readonly cardId: number;
}

export function resumeAdoptedSession(
  context: RouteContext,
  sessionId: string,
  adopt: () => MachineAdoptionResult,
): Promise<AdoptedResume> {
  requireTmux(context.env);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const before = await copiesBeforeAdoption(context, sessionId);
    const outside = before.find((copy) => copy.pane === null);
    if (outside !== undefined && before.every((copy) => copy.pane === null)) {
      throw runningElsewhere(outside.pid);
    }
    const adoption = adopt();
    const cardId = adoption.view.card.id;
    try {
      const found = await copiesOf(context, sessionId);
      const attached = attachExisting(context, found);
      if (attached !== null) return { launch: attached, cardId };
      const elsewhere = found.copies[0];
      if (elsewhere !== undefined) throw runningElsewhere(elsewhere.pid);
      return { launch: await launchResumed(context, found.session, cardId), cardId };
    } catch (error) {
      undoMachineAdoption(context.db, adoption.made);
      throw error;
    }
  });
}

function stopRefusal(outcome: StopOutcome, pid: number, timeoutMs: number): string | null {
  switch (outcome) {
    case 'not-claude':
      return `Process ${String(pid)} is not your Claude Code, so the board left it running`;
    case 'still-running':
      return `Claude Code (process ${String(pid)}) did not exit within ${String(timeoutMs / 1000)} seconds; close it in its terminal`;
    case 'stopped':
    case 'not-running':
      return null;
  }
}

export function moveSession(context: RouteContext, sessionId: string): Promise<RouteResult> {
  refuseTourSession(context.db, sessionId);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const found = await copiesOf(context, sessionId);
    const { session } = found;
    if (session.state === 'ended') {
      throw new HttpError(409, 'The session has ended; resume it instead');
    }
    const attached = attachExisting(context, found);
    if (attached !== null) return attached;
    if (session.tmuxTarget !== null) {
      throw new HttpError(409, 'The session already runs in tmux; open its terminal instead');
    }
    requireTmux(context.env);
    const originals = originalsOf(found);
    const launched =
      session.claudeArgs === null ? rememberArgsOfOriginal(context, session, originals) : session;
    requireLaunchCommand(context, sessionId);
    await stopOriginals(context, originals);
    return await launchResumed(context, launched, session.cardId);
  });
}

function originalsOf(found: SessionCopies): number[] {
  const originals = new Set(found.copies.map((copy) => copy.pid));
  if (found.recordedPid !== null) originals.add(found.recordedPid);
  return [...originals];
}

function requireLaunchCommand(context: RouteContext, sessionId: string): void {
  const profile = launchProfileOfSession(context.db, sessionId);
  if (profile === null) return;
  const command = launchCommandOf(profile.command, context.env);
  if (!command.found) throw new HttpError(409, command.problem);
}

export function hasTelegramChannelAtLaunch(
  context: RouteContext,
  sessionId: string,
  claudeArgs: readonly string[],
): boolean {
  const profileArgs = launchProfileOfSession(context.db, sessionId)?.args ?? [];
  return hasTelegramChannel([...profileArgs, ...claudeArgs]);
}

async function stopOriginals(context: RouteContext, originals: readonly number[]): Promise<void> {
  for (const pid of originals) {
    const outcome = await context.stopClaude(pid);
    const refusal = stopRefusal(outcome, pid, context.claudeStopTimeoutMs);
    if (refusal !== null) {
      throw new HttpError(
        409,
        refusal,
        outcome === 'not-claude' ? 'unidentified-process' : 'still-running',
      );
    }
  }
}

const signedOutRefusal = 'Sign in to Telegram on the Remote tab to give sessions bots';
const switchedOffRefusal = 'Telegram is off; turn it on on the Remote tab to give sessions bots';
const unreadableArgsRefusal =
  'The board cannot tell how this session was started, so it cannot restart it with a bot';

export function requireBotsSwitchedOn(context: RouteContext): void {
  if (!telegramBotsEnabled(context.db)) throw new HttpError(409, switchedOffRefusal);
}

function requireBotsReady(context: RouteContext): void {
  requireBotsSwitchedOn(context);
  if (!context.bots.isReady()) throw new HttpError(409, signedOutRefusal);
}

export interface LaunchFacts {
  readonly session: Session;
  readonly claudeArgs: readonly string[] | null;
  readonly outsideBoard: boolean;
  readonly running: boolean;
}

function runsInBoard(context: RouteContext, copy: ClaudeCopy): boolean {
  return (
    copy.pane !== null &&
    copy.pane.socketPath === context.tmux.socketPath &&
    isBoardSessionName(copy.pane.sessionName)
  );
}

function launchFactsOf(context: RouteContext, found: SessionCopies): LaunchFacts {
  const session =
    found.session.claudeArgs === null
      ? rememberArgsOfOriginal(context, found.session, originalsOf(found))
      : found.session;
  const running = found.copies.length > 0;
  return {
    session,
    claudeArgs: session.claudeArgs ?? (running ? null : []),
    outsideBoard: found.copies.some((copy) => !runsInBoard(context, copy)),
    running,
  };
}

export async function sessionLaunchFacts(
  context: RouteContext,
  sessionId: string,
): Promise<LaunchFacts> {
  return launchFactsOf(context, await copiesOf(context, sessionId));
}

export function connectTelegram(context: RouteContext, sessionId: string): Promise<RouteResult> {
  requireTmux(context.env);
  refuseTourSession(context.db, sessionId);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const found = await copiesOf(context, sessionId);
    const { session, claudeArgs } = launchFactsOf(context, found);
    if (telegramBotOfSession(context.db, session.id) !== null) {
      throw new HttpError(409, 'The session already has a Telegram bot');
    }
    if (claudeArgs === null) throw new HttpError(409, unreadableArgsRefusal);
    if (hasTelegramChannelAtLaunch(context, session.id, claudeArgs)) {
      throw new HttpError(409, 'The session uses your own Telegram bot');
    }
    requireBotsReady(context);
    requireLaunchCommand(context, session.id);
    await stopOriginals(context, originalsOf(found));
    setTelegramDeclined(context.db, session.id, false);
    return await launchResumed(context, session, session.cardId);
  });
}

export function disconnectTelegram(context: RouteContext, sessionId: string): Promise<RouteResult> {
  requireTmux(context.env);
  refuseTourSession(context.db, sessionId);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const found = await copiesOf(context, sessionId);
    const bot = telegramBotOfSession(context.db, sessionId);
    if (bot === null) throw new HttpError(409, 'The session has no bot from the board');
    requireLaunchCommand(context, sessionId);
    await stopOriginals(context, originalsOf(found));
    releaseSessionBot(context.db, sessionId, bot.telegramBotId);
    setTelegramDeclined(context.db, sessionId, true);
    const session = getSession(context.db, sessionId);
    return await launchResumed(context, session, session.cardId);
  });
}

export interface TelegramBotChoiceRequest {
  readonly username: string;
  readonly holderSessionId: string | null;
}

function holdingAll<T>(
  context: RouteContext,
  keys: readonly string[],
  work: () => Promise<T>,
): Promise<T> {
  const [first, ...rest] = keys;
  if (first === undefined) return work();
  return context.launches.hold(first, () => holdingAll(context, rest, work));
}

function takenRefusal(context: RouteContext, username: string, holderId: string | null): HttpError {
  const holder =
    holderId === null
      ? 'a session that is starting'
      : `«${botSessionNameOf(context.db, holderId) ?? 'another session'}»`;
  return new HttpError(409, `@${username} was just taken by ${holder}, choose again`);
}

function refuseUnlessHeldAsSeen(
  context: RouteContext,
  chosen: TelegramBot,
  choice: TelegramBotChoiceRequest,
): void {
  if (chosen.sessionId !== choice.holderSessionId) {
    throw takenRefusal(context, choice.username, chosen.sessionId);
  }
  if (chosen.sessionId === null && isTelegramBotReserved(context.db, chosen.id)) {
    throw takenRefusal(context, choice.username, null);
  }
}

export function chooseTelegramBot(
  context: RouteContext,
  sessionId: string,
  choice: TelegramBotChoiceRequest,
): Promise<RouteResult> {
  requireTmux(context.env);
  refuseTourSession(context.db, sessionId);
  const lockedSessions = new Set([sessionId, choice.holderSessionId ?? sessionId]);
  const keys = [...lockedSessions].map(sessionKey).sort();
  return holdingAll(context, keys, async () => {
    const { username } = choice;
    const chosen = telegramBotWithUsername(context.db, username);
    if (chosen === null) throw new HttpError(404, `The board has no bot @${username}`);
    const current = telegramBotOfSession(context.db, sessionId);
    const alreadyBound = current?.id === chosen.id;
    const found = await copiesOf(context, sessionId);
    const running = runsAnywhere(found);
    if (alreadyBound && running) return ok({ sessionId, unchanged: true });
    if (!alreadyBound) refuseUnlessHeldAsSeen(context, chosen, choice);
    const { session, claudeArgs } = launchFactsOf(context, found);
    if (claudeArgs === null) throw new HttpError(409, unreadableArgsRefusal);
    requireBotsReady(context);
    requireLaunchCommand(context, session.id);
    await stopOriginals(context, originalsOf(found));
    if (!alreadyBound) {
      const move = moveBotToSession(
        context.db,
        chosen.telegramBotId,
        session.id,
        choice.holderSessionId,
      );
      if (move.kind !== 'moved') {
        if (running) {
          await launchResumed(context, getSession(context.db, session.id), session.cardId);
        }
        throw move.kind === 'taken'
          ? takenRefusal(context, username, move.holderId)
          : new HttpError(404, `The board has no bot @${username}`);
      }
      setTelegramDeclined(context.db, session.id, false);
      await context.bots.openChatOf(move.bot);
      context.profileUpdater.queueBot(move.bot);
      context.bots.keepSpare();
    }
    return await launchResumed(context, getSession(context.db, session.id), session.cardId);
  });
}

export function saveSessionProxyChoice(
  context: RouteContext,
  sessionId: string,
  choice: SessionProxyChoice,
): Promise<void> {
  return context.launches.hold(sessionKey(sessionId), () => {
    setSessionProxyChoice(context.db, sessionId, choice);
    return Promise.resolve();
  });
}

export interface SessionRun {
  readonly running: boolean;
  readonly environment: readonly string[] | null;
  readonly outsideBoard: boolean;
}

export async function sessionRunOf(context: RouteContext, sessionId: string): Promise<SessionRun> {
  const { copies } = await copiesOf(context, sessionId);
  const environment =
    copies
      .map((copy) => context.processes.environmentOf(copy.pid))
      .find((entries) => entries.length > 0) ?? null;
  return {
    running: copies.length > 0,
    environment,
    outsideBoard: copies.some((copy) => !runsInBoard(context, copy)),
  };
}

function restartSession(
  context: RouteContext,
  sessionId: string,
  unreadableRefusal: string,
): Promise<RouteResult> {
  requireTmux(context.env);
  refuseTourSession(context.db, sessionId);
  return context.launches.hold(sessionKey(sessionId), async () => {
    const found = await copiesOf(context, sessionId);
    const { session, claudeArgs } = launchFactsOf(context, found);
    if (claudeArgs === null) throw new HttpError(409, unreadableRefusal);
    requireLaunchCommand(context, session.id);
    await stopOriginals(context, originalsOf(found));
    return await launchResumed(context, session, session.cardId);
  });
}

export function restartWithNewProxy(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  return restartSession(
    context,
    sessionId,
    'The board cannot tell how this session was started, so it cannot restart it with the new proxy',
  );
}

export function restartWithNewProfile(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  return restartSession(
    context,
    sessionId,
    'The board cannot tell how this session was started, so it cannot restart it with the new launch profile',
  );
}

export function restartWithNewTelegramInstructions(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  return restartSession(
    context,
    sessionId,
    'The board cannot tell how this session was started, so it cannot restart it with the new instructions',
  );
}

export function saveSessionLaunchProfile(
  context: RouteContext,
  sessionId: string,
  profileId: number | null,
): Promise<void> {
  return context.launches.hold(sessionKey(sessionId), () => {
    setSessionLaunchProfile(context.db, sessionId, profileId);
    return Promise.resolve();
  });
}

function rememberArgsOfOriginal(
  context: RouteContext,
  session: Session,
  pids: readonly number[],
): Session {
  if (context.processes.splitsArguments === true) return session;
  const profileArgs = launchProfileOfSession(context.db, session.id)?.args ?? [];
  for (const pid of pids) {
    const entry = context.processes.read(pid);
    if (entry === null || !isClaudeOfUser(context.processes, entry)) continue;
    const claudeArgs = launchArgsFromCommandLine(entry.commandLine, profileArgs);
    if (claudeArgs !== null) return rememberClaudeArgs(context.db, session.id, claudeArgs);
  }
  return session;
}

export class CardLaunchFailed extends Error {
  readonly stages: readonly LaunchStage[];

  constructor(cause: unknown, stages: readonly LaunchStage[]) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = new.target.name;
    this.stages = [...stages];
  }
}

export function startCardSession(
  context: RouteContext,
  cardId: number,
  cwd: string,
  claudeArgs: readonly string[],
  profileId: number | null = null,
  telegramBot = true,
): Promise<RouteResult> {
  requireTmux(context.env);
  const profile: LaunchProfile | null =
    profileId === null ? null : getLaunchProfile(context.db, profileId);
  return context.launches.hold(`card:${String(cardId)}`, async () => {
    const remembered = context.cardLaunches.get(cardId);
    if (remembered !== undefined) {
      const live = await liveTargetsAsync(context.tmux);
      if (live?.targets.has(remembered) === true)
        return ok({ target: remembered, sessionId: null });
      context.cardLaunches.delete(cardId);
    }
    const running = findCardLaunches(context.processes, await panesInView(context), cardId);
    const onBoard = running.find(
      (copy) =>
        copy.pane !== null &&
        copy.pane.socketPath === context.tmux.socketPath &&
        isBoardSessionName(copy.pane.sessionName),
    );
    if (onBoard?.pane != null) return ok({ target: onBoard.pane.sessionName, sessionId: null });
    const elsewhere = running[0];
    if (elsewhere !== undefined) {
      throw new HttpError(
        409,
        `Claude Code for this card already runs (process ${String(elsewhere.pid)}); continue it there`,
      );
    }
    const stages: LaunchStage[] = [];
    context.launchStages.set(cardId, stages);
    try {
      return await launchNewCardSession(
        context,
        { cardId, cwd, claudeArgs, profile, telegramBot },
        stages,
      );
    } catch (error) {
      throw new CardLaunchFailed(error, stages);
    } finally {
      context.launchStages.delete(cardId);
    }
  });
}

interface NewCardSession {
  readonly cardId: number;
  readonly cwd: string;
  readonly claudeArgs: readonly string[];
  readonly profile: LaunchProfile | null;
  readonly telegramBot: boolean;
}

async function launchNewCardSession(
  context: RouteContext,
  { cardId, cwd, claudeArgs, profile, telegramBot }: NewCardSession,
  stages: LaunchStage[],
): Promise<RouteResult> {
  const reportStage = (stage: LaunchStage) => {
    stages.push(stage);
  };
  const launchName = newBoardSessionName();
  const card = getCard(context.db, cardId);
  const sessionName = botDisplayNameOf({
    cardTitle: card.title,
    sessionTitle: null,
    folder: cwd,
  });
  const telegram =
    !telegramBot || hasTelegramChannel(profile?.args ?? [])
      ? { claudeArgs, given: null }
      : await telegramOfNewSession(context, launchName, sessionName, claudeArgs, reportStage);
  reportStage('claude');
  let name: string;
  try {
    name = await launchInTmux(context, {
      name: launchName,
      cwd,
      cardId,
      resume: null,
      claudeArgs: telegram.claudeArgs,
      proxy: launchProxyOf(context.db, null),
      profile,
      telegramDeclined: !telegramBot,
      ...(telegram.given === null ? {} : { telegramStateDir: telegram.given.stateDir }),
    });
  } catch (error) {
    if (telegram.given !== null) context.bots.cancelReservation(telegram.given.bot);
    throw error;
  }
  context.cardLaunches.set(cardId, name);
  if (telegram.given !== null) {
    context.greetings.greet(telegram.given.bot, {
      sessionName,
      folder: cwd,
      card: { id: cardId, title: card.title },
    });
  }
  return created({ target: name, sessionId: null, ...noticeOf(telegram), stages: [...stages] });
}

interface TelegramOfNewSession extends TelegramOfLaunch {
  readonly given: { readonly bot: TelegramBot; readonly stateDir: string } | null;
}

async function telegramOfNewSession(
  context: RouteContext,
  launchName: string,
  displayName: string,
  claudeArgs: readonly string[],
  reportStage: BotStageReport,
): Promise<TelegramOfNewSession> {
  const giving = await context.bots.reserveForLaunch(launchName, displayName, reportStage);
  if (giving.kind === 'given') {
    return {
      claudeArgs: withTelegramChannel(claudeArgs),
      given: giving,
      ...(giving.notice === undefined ? {} : { telegramNotice: giving.notice }),
    };
  }
  return {
    claudeArgs,
    given: null,
    ...(giving.kind === 'failed' ? { telegramNotice: giving.notice } : {}),
  };
}

export async function listSessionCopies(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const { copies, shownPane } = await copiesOf(context, sessionId);
  return ok({
    copies: copies.map((copy) => ({
      pid: copy.pid,
      target: copy.pane?.paneId ?? null,
      shown: isShown(copy, shownPane),
    })),
  });
}

export function keepShownCopy(context: RouteContext, sessionId: string): Promise<RouteResult> {
  return context.launches.hold(sessionKey(sessionId), async () => {
    const { copies, shownPane } = await copiesOf(context, sessionId);
    if (!copies.some((copy) => isShown(copy, shownPane))) {
      throw new HttpError(409, 'The board shows no copy of this session to keep');
    }
    const stopped: number[] = [];
    const refused: { pid: number; reason: StopOutcome }[] = [];
    for (const copy of copies.filter((candidate) => !isShown(candidate, shownPane))) {
      const outcome = await context.stopClaude(copy.pid);
      if (outcome === 'stopped' || outcome === 'not-running') stopped.push(copy.pid);
      else refused.push({ pid: copy.pid, reason: outcome });
    }
    return ok({ stopped, refused });
  });
}
