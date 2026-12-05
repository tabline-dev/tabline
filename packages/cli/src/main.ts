#!/usr/bin/env node
import { enableCompileCache } from 'node:module';

enableCompileCache();
const { processIo } = await import('./io.ts');
const { run } = await import('./run.ts');

process.exitCode = await run(processIo());
