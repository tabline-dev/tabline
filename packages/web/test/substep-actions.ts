import { vi } from 'vitest';

export function noSubstepActions() {
  return {
    onAdd: vi.fn(() => Promise.resolve()),
    onToggle: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  };
}
