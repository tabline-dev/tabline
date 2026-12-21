import type { DatabaseSync } from 'node:sqlite';
import { setTimeout as waitMs } from 'node:timers/promises';
import {
  type InstallKind,
  setStatisticsConsent,
  statisticsConsent,
  statisticsInstallId,
} from '@tracker/core';
import { type BoardScreen, boardScreens, type StatisticsState } from '@tracker/core/types';
import { HttpError } from './http-json.ts';
import { ok, type Route } from './routes.ts';
import { actionNames } from './statistics-action-names.ts';

export interface StatisticsEvent {
  readonly event: string;
  readonly installId: string;
  readonly at: string;
  readonly properties: Readonly<Record<string, string | number | null>>;
}

export type StatisticsSink = (
  events: readonly StatisticsEvent[],
  signal: AbortSignal,
) => Promise<void>;

export interface CountedAction {
  readonly action: string;
  readonly status: number;
  readonly reason: string | null;
  readonly durationMs: number;
  readonly remote: boolean;
}

export interface Statistics {
  readonly state: () => StatisticsState;
  readonly allow: (allowed: boolean) => void;
  readonly boardStarted: () => void;
  readonly action: (action: CountedAction) => void;
  readonly screenOpened: (screen: BoardScreen, remote: boolean) => void;
  readonly flush: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface StatisticsOptions {
  readonly db: DatabaseSync;
  readonly version: string;
  readonly platform: string;
  readonly sink: StatisticsSink | null;
  readonly flushMs?: number;
}

const defaultFlushMs = 60_000;
const heldEventLimit = 500;
const sendTimeoutMs = 3000;
const closeWaitMs = 1000;
const defaultHost = 'https://eu.i.posthog.com';
const publishedProjectToken = 'phc_tD7Uy4NfJ3e3n5LFc5X88BHvCHUtwoGr2psb3PZ7piPj';
const reasonPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function routeNameOf(route: Pick<Route, 'method' | 'pattern'>): string {
  const path = route.pattern.source
    .replace(/^\^\\?\/api\\?\//, '')
    .replace(/\$$/, '')
    .replaceAll('\\/', '/')
    .replace(/\([^()]*\)/g, ':id');
  return `${route.method} ${path}`;
}

export function actionNameOf(route: Pick<Route, 'method' | 'pattern'>): string {
  const routeName = routeNameOf(route);
  return actionNames[routeName] ?? routeName;
}

function placeOf(remote: boolean): 'paired device' | 'board computer' {
  return remote ? 'paired device' : 'board computer';
}

export function failureReasonOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const reason = error instanceof HttpError ? (error.reason ?? error.name) : error.name;
  return reasonPattern.test(reason) ? reason : 'unknown';
}

function outcomeOf(status: number): 'done' | 'refused' | 'failed' {
  if (status < 400) return 'done';
  return status < 500 ? 'refused' : 'failed';
}

export function posthogSink(host: string, projectToken: string): StatisticsSink {
  return async (events, signal) => {
    const response = await fetch(`${host.replace(/\/+$/, '')}/batch/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: projectToken,
        batch: events.map(({ event, installId, at, properties }) => ({
          event,
          distinct_id: installId,
          timestamp: at,
          properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
        })),
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(sendTimeoutMs)]),
    });
    await response.arrayBuffer();
    if (!response.ok) throw new Error(`Statistics were answered ${String(response.status)}`);
  };
}

export function statisticsSinkOf(
  env: NodeJS.ProcessEnv,
  installKind: InstallKind,
): StatisticsSink | null {
  if (env['TABLINE_STATISTICS'] === 'off' || env['DO_NOT_TRACK'] === '1') return null;
  const token =
    env['TABLINE_POSTHOG_TOKEN']?.trim() ||
    (installKind === 'npm-package' ? publishedProjectToken : '');
  if (token === '') return null;
  return posthogSink(env['TABLINE_POSTHOG_HOST']?.trim() || defaultHost, token);
}

export function createStatistics(options: StatisticsOptions): Statistics {
  const { db, sink, version, platform } = options;
  let held: StatisticsEvent[] = [];
  let sending: Promise<void> = Promise.resolve();
  const closed = new AbortController();
  const isClosed = () => closed.signal.aborted;
  const stillAgreed = (events: readonly StatisticsEvent[]): StatisticsEvent[] => {
    if (statisticsConsent(db) !== true) return [];
    const installId = statisticsInstallId(db);
    return events.filter((event) => event.installId === installId);
  };
  const hold = (
    event: StatisticsEvent['event'],
    properties: Readonly<Record<string, string | number | null>>,
  ) => {
    if (sink === null || statisticsConsent(db) !== true) return;
    const installId = statisticsInstallId(db);
    if (installId === null) return;
    held.push({
      event,
      installId,
      at: new Date().toISOString(),
      properties: { ...properties, version, platform },
    });
    held = held.slice(-heldEventLimit);
  };
  const sendHeld = async () => {
    if (sink === null || isClosed()) return;
    const batch = stillAgreed(held);
    held = [];
    if (batch.length === 0) return;
    try {
      await sink(batch, closed.signal);
    } catch {
      if (isClosed()) return;
      held = [...stillAgreed(batch), ...held].slice(-heldEventLimit);
    }
  };
  const flush = () => {
    sending = sending.then(sendHeld);
    return sending;
  };
  const timer =
    sink === null
      ? null
      : setInterval(() => {
          void flush();
        }, options.flushMs ?? defaultFlushMs);
  timer?.unref();
  return {
    state: () => ({ available: sink !== null, allowed: statisticsConsent(db) }),
    allow: (allowed) => {
      const before = statisticsConsent(db);
      setStatisticsConsent(db, allowed);
      if (!allowed) held = [];
      if (allowed && before !== true) {
        hold('statistics agreed', { answered_in: before === null ? 'question' : 'settings' });
      }
    },
    boardStarted: () => {
      hold('board started', {});
    },
    action: ({ action, status, reason, durationMs, remote }) => {
      hold(action, {
        outcome: outcomeOf(status),
        status,
        reason,
        duration_ms: durationMs,
        from: placeOf(remote),
      });
    },
    screenOpened: (screen, remote) => {
      hold('open screen', { screen, from: placeOf(remote) });
    },
    flush,
    close: async () => {
      if (timer !== null) clearInterval(timer);
      await Promise.race([flush(), waitMs(closeWaitMs)]);
      closed.abort();
    },
  };
}

export const statisticsRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/statistics$/,
    changesData: false,
    access: 'full-access',
    handle: ({ statistics }) => ok(statistics.state()),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/statistics$/,
    automatic: true,
    changesData: true,
    access: 'full-access',
    handle: ({ statistics, body }) => {
      const allowed = body['allowed'];
      if (typeof allowed !== 'boolean') throw new HttpError(400, 'allowed must be true or false');
      statistics.allow(allowed);
      return ok(statistics.state());
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/statistics\/screens$/,
    automatic: true,
    changesData: false,
    access: 'signed-in',
    handle: ({ statistics, body, viewer }) => {
      const screen = boardScreens.find((known) => known === body['screen']);
      if (screen === undefined) throw new HttpError(400, 'screen must be a screen of the board');
      statistics.screenOpened(screen, viewer === 'remote');
      return ok({});
    },
  },
];
