import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { boardIsRunning, tokenPath, trackerHome } from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';
import { runSetup } from '../setup/setup.ts';
import { portOf, serveBoard } from './board.ts';

export const startUsage = 'trk start [--port <n>]';
export const setupUsage = 'trk setup';

const probeTimeoutMs = 2000;

export async function runStartCommand(args: readonly string[], io: Io): Promise<number> {
  const { values } = parseOrExplain(
    () => parseArgs({ args: [...args], options: { port: { type: 'string' } } }),
    startUsage,
  );
  const port = portOf(values.port, startUsage);
  await runSetup(io, 'unless-declined');
  if (await openRunningBoard(port, io)) return 0;
  return await serveBoard(
    {
      port,
      allowedOrigins: [],
      onReady: async ({ url, token }) => {
        if (await openInBrowser(url, token, io.env)) io.out('Opened in your browser');
      },
    },
    io,
  );
}

export async function runSetupCommand(args: readonly string[], io: Io): Promise<number> {
  if (args.length > 0) throw new UsageError(`Usage: ${setupUsage}`);
  await runSetup(io, 'always');
  return 0;
}

async function openRunningBoard(port: number, io: Io): Promise<boolean> {
  const home = trackerHome(io.env);
  if (!boardIsRunning(home, new Date())) return false;
  const url = `http://127.0.0.1:${String(port)}`;
  let token: string;
  try {
    token = readFileSync(tokenPath(home), 'utf8').trim();
  } catch {
    return false;
  }
  if ((await signInLinkOf(url, token)) === null) return false;
  io.out(`The board is already running: ${url}/#token=${token}`);
  if (await openInBrowser(url, token, io.env)) io.out('Opened in your browser');
  return true;
}

async function openInBrowser(url: string, token: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  const link = await signInLinkOf(url, token);
  if (link === null) return false;
  const { openWebLink } = await import('@tracker/server');
  return await openWebLink(link, { platform: process.platform, env });
}

async function signInLinkOf(url: string, token: string): Promise<string | null> {
  const { signInLinksPath } = await import('@tracker/server');
  try {
    const response = await fetch(`${url}${signInLinksPath}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(probeTimeoutMs),
    });
    if (response.status !== 201) return null;
    const { path } = (await response.json()) as { readonly path: string };
    return `${url}${path}`;
  } catch {
    return null;
  }
}
