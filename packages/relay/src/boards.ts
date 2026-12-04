import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EnrolledBoard {
  readonly publicKey: string;
  readonly enrolledAt: string;
}

export interface BoardStore {
  readonly publicKeyOf: (host: string) => string | null;
  readonly enroll: (host: string, publicKey: string, now?: Date) => void;
}

export function boardsPath(stateDir: string): string {
  return join(stateDir, 'boards.json');
}

export function createBoardStore(stateDir: string): BoardStore {
  const path = boardsPath(stateDir);
  return {
    publicKeyOf: (host) => readBoards(path)[host]?.publicKey ?? null,
    enroll: (host, publicKey, now = new Date()) => {
      const boards = { ...readBoards(path), [host]: { publicKey, enrolledAt: now.toISOString() } };
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      const pending = join(stateDir, `boards.${randomBytes(6).toString('hex')}.tmp`);
      writeFileSync(pending, `${JSON.stringify(boards, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(pending, path);
    },
  };
}

function readBoards(path: string): Readonly<Record<string, EnrolledBoard>> {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return parsed as Readonly<Record<string, EnrolledBoard>>;
}
