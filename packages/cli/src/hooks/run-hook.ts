import { appendFile, mkdir } from 'node:fs/promises';
import { databasePath, errorLogPath, openDatabase, trackerHome } from '@tracker/core';
import type { Io } from '../io.ts';
import { handleHook } from './handle-hook.ts';
import { parseHookInput } from './hook-input.ts';

export async function runHook(args: readonly string[], io: Io): Promise<number> {
  const event = args[0] ?? 'missing-event';
  try {
    const input = parseHookInput(await io.readStdin());
    const db = openDatabase(databasePath(trackerHome(io.env)));
    try {
      await handleHook(event, input, db, io);
    } finally {
      db.close();
    }
  } catch (error) {
    await logHookFailure(io.env, event, error);
  }
  return 0;
}

async function logHookFailure(
  env: NodeJS.ProcessEnv,
  event: string,
  error: unknown,
): Promise<void> {
  const home = trackerHome(env);
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  await mkdir(home, { recursive: true })
    .then(() => appendFile(errorLogPath(home), `${new Date().toISOString()} ${event} ${detail}\n`))
    .catch(() => undefined);
}
