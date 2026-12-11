import { existsSync, readFileSync } from 'node:fs';
import { errorLogPath } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { createClientErrorLog } from '../src/client-error-log.ts';
import { startTestServer, tempHome } from './harness.ts';

function loggedLines(home: string): string[] {
  const path = errorLogPath(home);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
}

describe('POST /api/client-errors', () => {
  it('appends one dictation line with the error code to the error log', async () => {
    const server = await startTestServer();
    const answer = await server.api('POST', '/api/client-errors', {
      source: 'dictation',
      code: 'network',
    });
    expect(answer.status).toBe(200);
    const lines = loggedLines(server.home);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z dictation: network$/);
  });

  it.each([
    [{ source: 'terminal', code: 'network' }],
    [{ source: 'dictation', code: 'net\nwork' }],
    [{ source: 'dictation', code: 'x'.repeat(65) }],
    [{ source: 'dictation' }],
  ])('refuses a report it does not know without logging it: %j', async (body) => {
    const server = await startTestServer();
    const answer = await server.api('POST', '/api/client-errors', body);
    expect(answer.status).toBe(400);
    expect(loggedLines(server.home)).toEqual([]);
  });

  it('refuses a report without the board token', async () => {
    const server = await startTestServer();
    const response = await fetch(`${server.url}/api/client-errors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'dictation', code: 'network' }),
    });
    expect(response.status).toBe(401);
    expect(loggedLines(server.home)).toEqual([]);
  });

  it('stops logging after 20 reports in a minute and says so', async () => {
    const server = await startTestServer();
    const statuses: number[] = [];
    for (let index = 0; index < 21; index += 1) {
      const answer = await server.api('POST', '/api/client-errors', {
        source: 'dictation',
        code: 'network',
      });
      statuses.push(answer.status);
    }
    expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect(loggedLines(server.home)).toHaveLength(20);
  });
});

describe('client error log', () => {
  it('takes reports again once the minute of the oldest one has passed', () => {
    const home = tempHome();
    let now = 0;
    const log = createClientErrorLog({ home, limit: 2, windowMs: 60_000, now: () => now });
    expect(log.record('dictation', 'network')).toBe(true);
    now = 30_000;
    expect(log.record('dictation', 'no-speech')).toBe(true);
    expect(log.record('dictation', 'aborted')).toBe(false);
    now = 60_001;
    expect(log.record('dictation', 'aborted')).toBe(true);
    expect(loggedLines(home).map((line) => line.split(' ').slice(1).join(' '))).toEqual([
      'dictation: network',
      'dictation: no-speech',
      'dictation: aborted',
    ]);
  });
});
