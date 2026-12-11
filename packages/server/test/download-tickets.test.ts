import { describe, expect, it } from 'vitest';
import { createDownloadTickets } from '../src/download-tickets.ts';

function clock(start = 0) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('download tickets', () => {
  it('redeems a ticket once for the file and holder it was issued to', () => {
    const time = clock();
    const tickets = createDownloadTickets({ lifetimeMs: 60_000, now: time.now });
    const ticket = tickets.issue(7, { kind: 'device', deviceId: 3, tokenHash: 'h' });
    expect(tickets.redeem(ticket)).toEqual({
      fileId: 7,
      holder: { kind: 'device', deviceId: 3, tokenHash: 'h' },
    });
    expect(tickets.redeem(ticket)).toBeNull();
  });

  it('makes tickets of at least 128 random bits that differ each time', () => {
    const tickets = createDownloadTickets({ lifetimeMs: 60_000, now: clock().now });
    const issued = new Set(Array.from({ length: 50 }, () => tickets.issue(1, { kind: 'board' })));
    expect(issued.size).toBe(50);
    for (const ticket of issued)
      expect(Buffer.from(ticket, 'base64url').length).toBeGreaterThanOrEqual(16);
  });

  it('refuses a ticket past its lifetime', () => {
    const time = clock();
    const tickets = createDownloadTickets({ lifetimeMs: 60_000, now: time.now });
    const ticket = tickets.issue(1, { kind: 'board' });
    time.advance(60_001);
    expect(tickets.redeem(ticket)).toBeNull();
  });

  it('sweeps expired tickets when a new one is issued', () => {
    const time = clock();
    const tickets = createDownloadTickets({ lifetimeMs: 60_000, now: time.now });
    tickets.issue(1, { kind: 'board' });
    tickets.issue(2, { kind: 'board' });
    time.advance(60_001);
    tickets.issue(3, { kind: 'board' });
    expect(tickets.pendingCount()).toBe(1);
  });

  it('knows nothing of an unknown ticket', () => {
    const tickets = createDownloadTickets({ lifetimeMs: 60_000, now: clock().now });
    expect(tickets.redeem('nope')).toBeNull();
  });
});
