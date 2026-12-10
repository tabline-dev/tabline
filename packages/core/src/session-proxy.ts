import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { SessionNotFound } from './errors.ts';
import type { LaunchProxy, ProxySetting, SessionProxyChoice } from './types.ts';

const boardProxyKey = 'session_proxy';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function proxySettingOf(value: unknown): ProxySetting {
  if (isRecord(value) && typeof value['url'] === 'string' && typeof value['noProxy'] === 'string') {
    return { url: value['url'], noProxy: value['noProxy'] };
  }
  throw new TypeError('The stored proxy is not a proxy setting');
}

function choiceOf(stored: string): SessionProxyChoice {
  const value: unknown = JSON.parse(stored);
  if (isRecord(value) && value['kind'] === 'off') return { kind: 'off' };
  if (isRecord(value) && value['kind'] === 'custom') {
    return { kind: 'custom', proxy: proxySettingOf(value['proxy']) };
  }
  throw new TypeError('The stored proxy is not a proxy choice');
}

export function boardProxy(db: DatabaseSync): ProxySetting | null {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(boardProxyKey);
  if (row === undefined) return null;
  const stored = column.text(row, 'value');
  return proxySettingOf(JSON.parse(stored));
}

export function setBoardProxy(db: DatabaseSync, proxy: ProxySetting | null): void {
  if (proxy === null) {
    db.prepare('DELETE FROM setting WHERE key = ?').run(boardProxyKey);
    return;
  }
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(boardProxyKey, JSON.stringify({ url: proxy.url, noProxy: proxy.noProxy }));
}

export function sessionProxyChoice(db: DatabaseSync, sessionId: string): SessionProxyChoice {
  const row = db.prepare('SELECT proxy FROM session WHERE id = ?').get(sessionId);
  if (row === undefined) throw new SessionNotFound(sessionId);
  const stored = column.nullableText(row, 'proxy');
  return stored === null ? { kind: 'board-default' } : choiceOf(stored);
}

function storedChoice(choice: SessionProxyChoice): string | null {
  switch (choice.kind) {
    case 'board-default':
      return null;
    case 'off':
      return JSON.stringify({ kind: 'off' });
    case 'custom':
      return JSON.stringify({
        kind: 'custom',
        proxy: { url: choice.proxy.url, noProxy: choice.proxy.noProxy },
      });
  }
}

export function setSessionProxyChoice(
  db: DatabaseSync,
  sessionId: string,
  choice: SessionProxyChoice,
): void {
  const result = db
    .prepare('UPDATE session SET proxy = ? WHERE id = ?')
    .run(storedChoice(choice), sessionId);
  if (result.changes === 0) throw new SessionNotFound(sessionId);
}

function launchProxyOfBoard(db: DatabaseSync): LaunchProxy {
  const proxy = boardProxy(db);
  return proxy === null ? { kind: 'inherit' } : { kind: 'through', proxy };
}

export function launchProxyOf(db: DatabaseSync, sessionId: string | null): LaunchProxy {
  if (sessionId === null) return launchProxyOfBoard(db);
  const row = db.prepare('SELECT proxy FROM session WHERE id = ?').get(sessionId);
  const stored = row === undefined ? null : column.nullableText(row, 'proxy');
  if (stored === null) return launchProxyOfBoard(db);
  const choice = choiceOf(stored);
  return choice.kind === 'custom' ? { kind: 'through', proxy: choice.proxy } : { kind: 'off' };
}
