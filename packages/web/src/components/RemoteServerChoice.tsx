import { useId } from 'react';
import type { RemoteHealth } from '../workbench/remote-status.ts';
import { RemoteBlock, remoteBlockIcons } from './RemoteTab.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export function RemoteServerChoice({
  health,
  managing,
  onManage,
}: {
  readonly health: RemoteHealth;
  readonly managing: boolean;
  readonly onManage: ((managing: boolean) => void) | null;
}) {
  const id = useId();
  return (
    <RemoteBlock title="Server" icon={remoteBlockIcons.server}>
      <div className="server-options" role="radiogroup" aria-label="Server for remote access">
        <div className="server-option server-option-planned">
          <input
            type="radio"
            id={`${id}-tabline`}
            name={id}
            disabled
            aria-describedby={`${id}-tabline-about`}
          />
          <div className="server-option-text">
            <label htmlFor={`${id}-tabline`}>Tabline server</label>
            <span className="plan-card-badge">Pro, planned</span>
            <p id={`${id}-tabline-about`}>
              We run the server, so there is nothing to install.{' '}
              <a href="#profile">Join the waitlist</a>
            </p>
          </div>
        </div>
        <div className="server-option">
          <input
            type="radio"
            id={`${id}-own`}
            name={id}
            defaultChecked
            aria-describedby={`${id}-own-about`}
          />
          <div className="server-option-text">
            <label htmlFor={`${id}-own`}>Your own server</label>
            <span className="plan-card-badge">Free</span>
            <p id={`${id}-own-about`}>
              The board installs a relay on your server over SSH, or connects to one you already
              run.
            </p>
            <div className="server-option-status">
              <StatusIndicator tone={health.tone} label={health.word} />
              <span>{health.fact}</span>
            </div>
          </div>
          {onManage !== null && (
            <button
              type="button"
              aria-expanded={managing}
              onClick={() => {
                onManage(!managing);
              }}
            >
              {managing ? 'Done' : 'Edit'}
            </button>
          )}
        </div>
      </div>
    </RemoteBlock>
  );
}
