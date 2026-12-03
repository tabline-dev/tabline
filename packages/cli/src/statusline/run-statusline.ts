import { appendFile, mkdir } from 'node:fs/promises';
import {
  databasePath,
  errorLogPath,
  getSession,
  openDatabase,
  recordSessionReadings,
  recordUsage,
  SessionNotFound,
  trackerHome,
} from '@tracker/core';
import type { Io } from '../io.ts';
import { parseStatusInput, type StatusInput } from './status-input.ts';
import { statusLineOf } from './usage-text.ts';

function recordStatus(input: StatusInput, env: NodeJS.ProcessEnv): boolean {
  const db = openDatabase(databasePath(trackerHome(env)));
  try {
    if (input.usage !== null) recordUsage(db, input.usage);
    if (input.sessionId === null) return false;
    recordSessionReadings(db, input.sessionId, input.readings);
    return getSession(db, input.sessionId).state === 'paused';
  } catch (error) {
    if (error instanceof SessionNotFound) return false;
    throw error;
  } finally {
    db.close();
  }
}

export async function runStatusLine(io: Io): Promise<number> {
  const input = parseStatusInput(await io.readStdin().catch(() => ''));
  if (input === null) return 0;
  let paused = false;
  try {
    paused = recordStatus(input, io.env);
  } catch (error) {
    await logStatusLineFailure(io.env, error);
  }
  const line = statusLineOf(input.usage, paused);
  if (line !== '') io.out(line);
  return 0;
}

async function logStatusLineFailure(env: NodeJS.ProcessEnv, error: unknown): Promise<void> {
  const home = trackerHome(env);
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  await mkdir(home, { recursive: true })
    .then(() =>
      appendFile(errorLogPath(home), `${new Date().toISOString()} statusline ${detail}\n`),
    )
    .catch(() => undefined);
}
