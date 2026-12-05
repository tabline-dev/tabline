import { enableUserCompileCache } from '@tracker/core/compile-cache';

enableUserCompileCache();
await import('./commands.ts');
