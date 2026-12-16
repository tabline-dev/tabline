export function TextField({
  label,
  value,
  onChange,
  type = 'text',
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly type?: 'text' | 'password';
}) {
  return (
    <label className="server-field">
      <span>{label}</span>
      <input
        type={type}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </label>
  );
}

function hostOf(address: string): string | null {
  try {
    return new URL(address.includes('://') ? address : `https://${address}`).host;
  } catch {
    return null;
  }
}

export function MovedAddressWarning({
  currentRelay,
  typed,
}: {
  readonly currentRelay: string | null;
  readonly typed: string;
}) {
  const next = hostOf(typed.trim());
  if (currentRelay === null || next === null || next === hostOf(currentRelay)) return null;
  return (
    <p role="status" className="muted">
      {`The board address will change from ${currentRelay}. Paired devices open the old address, so give each one a new link after the change.`}
    </p>
  );
}
