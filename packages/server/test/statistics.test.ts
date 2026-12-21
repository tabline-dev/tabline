import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setStatisticsConsent, statisticsInstallId } from '@tracker/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { apiRoutes } from '../src/api.ts';
import {
  actionNameOf,
  createStatistics,
  posthogSink,
  routeNameOf,
  type StatisticsEvent,
  statisticsSinkOf,
} from '../src/statistics.ts';
import { actionNames } from '../src/statistics-action-names.ts';
import { startTestServer } from './harness.ts';

async function boardWithStatistics() {
  const sent: StatisticsEvent[] = [];
  const server = await startTestServer({
    statisticsSink: (events) => {
      sent.push(...events);
      return Promise.resolve();
    },
  });
  return { server, sent };
}

describe('sharing usage statistics', () => {
  it('is offered and unanswered on a new board', async () => {
    const { server } = await boardWithStatistics();
    expect((await server.api('GET', '/api/statistics')).body).toEqual({
      available: true,
      allowed: null,
    });
  });

  it('is not offered by a board that has nowhere to send them', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', '/api/statistics')).body).toEqual({
      available: false,
      allowed: null,
    });
  });

  it('sends nothing before the user agrees or after they refuse', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('POST', '/api/spaces', { name: 'Before', folders: [] });
    await server.api('PUT', '/api/statistics', { allowed: false });
    await server.api('POST', '/api/spaces', { name: 'After', folders: [] });
    await server.close();
    expect(sent).toEqual([]);
  });

  it('tells once that the user agreed, and whether in the question or in the settings', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('PUT', '/api/statistics', { allowed: true });
    await server.api('PUT', '/api/statistics', { allowed: true });
    await server.close();
    expect(sent.map(({ event, properties }) => [event, properties['answered_in']])).toEqual([
      ['statistics agreed', 'question'],
    ]);

    const changedMind = await boardWithStatistics();
    await changedMind.server.api('PUT', '/api/statistics', { allowed: false });
    await changedMind.server.api('PUT', '/api/statistics', { allowed: true });
    await changedMind.server.close();
    expect(changedMind.sent.map(({ properties }) => properties['answered_in'])).toEqual([
      'settings',
    ]);
  });

  it('drops what it has not sent yet when the user stops sharing', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('PUT', '/api/statistics', { allowed: true });
    await server.api('PUT', '/api/tour/welcome', { dismissed: true });
    await server.api('PUT', '/api/statistics', { allowed: false });
    await server.close();
    expect(sent).toEqual([]);
  });

  it('tells which action was done or refused, and nothing the user typed', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('PUT', '/api/statistics', { allowed: true });
    await server.api('PUT', '/api/tour/welcome', { dismissed: true });
    await server.api('POST', '/api/spaces', { name: 'Secret plans', folders: ['/secret/folder'] });
    await server.api('PATCH', '/api/cards/987654', { title: 'Secret title' });
    await server.api('GET', '/api/cards');
    await server.close();
    expect(sent.map(({ event }) => event)).toEqual([
      'statistics agreed',
      'dismiss welcome',
      'create space',
      'change card',
    ]);
    expect(sent[1]?.properties).toMatchObject({
      outcome: 'done',
      reason: null,
      from: 'board computer',
    });
    expect(sent[3]?.properties).toMatchObject({
      outcome: 'refused',
      status: 404,
      reason: 'CardNotFound',
    });
    expect(new Set(sent.map(({ installId }) => installId)).size).toBe(1);
    expect(JSON.stringify(sent)).not.toMatch(/secret|987654/i);
  });

  it('tells which screen was opened, only after the user agreed', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('POST', '/api/statistics/screens', { screen: 'profile' });
    await server.api('PUT', '/api/statistics', { allowed: true });
    await server.api('POST', '/api/statistics/screens', { screen: 'remote access' });
    const unknown = await server.api('POST', '/api/statistics/screens', { screen: '/secret' });
    await server.close();
    expect(unknown.status).toBe(400);
    expect(sent.map(({ event, properties }) => [event, properties['screen']])).toEqual([
      ['statistics agreed', undefined],
      ['open screen', 'remote access'],
    ]);
  });

  it('counts an answer that lists what to fix as refused, not as done', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('PUT', '/api/statistics', { allowed: true });
    expect((await server.api('PUT', '/api/telegram/profile', {})).status).toBe(400);
    await server.close();
    expect(sent.at(-1)).toMatchObject({
      event: 'change Telegram bot profile',
      properties: { outcome: 'refused', status: 400 },
    });
  });

  it('refuses an answer that is not true or false', async () => {
    const { server } = await boardWithStatistics();
    expect((await server.api('PUT', '/api/statistics', { allowed: 'yes' })).status).toBe(400);
  });

  it('keeps events for the next try when they could not be sent', async () => {
    const sent: StatisticsEvent[] = [];
    let offline = true;
    const server = await startTestServer();
    const statistics = createStatistics({
      db: server.seed,
      version: '1.0.0',
      platform: 'linux',
      sink: (events) => {
        if (offline) return Promise.reject(new Error('offline'));
        sent.push(...events);
        return Promise.resolve();
      },
    });
    statistics.allow(true);
    statistics.boardStarted();
    await statistics.flush();
    offline = false;
    await statistics.close();
    expect(sent.map(({ event }) => event)).toEqual(['statistics agreed', 'board started']);
  });

  it('sends nothing held by one board once the user stopped sharing on another', async () => {
    const { server, sent } = await boardWithStatistics();
    await server.api('PUT', '/api/statistics', { allowed: true });
    setStatisticsConsent(server.seed, false);
    await server.close();
    expect(sent).toEqual([]);
  });

  it('never sends again under the number of an earlier consent', async () => {
    const attempts: StatisticsEvent[][] = [];
    let fail: () => void = () => undefined;
    const server = await startTestServer();
    const statistics = createStatistics({
      db: server.seed,
      version: '1.0.0',
      platform: 'linux',
      sink: (events) => {
        attempts.push([...events]);
        if (attempts.length > 1) return Promise.resolve();
        return new Promise((_resolve, reject) => {
          fail = () => {
            reject(new Error('timed out'));
          };
        });
      },
    });
    statistics.allow(true);
    const first = statistics.flush();
    await vi.waitFor(() => {
      expect(attempts).toHaveLength(1);
    });
    statistics.allow(false);
    statistics.allow(true);
    fail();
    await first;
    await statistics.close();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]?.map(({ installId }) => installId)).toEqual([
      statisticsInstallId(server.seed),
    ]);
  });

  it('frees the port at once and stops soon when the statistics cannot be sent', async () => {
    const server = await startTestServer({ statisticsSink: () => new Promise(() => undefined) });
    await server.api('PUT', '/api/statistics', { allowed: true });
    const startedAt = Date.now();
    const closing = server.close();
    await vi.waitFor(
      async () => {
        await expect(fetch(server.url)).rejects.toThrow();
      },
      { timeout: 500, interval: 20 },
    );
    await closing;
    expect(Date.now() - startedAt).toBeLessThan(2500);
  });
});

describe('the name of an action', () => {
  const counted = apiRoutes.filter((route) => route.method !== 'GET' && route.automatic !== true);

  it('is in plain words for every action the board counts', () => {
    expect(Object.keys(actionNames).sort()).toEqual(counted.map(routeNameOf).sort());
  });

  it('is different for every action', () => {
    expect(new Set(counted.map(actionNameOf)).size).toBe(counted.length);
  });
});

describe('where statistics go', () => {
  it('is nowhere without a project token or when the environment turns them off', () => {
    expect(statisticsSinkOf({}, 'source-checkout')).toBeNull();
    expect(statisticsSinkOf({ DO_NOT_TRACK: '1' }, 'npm-package')).toBeNull();
    expect(
      statisticsSinkOf({ TABLINE_POSTHOG_TOKEN: 'phc_x', DO_NOT_TRACK: '1' }, 'source-checkout'),
    ).toBeNull();
    expect(
      statisticsSinkOf(
        { TABLINE_POSTHOG_TOKEN: 'phc_x', TABLINE_STATISTICS: 'off' },
        'source-checkout',
      ),
    ).toBeNull();
    expect(statisticsSinkOf({ TABLINE_POSTHOG_TOKEN: 'phc_x' }, 'source-checkout')).not.toBeNull();
  });

  it('is our PostHog project for a board installed from npm', () => {
    expect(statisticsSinkOf({}, 'npm-package')).not.toBeNull();
  });

  it('is the PostHog batch endpoint, without a person profile or a location', async () => {
    const received: { url: string | undefined; body: unknown }[] = [];
    const posthog = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        received.push({ url: request.url, body: JSON.parse(Buffer.concat(chunks).toString()) });
        response.end('{"status":"Ok"}');
      });
    });
    await new Promise<void>((resolve) => {
      posthog.listen(0, '127.0.0.1', resolve);
    });
    onTestFinished(() => {
      posthog.close();
    });
    const { port } = posthog.address() as AddressInfo;
    await posthogSink(`http://127.0.0.1:${String(port)}/`, 'phc_x')(
      [
        {
          event: 'action',
          installId: 'random-id',
          at: '2026-12-21T10:00:00.000Z',
          properties: { action: 'POST spaces' },
        },
      ],
      new AbortController().signal,
    );
    expect(received).toEqual([
      {
        url: '/batch/',
        body: {
          api_key: 'phc_x',
          batch: [
            {
              event: 'action',
              distinct_id: 'random-id',
              timestamp: '2026-12-21T10:00:00.000Z',
              properties: {
                action: 'POST spaces',
                $process_person_profile: false,
                $geoip_disable: true,
              },
            },
          ],
        },
      },
    ]);
  });
});
