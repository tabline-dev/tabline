import type { CardSummary } from '@tracker/core/types';
import { endSession, pauseSession, updateCard } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { SessionSettings } from './SessionSettings.tsx';
import { SessionTelegramSection } from './SessionTelegramSection.tsx';

export interface TabSessionSettingsProps {
  readonly summary: CardSummary;
  readonly onRefusal: (message: string) => void;
}

export function TabSessionSettings({ summary, onRefusal }: TabSessionSettingsProps) {
  const { card, currentSession, latestSession } = summary;
  const telegramSession = currentSession ?? latestSession;
  const sessionLive =
    terminalActionOf(currentSession === null ? [] : [currentSession]).kind === 'open';
  const sessionPaused = currentSession?.state === 'paused';
  const perform = (action: () => Promise<unknown>) => {
    action().catch((cause: unknown) => {
      onRefusal(messageOf(cause));
    });
  };
  return (
    <SessionSettings
      cardTitle={card.title}
      autoSend={card.autoSend}
      pauseAtPercent={card.pauseAtPercent}
      pausable={sessionLive && !sessionPaused && currentSession !== null}
      onAutoSendChange={(autoSend) => {
        perform(() => updateCard(card.id, { autoSend }));
      }}
      onPauseAtPercentChange={(pauseAtPercent) => {
        perform(() => updateCard(card.id, { pauseAtPercent }));
      }}
      onPauseNow={() => {
        if (currentSession !== null) perform(() => pauseSession(currentSession.id));
      }}
      endable={sessionLive && currentSession !== null}
      onEndSession={() => {
        if (currentSession !== null) perform(() => endSession(currentSession.id));
      }}
    >
      {telegramSession !== null && <SessionTelegramSection sessionId={telegramSession.id} />}
    </SessionSettings>
  );
}
