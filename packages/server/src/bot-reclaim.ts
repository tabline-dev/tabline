import { inTransaction, type TelegramBot, telegramBotsOfDoneCards } from '@tracker/core';
import type { KeyedLock } from './keyed-lock.ts';
import { type SessionView, sessionKey, sessionRunsAnywhere } from './session-launch.ts';
import type { ReclaimedBot } from './telegram/bot-pool.ts';
import { botSessionNameOf, releaseSessionBot } from './telegram/session-bot.ts';

export interface BotReclaimContext extends SessionView {
  readonly launches: KeyedLock;
}

type ClaimBot = (bot: TelegramBot) => void;

export async function reclaimBotOfDoneCard(
  context: BotReclaimContext,
  requesterSessionId: string | null,
  claim: ClaimBot,
): Promise<ReclaimedBot | null> {
  for (const candidate of telegramBotsOfDoneCards(context.db, requesterSessionId)) {
    const holderId = candidate.sessionId;
    if (holderId === null) continue;
    const taking = context.launches.holdIfFree(sessionKey(holderId), () =>
      takeFromStoppedSession(context, candidate, holderId, claim),
    );
    const taken = taking === null ? null : await taking;
    if (taken !== null) return taken;
  }
  return null;
}

async function takeFromStoppedSession(
  context: BotReclaimContext,
  candidate: TelegramBot,
  holderId: string,
  claim: ClaimBot,
): Promise<ReclaimedBot | null> {
  if (await sessionRunsAnywhere(context, holderId)) return null;
  const holderName = botSessionNameOf(context.db, holderId) ?? 'another session';
  return inTransaction(context.db, () => {
    const stillHeld = telegramBotsOfDoneCards(context.db, null).some(
      (bot) => bot.id === candidate.id && bot.sessionId === holderId,
    );
    if (!stillHeld) return null;
    const released = releaseSessionBot(context.db, holderId, candidate.telegramBotId);
    if (released === null) return null;
    claim(released);
    return { bot: released, holderName };
  });
}
