import type { HeaderList, StreamOpen } from '@tracker/relay/protocol';
import type { DeviceLookup } from './guard.ts';

export type RemoteAdmission = (open: StreamOpen) => boolean;

export const remoteRefusal = 'Remote access needs a paired device';
export const deviceNotPaired = 'This device is not paired with the board any more';
export const deviceNotPairedReason = 'device-not-paired';
export const claimPath = '/api/remote/claim';
export const ticketDownloadPath = '/api/files/download';

const routesNeedingDevice = ['/api', '/events', '/term'];

export function createRemoteAdmission(deviceOfToken: DeviceLookup): RemoteAdmission {
  return (open) => {
    const url = new URL(open.path, 'http://localhost');
    if (!open.isWebSocket && isOpenToAnyone(open.method, url.pathname)) return true;
    const token =
      bearerOf(open.headers) ?? (open.isWebSocket ? url.searchParams.get('token') : null);
    return token !== null && token !== '' && deviceOfToken(token) !== null;
  };
}

export function isUnderDeviceRoutes(pathname: string): boolean {
  return routesNeedingDevice.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

function isOpenToAnyone(method: string, pathname: string): boolean {
  if (method === 'POST') return pathname === claimPath;
  if (method !== 'GET' && method !== 'HEAD') return false;
  return pathname === ticketDownloadPath || !isUnderDeviceRoutes(pathname);
}

function bearerOf(headers: HeaderList): string | null {
  const header = headers.find(([name]) => name.toLowerCase() === 'authorization');
  if (header === undefined) return null;
  return header[1].startsWith('Bearer ') ? header[1].slice('Bearer '.length) : null;
}
