import { basename } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { text } from 'node:stream/consumers';
import { UsageError } from './errors.ts';

export interface Io {
  readonly programName: string;
  readonly argv: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly readStdin: () => Promise<string>;
  readonly interactive: boolean;
  readonly ask: (question: string) => Promise<string>;
  readonly readSecret: (prompt: string) => Promise<string>;
  readonly out: (output: string) => void;
  readonly err: (output: string) => void;
  readonly untilStopped: () => Promise<void>;
}

export function processIo(): Io {
  return {
    programName: process.platform === 'win32' ? 'tabline' : basename(process.argv[1] ?? ''),
    argv: process.argv.slice(2),
    env: process.env,
    cwd: process.cwd(),
    readStdin: () => text(process.stdin),
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    ask: askOnTerminal,
    readSecret: readHiddenLine,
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

async function askOnTerminal(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<never>((_resolve, reject) => {
    terminal.once('close', () => {
      reject(new UsageError('Cancelled'));
    });
  });
  try {
    return await Promise.race([terminal.question(question), closed]);
  } finally {
    terminal.close();
  }
}

async function readHiddenLine(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  const input = process.stdin;
  if (!input.isTTY) {
    const typed = await text(input);
    process.stderr.write('\n');
    return typed.split('\n')[0] ?? '';
  }
  input.setRawMode(true);
  input.setEncoding('utf8');
  input.resume();
  return new Promise((resolve, reject) => {
    let typed = '';
    const finish = (settle: () => void) => {
      input.off('data', receive);
      input.setRawMode(false);
      input.pause();
      process.stderr.write('\n');
      settle();
    };
    const receive = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\r' || character === '\n') {
          finish(() => {
            resolve(typed);
          });
          return;
        }
        if (character === '\u0003') {
          finish(() => {
            reject(new UsageError('Cancelled'));
          });
          return;
        }
        if (character === '\u007f' || character === '\b') typed = typed.slice(0, -1);
        else typed += character;
      }
    };
    input.on('data', receive);
  });
}
