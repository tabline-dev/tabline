import { useSyncExternalStore } from 'react';
import { hasToken, subscribeToken } from './api/token.ts';
import { SignInNotice } from './components/SignInNotice.tsx';
import { Workbench } from './components/Workbench.tsx';

export function App() {
  const signedIn = useSyncExternalStore(subscribeToken, hasToken);
  return signedIn ? <Workbench /> : <SignInNotice />;
}
