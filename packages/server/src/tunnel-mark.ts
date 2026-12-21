import { randomBytes } from 'node:crypto';

export const tunnelMarkHeader = 'x-tabline-tunnel';

export function createTunnelMark(): string {
  return randomBytes(32).toString('hex');
}
