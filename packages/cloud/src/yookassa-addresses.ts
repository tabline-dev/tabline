import { BlockList, isIPv4, isIPv6 } from 'node:net';

const yookassaSenders = new BlockList();
yookassaSenders.addSubnet('185.71.76.0', 27, 'ipv4');
yookassaSenders.addSubnet('185.71.77.0', 27, 'ipv4');
yookassaSenders.addSubnet('77.75.153.0', 25, 'ipv4');
yookassaSenders.addAddress('77.75.156.11', 'ipv4');
yookassaSenders.addAddress('77.75.156.35', 'ipv4');
yookassaSenders.addSubnet('77.75.154.128', 25, 'ipv4');
yookassaSenders.addSubnet('2a02:5180::', 32, 'ipv6');

const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

export function isYooKassaAddress(address: string): boolean {
  const unmapped = mappedIpv4.exec(address)?.[1] ?? address;
  if (isIPv4(unmapped)) return yookassaSenders.check(unmapped, 'ipv4');
  if (isIPv6(unmapped)) return yookassaSenders.check(unmapped, 'ipv6');
  return false;
}
