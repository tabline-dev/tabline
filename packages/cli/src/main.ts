#!/usr/bin/env node
import { enableUserCompileCache } from '@tracker/core/compile-cache';

enableUserCompileCache();
const { processIo } = await import('./io.ts');
const { run } = await import('./run.ts');

process.exitCode = await run(processIo());
