import { vi } from 'vitest';

export function noSubstepActions() {
  return {
    onAsk: vi.fn(() => Promise.resolve()),
    onSend: vi.fn(),
    onAdd: vi.fn(() => Promise.resolve()),
    onToggle: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  };
}
