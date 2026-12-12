export function ProductMark({
  className,
  size,
}: {
  readonly className: string;
  readonly size: number;
}) {
  return (
    <svg className={className} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect className="logo-mark-front" x="4" y="22" width="12" height="6" rx="2" />
      <rect className="logo-mark-middle" x="10" y="14" width="12" height="6" rx="2" />
      <rect className="logo-mark-back" x="16" y="6" width="12" height="6" rx="2" />
    </svg>
  );
}

export function ProductLogo() {
  return (
    <h1 className="logo">
      <ProductMark className="logo-mark" size={28} />
      Tabline
    </h1>
  );
}
