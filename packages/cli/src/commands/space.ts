import { homedir } from 'node:os';
import {
  createSpace,
  deleteSpace,
  findSpaceByName,
  listSpaces,
  resolveSpaceFolders,
  SpaceNotFound,
} from '@tracker/core';
import type { Context } from '../context.ts';
import { UsageError } from '../errors.ts';

const usage = {
  list: 'tabline space list',
  add: 'tabline space add <name> <folder>...',
  remove: 'tabline space remove <name>',
} as const;

export const spaceUsage = Object.values(usage).join('\n');

export function runSpaceCommand(args: readonly string[], context: Context): number {
  const [subcommand, ...rest] = args;
  if (subcommand === 'list' && rest.length === 0) return listAllSpaces(context);
  if (subcommand === 'add') return addSpace(rest, context);
  if (subcommand === 'remove') return removeSpace(rest, context);
  throw new UsageError(`Usage:\n${spaceUsage}`);
}

function listAllSpaces(context: Context): number {
  const spaces = listSpaces(context.db);
  if (spaces.length === 0) {
    context.io.out('No spaces');
    return 0;
  }
  context.io.out(
    spaces
      .map((space) => [space.name, ...space.folders.map((folder) => `  ${folder}`)].join('\n'))
      .join('\n'),
  );
  return 0;
}

function folderCountText(count: number): string {
  return count === 1 ? '1 folder' : `${String(count)} folders`;
}

function addSpace(args: readonly string[], context: Context): number {
  const [name, ...typedFolders] = args;
  if (name === undefined || name.trim() === '' || typedFolders.length === 0) {
    throw new UsageError(`A space needs a name and at least one folder\nUsage: ${usage.add}`);
  }
  const home = context.io.env['HOME'] ?? homedir();
  const space = createSpace(context.db, {
    name,
    ...resolveSpaceFolders(typedFolders, home),
  });
  context.io.out(`Added space ${space.name} with ${folderCountText(space.folders.length)}`);
  return 0;
}

function removeSpace(args: readonly string[], context: Context): number {
  const [name, ...extra] = args;
  if (name === undefined || extra.length > 0) {
    throw new UsageError(`Name the space to remove\nUsage: ${usage.remove}`);
  }
  const space = findSpaceByName(context.db, name);
  if (space === undefined) throw new SpaceNotFound(name.trim());
  deleteSpace(context.db, space.id);
  context.io.out(`Removed space ${space.name}; its cards and sessions stay`);
  return 0;
}
