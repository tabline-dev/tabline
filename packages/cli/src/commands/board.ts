import { parseArgs } from 'node:util';
import { trackerHome } from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';

export const boardUsage = 'tabline board [--port <n>] [--allow-origin <origin>]...';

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
  return await serveBoard(
    { port: portOf(values.port), allowedOrigins: values['allow-origin'] ?? [] },
    io,
  );
}

export interface BoardToServe {
  readonly port: number;
  readonly allowedOrigins: readonly string[];
  readonly onReady?: (board: { readonly url: string; readonly token: string }) => Promise<void>;
}

export async function serveBoard(board: BoardToServe, io: Io): Promise<number> {
  const { port, allowedOrigins, onReady } = board;
  const stopped = io.untilStopped();
  const { defaultWebRoot, startServer } = await import('@tracker/server');
  const server = await startServer({
    home: trackerHome(io.env),
    port,
    webRoot: defaultWebRoot,
    allowedOrigins,
  }).catch((error: unknown) => {
    if (isPortTaken(error)) {
      throw new UsageError(
        `Port ${String(port)} is already in use. Is another tabline board running? Pick another with --port <n>`,
      );
    }
    throw error;
  });
  io.out(`Board: ${server.loginUrl}`);
  await onReady?.(server);
  await stopped;
  await server.close();
  return 0;
}

export function portOf(raw: string | undefined, usage: string = boardUsage): number {
  if (raw === undefined) return 4477;
  if (!/^\d+$/.test(raw) || Number(raw) > 65535) {
    throw new UsageError(`Expected a port number, got ${raw}\nUsage: ${usage}`);
  }
  return Number(raw);
}

function isPortTaken(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}
