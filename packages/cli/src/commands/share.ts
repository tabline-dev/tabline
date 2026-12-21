import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { boardProxy, sessionFilesOf, trackerHome } from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { type Context, openContext, requireSessionId } from '../context.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';

export const shareUsage = 'tabline share <path> ["<title>"] | tabline share --list';

export async function runShareCommand(args: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { list: { type: 'boolean' } },
      }),
    shareUsage,
  );
  const context = openContext(io);
  try {
    if (values.list === true) return listSessionFiles(context);
    const [path, ...titleWords] = positionals;
    if (path === undefined || path === '') {
      throw new UsageError(`Name the file to share\nUsage: ${shareUsage}`);
    }
    const title = titleWords.join(' ').trim();
    return await share(context, resolve(io.cwd, path), title === '' ? null : title);
  } finally {
    context.db.close();
  }
}

function listSessionFiles(context: Context): number {
  for (const file of sessionFilesOf(context.db, requireSessionId(context))) {
    const offer =
      file.offeredAt === null ? '' : ` (shared as "${file.title ?? basename(file.path)}")`;
    context.io.out(`${file.path}${offer}`);
  }
  return 0;
}

async function share(context: Context, path: string, title: string | null): Promise<number> {
  const sessionId = requireSessionId(context);
  const { shareSessionFile } = await import('@tracker/server/session-file-share');
  const { botApiOf } = await import('@tracker/server/telegram-bot-api');
  const { io } = context;
  const shared = await shareSessionFile(
    context.db,
    trackerHome(io.env),
    { sessionId, path, title },
    botApiOf(io.env, boardProxy(context.db)),
  );
  const named = title === null ? basename(path) : `${basename(path)} as "${title}"`;
  io.out(
    shared.cardId === null
      ? `Shared ${named}; the session has no card, so no note was added`
      : `Shared ${named} on card #${String(shared.cardId)}`,
  );
  io.out(`Write ${basename(path)} in your reply: the board makes it a link that opens the file`);
  if (shared.telegram.kind === 'sent') io.out('Sent it to Telegram');
  if (shared.telegram.kind === 'not-sent')
    io.out(`Not sent to Telegram: ${shared.telegram.reason}`);
  return 0;
}
