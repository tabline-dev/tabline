import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSandbox } from './sandbox.ts';

describe('starting trk', () => {
  it('keeps the compiled code of its modules so the next start skips compiling them', () => {
    const sandbox = createSandbox();
    const temp = join(sandbox.root, 'temp');
    mkdirSync(temp);
    const result = sandbox.run(['card', 'list'], { env: { TMPDIR: temp } });
    expect(result.status).toBe(0);
    const cache = join(temp, 'node-compile-cache');
    expect(existsSync(cache) && readdirSync(cache, { recursive: true }).length > 0).toBe(true);
  });
});
