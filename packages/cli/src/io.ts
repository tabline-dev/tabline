import { text } from 'node:stream/consumers';

export interface Io {
  readonly argv: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly readStdin: () => Promise<string>;
  readonly out: (output: string) => void;
  readonly err: (output: string) => void;
  readonly untilStopped: () => Promise<void>;
}

export function processIo(): Io {
  return {
    argv: process.argv.slice(2),
    env: process.env,
    cwd: process.cwd(),
    readStdin: () => text(process.stdin),
    out: (output) => {
      process.stdout.write(`${output}\n`);
    },
    err: (output) => {
      process.stderr.write(`${output}\n`);
    },
    untilStopped: () =>
      new Promise((resolve) => {
        process.once('SIGINT', () => {
          resolve();
        });
        process.once('SIGTERM', () => {
          resolve();
        });
      }),
  };
}
