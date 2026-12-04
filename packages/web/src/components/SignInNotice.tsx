export function SignInNotice() {
  return (
    <main className="sign-in" role="alert">
      <h1 className="logo">tracker</h1>
      <p>
        This browser is not signed in. Open the link printed by <code>trk board</code> in your
        terminal.
      </p>
    </main>
  );
}

export function NotPairedNotice() {
  return (
    <main className="sign-in" role="alert">
      <h1 className="logo">tracker</h1>
      <p>This device is not paired with the board any more.</p>
      <p>
        To pair it again, open Settings → Remote access on the board's own machine and scan a new
        code.
      </p>
    </main>
  );
}
