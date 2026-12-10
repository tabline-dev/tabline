import type { BoardProxy } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { clearBoardProxy, getBoardProxy, saveBoardProxy } from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { proxyFieldText, proxyRequestOf } from '../workbench/proxy-field.ts';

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

export function ProxySetting() {
  const [board, setBoard] = useState<BoardProxy | null>(null);
  const [draft, setDraft] = useState<ProxyDraft>({ url: '', noProxy: '' });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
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
    </form>
  );
}
