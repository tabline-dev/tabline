import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  claudeProjectsFolder,
  readTranscriptTitle,
  summarizeTranscript,
  transcriptHeadBytes,
  transcriptTailBytes,
  wholeHeadText,
  wholeTailText,
} from '../src/transcript.ts';

function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-transcript-')));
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

const projectsOf = (home: string) => join(home, '.claude', 'projects');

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
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'Second rename',
      kind: 'custom-title',
    });
  });

  it('takes the latest agent name when the session was never renamed', () => {
    const home = tempHome();
    const path = writeTranscript(home, [aiTitle('Generated'), agentName('Old'), agentName('New')]);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'New',
      kind: 'agent-name',
    });
  });

  it('takes the latest AI title when nothing else names the session', () => {
    const home = tempHome();
    const path = writeTranscript(home, [
      aiTitle('Tracker'),
      message('hello'),
      aiTitle('Трекер для агент-сессий'),
    ]);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'Трекер для агент-сессий',
      kind: 'ai-title',
    });
  });

  it('finds no title in a transcript without title records', () => {
    const home = tempHome();
    const path = writeTranscript(home, [message('hello'), customTitle('   ')]);
    expect(readTranscriptTitle(path, projectsOf(home))).toBeNull();
  });

  it('skips lines that do not parse and records whose title is not text', () => {
    const home = tempHome();
    const path = writeTranscript(home, [
      aiTitle('Kept'),
      '{"type":"custom-title","customTitle":',
      JSON.stringify({ type: 'custom-title', customTitle: 7 }),
      'not json at all',
    ]);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({ text: 'Kept', kind: 'ai-title' });
  });

  it('reads only the last 256 KB of a long transcript', () => {
    const home = tempHome();
    const filler = message('x'.repeat(1000));
    const path = writeTranscript(home, [
      customTitle('Scrolled out'),
      ...Array.from({ length: 300 }, () => filler),
      aiTitle('Recent'),
    ]);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'Recent',
      kind: 'ai-title',
    });
  });

  it('ignores the line the 256 KB tail starts inside of', () => {
    const home = tempHome();
    const tail = exactTail([customTitle('Hidden'), aiTitle('Recent')]);
    const path = join(home, '.claude', 'projects', '-work-app', 'cut.jsonl');
    writeFileSync(path, `${message('before')}\ngarbage${tail}`);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'Recent',
      kind: 'ai-title',
    });
  });

  it('keeps a record that starts exactly where the 256 KB tail starts', () => {
    const home = tempHome();
    const tail = exactTail([customTitle('Kept')]);
    const path = join(home, '.claude', 'projects', '-work-app', 'edge.jsonl');
    writeFileSync(path, `${message('before')}\n${tail}`);
    expect(readTranscriptTitle(path, projectsOf(home))).toEqual({
      text: 'Kept',
      kind: 'custom-title',
    });
  });

  it('reads nothing outside ~/.claude/projects', () => {
    const home = tempHome();
    const outside = join(home, 'elsewhere.jsonl');
    writeFileSync(outside, `${customTitle('Outside')}\n`);
    expect(readTranscriptTitle(outside, projectsOf(home))).toBeNull();
    const escaping = join(home, '.claude', 'projects', '..', '..', 'elsewhere.jsonl');
    expect(readTranscriptTitle(escaping, projectsOf(home))).toBeNull();
    const link = join(home, '.claude', 'projects', '-work-app', 'link.jsonl');
    symlinkSync(outside, link);
    expect(readTranscriptTitle(link, projectsOf(home))).toBeNull();
  });

  it('reads nothing when there is no transcript', () => {
    const home = tempHome();
    expect(readTranscriptTitle(null, projectsOf(home))).toBeNull();
    expect(
      readTranscriptTitle(
        join(home, '.claude', 'projects', '-work-app', 'missing.jsonl'),
        projectsOf(home),
      ),
    ).toBeNull();
    expect(
      readTranscriptTitle(join(home, '.claude', 'projects', '-work-app'), projectsOf(home)),
    ).toBeNull();
  });
});

describe('claudeProjectsFolder', () => {
  it('finds the transcripts under .claude/projects in the home folder', () => {
    expect(claudeProjectsFolder({}, '/home/someone')).toBe('/home/someone/.claude/projects');
  });

  it('follows CLAUDE_CONFIG_DIR when it is set', () => {
    expect(claudeProjectsFolder({ CLAUDE_CONFIG_DIR: '/etc/claude-work' }, '/home/someone')).toBe(
      '/etc/claude-work/projects',
    );
  });

  it('treats an empty CLAUDE_CONFIG_DIR as unset', () => {
    expect(claudeProjectsFolder({ CLAUDE_CONFIG_DIR: '' }, '/home/someone')).toBe(
      '/home/someone/.claude/projects',
    );
  });
});

const userPrompt = (content: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: 'user', cwd: '/work/app', message: { role: 'user', content }, ...extra });
const lines = (records: readonly string[]) => records.map((record) => `${record}\n`).join('');

describe('summarizeTranscript', () => {
  it('takes the folder from the first record that names one', () => {
    const head = lines([
      JSON.stringify({ type: 'summary', summary: 'Old' }),
      JSON.stringify({ type: 'user', cwd: '/work/app', message: { content: 'Hi' } }),
      JSON.stringify({ type: 'user', cwd: '/work/app/sub', message: { content: 'Again' } }),
    ]);
    expect(summarizeTranscript(head, '').cwd).toBe('/work/app');
  });

  it('knows no folder when no record names one', () => {
    expect(summarizeTranscript(lines([message('hello')]), '').cwd).toBeNull();
  });

  it('takes the first line of the first prompt the user typed', () => {
    const head = lines([
      userPrompt('<command-name>/clear</command-name>'),
      userPrompt('Ignored meta', { isMeta: true }),
      userPrompt([{ type: 'tool_result', content: 'output' }]),
      userPrompt([{ type: 'text', text: '  Fix the login form\nIt breaks on Safari' }]),
      userPrompt('Later prompt'),
    ]);
    expect(summarizeTranscript(head, '').firstPrompt).toBe('Fix the login form');
  });

  it('takes a prompt written as plain text', () => {
    expect(summarizeTranscript(lines([userPrompt('Plain prompt')]), '').firstPrompt).toBe(
      'Plain prompt',
    );
  });

  it('takes the title from the tail the way hooks do', () => {
    const tail = lines([aiTitle('Generated'), customTitle('Renamed')]);
    expect(summarizeTranscript('', tail).title).toEqual({ text: 'Renamed', kind: 'custom-title' });
  });

  it('reads records around bytes that are not UTF-8', () => {
    const broken = Buffer.concat([
      Buffer.from('\xff\xfe garbage\n', 'latin1'),
      Buffer.from(`${userPrompt('Survives')}\n`),
    ]);
    const head = wholeHeadText(broken, false);
    expect(summarizeTranscript(head, head)).toMatchObject({
      cwd: '/work/app',
      firstPrompt: 'Survives',
    });
  });

  it('drops a character cut in half where the tail starts and keeps the next record', () => {
    const record = `${aiTitle('Kept')}\n`;
    const cut = Buffer.concat([
      Buffer.from('я').subarray(1),
      Buffer.from(`tail of a line\n${record}`),
    ]);
    expect(wholeTailText(cut, 10)).toBe(record);
  });

  it('reads the last record of a transcript without a final newline', () => {
    const head = wholeHeadText(Buffer.from(userPrompt('No newline')), false);
    expect(summarizeTranscript(head, aiTitle('Last')).title).toEqual({
      text: 'Last',
      kind: 'ai-title',
    });
    expect(summarizeTranscript(head, '').firstPrompt).toBe('No newline');
  });

  it('drops the line a cut head ends inside of', () => {
    const whole = `${userPrompt('First')}\n`;
    const cut = `${whole}${userPrompt('Second').slice(0, 20)}`;
    expect(wholeHeadText(Buffer.from(cut), true)).toBe(whole);
    expect(wholeHeadText(Buffer.from(whole), false)).toBe(whole);
    expect(transcriptHeadBytes).toBe(64 * 1024);
  });
});
