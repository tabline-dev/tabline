import { ok, type Route } from '../routes.ts';

const local = 'board-machine' as const;

export const relayServerRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/remote\/server$/,
    changesData: false,
    access: local,
    handle: async ({ relayServer }) => ok(await relayServer.view()),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/remote\/server$/,
    changesData: false,
    access: local,
    handle: async ({ relayServer, body }) => ok(await relayServer.save(body)),
  },
  {
    method: 'GET',
    pattern: /^\/api\/remote\/server\/keys$/,
    changesData: false,
    access: local,
    handle: ({ relayServer }) => ok(relayServer.keys()),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/host-key$/,
    changesData: false,
    access: local,
    handle: async ({ relayServer }) => ok(await relayServer.fetchHostKey()),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/host-key\/confirm$/,
    changesData: false,
    access: local,
    handle: async ({ relayServer, body }) =>
      ok(await relayServer.confirmHostKey(body['fingerprint'])),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/check$/,
    changesData: false,
    access: local,
    handle: async ({ relayServer }) => ok(await relayServer.check()),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/deploy$/,
    changesData: false,
    access: local,
    handle: ({ relayServer }) => ok(relayServer.deploy()),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/remove$/,
    changesData: false,
    access: local,
    handle: ({ relayServer, body }) => ok(relayServer.remove(body['purgeCertificate'])),
  },
  {
    method: 'GET',
    pattern: /^\/api\/remote\/server\/job$/,
    changesData: false,
    access: local,
    handle: ({ relayServer }) => ok(relayServer.job()),
  },
  {
    method: 'POST',
    pattern: /^\/api\/remote\/server\/job\/cancel$/,
    changesData: false,
    access: local,
    handle: ({ relayServer }) => ok(relayServer.cancel()),
  },
];
