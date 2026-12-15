import { vi } from 'vitest';

export function noSubstepActions() {
  return {
    onSend: vi.fn(),
    onAdd: vi.fn(() => Promise.resolve()),
    onToggle: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  };
}
