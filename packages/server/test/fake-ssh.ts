import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempFolder } from './temp-folder.ts';

export interface FakeReply {
  readonly tool: 'ssh' | 'ssh-keyscan';
  readonly when?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly code?: number;
  readonly once?: boolean;
  readonly holdUntil?: string;
  readonly ignoreTerm?: boolean;
}

export interface FakeCall {
  readonly tool: string;
  readonly args: readonly string[];
  readonly stdin: Buffer;
  readonly env: { readonly SSH_AUTH_SOCK: string | null };
}

export interface FakeSsh {
  readonly bin: string;
  readonly folder: string;
  readonly reply: (reply: FakeReply) => void;
  readonly calls: () => FakeCall[];
  readonly env: (extra?: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  readonly release: (name: string) => void;
}

const fakeTool = `
const fs = require('node:fs');
const path = require('node:path');
const tool = process.env.FAKE_SSH_TOOL;
const folder = process.env.FAKE_SSH_FOLDER;
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0);
const repliesFile = path.join(folder, 'replies.json');
const replies = fs.existsSync(repliesFile) ? JSON.parse(fs.readFileSync(repliesFile, 'utf8')) : [];
const joined = args.join(' ') + '\\n' + stdin.toString('utf8');
const index = replies.findIndex((reply) => reply.tool === tool && (reply.when === undefined || joined.includes(reply.when)));
const reply = index === -1 ? {} : replies[index];
if (index !== -1 && reply.once) {
  replies.splice(index, 1);
  fs.writeFileSync(repliesFile, JSON.stringify(replies));
}
if (reply.ignoreTerm) process.on('SIGTERM', () => undefined);
fs.appendFileSync(
  path.join(folder, 'calls.jsonl'),
  JSON.stringify({ tool, args, stdin: stdin.toString('base64'), env: { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK ?? null } }) + '\\n',
);
process.stdout.write(reply.stdout ?? '');
process.stderr.write(reply.stderr ?? '');
const finish = () => process.exit(reply.code ?? 0);
if (reply.holdUntil === undefined) finish();
else {
  const timer = setInterval(() => {
    if (fs.existsSync(path.join(folder, reply.holdUntil))) {
      clearInterval(timer);
      finish();
    }
  }, 10);
}
`;

export function fakeSsh(): FakeSsh {
  const folder = tempFolder('tabline-fake-ssh-');
  const bin = join(folder, 'bin');
  mkdirSync(bin);
  const script = join(folder, 'fake-tool.cjs');
  writeFileSync(script, fakeTool);
  for (const tool of ['ssh', 'ssh-keyscan']) {
    const path = join(bin, tool);
    writeFileSync(
      path,
      `#!/bin/sh\nexport FAKE_SSH_TOOL=${tool}\nexec "${process.execPath}" "${script}" "$@"\n`,
    );
    chmodSync(path, 0o755);
  }
  const repliesFile = join(folder, 'replies.json');
  return {
    bin,
    folder,
    reply: (reply) => {
      const replies: unknown[] = existsSync(repliesFile)
        ? (JSON.parse(readFileSync(repliesFile, 'utf8')) as unknown[])
        : [];
      replies.push(reply);
      writeFileSync(repliesFile, JSON.stringify(replies));
    },
    calls: () => {
      const file = join(folder, 'calls.jsonl');
      if (!existsSync(file)) return [];
      return readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => {
          const call = JSON.parse(line) as {
            tool: string;
            args: string[];
            stdin: string;
            env: { SSH_AUTH_SOCK: string | null };
          };
          return { ...call, stdin: Buffer.from(call.stdin, 'base64') };
        });
    },
    env: (extra = {}) => ({
      ...process.env,
      TMUX: undefined,
      SSH_AUTH_SOCK: undefined,
      TABLINE_TMUX_SOCKET: `tabline-test-unused-${String(process.pid)}`,
      TABLINE_CLAUDE: '/nonexistent/claude',
      FAKE_SSH_FOLDER: folder,
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
      ...extra,
    }),
    release: (name) => {
      writeFileSync(join(folder, name), '');
    },
  };
}
