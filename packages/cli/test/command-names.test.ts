import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function commandsOf(manifest: string): string[] {
  const { bin } = JSON.parse(readFileSync(new URL(manifest, import.meta.url), 'utf8')) as {
    readonly bin: Readonly<Record<string, string>>;
  };
  return Object.keys(bin);
}

describe('the commands an install puts on the PATH', () => {
  it('are only tabline, from npm and from a source checkout', () => {
    expect(commandsOf('../../../package.json')).toEqual(['tabline']);
    expect(commandsOf('../package.json')).toEqual(['tabline']);
  });
});
