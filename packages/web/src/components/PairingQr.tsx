import { encode } from 'uqr';

export function qrPathOf(modules: readonly (readonly boolean[])[]): string {
  return modules
    .flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${String(x)} ${String(y)}h1v1h-1z`] : [])),
    )
    .join('');
}

export function PairingQr({ url }: { readonly url: string }) {
  const { size, data } = encode(url, { ecc: 'M', border: 2 });
  return (
    <svg
      className="pairing-qr"
      role="img"
      aria-label="QR code of the pairing link"
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={qrPathOf(data)} fill="#000" />
    </svg>
  );
}
