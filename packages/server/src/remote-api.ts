import { fullAccess, RemoteAccessNotSetUp } from '@tracker/core';
import type { AccessView, PairingLink } from '@tracker/core/types';
import { HttpError } from './http-json.ts';
import { devicePermissionsOf, pairingNameOf } from './permission-fields.ts';
import { permissionsOfReach } from './reach.ts';
import { enrollBoard, relayOriginOf } from './relay-enrollment.ts';
import { ok, type Route } from './routes.ts';

const remoteRoute = /^\/api\/remote$/;

export const onlyOnBoardMachine = "Only on the board's own machine";

export function pairingUrl(relayUrl: string, code: string, again = false): string {
  const url = new URL('/pair', relayUrl);
  if (again) url.searchParams.set('again', '1');
  return `${url.href}#${code}`;
}

function requiredText(
  body: Readonly<Record<string, unknown>>,
  field: string,
  missing: string,
): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') throw new HttpError(400, missing);
  return value.trim();
}

export const remoteRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: remoteRoute,
    changesData: false,
    access: 'full-access',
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
    pattern: /^\/api\/remote\/connect$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ remote, body, viewer }) => {
      const relayUrl = relayOriginOf(requiredText(body, 'relayUrl', 'Enter the relay address'));
      const secret = requiredText(body, 'secret', 'Enter the enrollment secret');
      const { config } = await enrollBoard(relayUrl, secret);
      return ok({ ...remote.connect(config), viewer });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/pairing$/,
    changesData: false,
    access: 'board-machine',
    handle: ({ remote, devices, body, userHome }) => {
      const { relayUrl } = remote.status();
      if (relayUrl === null) throw new RemoteAccessNotSetUp();
      const pairing = devices.startPairing({
        name: pairingNameOf(body['name']),
        permissions:
          body['permissions'] === undefined
            ? fullAccess
            : devicePermissionsOf(body['permissions'], userHome),
      });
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
  {
    method: 'POST',
    pattern: /^\/api\/remote\/devices\/(\d+)\/link$/,
    changesData: true,
    access: 'board-machine',
    handle: ({ remote, devices, params }) => {
      const { relayUrl } = remote.status();
      if (relayUrl === null) throw new RemoteAccessNotSetUp();
      const pairing = devices.startRepairing(Number(params[0]));
      const link: PairingLink = { ...pairing, url: pairingUrl(relayUrl, pairing.code, true) };
      return ok(link);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/sign-out$/,
    changesData: true,
    access: 'signed-in',
    handle: ({ devices, reach }) => {
      if (reach.deviceId === null) throw new HttpError(400, 'Only a paired device can sign out');
      devices.signOut(reach.deviceId);
      return ok({ signedOut: true });
    },
  },
  {
    method: 'PUT',
    pattern: /^\/api\/remote\/devices\/(\d+)\/name$/,
    changesData: true,
    access: 'board-machine',
    handle: ({ devices, params, body }) => ok(devices.rename(Number(params[0]), body['name'])),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/remote\/devices\/(\d+)\/permissions$/,
    changesData: true,
    access: 'board-machine',
    handle: ({ devices, params, body, userHome }) =>
      ok(devices.setPermissions(Number(params[0]), devicePermissionsOf(body, userHome))),
  },
  {
    method: 'GET',
    pattern: /^\/api\/access$/,
    changesData: false,
    access: 'signed-in',
    handle: ({ viewer, reach, desktopFiles }) => {
      const view: AccessView = {
        viewer,
        opensFiles: viewer === 'local' && desktopFiles.available,
        permissions: permissionsOfReach(reach),
      };
      return ok(view);
    },
  },
];
