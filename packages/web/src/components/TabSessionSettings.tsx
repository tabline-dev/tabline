import type { CardSummary } from '@tracker/core/types';
import { endSession, pauseSession, updateCard } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { RefusalToast } from './RefusalToast.tsx';
import { SessionSettings } from './SessionSettings.tsx';

export interface TabSessionSettingsProps {
  readonly summary: CardSummary;
}

export function TabSessionSettings({ summary }: TabSessionSettingsProps) {
  const { error, perform, clearError } = useAction();
  const { card, latestSession } = summary;
  const currentSession =
    latestSession !== null && latestSession.state !== 'ended' ? latestSession : null;
  const sessionLive =
    terminalActionOf(latestSession === null ? [] : [latestSession]).kind === 'open';
  const sessionPaused = currentSession?.state === 'paused';
  return (
    <>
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
      />
      {error !== null && <RefusalToast message={error} onDismiss={clearError} />}
    </>
  );
}
