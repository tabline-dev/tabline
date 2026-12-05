export function SessionIcon({ icon }: { readonly icon: string | null }) {
  if (icon === null) return null;
  return (
    <span className="session-icon" aria-hidden="true">
      {icon}
    </span>
  );
}
