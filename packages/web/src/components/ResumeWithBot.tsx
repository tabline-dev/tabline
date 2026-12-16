import { useEffect, useState } from 'react';
import { getSessionTelegram, getTelegramStatus } from '../api/client.ts';
import { useDevicePermissions } from '../workbench/device-access.ts';
import { botsUnavailableReasonOf } from '../workbench/use-telegram-readiness.ts';
import { ResumeButton, type ResumeButtonProps } from './ResumeButton.tsx';

interface BotOffer {
  readonly usedByDefault: boolean;
  readonly unavailable: string | null;
}

async function loadBotOffer(sessionId: string): Promise<BotOffer | null> {
  const [telegram, status] = await Promise.all([
    getSessionTelegram(sessionId),
    getTelegramStatus(),
  ]);
  if (telegram.ownBot) return null;
  const unavailable =
    telegram.bot === null || !status.enabled ? botsUnavailableReasonOf(status) : null;
  return { usedByDefault: unavailable === null && !telegram.declined, unavailable };
}

export type ResumeSession = (sessionId: string, telegramBot?: boolean) => void;

export interface ResumeWithBotProps extends Omit<ResumeButtonProps, 'onResume'> {
  readonly sessionId: string;
  readonly onResume: ResumeSession;
}

export function ResumeWithBot({ sessionId, onResume, ...button }: ResumeWithBotProps) {
  const limited = useDevicePermissions()?.access === 'limited';
  const [offer, setOffer] = useState<BotOffer | null>(null);
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => {
    if (limited) return;
    let current = true;
    loadBotOffer(sessionId)
      .then((loaded) => {
        if (current) setOffer(loaded);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [sessionId, limited]);
  return (
    <div className="resume-with-bot">
      <ResumeButton
        {...button}
        onResume={() => {
          if (chosen === null) onResume(sessionId);
          else onResume(sessionId, chosen);
        }}
      />
      {offer !== null && !limited && (
        <label
          className="resume-bot-check"
          title={offer.unavailable ?? 'Connects the session to its Telegram bot'}
        >
          <input
            type="checkbox"
            checked={chosen ?? offer.usedByDefault}
            disabled={offer.unavailable !== null || button.disabled || button.resuming}
            onChange={(event) => {
              setChosen(event.target.checked);
            }}
          />
          Telegram bot
        </label>
      )}
    </div>
  );
}
