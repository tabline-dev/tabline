import { useState, useSyncExternalStore } from 'react';
import { adoptToken, signInState, subscribeToken } from './api/token.ts';
import { PairPage, pairingCodeOf, pairingIsRepairOf } from './components/PairPage.tsx';
import { NotPairedNotice, SignInNotice } from './components/SignInNotice.tsx';
import { Workbench } from './components/Workbench.tsx';
import { useAppearanceOnDocument } from './workbench/use-appearance.ts';

export function App() {
  useAppearanceOnDocument();
  const [pairingCode, setPairingCode] = useState(() => pairingCodeOf(window.location));
  const state = useSyncExternalStore(subscribeToken, signInState);
  if (pairingCode !== null) {
    return (
      <PairPage
        code={pairingCode}
        userAgent={window.navigator.userAgent}
        repairing={pairingIsRepairOf(window.location)}
        onPaired={(token) => {
          adoptToken(token);
          window.history.replaceState(null, '', '/');
          setPairingCode(null);
        }}
      />
    );
  }
  if (state === 'signed-in') return <Workbench />;
  return state === 'unpaired' ? <NotPairedNotice /> : <SignInNotice />;
}
