import { appendFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import {
  type CardSummary,
  ensureProject,
  getCardView,
  listCardSummaries,
  recordSession,
  recordStop,
  type Session,
  setSessionState,
} from '@tracker/core';
import { positiveIntegerOf } from '../args.ts';
import { projectRootOf } from '../git-root.ts';
import type { Io } from '../io.ts';
import { renderCard } from '../render-card.ts';
import { parseTmuxEnvironment } from '../tmux-environment.ts';
import type { HookInput } from './hook-input.ts';

export const contextLimit = 10_000;

export const unattachedContext =
  'No tracker card is attached to this session. Once the work has a plan of two or more steps, ' +
  'create a card for it with `trk card new` or take an existing one with `trk card take <id>`. ' +
  'The tracker skill explains how.';

export const cardContextReminder =
  '\n\nThis session works on the card above. Keep it current as you go: see the tracker skill.';

export const continueInProgressInstruction =
  '\n\nCards already in progress in this project. If you are continuing one of them, run `trk card take <id>` instead of creating a new card:';

const lastMessageLimit = 500;

const waitingNotificationTypes = new Set([
  'permission_prompt',
  'idle_prompt',
  'elicitation_dialog',
  'agent_needs_input',
]);

export function handleHook(event: string, input: HookInput, db: DatabaseSync, io: Io): void {
  switch (event) {
    case 'session-start':
      startSession(input, db, io);
      return;
    case 'user-prompt-submit':
      setSessionState(db, sight(input, db, io).id, 'working');
      return;
    case 'notification':
      if (input.notificationType !== null && waitingNotificationTypes.has(input.notificationType)) {
        setSessionState(db, sight(input, db, io).id, 'waiting_for_you');
      }
      return;
    case 'stop':
      if (!input.stopHookActive) {
        const message =
          input.lastAssistantMessage === null
            ? null
            : shorten(input.lastAssistantMessage, lastMessageLimit);
        recordStop(db, sight(input, db, io).id, message);
      }
      return;
    case 'session-end':
      setSessionState(db, sight(input, db, io).id, 'ended');
      return;
    default:
      throw new Error(`Unknown hook event: ${event}`);
  }
}

function sight(input: HookInput, db: DatabaseSync, io: Io): Session {
  const tmux = parseTmuxEnvironment(io.env['TMUX']);
  return recordSession(db, {
    id: input.sessionId,
    projectId: ensureProject(db, projectRootOf(input.cwd)).id,
    tmuxTarget: io.env['TMUX'] === undefined ? null : (io.env['TMUX_PANE'] ?? null),
    tmuxSocket: tmux?.socketPath ?? null,
    tmuxServerPid: tmux?.serverPid ?? null,
    cardIdHint: cardIdHintOf(io.env),
  });
}

function cardIdHintOf(env: NodeJS.ProcessEnv): number | null {
  const raw = env['TRK_CARD_ID'];
  return raw === undefined ? null : positiveIntegerOf(raw);
}

function startSession(input: HookInput, db: DatabaseSync, io: Io): void {
  const session = sight(input, db, io);
  exportSessionId(io.env['CLAUDE_ENV_FILE'], session.id);
  const additionalContext =
    session.cardId === null
      ? unattachedContextWith(inProgressCardsOf(db, session.projectId))
      : renderCard(getCardView(db, session.cardId), {
          recentNotes: 3,
          maxLength: contextLimit - cardContextReminder.length,
        }) + cardContextReminder;
  io.out(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }),
  );
}

function inProgressCardsOf(db: DatabaseSync, projectId: number): CardSummary[] {
  return listCardSummaries(db, { projectId }).filter(
    (summary) => summary.card.status === 'in_progress',
  );
}

function unattachedContextWith(inProgress: readonly CardSummary[]): string {
  if (inProgress.length === 0) return unattachedContext;
  const lines = inProgress.map(
    (summary) =>
      `- #${String(summary.card.id)} ${summary.card.title} (${String(summary.doneCount)}/${String(summary.itemCount)} done)`,
  );
  const context = `${unattachedContext}${continueInProgressInstruction}\n${lines.join('\n')}`;
  return context.length > contextLimit ? context.slice(0, contextLimit) : context;
}

function exportSessionId(envFile: string | undefined, sessionId: string): void {
  if (envFile === undefined || envFile === '') return;
  appendFileSync(envFile, `export TRK_SESSION_ID=${shellQuote(sessionId)}\n`);
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function shorten(message: string, limit: number): string {
  return message.length > limit ? `${message.slice(0, limit - 1)}…` : message;
}
