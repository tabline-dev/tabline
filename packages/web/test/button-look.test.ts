import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const styles = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

it('makes every disabled button look disabled', () => {
  const rule = /^button:disabled \{([^}]*)\}/m.exec(styles)?.[1] ?? '';
  expect(rule).toMatch(/opacity: 0\.\d+;/);
  expect(rule).toContain('cursor: default;');
});

it('marks the main button by its outline and text, not by an accent fill', () => {
  const rule = /^button\[type="submit"\],\n\.button-primary \{([^}]*)\}/m.exec(styles)?.[1] ?? '';
  expect(rule).toContain('background: transparent;');
  expect(rule).toContain('color: var(--accent);');
});
