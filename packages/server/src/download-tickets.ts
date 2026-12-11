import { randomBytes } from 'node:crypto';

export type TicketHolder =
  | { readonly kind: 'board' }
  | { readonly kind: 'device'; readonly deviceId: number; readonly tokenHash: string };

export interface RedeemedTicket {
  readonly fileId: number;
  readonly holder: TicketHolder;
}

export interface DownloadTickets {
  readonly issue: (fileId: number, holder: TicketHolder) => string;
  readonly redeem: (ticket: string) => RedeemedTicket | null;
  readonly pendingCount: () => number;
}

export interface DownloadTicketOptions {
  readonly lifetimeMs: number;
  readonly now?: () => number;
}

export const defaultDownloadTicketLifetimeMs = 60_000;
const ticketBytes = 24;

interface PendingTicket extends RedeemedTicket {
  readonly expiresAt: number;
}

export function createDownloadTickets(options: DownloadTicketOptions): DownloadTickets {
  const now = options.now ?? Date.now;
  const pending = new Map<string, PendingTicket>();
  const sweepExpired = () => {
    const at = now();
    for (const [ticket, entry] of pending) {
      if (entry.expiresAt < at) pending.delete(ticket);
    }
  };
  return {
    issue: (fileId, holder) => {
      sweepExpired();
      const ticket = randomBytes(ticketBytes).toString('base64url');
      pending.set(ticket, { fileId, holder, expiresAt: now() + options.lifetimeMs });
      return ticket;
    },
    redeem: (ticket) => {
      const entry = pending.get(ticket);
      if (entry === undefined) return null;
      pending.delete(ticket);
      if (entry.expiresAt < now()) return null;
      return { fileId: entry.fileId, holder: entry.holder };
    },
    pendingCount: () => pending.size,
  };
}
