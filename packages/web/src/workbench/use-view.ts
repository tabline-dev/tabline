import { useCallback, useEffect, useState } from 'react';
import {
  hashAfterChange,
  type RemoteFocusRequest,
  remotePanelFromHash,
  type ViewName,
  viewFromHash,
} from './view.ts';

interface ViewState {
  readonly view: ViewName;
  readonly remoteFocus: RemoteFocusRequest | null;
}

function viewStateOf(hash: string): ViewState {
  const panel = remotePanelFromHash(hash);
  return { view: viewFromHash(hash), remoteFocus: panel === null ? null : { panel } };
}

export function useView(): readonly [
  ViewName,
  (view: ViewName) => void,
  RemoteFocusRequest | null,
] {
  const [state, setState] = useState(() => viewStateOf(window.location.hash));
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      setState(viewStateOf(hashAfterChange(event)));
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  const setView = useCallback((view: ViewName) => {
    setState({ view, remoteFocus: null });
  }, []);
  return [state.view, setView, state.remoteFocus];
}
