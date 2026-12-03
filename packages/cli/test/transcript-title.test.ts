import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { readTranscriptTitle, transcriptTailBytes } from '../src/hooks/transcript-title.ts';

function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'trk-transcript-')));
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true });
  });
  mkdirSync(join(home, '.claude', 'projects', '-work-app'), { recursive: true });
  return home;
}

function writeTranscript(home: string, lines: readonly string[], name = 's1.jsonl'): string {
  const path = join(home, '.claude', 'projects', '-work-app', name);
  writeFileSync(path, lines.map((line) => `${line}\n`).join(''));
  return path;
}

const customTitle = (text: string) =>
  JSON.stringify({ type: 'custom-title', customTitle: text, sessionId: 's1' });
const agentName = (text: string) =>
  JSON.stringify({ type: 'agent-name', agentName: text, sessionId: 's1' });
const aiTitle = (text: string) =>
  JSON.stringify({ type: 'ai-title', aiTitle: text, sessionId: 's1' });
const message = (text: string) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function exactTail(lines: readonly string[]): string {
  const start = lines.map((line) => `${line}\n`).join('');
  const overhead = Buffer.byteLength(`${start}${message('')}\n`);
  const tail = `${start}${message('z'.repeat(transcriptTailBytes - overhead))}\n`;
  expect(Buffer.byteLength(tail)).toBe(transcriptTailBytes);
  return tail;
}

describe('readTranscriptTitle', () => {
  it('takes the latest custom title before any agent name or AI title', () => {
    const home = tempHome();
    const path = writeTranscript(home, [
      customTitle('First rename'),
      customTitle('Second rename'),
      agentName('Agent'),
      aiTitle('Generated'),
    ]);
    expect(readTranscriptTitle(path, home)).toEqual({
      text: 'Second rename',
      kind: 'custom-title',
    });
  });

  it('takes the latest agent name when the session was never renamed', () => {
    const home = tempHome();
    const path = writeTranscript(home, [aiTitle('Generated'), agentName('Old'), agentName('New')]);
    expect(readTranscriptTitle(path, home)).toEqual({ text: 'New', kind: 'agent-name' });
  });

  it('takes the latest AI title when nothing else names the session', () => {
    const home = tempHome();
    const path = writeTranscript(home, [
      aiTitle('Tracker'),
      message('hello'),
      aiTitle('Трекер для агент-сессий'),
    ]);
    expect(readTranscriptTitle(path, home)).toEqual({
      text: 'Трекер для агент-сессий',
      kind: 'ai-title',
    });
  });

  it('finds no title in a transcript without title records', () => {
    const home = tempHome();
    const path = writeTranscript(home, [message('hello'), customTitle('   ')]);
    expect(readTranscriptTitle(path, home)).toBeNull();
  });

  it('skips lines that do not parse and records whose title is not text', () => {
    const home = tempHome();
    const path = writeTranscript(home, [
      aiTitle('Kept'),
      '{"type":"custom-title","customTitle":',
      JSON.stringify({ type: 'custom-title', customTitle: 7 }),
      'not json at all',
    ]);
    expect(readTranscriptTitle(path, home)).toEqual({ text: 'Kept', kind: 'ai-title' });
  });

  it('reads only the last 256 KB of a long transcript', () => {
    const home = tempHome();
    const filler = message('x'.repeat(1000));
    const path = writeTranscript(home, [
      customTitle('Scrolled out'),
      ...Array.from({ length: 300 }, () => filler),
      aiTitle('Recent'),
    ]);
    expect(readTranscriptTitle(path, home)).toEqual({ text: 'Recent', kind: 'ai-title' });
  });

  it('ignores the line the 256 KB tail starts inside of', () => {
    const home = tempHome();
    const tail = exactTail([customTitle('Hidden'), aiTitle('Recent')]);
    const path = join(home, '.claude', 'projects', '-work-app', 'cut.jsonl');
    writeFileSync(path, `${message('before')}\ngarbage${tail}`);
    expect(readTranscriptTitle(path, home)).toEqual({ text: 'Recent', kind: 'ai-title' });
  });

  it('keeps a record that starts exactly where the 256 KB tail starts', () => {
    const home = tempHome();
    const tail = exactTail([customTitle('Kept')]);
    const path = join(home, '.claude', 'projects', '-work-app', 'edge.jsonl');
    writeFileSync(path, `${message('before')}\n${tail}`);
    expect(readTranscriptTitle(path, home)).toEqual({ text: 'Kept', kind: 'custom-title' });
  });

  it('reads nothing outside ~/.claude/projects', () => {
    const home = tempHome();
    const outside = join(home, 'elsewhere.jsonl');
    writeFileSync(outside, `${customTitle('Outside')}\n`);
    expect(readTranscriptTitle(outside, home)).toBeNull();
    const escaping = join(home, '.claude', 'projects', '..', '..', 'elsewhere.jsonl');
    expect(readTranscriptTitle(escaping, home)).toBeNull();
    const link = join(home, '.claude', 'projects', '-work-app', 'link.jsonl');
    symlinkSync(outside, link);
    expect(readTranscriptTitle(link, home)).toBeNull();
  });

  it('reads nothing when there is no transcript', () => {
    const home = tempHome();
    expect(readTranscriptTitle(null, home)).toBeNull();
    expect(
      readTranscriptTitle(join(home, '.claude', 'projects', '-work-app', 'missing.jsonl'), home),
    ).toBeNull();
    expect(readTranscriptTitle(join(home, '.claude', 'projects', '-work-app'), home)).toBeNull();
  });
});
