import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');

function viewportSettings(): ReadonlyMap<string, string> {
  const content = /<meta name="viewport" content="([^"]*)"/.exec(page)?.[1] ?? '';
  return new Map(
    content.split(',').map((setting) => {
      const [name = '', value = ''] = setting.split('=').map((part) => part.trim());
      return [name, value];
    }),
  );
}

describe('the board page', () => {
  it('lays out at the device width without zooming out on a phone', () => {
    expect(viewportSettings().get('width')).toBe('device-width');
    expect(viewportSettings().get('initial-scale')).toBe('1');
  });

  it('shrinks the layout above the on-screen keyboard so the terminal stays in view', () => {
    expect(viewportSettings().get('interactive-widget')).toBe('resizes-content');
  });

  it('reaches under the notch and home bar so the bottom bar can pad for them', () => {
    expect(viewportSettings().get('viewport-fit')).toBe('cover');
  });
});
