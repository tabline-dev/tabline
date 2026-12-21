#!/usr/bin/env node
import { oldNodeMessage } from './node-version.ts';

const oldNode = oldNodeMessage(process.versions.node);
if (oldNode === null) {
  const { enableUserCompileCache } = await import('@tracker/core/compile-cache');
  enableUserCompileCache();
  const { processIo } = await import('./io.ts');
  const { run } = await import('./run.ts');
  process.exitCode = await run(processIo());
} else {
  process.stderr.write(`tabline: ${oldNode}\n`);
  process.exitCode = 1;
}
