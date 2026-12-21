import { parseArgs } from 'node:util';
import { addNote } from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { authorOf, type Context, resolveCardId } from '../context.ts';
import { UsageError } from '../errors.ts';

export const noteUsage = 'tabline note "<text>" [--card <id>]';

export function runNoteCommand(args: readonly string[], context: Context): number {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({ args: [...args], allowPositionals: true, options: { card: { type: 'string' } } }),
    noteUsage,
  );
  const body = positionals.join(' ').trim();
  if (body === '') throw new UsageError(`A note needs text\nUsage: ${noteUsage}`);
  const cardId = resolveCardId(context, values.card, noteUsage);
  addNote(context.db, cardId, authorOf(context), body);
  context.io.out(`Added a note to card #${String(cardId)}`);
  return 0;
}
