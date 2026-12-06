import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInputPacer, isAscii, maxChunkBytes, splitInput } from '../src/terminal-input.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

describe('splitInput', () => {
  it('keeps short input in one chunk', () => {
    expect(splitInput('hello')).toEqual(['hello']);
  });

  it('returns no chunks for empty input', () => {
    expect(splitInput('')).toEqual([]);
  });

  it('cuts a large paste into chunks of at most 8 KiB that join back', () => {
    const paste = 'x'.repeat(maxChunkBytes * 2 + 5);
    const chunks = splitInput(paste);
    expect(chunks).toHaveLength(3);
    expect(chunks.every((chunk) => bytesOf(chunk) <= maxChunkBytes)).toBe(true);
    expect(chunks.join('')).toBe(paste);
  });

  it('never splits a multi-byte character and counts bytes, not characters', () => {
    const paste = '€'.repeat(20000);
    const chunks = splitInput(paste);
    expect(chunks.every((chunk) => bytesOf(chunk) <= maxChunkBytes)).toBe(true);
    expect(chunks.join('')).toBe(paste);
  });

  it('keeps a surrogate pair together', () => {
    const chunks = splitInput('😀😀😀', 8);
    expect(chunks).toEqual(['😀😀', '😀']);
  });
});

describe('input frames', () => {
  it('stay under the 64 KiB server payload limit after JSON escaping, even for control characters', () => {
    const [chunk] = splitInput('\u0001'.repeat(maxChunkBytes * 2));
    const frame = JSON.stringify({ type: 'input', data: chunk });
    expect(bytesOf(frame)).toBeLessThan(64 * 1024);
  });
});

describe('createInputPacer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the first chunk at once and the rest no faster than the rate', () => {
    const sent: string[] = [];
    const pacer = createInputPacer((chunk) => sent.push(chunk), 512 * 1024);
    pacer.push('a'.repeat(maxChunkBytes * 4));
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(15);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sent).toHaveLength(2);
    vi.advanceTimersByTime(200);
    expect(sent).toHaveLength(4);
  });

  it('sends a keystroke at once when idle', () => {
    const sent: string[] = [];
    const pacer = createInputPacer((chunk) => sent.push(chunk));
    pacer.push('a');
    expect(sent).toEqual(['a']);
  });

  it('sends keystrokes that arrive while it waits as one frame, so a word typed key by key is not slowed down', () => {
    const sent: string[] = [];
    const pacer = createInputPacer((chunk) => sent.push(chunk));
    for (const key of 'hello world') pacer.push(key);
    expect(sent).toEqual(['h']);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(['h', 'ello world']);
  });

  it('never merges queued keystrokes past the chunk size', () => {
    const sent: string[] = [];
    const pacer = createInputPacer((chunk) => sent.push(chunk));
    pacer.push('a');
    for (let index = 0; index < maxChunkBytes + 1; index += 1) pacer.push('b');
    vi.advanceTimersByTime(1000);
    expect(sent.map((chunk) => chunk.length)).toEqual([1, maxChunkBytes, 1]);
  });

  it('drops queued chunks after stop', () => {
    const sent: string[] = [];
    const pacer = createInputPacer((chunk) => sent.push(chunk));
    pacer.push('a'.repeat(maxChunkBytes * 3));
    pacer.stop();
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
  });
});

describe('isAscii', () => {
  it('passes legacy mouse reports that fit in seven bits', () => {
    expect(isAscii('\u001b[M !!')).toBe(true);
  });

  it('rejects reports with bytes above 127, which would arrive mangled as UTF-8', () => {
    expect(isAscii('\u001b[M \u00c8!')).toBe(false);
  });
});
