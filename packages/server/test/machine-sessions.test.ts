import { mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMachineSessionScanner } from '../src/machine-sessions.ts';
import { tempFolder } from './temp-folder.ts';

const firstId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const secondId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const prompt = (cwd: string, text: string) =>
  JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: text } });
const aiTitle = (text: string) => JSON.stringify({ type: 'ai-title', aiTitle: text });
const reply = (text: string) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function writeTranscript(
  root: string,
  folder: string,
  name: string,
  records: readonly string[],
): string {
  const directory = join(root, folder);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, records.map((record) => `${record}\n`).join(''));
  return path;
}

describe('machine session scanner', () => {
  it('lists one session per transcript with its folder, title, first prompt and change time', async () => {
    const root = tempFolder('tabline-machine-');
    const path = writeTranscript(root, '-work-app', `${firstId}.jsonl`, [
      prompt('/work/app', 'Fix the login form'),
      reply('Done'),
      aiTitle('Login form fix'),
    ]);
    utimesSync(path, new Date('2026-12-01T10:00:00Z'), new Date('2026-12-01T10:00:00Z'));
    const scan = await createMachineSessionScanner(root).scan(10_000);
    expect(scan).toEqual({
      complete: true,
      transcripts: [
        {
          id: firstId,
          cwd: '/work/app',
          title: { text: 'Login form fix', kind: 'ai-title' },
          firstPrompt: 'Fix the login form',
          modifiedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    });
  });

  it('skips subagent transcripts, files not named by a session id and transcripts without a folder', async () => {
    const root = tempFolder('tabline-machine-');
    writeTranscript(root, `-work-app/${firstId}/subagents`, 'agent-1.jsonl', [
      prompt('/work/app', 'Sub task'),
    ]);
    writeTranscript(root, '-work-app', 'notes.jsonl', [prompt('/work/app', 'Not a session')]);
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, [reply('No folder recorded')]);
    writeTranscript(root, '-work-web', `${secondId}.jsonl`, [prompt('/work/web', 'Kept')]);
    const scan = await createMachineSessionScanner(root).scan(10_000);
    expect(scan.transcripts.map((transcript) => transcript.id)).toEqual([secondId]);
  });

  it('reads the folder from the head and the title from the tail of a long transcript', async () => {
    const root = tempFolder('tabline-machine-');
    const filler = Array.from({ length: 400 }, () => reply('x'.repeat(1000)));
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, [
      prompt('/work/app', 'Start'),
      aiTitle('Scrolled out'),
      ...filler,
      aiTitle('Latest'),
    ]);
    const [transcript] = (await createMachineSessionScanner(root).scan(10_000)).transcripts;
    expect(transcript).toMatchObject({ cwd: '/work/app', title: { text: 'Latest' } });
  });

  it('reads a transcript again only when its size or change time differs', async () => {
    const root = tempFolder('tabline-machine-');
    const records = (title: string) => [prompt('/work/app', 'Start'), aiTitle(title)];
    const path = writeTranscript(root, '-work-app', `${firstId}.jsonl`, records('Alpha'));
    const instant = new Date('2026-12-01T10:00:00Z');
    utimesSync(path, instant, instant);
    const scanner = createMachineSessionScanner(root);
    await scanner.scan(10_000);
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, records('Bravo'));
    utimesSync(path, instant, instant);
    expect((await scanner.scan(10_000)).transcripts[0]?.title?.text).toBe('Alpha');
    utimesSync(path, instant, new Date('2026-12-01T11:00:00Z'));
    expect((await scanner.scan(10_000)).transcripts[0]?.title?.text).toBe('Bravo');
  });

  it('answers with what it has read so far when the scan outlasts the wait', async () => {
    const root = tempFolder('tabline-machine-');
    for (let index = 0; index < 300; index += 1) {
      const id = `${index.toString(16).padStart(8, '0')}-0a1b-4c3d-8a1b-2c3d0a1b2c3d`;
      writeTranscript(root, `-work-app-${String(index % 30)}`, `${id}.jsonl`, [
        prompt(`/work/app/${String(index % 30)}`, `Prompt ${String(index)}`),
      ]);
    }
    const scanner = createMachineSessionScanner(root);
    const partial = await scanner.scan(0);
    expect(partial.complete).toBe(false);
    expect(partial.transcripts.length).toBeLessThan(300);
    const whole = await scanner.scan(10_000);
    expect(whole).toMatchObject({ complete: true });
    expect(whole.transcripts).toHaveLength(300);
  });

  it('forgets a transcript that was deleted', async () => {
    const root = tempFolder('tabline-machine-');
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, [prompt('/work/app', 'Gone')]);
    const scanner = createMachineSessionScanner(root);
    expect((await scanner.scan(10_000)).transcripts).toHaveLength(1);
    rmSync(join(root, '-work-app', `${firstId}.jsonl`));
    expect((await scanner.scan(10_000)).transcripts).toEqual([]);
  });

  it('lists nothing when the projects folder does not exist', async () => {
    const root = join(tempFolder('tabline-machine-'), 'missing');
    expect(await createMachineSessionScanner(root).scan(10_000)).toEqual({
      complete: true,
      transcripts: [],
    });
  });

  it('finds the folder of a session whose first record is longer than 64 KB', async () => {
    const root = tempFolder('tabline-machine-');
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, [
      JSON.stringify({ type: 'user', cwd: '/work/app', message: { content: 'x'.repeat(100_000) } }),
      aiTitle('Long start'),
    ]);
    const [transcript] = (await createMachineSessionScanner(root).scan(10_000)).transcripts;
    expect(transcript).toMatchObject({ id: firstId, cwd: '/work/app' });
  });

  it('gives up on a folder that is not named in the first megabyte', async () => {
    const root = tempFolder('tabline-machine-');
    writeTranscript(root, '-work-app', `${firstId}.jsonl`, [
      reply('y'.repeat(1_100_000)),
      prompt('/work/app', 'Too late'),
    ]);
    expect((await createMachineSessionScanner(root).scan(10_000)).transcripts).toEqual([]);
  });

  it('neither lists nor finds a transcript that is a symbolic link', async () => {
    const root = tempFolder('tabline-machine-');
    const outside = writeTranscript(tempFolder('tabline-outside-'), 'any', 'secret.jsonl', [
      prompt('/work/secret', 'Private'),
    ]);
    mkdirSync(join(root, '-work-app'));
    symlinkSync(outside, join(root, '-work-app', `${firstId}.jsonl`));
    const scanner = createMachineSessionScanner(root);
    expect((await scanner.scan(10_000)).transcripts).toEqual([]);
    expect(await scanner.find(firstId)).toBeNull();
  });

  it('finds the transcript of one session by its id', async () => {
    const root = tempFolder('tabline-machine-');
    writeTranscript(root, '-work-web', `${secondId}.jsonl`, [prompt('/work/web', 'Found')]);
    const scanner = createMachineSessionScanner(root);
    expect(await scanner.find(secondId)).toMatchObject({ id: secondId, cwd: '/work/web' });
    expect(await scanner.find(firstId)).toBeNull();
  });
});
