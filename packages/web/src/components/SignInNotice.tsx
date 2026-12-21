import { ProductLogo } from './ProductLogo.tsx';

export function SignInNotice() {
  return (
    <main className="sign-in" role="alert">
      <ProductLogo />
      <p>
        This browser is not signed in. Open the link printed by <code>tabline board</code> in your
        terminal.
      </p>
    </main>
  );
}

export function NotPairedNotice() {
  return (
    <main className="sign-in" role="alert">
      <ProductLogo />
      <p>This device is not paired with the board any more.</p>
      <p>
        To pair it again, ask the board's owner for a new link. On the board's own machine, that is
        New link under Remote → Remote access.
      </p>
    </main>
  );
}
