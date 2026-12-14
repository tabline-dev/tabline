import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = new DOMParser().parseFromString(
  readFileSync(join(import.meta.dirname, '../index.html'), 'utf8'),
  'text/html',
);

describe('the board page', () => {
  it('is titled Tabline', () => {
    expect(page.title).toBe('Tabline');
  });

  it('uses the Tabline icon as its favicon', () => {
    const href = page.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';
    expect(href).toBe('/favicon.svg');
    const icon = readFileSync(join(import.meta.dirname, '../public', href), 'utf8');
    expect(icon).toMatch(/^<svg /);
    expect(icon).toContain('fill="#90b2ff"');
  });
});
