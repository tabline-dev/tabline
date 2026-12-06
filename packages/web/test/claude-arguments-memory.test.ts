import { beforeEach, describe, expect, it } from 'vitest';
import {
  claudeArgumentsStorageKey,
  rememberClaudeArguments,
  rememberedClaudeArgumentsOf,
} from '../src/workbench/claude-arguments-memory.ts';

describe('the Claude arguments remembered per folder', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('gives nothing for a folder never started with arguments', () => {
    expect(rememberedClaudeArgumentsOf('/work/alpha')).toBe('');
  });

  it('gives back the arguments last used in the same folder, however its path ends', () => {
    rememberClaudeArguments('/work/alpha', '--model opus');
    rememberClaudeArguments('/work/beta/', '--permission-mode plan');
    rememberClaudeArguments('/work/alpha/', '--model sonnet');
    expect(rememberedClaudeArgumentsOf(' /work/alpha')).toBe('--model sonnet');
    expect(rememberedClaudeArgumentsOf('/work/beta')).toBe('--permission-mode plan');
  });

  it('forgets the arguments of a folder started without any', () => {
    rememberClaudeArguments('/work/alpha', '--model opus');
    rememberClaudeArguments('/work/alpha', '  ');
    expect(rememberedClaudeArgumentsOf('/work/alpha')).toBe('');
    expect(localStorage.getItem(claudeArgumentsStorageKey)).toBe('{}');
  });

  it('ignores stored text that is not a map of folders to arguments', () => {
    localStorage.setItem(claudeArgumentsStorageKey, '["--model"]');
    expect(rememberedClaudeArgumentsOf('/work/alpha')).toBe('');
    localStorage.setItem(claudeArgumentsStorageKey, '{"/work/alpha":7}');
    expect(rememberedClaudeArgumentsOf('/work/alpha')).toBe('');
    localStorage.setItem(claudeArgumentsStorageKey, 'not json');
    rememberClaudeArguments('/work/beta', '--model opus');
    expect(rememberedClaudeArgumentsOf('/work/beta')).toBe('--model opus');
  });
});
