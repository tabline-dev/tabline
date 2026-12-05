import { isIPv4, isIPv6 } from 'node:net';

const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

export function rateLimitBucketOf(address: string): string {
  const withoutZone = address.split('%')[0] ?? address;
  const mapped = mappedIpv4.exec(withoutZone)?.[1];
  if (mapped !== undefined && isIPv4(mapped)) return mapped;
  if (!isIPv6(withoutZone)) return address;
  return `${hextetsOf(withoutZone).slice(0, 4).join(':')}::/64`;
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
