import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EnrolledBoard {
  readonly publicKey: string;
  readonly enrolledAt: string;
}

export class BoardsFileInvalid extends Error {
  constructor(path: string) {
    super(`${path} is not a valid board list; fix it or remove it and enroll the board again`);
    this.name = new.target.name;
  }
}

export interface BoardStore {
  readonly check: () => void;
  readonly publicKeyOf: (host: string) => string | null;
  readonly enroll: (host: string, publicKey: string, now?: Date) => void;
}

export function boardsPath(stateDir: string): string {
  return join(stateDir, 'boards.json');
}

export function createBoardStore(stateDir: string): BoardStore {
  const path = boardsPath(stateDir);
  return {
    check: () => {
      readBoards(path);
    },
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BoardsFileInvalid(path);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BoardsFileInvalid(path);
  }
  const boards = parsed as Readonly<Record<string, unknown>>;
  for (const board of Object.values(boards)) {
    if (typeof board !== 'object' || board === null || !('publicKey' in board)) {
      throw new BoardsFileInvalid(path);
    }
    if (typeof board.publicKey !== 'string') throw new BoardsFileInvalid(path);
  }
  return boards as Readonly<Record<string, EnrolledBoard>>;
}
