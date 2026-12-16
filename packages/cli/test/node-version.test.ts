import { describe, expect, it } from 'vitest';
import { oldNodeMessage } from '../src/node-version.ts';

describe('the Node version', () => {
  it('is refused with the way out when it is older than 24', () => {
    expect(oldNodeMessage('22.11.0')).toContain('https://nodejs.org');
    expect(oldNodeMessage('24.0.0')).toBeNull();
    expect(oldNodeMessage('26.1.0')).toBeNull();
  });
});
