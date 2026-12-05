import { isIPv4, isIPv6 } from 'node:net';

type ParsedAddress =
  | { readonly kind: 'ipv4'; readonly octets: readonly number[] }
  | { readonly kind: 'ipv6'; readonly hextets: readonly string[] }
  | { readonly kind: 'other' };

export function rateLimitBucketOf(address: string): string {
  const parsed = parsedAddressOf(address);
  if (parsed.kind === 'ipv4') return parsed.octets.join('.');
  if (parsed.kind === 'ipv6') return `${parsed.hextets.slice(0, 4).join(':')}::/64`;
  return address;
}

export function wideBucketOf(address: string): string {
  const parsed = parsedAddressOf(address);
  if (parsed.kind === 'ipv4') return `${parsed.octets.slice(0, 3).join('.')}.0/24`;
  if (parsed.kind === 'ipv6') return `${parsed.hextets.slice(0, 3).join(':')}::/48`;
  return address;
}

function parsedAddressOf(address: string): ParsedAddress {
  const withoutZone = address.split('%')[0] ?? address;
  if (isIPv4(withoutZone)) return { kind: 'ipv4', octets: withoutZone.split('.').map(Number) };
  if (!isIPv6(withoutZone)) return { kind: 'other' };
  const hextets = hextetsOf(withoutZone);
  const isMappedIpv4 =
    hextets.slice(0, 5).every((hextet) => hextet === '0') && hextets[5] === 'ffff';
  if (!isMappedIpv4) return { kind: 'ipv6', hextets };
  const high = Number.parseInt(hextets[6] ?? '0', 16);
  const low = Number.parseInt(hextets[7] ?? '0', 16);
  return { kind: 'ipv4', octets: [high >> 8, high & 0xff, low >> 8, low & 0xff] };
}

function hextetsOf(address: string): string[] {
  const lastColon = address.lastIndexOf(':');
  const tail = address.slice(lastColon + 1);
  const withHexTail = isIPv4(tail)
    ? `${address.slice(0, lastColon + 1)}${ipv4AsHextets(tail)}`
    : address;
  const [head = '', rest] = withHexTail.split('::');
  const leading = head === '' ? [] : head.split(':');
  const trailing = rest === undefined || rest === '' ? [] : rest.split(':');
  const zeros = Array.from({ length: 8 - leading.length - trailing.length }, () => '0');
  return [...leading, ...(rest === undefined ? [] : zeros), ...trailing].map((hextet) =>
    Number.parseInt(hextet, 16).toString(16),
  );
}

function ipv4AsHextets(address: string): string {
  const [a = 0, b = 0, c = 0, d = 0] = address.split('.').map(Number);
  return `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
}
