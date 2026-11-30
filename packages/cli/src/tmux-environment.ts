export interface TmuxEnvironment {
  readonly socketPath: string;
  readonly serverPid: number;
}

export function parseTmuxEnvironment(value: string | undefined): TmuxEnvironment | null {
  const match = /^(.+),(\d+),\d+$/.exec(value ?? '');
  const socketPath = match?.[1];
  const serverPid = Number(match?.[2]);
  if (socketPath === undefined || !Number.isSafeInteger(serverPid)) return null;
  return { socketPath, serverPid };
}
