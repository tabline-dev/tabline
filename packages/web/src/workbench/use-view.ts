import { useEffect, useState } from 'react';
import { hashAfterChange, type ViewName, viewFromHash } from './view.ts';

export function useView(): readonly [ViewName, (view: ViewName) => void] {
  const [view, setView] = useState(() => viewFromHash(window.location.hash));
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      setView(viewFromHash(hashAfterChange(event)));
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  return [view, setView];
}
