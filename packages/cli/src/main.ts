#!/usr/bin/env node
import { processIo } from './io.ts';
import { run } from './run.ts';

process.exitCode = await run(processIo());
