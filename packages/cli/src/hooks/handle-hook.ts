import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  abandonStepQuestions,
  answerStepQuestions,
  attachmentsFolderOf,
  type CardSummary,
  cardExists,
  claudeProjectsFolder,
  ensureProject,
  errorLogPath,
  getCard,
  getCardView,
  getProject,
  getSession,
  type HandoffKey,
  inTransaction,
  listCardSummaries,
  pathIsInsideFolder,
  pathsWrittenByOtherSessionsSince,
  pauseCheckOf,
  pauseSession,
  pidSightedLaterByAnotherSession,
  projectRootOf,
  readTranscriptTitle,
  receiveStepQuestions,
  recordCardContext,
  recordHandoff,
  recordIdlePrompt,
  recordLaunchedProfile,
  recordQuestion,
  recordReplyBeforeStop,
  recordRunningAgents,
  recordSession,
  recordSessionFileChange,
  recordSessionFileWrite,
  recordStop,
  recordTelegramInstructionsAtStart,
  recordToolActivity,
  recordToolRunStart,
  type Session,
  SessionNotFound,
  sessionFilePath,
  sessionLaunchProfileId,
  setSessionState,
  setTelegramDeclined,
  settleQuestionOfToolUse,
  settleQuestionsOfSession,
  takeHandoff,
  takeToolRunStart,
  telegramBotIdOfFolder,
  telegramBotOfSession,
  telegramInstructionsForContext,
  trackerHome,
  usageLimitOf,
} from '@tracker/core';
import {
  isClaudeOfUser,
  type ProcessTable,
  processTableOfThisSystem,
} from '@tracker/server/claude-process';
import { bindLaunchedBot, releaseSessionBot } from '@tracker/server/session-bot';
import { positiveIntegerOf } from '../args.ts';
import type { Io } from '../io.ts';
import { renderCard } from '../render-card.ts';
import {
  manualPauseReason,
  usagePauseReason,
  usagePromptBlockReason,
} from '../statusline/usage-text.ts';
import { parseTmuxEnvironment } from '../tmux-environment.ts';
import { type ChangedFile, changedFileAt, filesChangedUnder } from './changed-files.ts';
import type { HookInput } from './hook-input.ts';
import { promptGuidanceOf } from './prompt-guidance.ts';
import { askOnTheCard, askUserQuestionTool, keepAnswers } from './question-on-card.ts';
import { askOnTheCardReminder, endsByAskingTheUser } from './question-reminder.ts';
import { shareReminderFor } from './share-reminder.ts';
import { shellOutputPathsOf } from './shell-output-paths.ts';
import { writtenFileOf } from './written-file.ts';

export const contextLimit = 10_000;

export const unattachedContext =
  'No tracker card is attached to this session. Once the user asks for work, before starting it, ' +
  'create a card for it with `tabline card new` or take an existing one with `tabline card take <id>`. ' +
  'The tracker skill explains how.';

export const cardContextReminder =
  '\n\nThis session works on the card above. Keep it current as you go: see the tracker skill.';

export function cardAttachedNotice(cardId: number): string {
  return `This session works on tracker card #${String(cardId)}. The card follows.\n\n`;
}

export const continueInProgressInstruction =
  '\n\nCards already in progress in this project. If you are continuing one of them, run `tabline card take <id>` instead of creating a new card:';

const lastMessageLimit = 500;
const shellTool = 'Bash';
const shellScanBudgetMs = 150;
const shellScanMaxEntries = 20_000;
const shellFilesPerRunLimit = 50;
const fileClockToleranceMs = 20;
const postHookLatencyAllowanceMs = 2000;
const handoffMaxAgeSeconds = 60;

const askingNotificationTypes: ReadonlySet<string> = new Set([
  'permission_prompt',
  'elicitation_dialog',
  'agent_needs_input',
  'worker_permission_prompt',
  'elicitation_url_dialog',
]);

const idleNotificationType = 'idle_prompt';

const variablesOfTheRunningSession: ReadonlySet<string> = new Set([
  'CLAUDE_PID',
  'TMUX',
  'TMUX_PANE',
  'TABLINE_CARD_ID',
  'TABLINE_CLAUDE_ARGS',
  'TABLINE_LAUNCH_NAME',
  'TABLINE_LAUNCH_PROFILE',
  'TABLINE_TELEGRAM_DECLINED',
  'CLAUDE_ENV_FILE',
  'TELEGRAM_STATE_DIR',
]);

function clearedInTheSameProcess(
  db: DatabaseSync,
  clearedSessionId: string,
  env: NodeJS.ProcessEnv,
): boolean {
  const claudePid = claudePidOf(env);
  if (claudePid === null) return false;
  try {
    return getSession(db, clearedSessionId).claudePid === claudePid;
  } catch (error) {
    if (error instanceof SessionNotFound) return false;
    throw error;
  }
}

function runsUnderAnotherSession(
  input: HookInput,
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
): boolean {
  const runningSessionId = env['CLAUDE_CODE_SESSION_ID'];
  if (runningSessionId === undefined || runningSessionId === '') return false;
  if (runningSessionId === input.sessionId) return false;
  return !(input.source === 'clear' && clearedInTheSameProcess(db, runningSessionId, env));
}

function ioOwnedBy(input: HookInput, db: DatabaseSync, io: Io): Io {
  if (!runsUnderAnotherSession(input, db, io.env)) return io;
  const env = Object.fromEntries(
    Object.entries(io.env).filter(([key]) => !variablesOfTheRunningSession.has(key)),
  );
  return { ...io, env };
}

export async function handleHook(
  event: string,
  input: HookInput,
  db: DatabaseSync,
  receivedIo: Io,
  processes: ProcessTable = processTableOfThisSystem(),
): Promise<void> {
  const io = ioOwnedBy(input, db, receivedIo);
  const stalePid = staleCopyPid(input.sessionId, db, io.env, processes);
  if (stalePid !== undefined) {
    logStaleHook(io.env, event, stalePid, input.sessionId);
    return;
  }
  switch (event) {
    case 'session-start':
      startSession(input, db, io);
      return;
    case 'pre-tool-use':
      if (input.toolName === askUserQuestionTool) {
        await askOnTheCard(input, db, io);
        return;
      }
      startTool(input, db, io);
      return;
    case 'post-tool-use':
    case 'post-tool-use-failure':
    case 'permission-denied':
      if (event === 'post-tool-use') keepAnswers(input, db);
      if (input.toolUseId !== null) settleQuestionOfToolUse(db, input.toolUseId);
      recordToolActivity(db, input.sessionId, {
        endsAsking: input.agentId === null,
        fromSubagent: input.agentId !== null,
      });
      if (event === 'post-tool-use') recordWrittenFile(input, db, io.env);
      if (input.toolName === shellTool) {
        const startedAtMs = shellRunStartOf(input, db);
        if (event !== 'permission-denied' && startedAtMs !== null) {
          recordShellWrittenFiles(input, db, io.env, startedAtMs);
        }
      }
      return;
    case 'subagent-stop':
      if (input.runningAgents !== null) {
        recordRunningAgents(db, input.sessionId, input.runningAgents);
      }
      return;
    case 'user-prompt-submit':
      submitPrompt(input, db, io);
      return;
    case 'notification':
      recordNotification(input, db, io);
      return;
    case 'stop':
      settleQuestionsOfSession(db, input.sessionId);
      stopTurn(input, db, io);
      recordRunningAgents(db, input.sessionId, input.runningAgents ?? 0);
      return;
    case 'interrupt': {
      settleQuestionsOfSession(db, input.sessionId);
      const session = sight(input, db, io);
      abandonStepQuestions(db, session.id);
      setSessionState(db, session.id, 'done');
      return;
    }
    case 'session-end':
      endSession(input, db, io);
      return;
    default:
      throw new Error(`Unknown hook event: ${event}`);
  }
}

function stopTurn(input: HookInput, db: DatabaseSync, io: Io): void {
  const session = sight(input, db, io);
  const reply = input.lastAssistantMessage;
  if (input.stopHookActive || reply === null) {
    recordStop(db, session.id, null);
    return;
  }
  answerStepQuestions(db, session.id, reply);
  const shownReply = shorten(reply, lastMessageLimit);
  const reminder = session.state === 'paused' ? null : stopReminderFor(db, session, reply);
  if (reminder === null) {
    recordStop(db, session.id, shownReply);
    return;
  }
  recordReplyBeforeStop(db, session.id, shownReply);
  io.out(JSON.stringify({ decision: 'block', reason: reminder }));
}

function stopReminderFor(db: DatabaseSync, session: Session, reply: string): string | null {
  const reminders = [
    shareReminderFor(db, session.id, reply),
    session.cardId !== null && endsByAskingTheUser(reply) ? askOnTheCardReminder : null,
  ].filter((reminder) => reminder !== null);
  return reminders.length === 0 ? null : reminders.join('\n\n');
}

function recordWrittenFile(input: HookInput, db: DatabaseSync, env: NodeJS.ProcessEnv): void {
  const written = writtenFileOf(input.toolName, input.toolInput);
  if (written === null) return;
  const path = resolve(input.cwd, written);
  if (isTrackerFile(path, db, env)) return;
  recordSessionFileWrite(db, input.sessionId, path);
}

function isTrackerFile(path: string, db: DatabaseSync, env: NodeJS.ProcessEnv): boolean {
  return (
    pathIsInsideFolder(path, resolve(trackerHome(env))) ||
    pathIsInsideFolder(path, attachmentsFolderOf(db))
  );
}

function shellRunKeyOf(input: HookInput): string {
  return input.toolUseId ?? '';
}

function shellRunStartOf(input: HookInput, db: DatabaseSync): number | null {
  const recorded = takeToolRunStart(db, input.sessionId, shellRunKeyOf(input));
  const reported = input.durationMs === null ? null : Date.now() - input.durationMs;
  if (recorded === null || reported === null) return recorded ?? reported;
  const waitedForApproval = reported - recorded > postHookLatencyAllowanceMs;
  return waitedForApproval ? reported - postHookLatencyAllowanceMs : recorded;
}

function scannedRootOf(input: HookInput, db: DatabaseSync): string {
  const cwd = resolve(input.cwd);
  const projectPath = sessionProjectPathOf(input.sessionId, db);
  if (projectPath === null || !pathIsInsideFolder(cwd, projectPath)) return projectRootOf(cwd);
  return nearestRepositoryTopOf(cwd, projectPath) ?? projectPath;
}

function sessionProjectPathOf(sessionId: string, db: DatabaseSync): string | null {
  try {
    return getProject(db, getSession(db, sessionId).projectId).path;
  } catch (error) {
    if (error instanceof SessionNotFound) return null;
    throw error;
  }
}

function nearestRepositoryTopOf(folder: string, projectPath: string): string | null {
  if (existsSync(join(folder, '.git'))) return folder;
  if (folder === projectPath) return null;
  const parent = dirname(folder);
  return parent === folder ? null : nearestRepositoryTopOf(parent, projectPath);
}

function shellCommandOf(toolInput: unknown): string {
  if (typeof toolInput !== 'object' || toolInput === null) return '';
  const command: unknown = (toolInput as Record<string, unknown>)['command'];
  return typeof command === 'string' ? command : '';
}

function recordShellWrittenFiles(
  input: HookInput,
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  startedAtMs: number,
): void {
  const sinceMs = startedAtMs - fileClockToleranceMs;
  const home = env['HOME'] ?? homedir();
  const budget = { deadlineMs: Date.now() + shellScanBudgetMs, maxEntries: shellScanMaxEntries };
  const named = shellOutputPathsOf(shellCommandOf(input.toolInput), home)
    .map((path) => changedFileAt(resolve(input.cwd, path), sinceMs))
    .filter((file): file is ChangedFile => file !== null);
  const scanned = filesChangedUnder(scannedRootOf(input, db), home, sinceMs, budget);
  const writtenElsewhere = pathsWrittenByOtherSessionsSince(
    db,
    input.sessionId,
    new Date(sinceMs).toISOString(),
  );
  const newestFirst = [...new Map([...scanned, ...named].map((file) => [file.path, file])).values()]
    .filter((file) => !writtenElsewhere.has(file.path) && !isTrackerFile(file.path, db, env))
    .sort((left, right) => right.changedAtMs - left.changedAtMs)
    .slice(0, shellFilesPerRunLimit);
  newestFirst.forEach((file) => {
    recordSessionFileChange(db, input.sessionId, file.path);
  });
}

function startTool(input: HookInput, db: DatabaseSync, io: Io): void {
  const abandonedQuestion = input.agentId === null && settleQuestionsOfSession(db, input.sessionId);
  if (deniedWhilePaused(input, db, io)) return;
  recordToolActivity(db, input.sessionId, {
    endsAsking: abandonedQuestion,
    fromSubagent: input.agentId !== null,
  });
  if (input.toolName === shellTool) {
    recordToolRunStart(db, input.sessionId, shellRunKeyOf(input), Date.now());
  }
}

function recordNotification(input: HookInput, db: DatabaseSync, io: Io): void {
  const notificationType = input.notificationType;
  if (notificationType === null) return;
  if (askingNotificationTypes.has(notificationType)) {
    recordQuestion(db, sight(input, db, io).id, input.message);
  } else if (notificationType === idleNotificationType) {
    recordIdlePrompt(db, sight(input, db, io).id);
  }
}

function sight(
  input: HookInput,
  db: DatabaseSync,
  io: Io,
  cardIdHint: number | null = cardIdHintOf(io.env),
  startedIn: string | null = null,
  newLaunch = false,
): Session {
  const tmux = parseTmuxEnvironment(io.env['TMUX']);
  return recordSession(db, {
    id: input.sessionId,
    projectId: ensureProject(db, projectRootOf(input.cwd)).id,
    tmuxTarget: io.env['TMUX'] === undefined ? null : (io.env['TMUX_PANE'] ?? null),
    tmuxSocket: tmux?.socketPath ?? null,
    tmuxServerPid: tmux?.serverPid ?? null,
    cardIdHint,
    title: readTranscriptTitle(
      input.transcriptPath,
      claudeProjectsFolder(io.env, io.env['HOME'] ?? homedir()),
    ),
    claudePid: claudePidOf(io.env),
    cwd: startedIn,
    claudeArgs: launchArgsOf(io.env),
    claudeArgsOfNewLaunch: newLaunch,
  });
}

function launchArgsOf(env: NodeJS.ProcessEnv): string[] | null {
  const raw = env['TABLINE_CLAUDE_ARGS'];
  if (raw === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const args = parsed.filter((entry): entry is string => typeof entry === 'string');
  return args.length === parsed.length ? args : null;
}

function staleCopyPid(
  sessionId: string,
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
): number | null | undefined {
  let recordedPid: number | null;
  try {
    recordedPid = getSession(db, sessionId).claudePid;
  } catch (error) {
    if (error instanceof SessionNotFound) return undefined;
    throw error;
  }
  const hookPid = claudePidOf(env);
  if (recordedPid === null || hookPid === null || recordedPid === hookPid) return undefined;
  if (pidSightedLaterByAnotherSession(db, sessionId, recordedPid)) return undefined;
  return isClaudeOfUser(processes, processes.read(recordedPid)) ? hookPid : undefined;
}

function logStaleHook(
  env: NodeJS.ProcessEnv,
  event: string,
  stalePid: number | null,
  sessionId: string,
): void {
  const home = trackerHome(env);
  mkdirSync(home, { recursive: true });
  appendFileSync(
    errorLogPath(home),
    `${new Date().toISOString()} ${event} from stale Claude Code process ${String(stalePid)} of session ${sessionId} ignored\n`,
  );
}

function claudePidOf(env: NodeJS.ProcessEnv): number | null {
  const claudePid = env['CLAUDE_PID'];
  return claudePid === undefined ? null : positiveIntegerOf(claudePid);
}

function handoffKeyOf(env: NodeJS.ProcessEnv): HandoffKey {
  const tmux = parseTmuxEnvironment(env['TMUX']);
  return {
    processId: claudePidOf(env),
    tmuxSocket: tmux?.socketPath ?? null,
    tmuxServerPid: tmux?.serverPid ?? null,
    tmuxTarget: tmux === null ? null : (env['TMUX_PANE'] ?? null),
  };
}

function recordedClaudePidOf(db: DatabaseSync, sessionId: string): number | null {
  try {
    return getSession(db, sessionId).claudePid;
  } catch (error) {
    if (error instanceof SessionNotFound) return null;
    throw error;
  }
}

function endSession(input: HookInput, db: DatabaseSync, io: Io): void {
  settleQuestionsOfSession(db, input.sessionId);
  const recordedPid = recordedClaudePidOf(db, input.sessionId);
  const session = sight(input, db, io);
  abandonStepQuestions(db, session.id);
  setSessionState(db, session.id, 'ended');
  if (input.reason === 'clear') {
    if (session.cardId !== null && !isDone(db, session.cardId)) {
      recordHandoff(db, handoffKeyOf(io.env), session.cardId);
    }
    return;
  }
  const telegramBotId = boardBotIdOf(io.env);
  const hookPid = claudePidOf(io.env);
  const sameProcess = recordedPid === null || hookPid === null || recordedPid === hookPid;
  if (telegramBotId !== null && sameProcess) releaseSessionBot(db, session.id, telegramBotId);
}

function boardBotIdOf(env: NodeJS.ProcessEnv): string | null {
  const stateDir = env['TELEGRAM_STATE_DIR'];
  return stateDir === undefined ? null : telegramBotIdOfFolder(trackerHome(env), stateDir);
}

function bindBoardBot(
  input: HookInput,
  db: DatabaseSync,
  sessionId: string,
  env: NodeJS.ProcessEnv,
): void {
  const telegramBotId = boardBotIdOf(env);
  if (telegramBotId === null) return;
  bindLaunchedBot(
    db,
    telegramBotId,
    sessionId,
    env['TABLINE_LAUNCH_NAME'] ?? null,
    (holderId) => input.source === 'clear' && clearedInTheSameProcess(db, holderId, env),
  );
}

function isDone(db: DatabaseSync, cardId: number): boolean {
  return cardExists(db, cardId) && getCard(db, cardId).status === 'done';
}

function sightAtStart(input: HookInput, db: DatabaseSync, io: Io): Session {
  if (input.source !== 'clear') {
    const newLaunch = input.source === 'startup' || input.source === 'resume';
    return sight(input, db, io, cardIdHintOf(io.env), input.cwd, newLaunch);
  }
  return inTransaction(db, () => {
    const session = sight(input, db, io, null, input.cwd);
    if (session.cardId !== null) return session;
    const handedOver = takeHandoff(db, handoffKeyOf(io.env), handoffMaxAgeSeconds);
    const carried = handedOver !== null && !isDone(db, handedOver) ? handedOver : null;
    const launchHint = cardIdHintOf(io.env);
    const fallback = launchHint !== null && !isDone(db, launchHint) ? launchHint : null;
    const hint = carried ?? fallback;
    return hint === null ? session : sight(input, db, io, hint, input.cwd);
  });
}

function cardIdHintOf(env: NodeJS.ProcessEnv): number | null {
  const raw = env['TABLINE_CARD_ID'];
  return raw === undefined ? null : positiveIntegerOf(raw);
}

function telegramInstructionsContext(instructions: string): string {
  return `\n\nTelegram messages reach this session through the telegram channel. The user's instructions for them: ${instructions}`;
}

export const telegramFilesContext =
  '\n\nIf the user sends /files in Telegram, run `tabline share --list` and reply with that list; when they pick a file, run `tabline share <path> "<title>"` to send it to them.';

function telegramContextOf(db: DatabaseSync, sessionId: string): string {
  if (telegramBotOfSession(db, sessionId) === null) {
    recordTelegramInstructionsAtStart(db, sessionId, null);
    return '';
  }
  const instructions = telegramInstructionsForContext(db, sessionId);
  recordTelegramInstructionsAtStart(db, sessionId, instructions);
  return instructions === ''
    ? telegramFilesContext
    : telegramFilesContext + telegramInstructionsContext(instructions);
}

function recordLaunchProfileOfStart(
  input: HookInput,
  db: DatabaseSync,
  sessionId: string,
  env: NodeJS.ProcessEnv,
): void {
  const launched = input.source === 'startup' || input.source === 'clear';
  const resumedWithout =
    input.source === 'resume' && sessionLaunchProfileId(db, sessionId) === null;
  if (!launched && !resumedWithout) return;
  const raw = env['TABLINE_LAUNCH_PROFILE'];
  const profileId = raw === undefined ? null : positiveIntegerOf(raw);
  if (profileId !== null) recordLaunchedProfile(db, sessionId, profileId);
}

function recordTelegramChoiceOfStart(
  input: HookInput,
  db: DatabaseSync,
  sessionId: string,
  env: NodeJS.ProcessEnv,
): void {
  const launched = input.source === 'startup' || input.source === 'clear';
  if (launched && env['TABLINE_TELEGRAM_DECLINED'] === '1')
    setTelegramDeclined(db, sessionId, true);
}

function startSession(input: HookInput, db: DatabaseSync, io: Io): void {
  const session = sightAtStart(input, db, io);
  recordTelegramChoiceOfStart(input, db, session.id, io.env);
  recordLaunchProfileOfStart(input, db, session.id, io.env);
  exportSessionId(io.env['CLAUDE_ENV_FILE'], session.id);
  let bindFailure: Error | null = null;
  try {
    bindBoardBot(input, db, session.id, io.env);
  } catch (error) {
    bindFailure = error instanceof Error ? error : new Error(String(error));
  }
  const telegram = telegramContextOf(db, session.id);
  const limit = contextLimit - telegram.length;
  const additionalContext =
    session.cardId === null
      ? unattachedContextWith(inProgressCardsOf(db, session.projectId), limit)
      : cardContext(db, session.cardId, limit);
  recordCardContext(db, session.id, session.cardId);
  writeContext(io, 'SessionStart', additionalContext + telegram);
  if (bindFailure !== null) throw bindFailure;
}

function toolDenialOf(db: DatabaseSync, sessionId: string): string | null {
  const check = pauseCheckOf(db, sessionId);
  if (check === null) return null;
  if (check.state === 'paused' && check.pauseReason === 'manual') return manualPauseReason;
  const limit = usageLimitOf(check, new Date());
  return limit === null ? null : usagePauseReason(limit);
}

function promptBlockOf(db: DatabaseSync, sessionId: string): string | null {
  const limit = usageLimitOf(pauseCheckOf(db, sessionId), new Date());
  return limit === null ? null : usagePromptBlockReason(limit);
}

function recordUsagePause(db: DatabaseSync, sessionId: string): void {
  const check = pauseCheckOf(db, sessionId);
  if (check === null || check.pauseReason === 'manual') return;
  const limit = usageLimitOf(check, new Date());
  if (limit === null) return;
  const alreadyPaused =
    check.state === 'paused' &&
    check.pauseReason === 'usage' &&
    check.pausedUntil === limit.pausedUntil;
  if (!alreadyPaused) pauseSession(db, sessionId, 'usage', limit.pausedUntil);
}

function deniedWhilePaused(input: HookInput, db: DatabaseSync, io: Io): boolean {
  const reason = toolDenialOf(db, input.sessionId);
  if (reason === null) return false;
  io.out(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  recordUsagePause(db, input.sessionId);
  return true;
}

function submitPrompt(input: HookInput, db: DatabaseSync, io: Io): void {
  settleQuestionsOfSession(db, input.sessionId);
  const sighted = sight(input, db, io);
  const reason = promptBlockOf(db, sighted.id);
  if (reason !== null) {
    io.out(JSON.stringify({ decision: 'block', reason }));
    recordUsagePause(db, sighted.id);
    return;
  }
  const session = setSessionState(db, sighted.id, 'working');
  if (input.prompt !== null) receiveStepQuestions(db, session.id, input.prompt);
  const guidance = promptGuidanceOf(db, session.cardId, input.prompt);
  if (session.cardId === null || session.cardId === session.contextCardId) {
    if (guidance !== null) writeContext(io, 'UserPromptSubmit', guidance);
    return;
  }
  const notice = cardAttachedNotice(session.cardId);
  const ending = guidance === null ? '' : `\n\n${guidance}`;
  const limit = contextLimit - notice.length - ending.length;
  const additionalContext = notice + cardContext(db, session.cardId, limit) + ending;
  recordCardContext(db, session.id, session.cardId);
  writeContext(io, 'UserPromptSubmit', additionalContext);
}

function cardContext(db: DatabaseSync, cardId: number, limit: number): string {
  return (
    renderCard(getCardView(db, cardId), {
      pathOfFile: (fileId) => sessionFilePath(db, fileId),
      recentNotes: 3,
      maxLength: limit - cardContextReminder.length,
    }) + cardContextReminder
  );
}

function writeContext(io: Io, hookEventName: string, additionalContext: string): void {
  io.out(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } }));
}

function inProgressCardsOf(db: DatabaseSync, projectId: number): CardSummary[] {
  return listCardSummaries(db, { projectId }).filter(
    (summary) => summary.card.status === 'in_progress',
  );
}

function unattachedContextWith(inProgress: readonly CardSummary[], limit: number): string {
  if (inProgress.length === 0) return unattachedContext;
  const lines = inProgress.map(
    (summary) =>
      `- #${String(summary.card.id)} ${summary.card.title} (${String(summary.doneCount)}/${String(summary.itemCount)} done)`,
  );
  const context = `${unattachedContext}${continueInProgressInstruction}\n${lines.join('\n')}`;
  return context.length > limit ? context.slice(0, limit) : context;
}

function exportSessionId(envFile: string | undefined, sessionId: string): void {
  if (envFile === undefined || envFile === '') return;
  appendFileSync(envFile, `export TABLINE_SESSION_ID=${singleQuoted(sessionId)}\n`);
}

function singleQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function shorten(message: string, limit: number): string {
  if (message.length <= limit) return message;
  const lastKept = message.charCodeAt(limit - 2);
  const cut = lastKept >= 0xd800 && lastKept <= 0xdbff ? limit - 2 : limit - 1;
  return `${message.slice(0, cut)}…`;
}
