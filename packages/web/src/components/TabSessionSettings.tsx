import type { CardSummary } from '@tracker/core/types';
import { endSession, pauseSession, setSessionIcon, updateCard } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { useDevicePermissions } from '../workbench/device-access.ts';
import { SessionClaudeArguments } from './SessionClaudeArguments.tsx';
import { SessionLaunchProfileSection } from './SessionLaunchProfileSection.tsx';
import { SessionProxySection } from './SessionProxySection.tsx';
import { SessionSettings } from './SessionSettings.tsx';
import { SessionTelegramSection } from './SessionTelegramSection.tsx';

export interface TabSessionSettingsProps {
  readonly summary: CardSummary;
  readonly onRefusal: (message: string) => void;
  readonly tourTarget?: string | null;
}

export function TabSessionSettings({
  summary,
  onRefusal,
  tourTarget = null,
}: TabSessionSettingsProps) {
  const { card, currentSession, latestSession } = summary;
  const permissions = useDevicePermissions();
  const namedSession = currentSession ?? latestSession;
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
      tourTarget={tourTarget}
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
      onRename={(title) => {
        perform(() => updateCard(card.id, { title }));
      }}
      icon={namedSession?.icon ?? null}
      onIconChange={
        namedSession === null
          ? null
          : (icon) => {
              perform(() => setSessionIcon(namedSession.id, icon));
            }
      }
    >
      {namedSession !== null && (
        <SessionClaudeArguments sessionId={namedSession.id} claudeArgs={namedSession.claudeArgs} />
      )}
      {namedSession !== null && permissions?.access === 'full' && (
        <SessionLaunchProfileSection sessionId={namedSession.id} />
      )}
      {namedSession !== null && permissions?.access === 'full' && (
        <SessionProxySection sessionId={namedSession.id} />
      )}
      {namedSession !== null && permissions?.access === 'full' && (
        <SessionTelegramSection sessionId={namedSession.id} />
      )}
    </SessionSettings>
  );
}
