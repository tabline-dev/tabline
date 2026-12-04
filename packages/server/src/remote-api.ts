import { RemoteAccessNotSetUp } from '@tracker/core';
import type { PairingLink } from '@tracker/core/types';
import { HttpError } from './http-json.ts';
import { ok, type Route } from './routes.ts';

const remoteRoute = /^\/api\/remote$/;

export const onlyOnBoardMachine = "Only on the board's own machine";

export function pairingUrl(relayUrl: string, code: string): string {
  return `${new URL('/pair', relayUrl).href}#${code}`;
}

export const remoteRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: remoteRoute,
    changesData: false,
    handle: ({ remote, viewer }) => ok({ ...remote.status(), viewer }),
  },
  {
    method: 'POST',
    pattern: remoteRoute,
    changesData: false,
    access: 'board-machine',
    handle: ({ remote, body, viewer }) => {
      const enabled = body['enabled'];
      if (typeof enabled !== 'boolean') throw new HttpError(400, 'enabled must be true or false');
      return ok({ ...remote.setEnabled(enabled), viewer });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/pairing$/,
    changesData: false,
    access: 'board-machine',
    handle: ({ remote, devices }) => {
      const { relayUrl } = remote.status();
      if (relayUrl === null) throw new RemoteAccessNotSetUp();
      const pairing = devices.startPairing();
      const link: PairingLink = { ...pairing, url: pairingUrl(relayUrl, pairing.code) };
      return ok(link);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/claim$/,
    changesData: true,
    access: 'anyone',
    handle: ({ devices, body }) => {
      const code = body['code'];
      return ok({ token: devices.claim(typeof code === 'string' ? code : '', body['name']) });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/remote\/devices$/,
    changesData: false,
    access: 'board-machine',
    handle: ({ devices }) => ok(devices.list()),
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/remote\/devices\/(\d+)$/,
    changesData: true,
    access: 'board-machine',
    handle: ({ devices, params }) => {
      devices.revoke(Number(params[0]));
      return ok({ revoked: true });
    },
  },
];
