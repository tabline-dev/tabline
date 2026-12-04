import { randomBytes } from 'node:crypto';

export const tunnelMarkHeader = 'x-trk-tunnel';

export function createTunnelMark(): string {
  return randomBytes(32).toString('hex');
}
