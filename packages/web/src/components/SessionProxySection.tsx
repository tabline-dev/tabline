import type { SessionProxy, SessionProxyKind } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  getSessionProxy,
  restartWithNewProxy,
  type SessionProxyRequest,
  saveSessionProxy,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { proxyFieldText, proxyRequestOf } from '../workbench/proxy-field.ts';
import { noProxyPlaceholder, proxyUrlPlaceholder } from './ProxySetting.tsx';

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
    <div className="session-proxy-choices" role="radiogroup" aria-label="Proxy of this session">
      {(['board-default', 'off', 'custom'] as const).map((kind) => (
        <label key={kind} className="session-proxy-choice">
          <input
            type="radio"
            name={name}
            checked={chosen === kind}
            disabled={disabled}
            onChange={() => {
              onChoose(kind);
            }}
          />
          {labels[kind]}
        </label>
      ))}
    </div>
  );
}

function CustomProxyFields({
  proxy,
  pending,
  onSave,
}: {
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
      <button type="submit" disabled={pending}>
        Save proxy
      </button>
    </form>
  );
}

export function SessionProxySection({ sessionId }: SessionProxySectionProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<SessionProxyKind | null>(null);
  const [restartNeeded, setRestartNeeded] = useState(false);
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
        setRestartNeeded(false);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    return () => {
      current = false;
    };
  }, [sessionId]);
  const heading = <p className="session-settings-heading">Proxy</p>;
  if (loadError !== null) {
    return (
      <section className="session-proxy" aria-label="Proxy">
        {heading}
        <p role="alert" className="error">
          {loadError}
        </p>
      </section>
    );
  }
  if (proxy === null || chosen === null) return null;
  const store = (request: SessionProxyRequest) => {
    save.perform(async () => {
      const answer = await saveSessionProxy(sessionId, request);
      setLoaded({ sessionId, proxy: answer });
      setChosen(answer.kind);
      setRestartNeeded(answer.running);
    });
  };
  const choose = (kind: SessionProxyKind) => {
    setChosen(kind);
    save.clearError();
    if ((kind === 'board-default' || kind === 'off') && kind !== proxy.kind) store({ kind });
  };
  const error = save.error ?? restart.error;
  return (
    <section className="session-proxy" aria-label="Proxy">
      {heading}
      <ProxyChoices
        proxy={proxy}
        chosen={chosen}
        disabled={save.pending || restart.pending}
        onChoose={choose}
      />
      {chosen === 'custom' && (
        <CustomProxyFields
          key={proxy.custom?.url ?? ''}
          proxy={proxy}
          pending={save.pending}
          onSave={store}
        />
      )}
      {restartNeeded && (
        <div className="session-proxy-restart">
          <span className="session-settings-hint">{proxyAppliesAfterRestart}</span>
          <button
            type="button"
            disabled={restart.pending}
            onClick={() => {
              restart.perform(async () => {
                await restartWithNewProxy(sessionId);
                setRestartNeeded(false);
              });
            }}
          >
            Restart now
          </button>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
