import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { openDatabase } from '../src/database.ts';
import { CardNotFound } from '../src/errors.ts';
import { addNote, listNotes } from '../src/notes.ts';
import { ensureProject } from '../src/projects.ts';
import { tempDatabase, tempDatabasePath } from './temp-database.ts';

function runNode(script: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['--input-type=module', '-e', script, ...args], (error) => {
      if (error) reject(new Error(error.message, { cause: error }));
      else resolve();
    });
  });
}

describe('notes', () => {
  it('keeps notes in the order they were written', () => {
    const db = tempDatabase();
    const card = createCard(db, {
      projectId: ensureProject(db, '/work/app').id,
      title: 'T',
      createdBy: 'user',
    });
    addNote(db, card.id, 'user', 'first');
    addNote(db, card.id, 'session-a', 'second');
    expect(listNotes(db, card.id).map((note) => [note.author, note.body])).toEqual([
      ['user', 'first'],
      ['session-a', 'second'],
    ]);
  });

  it('throws CardNotFound for a missing card', () => {
    expect(() => addNote(tempDatabase(), 3, 'user', 'lost')).toThrow(CardNotFound);
  });

  it('keeps every note written by several processes at the same time', async () => {
    const path = tempDatabasePath();
    const db = openDatabase(path);
    const card = createCard(db, {
      projectId: ensureProject(db, '/work/app').id,
      title: 'Busy',
      createdBy: 'user',
    });
    const coreUrl = new URL('../src/index.ts', import.meta.url).href;
    const script = `
      import { addNote, openDatabase } from ${JSON.stringify(coreUrl)};
      const db = openDatabase(process.argv[1]);
      for (let index = 0; index < 25; index += 1) addNote(db, Number(process.argv[2]), 'user', 'note ' + String(index));
    `;
    await Promise.all([1, 2, 3, 4].map(() => runNode(script, [path, String(card.id)])));
    expect(listNotes(db, card.id)).toHaveLength(100);
  });
});
