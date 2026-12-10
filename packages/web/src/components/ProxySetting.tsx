import type { BoardProxy, SessionRestart, StaleSession } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import {
  clearBoardProxy,
  getBoardProxy,
  restartStaleSessions,
  saveBoardProxy,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { proxyFieldText, proxyRequestOf } from '../workbench/proxy-field.ts';
import { ProxyCheckButton } from './ProxyCheckButton.tsx';

export const proxyUrlPlaceholder = 'http://proxy.example:3128';
export const noProxyPlaceholder = 'localhost,127.0.0.1';

interface ProxyDraft {
  readonly url: string;
  readonly noProxy: string;
}

function draftOf(board: BoardProxy): ProxyDraft {
  return board.proxy === null
    ? { url: '', noProxy: '' }
    : { url: proxyFieldText(board.proxy), noProxy: board.proxy.noProxy };
}

const outsideBoardNote = 'started outside the board, restart it there';

function staleCountText(count: number): string {
  return count === 1
    ? '1 running session still uses the old proxy'
    : `${String(count)} running sessions still use the old proxy`;
}

function StaleSessions({
  sessions,
  failures,
  onRestarted,
}: {
  readonly sessions: readonly StaleSession[];
  readonly failures: readonly SessionRestart[];
  readonly onRestarted: (failed: readonly SessionRestart[]) => void;
}) {
  const { error, pending, perform } = useAction();
  if (sessions.length === 0) return null;
  return (
    <fieldset className="proxy-stale" aria-label="Sessions on the old proxy">
      <p className="setting-note">{staleCountText(sessions.length)}</p>
      <ul className="proxy-stale-list">
        {sessions.map((session) => (
          <li key={session.id}>
            {session.title}
            {session.outsideBoard && <span className="setting-note"> {outsideBoardNote}</span>}
          </li>
        ))}
      </ul>
      {sessions.some((session) => !session.outsideBoard) && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            perform(async () => {
              const restart = await restartStaleSessions();
              onRestarted(restart.sessions.filter((session) => session.error !== null));
            });
          }}
        >
          Restart them
        </button>
      )}
      {failures.map((failure) => (
        <p key={failure.id} role="alert" className="error">
          {`${failure.title}: ${failure.error ?? ''}`}
        </p>
      ))}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function ProxySetting() {
  const [board, setBoard] = useState<BoardProxy | null>(null);
  const [draft, setDraft] = useState<ProxyDraft>({ url: '', noProxy: '' });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [failures, setFailures] = useState<readonly SessionRestart[]>([]);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    let current = true;
    getBoardProxy()
      .then((loaded) => {
        if (!current) return;
        setBoard(loaded);
        setDraft(draftOf(loaded));
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    return () => {
      current = false;
    };
  }, []);
  if (loadError !== null) {
    return (
      <p role="alert" className="error">
        {loadError}
      </p>
    );
  }
  if (board === null) return <p className="setting-note">Loading…</p>;
  const show = (next: BoardProxy, note: string) => {
    setBoard(next);
    setDraft(draftOf(next));
    setFailures([]);
    setSaved(note);
  };
  return (
    <form
      className="proxy-form"
      aria-label="Proxy"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setSaved(null);
        perform(async () => {
          show(
            await saveBoardProxy(proxyRequestOf(draft.url, draft.noProxy)),
            'Proxy saved. It applies to sessions started from now on.',
          );
        });
      }}
    >
      <label className="proxy-field">
        Proxy URL
        <input
          value={draft.url}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={proxyUrlPlaceholder}
          onChange={(event) => {
            setDraft({ ...draft, url: event.target.value });
          }}
        />
      </label>
      <label className="proxy-field">
        No proxy for (optional)
        <input
          value={draft.noProxy}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={noProxyPlaceholder}
          onChange={(event) => {
            setDraft({ ...draft, noProxy: event.target.value });
          }}
        />
      </label>
      <div className="proxy-actions">
        <button type="submit" disabled={pending}>
          Save
        </button>
        <ProxyCheckButton
          key={`${draft.url}\n${draft.noProxy}`}
          disabled={pending}
          requestOf={() => proxyRequestOf(draft.url, draft.noProxy)}
        />
        {board.proxy !== null && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setSaved(null);
              perform(async () => {
                show(await clearBoardProxy(), 'Proxy cleared.');
              });
            }}
          >
            Clear
          </button>
        )}
      </div>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p role="status" className="setting-note">
        {saved}
      </p>
      <StaleSessions
        sessions={board.staleSessions}
        failures={failures}
        onRestarted={(failed) => {
          setFailures(failed);
          setBoard({
            ...board,
            staleSessions: board.staleSessions.filter(
              (session) =>
                session.outsideBoard || failed.some((failure) => failure.id === session.id),
            ),
          });
        }}
      />
    </form>
  );
}
