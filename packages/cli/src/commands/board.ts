import { parseArgs } from 'node:util';
import { trackerHome } from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';

export const boardUsage = 'trk board [--port <n>] [--allow-origin <origin>]...';

export async function runBoardCommand(args: readonly string[], io: Io): Promise<number> {
  const { values } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        options: {
          port: { type: 'string' },
          'allow-origin': { type: 'string', multiple: true },
        },
      }),
    boardUsage,
  );
  const port = portOf(values.port);
  const stopped = io.untilStopped();
  const { defaultWebRoot, startServer } = await import('@tracker/server');
  const server = await startServer({
    home: trackerHome(io.env),
    port,
    webRoot: defaultWebRoot,
    allowedOrigins: values['allow-origin'] ?? [],
  }).catch((error: unknown) => {
    if (isPortTaken(error)) {
      throw new UsageError(
        `Port ${String(port)} is already in use. Is another trk board running? Pick another with --port <n>`,
      );
    }
    throw error;
  });
  io.out(`Board: ${server.loginUrl}`);
  await stopped;
  await server.close();
  return 0;
}

function portOf(raw: string | undefined): number {
  if (raw === undefined) return 4477;
  if (!/^\d+$/.test(raw) || Number(raw) > 65535) {
    throw new UsageError(`Expected a port number, got ${raw}\nUsage: ${boardUsage}`);
  }
  return Number(raw);
}

function isPortTaken(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}
