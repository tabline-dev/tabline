import type { SessionLaunchProfile } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import {
  getSessionLaunchProfile,
  restartWithNewProfile,
  saveSessionLaunchProfile,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { IconLabel, icons } from './IconLabel.tsx';
import { proxyAppliesAfterRestart } from './SessionProxySection.tsx';
import { SessionRow, SessionSettingsSection } from './SessionSettingsSection.tsx';

export interface SessionLaunchProfileSectionProps {
  readonly sessionId: string;
}

interface Loaded {
  readonly sessionId: string;
  readonly profile: SessionLaunchProfile;
}

export function SessionLaunchProfileSection({ sessionId }: SessionLaunchProfileSectionProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const save = useAction();
  const restart = useAction();
  const profile = loaded?.sessionId === sessionId ? loaded.profile : null;
  useEffect(() => {
    let current = true;
    getSessionLaunchProfile(sessionId)
      .then((answer) => {
        if (current) setLoaded({ sessionId, profile: answer });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [sessionId]);
  if (profile === null) return null;
  if (profile.profiles.length === 0 && profile.profileId === null) return null;
  const error = save.error ?? restart.error;
  return (
    <SessionSettingsSection title="Launch profile" icon={icons.profile}>
      {profile.appliesAfterRestart && (
        <SessionRow wide label={proxyAppliesAfterRestart}>
          <button
            className="icon-button"
            type="button"
            disabled={restart.pending}
            onClick={() => {
              restart.perform(async () => {
                await restartWithNewProfile(sessionId);
                setLoaded({ sessionId, profile: await getSessionLaunchProfile(sessionId) });
              });
            }}
          >
            <IconLabel icon={icons.restart}>Restart now</IconLabel>
          </button>
        </SessionRow>
      )}
      <SessionRow label="Profile">
        <select
          className="session-launch-profile"
          aria-label="Launch profile"
          value={profile.profileId === null ? '' : String(profile.profileId)}
          disabled={save.pending || restart.pending}
          onChange={(event) => {
            const chosen = event.target.value === '' ? null : Number(event.target.value);
            save.perform(async () => {
              setLoaded({
                sessionId,
                profile: await saveSessionLaunchProfile(sessionId, chosen),
              });
            });
          }}
        >
          <option value="">Default (claude)</option>
          {profile.profiles.map((choice) => (
            <option key={choice.id} value={String(choice.id)}>
              {choice.name}
            </option>
          ))}
        </select>
      </SessionRow>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </SessionSettingsSection>
  );
}
