import { availableParallelism } from 'node:os';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

const slowMachineTimeout = process.env['CI'] === undefined ? {} : { testTimeout: 20_000 };

export default defineConfig({
  test: {
    maxWorkers: Math.max(2, Math.floor(availableParallelism() / 2)),
    projects: [
      {
        test: {
          name: 'node',
          ...slowMachineTimeout,
          include: ['packages/*/test/**/*.test.ts', 'scripts/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'packages/web/**'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          ...slowMachineTimeout,
          environment: 'jsdom',
          globals: true,
          setupFiles: ['packages/web/test/setup.ts'],
          include: ['packages/web/test/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
});
