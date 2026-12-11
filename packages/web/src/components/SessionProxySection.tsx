import type { ProxyStatus, ProxyView, SessionProxy, SessionProxyKind } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  getSessionProxy,
  restartWithNewProxy,
  type SessionProxyRequest,
  saveSessionProxy,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { proxyFieldText, proxyRequestOf } from '../workbench/proxy-field.ts';
import { ProxyCheckButton } from './ProxyCheckButton.tsx';
import { noProxyPlaceholder, proxyUrlPlaceholder } from './ProxySetting.tsx';
import { SessionSettingsSection } from './SessionSettingsSection.tsx';

export const proxyAppliesAfterRestart = 'Applies after restart';

export interface SessionProxySectionProps {
  readonly sessionId: string;
}

interface Loaded {
  readonly sessionId: string;
  readonly proxy: SessionProxy;
}

function boardDefaultLabel(proxy: SessionProxy): string {
  return `Board default (${proxy.boardDefault === null ? 'none' : proxyFieldText(proxy.boardDefault)})`;
}

function ProxyChoices({
  proxy,
  chosen,
  disabled,
  onChoose,
}: {
  readonly proxy: SessionProxy;
  readonly chosen: SessionProxyKind;
  readonly disabled: boolean;
  readonly onChoose: (kind: SessionProxyKind) => void;
}) {
  const name = useId();
  const labels: Readonly<Record<SessionProxyKind, string>> = {
    'board-default': boardDefaultLabel(proxy),
    off: 'Off',
    custom: 'Custom',
  };
  return (
    <div className="session-options" role="radiogroup" aria-label="Proxy of this session">
      {(['board-default', 'off', 'custom'] as const).map((kind) => (
        <label key={kind} className="session-row session-option-row">
          <span className="session-row-text">
            <span className="session-row-label">{labels[kind]}</span>
          </span>
          <input
            type="radio"
            className="session-option-radio"
            name={name}
            checked={chosen === kind}
            disabled={disabled}
            onChange={() => {
              onChoose(kind);
            }}
          />
        </label>
      ))}
    </div>
  );
}

function CustomProxyFields({
  sessionId,
  proxy,
  pending,
  onSave,
}: {
  readonly sessionId: string;
  readonly proxy: SessionProxy;
  readonly pending: boolean;
  readonly onSave: (request: SessionProxyRequest) => void;
}) {
  const [url, setUrl] = useState(proxy.custom === null ? '' : proxyFieldText(proxy.custom));
  const [noProxy, setNoProxy] = useState(proxy.custom?.noProxy ?? '');
  return (
    <form
      className="session-proxy-custom"
      aria-label="Custom proxy"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onSave({ kind: 'custom', ...proxyRequestOf(url, noProxy) });
      }}
    >
      <label className="session-arguments-field">
        Proxy URL
        <input
          value={url}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={proxyUrlPlaceholder}
          onChange={(event) => {
            setUrl(event.target.value);
          }}
        />
      </label>
      <label className="session-arguments-field">
        No proxy for (optional)
        <input
          value={noProxy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={noProxyPlaceholder}
          onChange={(event) => {
            setNoProxy(event.target.value);
          }}
        />
      </label>
      <div className="proxy-actions">
        <button type="submit" disabled={pending}>
          Save proxy
        </button>
        <ProxyCheckButton
          key={`${url}\n${noProxy}`}
          disabled={pending}
          requestOf={() => ({ ...proxyRequestOf(url, noProxy), sessionId })}
        />
      </div>
    </form>
  );
}

function RunningProxyLine({ status }: { readonly status: ProxyStatus }) {
  return (
    <p className="session-settings-hint session-proxy-active">
      {status.effective === null ? 'No proxy' : `Active: ${status.effective.url}`}
    </p>
  );
}

function BoardDefaultCheck({ boardDefault }: { readonly boardDefault: ProxyView }) {
  return (
    <div className="proxy-actions">
      <ProxyCheckButton
        requestOf={() => ({
          url: boardDefault.url,
          noProxy: boardDefault.noProxy,
          keepPassword: boardDefault.hasPassword,
        })}
      />
    </div>
  );
}

export function SessionProxySection({ sessionId }: SessionProxySectionProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<SessionProxyKind | null>(null);
  const save = useAction();
  const restart = useAction();
  const proxy = loaded?.sessionId === sessionId ? loaded.proxy : null;
  useEffect(() => {
    let current = true;
    getSessionProxy(sessionId)
      .then((answer) => {
        if (!current) return;
        setLoaded({ sessionId, proxy: answer });
        setChosen(answer.kind);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    return () => {
      current = false;
    };
  }, [sessionId]);
  if (loadError !== null) {
    return (
      <SessionSettingsSection title="Proxy">
        <p role="alert" className="error">
          {loadError}
        </p>
      </SessionSettingsSection>
    );
  }
  if (proxy === null || chosen === null) return null;
  const store = (request: SessionProxyRequest) => {
    save.perform(async () => {
      const answer = await saveSessionProxy(sessionId, request);
      setLoaded({ sessionId, proxy: answer });
      setChosen(answer.kind);
    });
  };
  const choose = (kind: SessionProxyKind) => {
    setChosen(kind);
    save.clearError();
    if ((kind === 'board-default' || kind === 'off') && kind !== proxy.kind) store({ kind });
  };
  const error = save.error ?? restart.error;
  const status = proxy.status;
  return (
    <SessionSettingsSection title="Proxy">
      {status?.matchesSaved === true && <RunningProxyLine status={status} />}
      {status?.matchesSaved === false && (
        <div className="session-proxy-restart">
          <span className="session-settings-hint">{proxyAppliesAfterRestart}</span>
          <button
            type="button"
            disabled={restart.pending}
            onClick={() => {
              restart.perform(async () => {
                await restartWithNewProxy(sessionId);
                setLoaded({ sessionId, proxy: await getSessionProxy(sessionId) });
              });
            }}
          >
            Restart now
          </button>
        </div>
      )}
      <ProxyChoices
        proxy={proxy}
        chosen={chosen}
        disabled={save.pending || restart.pending}
        onChoose={choose}
      />
      {chosen === 'custom' && (
        <CustomProxyFields
          key={proxy.custom?.url ?? ''}
          sessionId={sessionId}
          proxy={proxy}
          pending={save.pending}
          onSave={store}
        />
      )}
      {chosen === 'board-default' && proxy.boardDefault !== null && (
        <BoardDefaultCheck boardDefault={proxy.boardDefault} />
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </SessionSettingsSection>
  );
}
